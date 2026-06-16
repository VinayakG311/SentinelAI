"""
core/agent_service.py
---------------------
Business logic that sits between the route handlers and the ORM.
"""

from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from models.orm_models import AgentORM, EventORM, RuleORM
from models.schemas import AgentCreate


def _agent_query():
    """Reusable eager-load query for an agent with all relations."""
    return (
        select(AgentORM)
        .options(
            selectinload(AgentORM.events).selectinload(EventORM.rules)
        )
    )


async def get_agent_full(db: AsyncSession, agent_id: str) -> AgentORM | None:
    """Fetch a single agent with all events and rules eagerly loaded."""
    result = await db.execute(
        _agent_query().where(AgentORM.id == agent_id)
    )
    return result.scalar_one_or_none()


async def get_all_agents(db: AsyncSession) -> list[AgentORM]:
    """Fetch all agents with events and rules eagerly loaded."""
    result = await db.execute(
        _agent_query().order_by(AgentORM.created_at.desc())
    )
    return list(result.scalars().all())


async def create_agent_from_schema(db: AsyncSession, payload: AgentCreate) -> AgentORM:
    """
    Create an Agent (plus any nested Events and Rules) in a single transaction.
    Returns the agent with all relations eagerly loaded.
    """
    agent = AgentORM(
        name=payload.name,
        server_host=payload.server_host,
        server_type=payload.server_type,
        server_label=payload.server_label or payload.server_host,
        poll_interval=payload.poll_interval,
        status=payload.status,
        connection_meta=payload.connection_meta,
    )
    db.add(agent)
    await db.flush()  # get agent.id

    for event_data in payload.events:
        event = EventORM(
            agent_id=agent.id,
            name=event_data.name,
            category=event_data.category,
            target_metric=event_data.target_metric,
            condition=event_data.condition,
            threshold=event_data.threshold,
            grace_period_seconds=event_data.grace_period_seconds,
            status=event_data.status,
        )
        db.add(event)
        await db.flush()  # get event.id

        for rule_data in event_data.rules:
            rule = RuleORM(event_id=event.id, **rule_data.model_dump())
            db.add(rule)

    await db.flush()

    # Re-fetch with eager loading so all nested objects are accessible
    agent = await get_agent_full(db, agent.id)
    return agent


async def update_agent_fields(agent: AgentORM, fields: dict) -> None:
    """Apply a partial update dict to an agent ORM object."""
    ALLOWED = {
        "name", "server_host", "server_type", "server_label",
        "poll_interval", "status", "connection_meta",
    }
    for key, value in fields.items():
        if key in ALLOWED:
            setattr(agent, key, value)
