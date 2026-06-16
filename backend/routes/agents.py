"""
routes/agents.py
----------------
REST endpoints for Agent CRUD operations.
"""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from db.database import get_db
from models.orm_models import AgentORM
from models.schemas import AgentCreate, AgentRead, AgentSummary
from core.agent_service import (
    create_agent_from_schema,
    get_agent_full,
    get_all_agents,
    update_agent_fields,
)

router = APIRouter(prefix="/agents", tags=["Agents"])


@router.get("/", response_model=list[AgentSummary])
async def list_agents(db: AsyncSession = Depends(get_db)):
    """Return all agents with a lightweight summary."""
    agents = await get_all_agents(db)
    summaries = []
    for agent in agents:
        event_count = len(agent.events)
        rule_count = sum(len(e.rules) for e in agent.events)
        summary = AgentSummary.model_validate(agent)
        summary.event_count = event_count
        summary.rule_count = rule_count
        summaries.append(summary)
    return summaries


@router.post("/", response_model=AgentRead, status_code=status.HTTP_201_CREATED)
async def create_agent(payload: AgentCreate, db: AsyncSession = Depends(get_db)):
    """Create an agent with optional nested events and rules."""
    agent = await create_agent_from_schema(db, payload)
    return AgentRead.model_validate(agent)


@router.get("/{agent_id}", response_model=AgentRead)
async def get_agent(agent_id: str, db: AsyncSession = Depends(get_db)):
    """Return a single agent with all events and rules."""
    agent = await get_agent_full(db, agent_id)
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")
    return AgentRead.model_validate(agent)


@router.patch("/{agent_id}", response_model=AgentRead)
async def update_agent(
    agent_id: str,
    payload: dict,
    db: AsyncSession = Depends(get_db),
):
    """Partial update — only whitelisted fields are changed."""
    agent = await get_agent_full(db, agent_id)
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")
    await update_agent_fields(agent, payload)
    await db.flush()
    agent = await get_agent_full(db, agent_id)
    return AgentRead.model_validate(agent)


@router.delete("/{agent_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_agent(agent_id: str, db: AsyncSession = Depends(get_db)):
    """Delete an agent and all its events and rules (cascade)."""
    agent = await db.get(AgentORM, agent_id)
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")
    await db.delete(agent)
