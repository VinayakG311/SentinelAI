"""
routes/events.py
----------------
REST endpoints for Event and Rule CRUD (nested under agents/events).
"""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from db.database import get_db
from models.orm_models import AgentORM, EventORM, RuleORM
from models.schemas import EventCreate, EventRead, RuleCreate, RuleRead
from core.agent_service import get_agent_full

router = APIRouter(tags=["Events & Rules"])


async def _get_event_full(db: AsyncSession, event_id: str) -> EventORM | None:
    """Fetch a single event with rules eagerly loaded."""
    result = await db.execute(
        select(EventORM)
        .options(selectinload(EventORM.rules))
        .where(EventORM.id == event_id)
    )
    return result.scalar_one_or_none()


# ── Events ─────────────────────────────────────────────────────────────────

@router.get("/agents/{agent_id}/events", response_model=list[EventRead])
async def list_events(agent_id: str, db: AsyncSession = Depends(get_db)):
    """List all events attached to an agent."""
    agent = await get_agent_full(db, agent_id)
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")
    return [EventRead.model_validate(e) for e in agent.events]


@router.post(
    "/agents/{agent_id}/events",
    response_model=EventRead,
    status_code=status.HTTP_201_CREATED,
)
async def create_event(
    agent_id: str,
    payload: EventCreate,
    db: AsyncSession = Depends(get_db),
):
    """Add a new event (with optional nested rules) to an existing agent."""
    agent = await db.get(AgentORM, agent_id)
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")

    event = EventORM(
        agent_id=agent_id,
        name=payload.name,
        category=payload.category,
        target_metric=payload.target_metric,
        condition=payload.condition,
        threshold=payload.threshold,
        grace_period_seconds=payload.grace_period_seconds,
        status=payload.status,
    )
    db.add(event)
    await db.flush()

    for rule_data in payload.rules:
        rule = RuleORM(event_id=event.id, **rule_data.model_dump())
        db.add(rule)

    await db.flush()

    # Re-fetch with eager loading
    event = await _get_event_full(db, event.id)
    return EventRead.model_validate(event)


@router.delete(
    "/agents/{agent_id}/events/{event_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_event(
    agent_id: str,
    event_id: str,
    db: AsyncSession = Depends(get_db),
):
    """Remove an event (and all its rules) from an agent."""
    event = await db.get(EventORM, event_id)
    if not event or event.agent_id != agent_id:
        raise HTTPException(status_code=404, detail="Event not found")
    await db.delete(event)


# ── Rules ──────────────────────────────────────────────────────────────────

@router.post(
    "/events/{event_id}/rules",
    response_model=RuleRead,
    status_code=status.HTTP_201_CREATED,
)
async def create_rule(
    event_id: str,
    payload: RuleCreate,
    db: AsyncSession = Depends(get_db),
):
    """Attach a new rule to an existing event."""
    event = await db.get(EventORM, event_id)
    if not event:
        raise HTTPException(status_code=404, detail="Event not found")

    rule = RuleORM(event_id=event_id, **payload.model_dump())
    db.add(rule)
    await db.flush()
    await db.refresh(rule)
    return RuleRead.model_validate(rule)


@router.delete(
    "/events/{event_id}/rules/{rule_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_rule(
    event_id: str,
    rule_id: str,
    db: AsyncSession = Depends(get_db),
):
    """Remove a rule from an event."""
    rule = await db.get(RuleORM, rule_id)
    if not rule or rule.event_id != event_id:
        raise HTTPException(status_code=404, detail="Rule not found")
    await db.delete(rule)
