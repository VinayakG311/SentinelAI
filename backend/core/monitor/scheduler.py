"""
core/monitor/scheduler.py
--------------------------
Manages one asyncio background task per active agent.

Each task runs an infinite loop:
  1. sleep(poll_interval)
  2. poll_agent_once()  — run all check_commands, write MonitorRun to DB
  3. for every breached event → call handle_breach() (the actor)
  4. repeat

The scheduler is a singleton held in-process. It is started in main.py
lifespan so it's alive for the entire server lifetime.

API:
  scheduler.start_agent(agent_id)   — start polling loop for one agent
  scheduler.stop_agent(agent_id)    — cancel and remove its task
  scheduler.restart_agent(agent_id) — stop then start
  scheduler.start_all()             — load all active agents from DB and start
  scheduler.status(agent_id)        — dict with running/next_tick info
"""

import asyncio
import logging
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select

from db.database import AsyncSessionLocal
from models.orm_models import AgentORM
from core.monitor.poller import poll_agent_once
from core.monitor.actor import handle_breach
from core.monitor.logger import get_agent_logger

log = logging.getLogger(__name__)


# ── Per-agent task state ───────────────────────────────────────────────────

class _AgentTask:
    """Holds the asyncio.Task and metadata for one monitoring loop."""

    def __init__(self, agent_id: str, agent_name: str, poll_interval: int):
        self.agent_id      = agent_id
        self.agent_name    = agent_name
        self.poll_interval = poll_interval
        self.task: asyncio.Task | None = None
        self.last_run_at: datetime | None = None
        self.next_run_at:  datetime | None = None
        self.started_at    = datetime.now(timezone.utc)


# ── Scheduler singleton ────────────────────────────────────────────────────

