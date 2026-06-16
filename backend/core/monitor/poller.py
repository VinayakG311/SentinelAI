"""
core/monitor/poller.py
-----------------------
The lightweight "always-on" monitor loop.

Each active agent gets its own asyncio task that wakes every poll_interval
seconds, runs every event's check_command, and emits an alert event to the
actor if a condition is breached.

Command execution is delegated entirely to executor.run_command(), which
routes to local subprocess (server_host == 0.0.0.0) or SSH automatically.
This file only decides *what* to run and *what the result means*.
"""

import logging
import re
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import selectinload

from db.database import AsyncSessionLocal
from models.orm_models import (
    AgentORM, EventORM, PreprocessingResultORM,
    AgentPermissionsORM, MonitorRunORM,
)
from core.monitor.executor import run_command
from core.monitor.logger import get_agent_logger

log = logging.getLogger(__name__)


# ── Condition evaluator ────────────────────────────────────────────────────

def _evaluate_condition(
    event: EventORM,
    returncode: int,
    stdout: str,
) -> tuple[bool, str]:
    """
    Decide whether this event's condition is currently breached.

    Returns (breached: bool, human_readable_description: str).

    Each category has a different interpretation of the command output:
      process_health / port  →  exit code 0 + non-empty stdout = running
      cpu / memory / disk    →  parse first number, compare to threshold
      log_pattern            →  count of matching lines > 0 = breach
    """
    category  = event.category
    condition = event.condition
    threshold = event.threshold

    # ── Process or port: running is signalled by exit code 0 + output ────────
    if category in ("process_health", "port"):
        is_running = (returncode == 0 and stdout.strip() != "")
        if condition == "not_running":
            if not is_running:
                return True, (
                    f"'{event.target_metric}' is NOT running "
                    f"(exit code {returncode})"
                )
            return False, f"'{event.target_metric}' is running ✓"

    # ── Numeric metrics: parse the first number from stdout ──────────────────
    if category in ("cpu", "memory", "disk", "custom") and condition in ("gt", "lt", "eq"):
        numbers = re.findall(r"[\d.]+", stdout)
        if not numbers:
            # Command ran but produced no parseable number — skip gracefully
            return False, f"Could not parse a number from output: {stdout[:80]}"
        try:
            value  = float(numbers[0])
            thresh = float(threshold)
        except ValueError:
            return False, f"Non-numeric threshold '{threshold}'"

        if condition == "gt" and value > thresh:
            return True, f"{category} = {value:.1f} > threshold {thresh}"
        if condition == "lt" and value < thresh:
            return True, f"{category} = {value:.1f} < threshold {thresh}"
        if condition == "eq" and value == thresh:
            return True, f"{category} = {value:.1f} == threshold {thresh}"
        return False, f"{category} = {value:.1f} (ok, threshold {thresh}) ✓"

    # ── Log pattern: check_command returns a count of matching lines ──────────
    if category == "log_pattern" and condition == "pattern_match":
        try:
            count = int(stdout.strip()) if stdout.strip().isdigit() else (1 if stdout.strip() else 0)
        except ValueError:
            count = 1 if stdout.strip() else 0
        if count > 0:
            return True, f"Pattern matched {count} time(s) in log"
        return False, "No pattern match in log ✓"

    # ── Fallback: trust the exit code ─────────────────────────────────────────
    return False, f"Evaluated (rc={returncode}, out={stdout[:40]})"


# ── Single event check ─────────────────────────────────────────────────────

