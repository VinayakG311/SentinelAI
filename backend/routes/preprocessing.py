import os
"""
routes/preprocessing.py
------------------------
Routes for:
  1. Agent permissions  (GET / PUT  /api/agents/{id}/permissions)
  2. Preprocessing      (POST       /api/agents/{id}/preprocess)
  3. Results read-back  (GET        /api/agents/{id}/preprocessing-results)
                        (GET        /api/events/{id}/preprocessing-result)

The preprocess endpoint uses Server-Sent Events (SSE) to stream live
status updates back to the React frontend while the agent runs.
"""

import json
import logging
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select

from db.database import get_db
from models.orm_models import (
    AgentORM, AgentPermissionsORM, PreprocessingResultORM
)
from models.schemas import (
    AgentPermissionsCreate, AgentPermissionsRead,
    PreprocessingResultRead, PreprocessingTriggerRequest,
)
from core.preprocessing.orchestrator import run_preprocessing_for_agent

log = logging.getLogger(__name__)
router = APIRouter(tags=["Preprocessing"])


# ── Permissions ────────────────────────────────────────────────────────────

@router.get("/agents/{agent_id}/permissions", response_model=AgentPermissionsRead)
async def get_permissions(agent_id: str, db: AsyncSession = Depends(get_db)):
    """Return the permissions record for an agent (or sensible defaults)."""
    agent = await db.get(AgentORM, agent_id)
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")

    result = await db.execute(
        select(AgentPermissionsORM).where(AgentPermissionsORM.agent_id == agent_id)
    )
    perms = result.scalar_one_or_none()

    if not perms:
        # Return default permissions without saving — user hasn't configured yet
        return AgentPermissionsRead(
            id="default",
            agent_id=agent_id,
            can_read=True,
            can_write=False,
            can_delete=False,
            target_os="linux",
            credential_ref=None,
            created_at=agent.created_at,
            updated_at=agent.updated_at,
        )

    return AgentPermissionsRead.model_validate(perms)


@router.put("/agents/{agent_id}/permissions", response_model=AgentPermissionsRead)
async def upsert_permissions(
    agent_id: str,
    payload: AgentPermissionsCreate,
    db: AsyncSession = Depends(get_db),
):
    """Create or replace the permissions for an agent."""
    agent = await db.get(AgentORM, agent_id)
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")

    result = await db.execute(
        select(AgentPermissionsORM).where(AgentPermissionsORM.agent_id == agent_id)
    )
    perms = result.scalar_one_or_none()

    if perms is None:
        perms = AgentPermissionsORM(agent_id=agent_id)
        db.add(perms)

    # Apply all fields from payload
    perms.can_read       = payload.can_read
    perms.can_write      = payload.can_write
    perms.can_delete     = payload.can_delete
    perms.target_os      = payload.target_os
    perms.credential_ref = payload.credential_ref

    await db.flush()
    await db.commit()
    await db.refresh(perms)
    return AgentPermissionsRead.model_validate(perms)


# ── Preprocessing trigger (SSE stream) ────────────────────────────────────

@router.post("/agents/{agent_id}/preprocess")
async def trigger_preprocessing(
    agent_id: str,
    payload: PreprocessingTriggerRequest,
    db: AsyncSession = Depends(get_db),
):
    """
    Trigger the preprocessing agent for all (or specific) events on an agent.
    Returns a Server-Sent Events stream so the frontend can show live progress.

    SSE format:
      data: {"event_id": "...", "status": "running", "message": "..."}\\n\\n
    """
    agent = await db.get(AgentORM, agent_id)
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")

    async def event_stream():
        """Async generator that wraps the orchestrator and formats SSE."""
        try:
            async for update in run_preprocessing_for_agent(
                db=db,
                agent_id=agent_id,
                event_ids=payload.event_ids,
            ):
                # SSE format: "data: <json>\n\n"
                yield f"data: {json.dumps(update)}\n\n"
        except Exception as e:
            log.exception("SSE stream error for agent %s", agent_id)
            error_payload = json.dumps({
                "event_id": None,
                "status": "error",
                "message": f"Stream error: {e}",
            })
            yield f"data: {error_payload}\n\n"

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control":              "no-cache",
            "X-Accel-Buffering":          "no",   # disable nginx buffering
            "Access-Control-Allow-Origin": "*",
        },
    )


# ── Results read-back ──────────────────────────────────────────────────────

@router.get(
    "/agents/{agent_id}/preprocessing-results",
    response_model=list[PreprocessingResultRead],
)
async def list_preprocessing_results(
    agent_id: str,
    db: AsyncSession = Depends(get_db),
):
    """Return all preprocessing results for every event on this agent."""
    agent = await db.get(AgentORM, agent_id)
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")

    result = await db.execute(
        select(PreprocessingResultORM)
        .where(PreprocessingResultORM.agent_id == agent_id)
        .order_by(PreprocessingResultORM.updated_at.desc())
    )
    rows = result.scalars().all()
    return [PreprocessingResultRead.model_validate(r) for r in rows]


@router.get(
    "/events/{event_id}/preprocessing-result",
    response_model=PreprocessingResultRead,
)
async def get_event_preprocessing_result(
    event_id: str,
    db: AsyncSession = Depends(get_db),
):
    """Return the preprocessing result for a specific event."""
    result = await db.execute(
        select(PreprocessingResultORM).where(
            PreprocessingResultORM.event_id == event_id
        )
    )
    row = result.scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="No preprocessing result for this event")
    return PreprocessingResultRead.model_validate(row)


# ── Model configuration ────────────────────────────────────────────────────

@router.get("/models/free")
async def list_free_models():
    """
    Return the list of known free OpenRouter models and the currently active one.
    The frontend uses this to render the model picker.
    """
    from core.preprocessing.ai_agent import FREE_MODELS, get_active_model
    return {
        "active_model": get_active_model(),
        "free_models":  FREE_MODELS,
        "api_key_set":  bool(os.environ.get("OPENROUTER_API_KEY", "").strip()),
    }


@router.post("/models/select")
async def select_model(payload: dict):
    """
    Switch the active model at runtime by setting the OPENROUTER_MODEL env var.
    Takes effect immediately — no restart needed.
    """
    model = payload.get("model", "").strip()
    if not model:
        raise HTTPException(status_code=400, detail="model field is required")

    from core.preprocessing.ai_agent import FREE_MODELS
    if model not in FREE_MODELS:
        raise HTTPException(
            status_code=400,
            detail=f"Unknown model '{model}'. Pick from /api/models/free"
        )

    os.environ["OPENROUTER_MODEL"] = model
    return {"active_model": model, "message": f"Switched to {model}"}