class MonitorScheduler:
    """
    Process-wide singleton. Holds a dict of agent_id → _AgentTask.
    All methods are async-safe (single-threaded asyncio).
    """

    def __init__(self):
        self._tasks: dict[str, _AgentTask] = {}

    # ── Public API ─────────────────────────────────────────────────────────

    async def start_agent(self, agent_id: str) -> bool:
        """
        Start the polling loop for one agent.
        Loads poll_interval and name from the DB.
        Returns False if agent not found or already running.
        """
        if agent_id in self._tasks:
            log.info("Agent %s is already running", agent_id)
            return False

        async with AsyncSessionLocal() as db:
            agent = await db.get(AgentORM, agent_id)
            if not agent or agent.status != "active":
                log.warning("Cannot start agent %s — not found or not active", agent_id)
                return False
            name          = agent.name
            poll_interval = agent.poll_interval

        meta = _AgentTask(agent_id, name, poll_interval)
        meta.task = asyncio.create_task(
            self._agent_loop(meta),
            name=f"monitor:{agent_id[:8]}",
        )
        self._tasks[agent_id] = meta

        agent_log = get_agent_logger(agent_id, name)
        agent_log.info("Monitor started — polling every %ds", poll_interval)
        return True

    async def stop_agent(self, agent_id: str) -> bool:
        """Cancel the polling loop for one agent. Returns False if not running."""
        meta = self._tasks.pop(agent_id, None)
        if not meta or not meta.task:
            return False

        meta.task.cancel()
        try:
            await meta.task
        except asyncio.CancelledError:
            pass

        agent_log = get_agent_logger(agent_id, meta.agent_name)
        agent_log.info("Monitor stopped")
        return True

    async def restart_agent(self, agent_id: str) -> bool:
        """Stop then start an agent (picks up new poll_interval from DB)."""
        await self.stop_agent(agent_id)
        return await self.start_agent(agent_id)

    async def start_all(self) -> int:
        """Load all active agents from DB and start their loops. Returns count started."""
        async with AsyncSessionLocal() as db:
            result = await db.execute(
                select(AgentORM).where(AgentORM.status == "active")
            )
            agents = result.scalars().all()

        started = 0
        for agent in agents:
            ok = await self.start_agent(agent.id)
            if ok:
                started += 1

        log.info("Scheduler started %d agent loop(s)", started)
        return started

    async def stop_all(self) -> None:
        """Stop all running loops (called on server shutdown)."""
        for agent_id in list(self._tasks):
            await self.stop_agent(agent_id)
        log.info("All monitor loops stopped")

    def status(self, agent_id: str) -> dict[str, Any]:
        """Return status dict for one agent."""
        meta = self._tasks.get(agent_id)
        if not meta:
            return {"agent_id": agent_id, "running": False}

        now = datetime.now(timezone.utc)
        next_in = None
        if meta.next_run_at:
            delta = (meta.next_run_at - now).total_seconds()
            next_in = max(0.0, delta)

        return {
            "agent_id":             agent_id,
            "running":              meta.task is not None and not meta.task.done(),
            "poll_interval":        meta.poll_interval,
            "last_run_at":          meta.last_run_at.isoformat() if meta.last_run_at else None,
            "next_run_in_seconds":  next_in,
            "started_at":           meta.started_at.isoformat(),
        }

    def all_statuses(self) -> list[dict[str, Any]]:
        return [self.status(aid) for aid in self._tasks]

    # ── Internal loop ──────────────────────────────────────────────────────

    async def _agent_loop(self, meta: _AgentTask) -> None:
        """
        The infinite poll loop for one agent.
        Runs until cancelled (stop_agent) or the agent is paused/deleted.
        """
        agent_log = get_agent_logger(meta.agent_id, meta.agent_name)

        while True:
            # Schedule next run BEFORE sleeping so the UI can show it
            meta.next_run_at = datetime.now(timezone.utc)

            try:
                await asyncio.sleep(meta.poll_interval)
            except asyncio.CancelledError:
                agent_log.info("Poll loop cancelled — exiting")
                return

            meta.last_run_at = datetime.now(timezone.utc)
            meta.next_run_at = None   # running now

            try:
                event_results = await poll_agent_once(meta.agent_id)
            except asyncio.CancelledError:
                return
            except Exception as exc:
                agent_log.error("Poll error: %s", exc, exc_info=True)
                # Don't crash the loop — wait and retry
                await asyncio.sleep(min(meta.poll_interval, 30))
                continue

            # Re-compute next_run_at after poll completes
            meta.next_run_at = datetime.now(timezone.utc).replace(
                second=datetime.now(timezone.utc).second
            )

            # Wake the actor for every breached event
            for event_id, result in event_results.items():
                if result.get("breached"):
                    breach_msg = result.get("message", "Condition breached")
                    agent_log.info(
                        "Dispatching actor for event %s: %s", event_id[:8], breach_msg
                    )
                    # Fire-and-forget so the actor doesn't block the next poll tick
                    asyncio.create_task(
                        _safe_handle_breach(meta.agent_id, event_id, breach_msg),
                        name=f"actor:{meta.agent_id[:8]}:{event_id[:8]}",
                    )

            # Re-check poll_interval from DB in case it was updated
            try:
                async with AsyncSessionLocal() as db:
                    agent = await db.get(AgentORM, meta.agent_id)
                    if not agent or agent.status != "active":
                        agent_log.info("Agent deactivated — stopping loop")
                        self._tasks.pop(meta.agent_id, None)
                        return
                    if agent.poll_interval != meta.poll_interval:
                        agent_log.info(
                            "Poll interval changed: %ds → %ds",
                            meta.poll_interval, agent.poll_interval
                        )
                        meta.poll_interval = agent.poll_interval
            except Exception:
                pass   # non-fatal


async def _safe_handle_breach(agent_id: str, event_id: str, breach_msg: str) -> None:
    """Wraps handle_breach with error isolation so one actor crash is contained."""
    try:
        await handle_breach(agent_id, event_id, breach_msg)
    except Exception as exc:
        log.error("Actor error for event %s: %s", event_id[:8], exc, exc_info=True)


# ── Global singleton ───────────────────────────────────────────────────────

scheduler = MonitorScheduler()
