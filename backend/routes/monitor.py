"""
routes/monitor.py
------------------
REST endpoints for controlling and observing the monitoring agent.

Routes:
  POST   /api/agents/{id}/monitor/start    — start polling loop
  POST   /api/agents/{id}/monitor/stop     — stop polling loop
  POST   /api/agents/{id}/monitor/restart  — restart (picks up new interval)
  GET    /api/agents/{id}/monitor/status   — is it running? next tick?
  GET    /api/agents/{id}/monitor/runs     — recent poll run records from DB
  GET    /api/agents/{id}/monitor/actions  — action log (what the actor did)
  GET    /api/agents/{id}/monitor/logs     — tail the agent's rotating log file
  GET    /api/monitors                     — status of all running monitors
"""

import os
import logging
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select

from db.database import get_db
from models.orm_models import AgentORM, MonitorRunORM, AgentActionLogORM
from models.schemas import (
    MonitorRunRead, AgentActionLogRead, MonitorStatusResponse
)
from core.monitor.scheduler import scheduler
from core.monitor.logger import get_log_file_path

log = logging.getLogger(__name__)
router = APIRouter(tags=["Monitor"])


# ── Helper ─────────────────────────────────────────────────────────────────

async def _get_agent_or_404(agent_id: str, db: AsyncSession) -> AgentORM:
    agent = await db.get(AgentORM, agent_id)
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")
    return agent


# ── Control endpoints ──────────────────────────────────────────────────────

@router.post("/agents/{agent_id}/monitor/start")
async def start_monitor(agent_id: str, db: AsyncSession = Depends(get_db)):
    """Start the polling loop for an agent."""
    agent = await _get_agent_or_404(agent_id, db)
    if agent.status != "active":
        raise HTTPException(
            status_code=400,
            detail="Agent must be in 'active' status to start monitoring."
        )
    started = await scheduler.start_agent(agent_id)
    if not started:
        return {"message": "Monitor is already running.", "running": True}
    return {"message": f"Monitor started for '{agent.name}'.", "running": True}


@router.post("/agents/{agent_id}/monitor/stop")
async def stop_monitor(agent_id: str, db: AsyncSession = Depends(get_db)):
    """Stop the polling loop for an agent."""
    await _get_agent_or_404(agent_id, db)
    stopped = await scheduler.stop_agent(agent_id)
    if not stopped:
        return {"message": "Monitor was not running.", "running": False}
    return {"message": "Monitor stopped.", "running": False}


@router.post("/agents/{agent_id}/monitor/restart")
async def restart_monitor(agent_id: str, db: AsyncSession = Depends(get_db)):
    """Restart the polling loop (picks up any interval changes)."""
    agent = await _get_agent_or_404(agent_id, db)
    ok = await scheduler.restart_agent(agent_id)
    if not ok:
        raise HTTPException(
            status_code=400,
            detail="Could not start monitor — is the agent active with preprocessing done?"
        )
    return {"message": f"Monitor restarted for '{agent.name}'.", "running": True}


# ── Status ─────────────────────────────────────────────────────────────────

@router.get("/agents/{agent_id}/monitor/status")
async def monitor_status(agent_id: str, db: AsyncSession = Depends(get_db)):
    """Return running state and next-tick info for an agent."""
    await _get_agent_or_404(agent_id, db)
    return scheduler.status(agent_id)


@router.get("/monitors")
async def all_monitor_statuses():
    """Return status for every active monitor loop."""
    return scheduler.all_statuses()


# ── Poll run history ────────────────────────────────────────────────────────

@router.get("/agents/{agent_id}/monitor/runs", response_model=list[MonitorRunRead])
async def list_monitor_runs(
    agent_id: str,
    limit: int = Query(default=50, le=200),
    db: AsyncSession = Depends(get_db),
):
    """Return the most recent poll run records for an agent."""
    await _get_agent_or_404(agent_id, db)
    result = await db.execute(
        select(MonitorRunORM)
        .where(MonitorRunORM.agent_id == agent_id)
        .order_by(MonitorRunORM.ran_at.desc())
        .limit(limit)
    )
    return [MonitorRunRead.model_validate(r) for r in result.scalars().all()]


# ── Action log ─────────────────────────────────────────────────────────────

@router.get("/agents/{agent_id}/monitor/actions", response_model=list[AgentActionLogRead])
async def list_action_logs(
    agent_id: str,
    limit: int = Query(default=50, le=200),
    db: AsyncSession = Depends(get_db),
):
    """Return the most recent agent action records (what the actor did and why)."""
    await _get_agent_or_404(agent_id, db)
    result = await db.execute(
        select(AgentActionLogORM)
        .where(AgentActionLogORM.agent_id == agent_id)
        .order_by(AgentActionLogORM.fired_at.desc())
        .limit(limit)
    )
    return [AgentActionLogRead.model_validate(r) for r in result.scalars().all()]


# ── Log file tail ───────────────────────────────────────────────────────────

@router.get("/agents/{agent_id}/monitor/logs")
async def tail_logs(
    agent_id: str,
    lines: int = Query(default=100, le=500),
    db: AsyncSession = Depends(get_db),
):
    """
    Return the last N lines from the agent's rotating log file.
    Returns empty list if no log file exists yet.
    """
    agent = await _get_agent_or_404(agent_id, db)
    log_path = get_log_file_path(agent_id, agent.name)

    if not os.path.exists(log_path):
        return {"lines": [], "log_file": log_path, "exists": False}

    try:
        with open(log_path, "r", encoding="utf-8", errors="replace") as f:
            all_lines = f.readlines()
        tail = [l.rstrip("\n") for l in all_lines[-lines:]]
        return {
            "lines":    tail,
            "log_file": log_path,
            "exists":   True,
            "total_lines": len(all_lines),
        }
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Could not read log file: {exc}")