async def check_event(
    event: EventORM,
    runtime_commands: dict,
    server_host: str,
    credential_ref: str | None,
    agent_logger: logging.Logger,
) -> dict[str, Any]:
    """
    Run the check_command for one event and return a result dict.

    Parameters
    ----------
    event            The event ORM object (has category, condition, threshold).
    runtime_commands Preprocessed commands dict — must contain 'check_command'.
    server_host      Where to run the command (0.0.0.0 = local, else SSH).
    credential_ref   SSH key path, or None to use the SSH agent / default keys.
    agent_logger     The per-agent rotating logger.

    Returns
    -------
    Dict with keys: event_name, category, target, status, breached,
                    message, stdout, stderr, returncode, checked_at.
    """
    check_cmd = runtime_commands.get("check_command", "")

    if not check_cmd:
        agent_logger.warning("[%s] No check_command — run preprocessing first", event.name)
        return {
            "event_name": event.name,
            "status":     "skip",
            "breached":   False,
            "message":    "No check_command. Run the preprocessing agent first.",
        }

    agent_logger.debug("[%s] Checking on %s: %s", event.name, server_host, check_cmd)

    rc, stdout, stderr = await run_command(
        command=check_cmd,
        server_host=server_host,
        credential_ref=credential_ref,
    )

    # A transport error (rc == -1, stderr has the reason) is not a breach —
    # we surface it as a skip so the caller can log it without waking the actor.
    if rc == -1 and not stdout:
        agent_logger.error("[%s] Transport error: %s", event.name, stderr)
        return {
            "event_name": event.name,
            "category":   event.category,
            "target":     event.target_metric,
            "status":     "error",
            "breached":   False,
            "message":    f"Command failed to run: {stderr}",
            "stdout":     "",
            "stderr":     stderr[:300],
            "returncode": rc,
            "checked_at": datetime.now(timezone.utc).isoformat(),
        }

    breached, description = _evaluate_condition(event, rc, stdout)

    if breached:
        agent_logger.warning("[%s] ⚠  BREACHED — %s", event.name, description)
    else:
        agent_logger.info("[%s] ✓  OK — %s", event.name, description)

    return {
        "event_name":  event.name,
        "category":    event.category,
        "target":      event.target_metric,
        "status":      "alert" if breached else "ok",
        "breached":    breached,
        "message":     description,
        "stdout":      stdout[:500],
        "stderr":      stderr[:200],
        "returncode":  rc,
        "checked_at":  datetime.now(timezone.utc).isoformat(),
    }


# ── Single poll tick ───────────────────────────────────────────────────────

async def poll_agent_once(agent_id: str) -> dict[str, Any]:
    """
    Run one full poll cycle for an agent:
      1. Load agent + events + preprocessing results + permissions from DB
      2. Run check_event() for every active event
      3. Persist a MonitorRun record
      4. Return map of event_id → result (caller decides whether to wake actor)

    All command execution is routed through executor.run_command() — the
    poller never directly spawns subprocesses or opens SSH connections.
    """
    async with AsyncSessionLocal() as db:

        # ── Load agent with its events ────────────────────────────────────────
        result = await db.execute(
            select(AgentORM)
            .options(selectinload(AgentORM.events).selectinload(EventORM.rules))
            .where(AgentORM.id == agent_id)
        )
        agent = result.scalar_one_or_none()

        if not agent:
            log.error("poll_agent_once: agent %s not found", agent_id)
            return {}
        if agent.status != "active":
            return {}   # paused or deleted — scheduler will catch this

        # ── Load preprocessed runtime commands keyed by event_id ─────────────
        prep_result = await db.execute(
            select(PreprocessingResultORM).where(
                PreprocessingResultORM.agent_id == agent_id,
                PreprocessingResultORM.status   == "success",
            )
        )
        prep_map = {
            row.event_id: row.runtime_commands
            for row in prep_result.scalars().all()
        }

        # ── Load permissions to get target_os and credential_ref ─────────────
        perms_result = await db.execute(
            select(AgentPermissionsORM).where(
                AgentPermissionsORM.agent_id == agent_id
            )
        )
        perms          = perms_result.scalar_one_or_none()
        credential_ref = perms.credential_ref if perms else None

        agent_logger = get_agent_logger(agent_id, agent.name)
        agent_logger.info(
            "=== Poll tick — agent='%s'  host='%s'  events=%d ===",
            agent.name, agent.server_host, len(agent.events)
        )

        event_results: dict[str, Any] = {}
        overall_status = "ok"

        for event in agent.events:
            if event.status != "active":
                continue

            runtime_commands = prep_map.get(event.id, {})
            if not runtime_commands:
                agent_logger.warning(
                    "[%s] No preprocessing data — skipping until preprocessing runs",
                    event.name
                )
                event_results[event.id] = {
                    "event_name": event.name,
                    "status":     "skip",
                    "breached":   False,
                    "message":    "No preprocessing data. Go to the Preprocessing tab first.",
                }
                continue

            res = await check_event(
                event=event,
                runtime_commands=runtime_commands,
                server_host=agent.server_host,
                credential_ref=credential_ref,
                agent_logger=agent_logger,
            )
            event_results[event.id] = res

            if res.get("breached"):
                overall_status = "alert"

        # ── Persist this poll tick to DB ──────────────────────────────────────
        db.add(MonitorRunORM(
            agent_id=agent_id,
            status=overall_status,
            event_results=event_results,
        ))
        await db.commit()

        agent_logger.info(
            "=== Poll done — status=%s  checked=%d ===",
            overall_status, len(event_results)
        )
        return event_results
