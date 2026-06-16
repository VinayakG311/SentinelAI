"""
core/preprocessing/orchestrator.py
------------------------------------
Coordinates the full preprocessing pipeline for one or more events:

  1. Load agent + permissions from DB
  2. For each event:
       a. Build OS-aware base commands  (commands.py)
       b. Run AI enrichment             (ai_agent.py)
       c. Write PreprocessingResultORM to DB
       d. Stream status updates via an async generator (for SSE)

The orchestrator is called by the preprocessing route and runs entirely
async — it never blocks the event loop.
"""

import logging
from datetime import datetime, timezone
from typing import AsyncGenerator

from sqlalchemy import select
from sqlalchemy.orm import selectinload
from sqlalchemy.ext.asyncio import AsyncSession

from models.orm_models import (
    AgentORM, EventORM, AgentPermissionsORM, PreprocessingResultORM
)
from core.preprocessing.commands import build_runtime_commands
from core.preprocessing.ai_agent import run_ai_preprocessing

log = logging.getLogger(__name__)


# ── Helpers ────────────────────────────────────────────────────────────────

async def _get_or_create_result(
    db: AsyncSession,
    event_id: str,
    agent_id: str,
) -> PreprocessingResultORM:
    """
    Return the existing PreprocessingResult for an event, or create a new one.
    Resets status to 'pending' so the UI always shows fresh state.
    """
    result = await db.execute(
        select(PreprocessingResultORM).where(
            PreprocessingResultORM.event_id == event_id
        )
    )
    row = result.scalar_one_or_none()

    if row is None:
        row = PreprocessingResultORM(
            event_id=event_id,
            agent_id=agent_id,
            status="pending",
        )
        db.add(row)
        await db.flush()
    else:
        # Reset for re-run
        row.status = "pending"
        row.error_message = None
        row.discovered_data = {}
        row.runtime_commands = {}
        row.ai_raw_response = None
        await db.flush()

    return row


async def _load_agent_with_permissions(
    db: AsyncSession,
    agent_id: str,
) -> tuple[AgentORM | None, AgentPermissionsORM | None]:
    """Load agent and its permissions in one query."""
    agent_result = await db.execute(
        select(AgentORM)
        .options(selectinload(AgentORM.events))
        .where(AgentORM.id == agent_id)
    )
    agent = agent_result.scalar_one_or_none()
    if not agent:
        return None, None

    perms_result = await db.execute(
        select(AgentPermissionsORM).where(AgentPermissionsORM.agent_id == agent_id)
    )
    perms = perms_result.scalar_one_or_none()
    return agent, perms


# ── Main orchestrator ──────────────────────────────────────────────────────

async def run_preprocessing_for_agent(
    db: AsyncSession,
    agent_id: str,
    event_ids: list[str] | None = None,
) -> AsyncGenerator[dict, None]:
    """
    Async generator that preprocesses events for an agent.
    Yields status dicts so the route can stream them as SSE.

    Each yielded dict has:
      { "event_id", "event_name", "status", "message", "data" }
    """

    # ── 1. Load agent + permissions ──────────────────────────────────────

    agent, perms = await _load_agent_with_permissions(db, agent_id)

    if not agent:
        yield {"event_id": None, "status": "error", "message": "Agent not found."}
        return

    # Default permissions if none saved yet
    target_os  = perms.target_os  if perms else "linux"
    can_read   = perms.can_read   if perms else True
    can_write  = perms.can_write  if perms else False
    can_delete = perms.can_delete if perms else False

    # ── 2. Filter to requested events ────────────────────────────────────

    events: list[EventORM] = agent.events
    if event_ids:
        events = [e for e in events if e.id in event_ids]

    if not events:
        yield {"event_id": None, "status": "error", "message": "No matching events found."}
        return

    yield {
        "event_id": None,
        "status": "started",
        "message": f"Starting preprocessing for {len(events)} event(s) on {agent.name} ({target_os}).",
    }

    # ── 3. Process each event ─────────────────────────────────────────────

    for event in events:
        event_label = f"[{event.name}]"
        log.info("%s preprocessing started", event_label)

        # Mark as running in DB
        result_row = await _get_or_create_result(db, event.id, agent_id)
        result_row.status = "running"
        await db.commit()

        yield {
            "event_id": event.id,
            "event_name": event.name,
            "status": "running",
            "message": f"{event_label} Building OS-aware commands for {event.category} / {event.target_metric}…",
        }

        try:
            # ── Step A: build base commands ────────────────────────────

            base_commands = build_runtime_commands(
                category=event.category,
                target_metric=event.target_metric,
                os_type=target_os,
            )

            yield {
                "event_id": event.id,
                "event_name": event.name,
                "status": "running",
                "message": f"{event_label} Running AI discovery (model: claude-haiku-4-5-20251001)…",
            }

            # ── Step B: AI enrichment ──────────────────────────────────

            discovery = await run_ai_preprocessing(
                agent_name=agent.name,
                server_host=agent.server_host,
                server_type=agent.server_type,
                target_os=target_os,
                event_name=event.name,
                category=event.category,
                target_metric=event.target_metric,
                condition=event.condition,
                threshold=event.threshold,
                base_commands=base_commands,
                can_read=can_read,
                can_write=can_write,
                can_delete=can_delete,
            )

            if not discovery.success:
                # AI failed but base_commands are still usable — save as partial success
                result_row.status = "error"
                result_row.error_message = discovery.error_message
                result_row.ai_model_used = discovery.ai_model_used
                result_row.ai_raw_response = discovery.ai_raw_response
                result_row.runtime_commands = base_commands   # still save base commands
                await db.commit()

                yield {
                    "event_id": event.id,
                    "event_name": event.name,
                    "status": "error",
                    "message": f"{event_label} AI discovery failed: {discovery.error_message}",
                    "data": {"base_commands": base_commands},
                }
                continue

            # ── Step C: Save to DB ─────────────────────────────────────

            result_row.status            = "success"
            result_row.error_message     = None
            result_row.discovered_data   = {
                **discovery.discovered_data,
                "summary":  discovery.summary,
                "warnings": discovery.warnings,
                "ai_model": discovery.ai_model_used,
            }
            result_row.runtime_commands  = discovery.runtime_commands
            result_row.ai_model_used     = discovery.ai_model_used
            result_row.ai_raw_response   = discovery.ai_raw_response
            result_row.updated_at        = datetime.now(timezone.utc)
            await db.commit()

            log.info("%s preprocessing succeeded (%s)", event_label, discovery.ai_model_used)

            yield {
                "event_id": event.id,
                "event_name": event.name,
                "status": "success",
                "message": f"{event_label} ✓ Discovery complete. {discovery.summary}",
                "data": {
                    "discovered_data":   result_row.discovered_data,
                    "runtime_commands":  result_row.runtime_commands,
                    "warnings":          discovery.warnings,
                },
            }

        except Exception as exc:
            log.exception("%s unexpected error during preprocessing", event_label)
            result_row.status = "error"
            result_row.error_message = str(exc)
            await db.commit()

            yield {
                "event_id": event.id,
                "event_name": event.name,
                "status": "error",
                "message": f"{event_label} Unexpected error: {exc}",
            }

    yield {
        "event_id": None,
        "status": "done",
        "message": "Preprocessing complete.",
    }
