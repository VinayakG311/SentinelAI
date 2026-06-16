"""
core/monitor/actor.py
----------------------
The "agentic" half of the system — only wakes when the poller finds a breach.

Flow for each breached event:
  1. Load the event, its rules, preprocessing data, and permissions
  2. Ask the AI: "given this breach, which rule should fire and why?"
  3. Check cooldowns and permission gates
  4. Execute the chosen action (subprocess command or webhook)
  5. Verify the issue resolved (re-run check_command after action)
  6. Write an AgentActionLog record and log everything to the agent log file

The AI step is optional — if no API key is set, the actor picks the first
eligible rule automatically (same safe deterministic fallback as preprocessing).
"""

import asyncio
import json
import logging
import os
import re
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import selectinload

from db.database import AsyncSessionLocal
from models.orm_models import (
    EventORM, RuleORM, AgentORM,
    PreprocessingResultORM, AgentPermissionsORM,
    AgentActionLogORM,
)
from core.monitor.logger import get_agent_logger
from core.monitor.executor import run_command

log = logging.getLogger(__name__)

# ── Permission gate ────────────────────────────────────────────────────────

# Actions that require write permission
WRITE_ACTIONS  = {"restart_service", "run_script", "scale_up"}
# Actions that require delete permission
DELETE_ACTIONS = {"terminate_instance", "delete_resource"}


def _permission_ok(action_type: str, can_write: bool, can_delete: bool) -> bool:
    if action_type in DELETE_ACTIONS and not can_delete:
        return False
    if action_type in WRITE_ACTIONS and not can_write:
        return False
    return True


# ── Cooldown check ─────────────────────────────────────────────────────────

async def _is_on_cooldown(db, rule_id: str, cooldown_minutes: int) -> bool:
    """Return True if this rule fired recently and is still cooling down."""
    cutoff = datetime.now(timezone.utc) - timedelta(minutes=cooldown_minutes)
    result = await db.execute(
        select(AgentActionLogORM)
        .where(
            AgentActionLogORM.rule_id == rule_id,
            AgentActionLogORM.fired_at >= cutoff,
            AgentActionLogORM.outcome != "skipped",
        )
        .order_by(AgentActionLogORM.fired_at.desc())
        .limit(1)
    )
    return result.scalar_one_or_none() is not None


# ── AI reasoning step ──────────────────────────────────────────────────────

async def _ai_choose_action(
    event_name: str,
    breach_description: str,
    rules: list[RuleORM],
    discovered_data: dict,
    runtime_commands: dict,
    target_os: str,
    model: str,
    api_key: str,
) -> tuple[RuleORM | None, str]:
    """
    Ask the AI which rule to fire and why.
    Returns (chosen_rule, reasoning_text).
    Falls back to first eligible rule if AI fails.
    """
    if not api_key or not rules:
        chosen = rules[0] if rules else None
        return chosen, "Auto-selected first eligible rule (no AI key configured)."

    rules_desc = "\n".join(
        f"  Rule {i+1}: name='{r.name}', action='{r.action_type}', "
        f"params={json.dumps(r.action_params)}, cooldown={r.cooldown_minutes}m"
        for i, r in enumerate(rules)
    )

    prompt = f"""You are an autonomous server monitoring agent. An event has breached its threshold.
Decide which rule to execute and explain why in one sentence.
Respond ONLY with valid JSON — no markdown, no fences.

EVENT: {event_name}
BREACH: {breach_description}
OS: {target_os}

AVAILABLE RULES:
{rules_desc}

CONTEXT:
- Service type: {discovered_data.get('service_type', 'unknown')}
- Check command: {runtime_commands.get('check_command', '')}
- Health notes: {discovered_data.get('health_check_notes', '')}

Return:
{{
  "chosen_rule_index": <1-based index of the rule to execute, or 0 if no rule is appropriate>,
  "reasoning": "<one sentence explaining why this rule was chosen>",
  "confidence": "<high|medium|low>"
}}"""

    try:
        from openai import AsyncOpenAI
        from core.preprocessing.ai_agent import OPENROUTER_BASE_URL

        client = AsyncOpenAI(
            api_key=api_key,
            base_url=OPENROUTER_BASE_URL,
            default_headers={
                "HTTP-Referer": "https://agentic-monitor.local",
                "X-Title": "AgentMonitor-Actor",
            },
        )
        resp = await client.chat.completions.create(
            model=model,
            messages=[{"role": "user", "content": prompt}],
            max_tokens=256,
            temperature=0.1,
        )
        raw = resp.choices[0].message.content.strip()

        # Parse JSON — strip fences defensively
        cleaned = re.sub(r"^```(?:json)?\s*", "", raw, flags=re.MULTILINE)
        cleaned = re.sub(r"\s*```\s*$", "", cleaned, flags=re.MULTILINE).strip()
        brace   = re.search(r"\{.*\}", cleaned, re.DOTALL)
        parsed  = json.loads(brace.group(0) if brace else cleaned)

        idx = int(parsed.get("chosen_rule_index", 1)) - 1
        reasoning = parsed.get("reasoning", "AI decision (no reasoning provided).")

        if 0 <= idx < len(rules):
            return rules[idx], reasoning
        return None, "AI chose not to fire any rule."

    except Exception as exc:
        log.warning("AI actor reasoning failed (%s) — using first rule", exc)
        return rules[0] if rules else None, f"AI unavailable ({exc}); auto-selected first rule."


# ── Command execution ──────────────────────────────────────────────────────

async def _execute_action(
    rule: RuleORM,
    runtime_commands: dict,
    permissions: AgentPermissionsORM | None,
    server_host: str,
    agent_logger: logging.Logger,
) -> tuple[str, str]:
    """
    Execute the rule's action. Returns (command_used, combined_output).

    All shell execution goes through executor.run_command() which routes to
    local subprocess (server_host == 0.0.0.0) or SSH transparently.

    Parameters
    ----------
    rule             The rule to execute.
    runtime_commands Preprocessing output — provides restart_command etc.
    permissions      Agent permissions row — used for OS type and key path.
    server_host      Where to run the command (0.0.0.0 = local, else SSH).
    agent_logger     Per-agent logger.
    """
    action_type    = rule.action_type
    action_params  = rule.action_params or {}
    target_os      = permissions.target_os      if permissions else "linux"
    can_write      = permissions.can_write       if permissions else False
    can_delete     = permissions.can_delete      if permissions else False
    credential_ref = permissions.credential_ref  if permissions else None

    # ── Permission gate ───────────────────────────────────────────────────────
    if not _permission_ok(action_type, can_write, can_delete):
        msg = f"Permission denied: '{action_type}' requires higher privileges"
        agent_logger.warning(msg)
        return "", msg

    # ── Non-shell actions (alerts, webhooks) — no command to run ─────────────
    if action_type in ("send_alert", "send_webhook"):
        url = action_params.get("webhook_url") or action_params.get("url", "")
        msg = action_params.get("message", f"AgentMonitor: rule '{rule.name}' fired")
        agent_logger.info("ALERT: %s  (webhook: %s)", msg, url or "not configured")
        # TODO: dispatch real HTTP POST in Phase 1 polish step
        return f"alert:{url}", f"Alert dispatched: {msg}"

    # ── Build the shell command ───────────────────────────────────────────────

    if action_type == "restart_service":
        # Priority: preprocessed command > rule params > OS default
        cmd = (
            runtime_commands.get("restart_command")
            or action_params.get("command")
            or _default_restart(action_params.get("service", "unknown"), target_os)
        )

    elif action_type == "run_script":
        script = action_params.get("script_path", "")
        args   = action_params.get("args", "")
        # Windows uses the script directly; unix wraps in bash
        cmd = (
            f"'{script}' {args}".strip()
            if target_os == "windows"
            else f"bash '{script}' {args}".strip()
        )

    elif action_type == "scale_up":
        group = action_params.get("target_group", "")
        inc   = action_params.get("increment", 1)
        # AWS ECS example — swap for GCP/Azure in the provider plugin phase
        cmd = (
            f"aws ecs update-service --cluster default --service '{group}' "
            f"--desired-count $(( $(aws ecs describe-services --cluster default "
            f"--services '{group}' --query 'services[0].desiredCount' "
            f"--output text) + {inc} ))"
        )

    else:
        return "", f"Unknown action type '{action_type}'"

    # ── Execute via executor (local or SSH) ───────────────────────────────────
    agent_logger.info(
        "Executing [%s] on %s: %s", action_type, server_host, cmd
    )
    rc, stdout, stderr = await run_command(
        command=cmd,
        server_host=server_host,
        credential_ref=credential_ref,
    )

    # Format output for the action log
    if stderr:
        combined = f"STDOUT:\n{stdout}\nSTDERR:\n{stderr}"
    else:
        combined = stdout

    agent_logger.info(
        "Command output (rc=%d): %s", rc, combined[:300]
    )
    return cmd, combined


def _default_restart(service: str, target_os: str) -> str:
    if target_os == "windows":
        return f'net stop "{service}" && net start "{service}"'
    if target_os == "macos":
        return f"brew services restart {service}"
    return f"systemctl restart {service}"


# ── Verify resolution ──────────────────────────────────────────────────────

async def _verify_resolved(
    event: EventORM,
    runtime_commands: dict,
    verify_after: int,
    server_host: str,
    credential_ref: str | None,
    agent_logger: logging.Logger,
) -> bool:
    """
    Wait verify_after seconds, then re-run the check_command on the same host
    to see whether the action actually fixed the problem.

    Returns True if the breach is gone, False if it persists.
    Skips verification and returns True if verify_after == 0.
    """
    if verify_after <= 0:
        return True   # caller didn't request verification

    agent_logger.info("Waiting %ds before verifying resolution…", verify_after)
    await asyncio.sleep(verify_after)

    # Re-use the poller's check_event so the logic is always consistent
    from core.monitor.poller import check_event
    result = await check_event(
        event=event,
        runtime_commands=runtime_commands,
        server_host=server_host,
        credential_ref=credential_ref,
        agent_logger=agent_logger,
    )
    resolved = not result.get("breached", True)
    agent_logger.info(
        "Verification: %s", "RESOLVED ✓" if resolved else "STILL BREACHED ✗"
    )
    return resolved


# ── Public entry point ─────────────────────────────────────────────────────

async def handle_breach(
    agent_id: str,
    event_id: str,
    breach_description: str,
) -> None:
    """
    Called by the scheduler when a poll tick finds a breached event.
    Runs the full agentic decision → execute → verify → log cycle.
    """
    async with AsyncSessionLocal() as db:

        # ── Load everything we need ─────────────────────────────────────────

        event_result = await db.execute(
            select(EventORM)
            .options(selectinload(EventORM.rules))
            .where(EventORM.id == event_id)
        )
        event = event_result.scalar_one_or_none()
        if not event:
            log.error("handle_breach: event %s not found", event_id)
            return

        agent = await db.get(AgentORM, agent_id)
        agent_logger = get_agent_logger(agent_id, agent.name if agent else "unknown")

        agent_logger.warning(
            "⚡ BREACH detected — event='%s' — %s", event.name, breach_description
        )

        # Load preprocessing data for runtime commands + discovered info
        prep_result = await db.execute(
            select(PreprocessingResultORM).where(
                PreprocessingResultORM.event_id == event_id,
                PreprocessingResultORM.status == "success",
            )
        )
        prep = prep_result.scalar_one_or_none()
        runtime_commands = prep.runtime_commands if prep else {}
        discovered_data  = prep.discovered_data  if prep else {}

        # Load permissions
        perms_result = await db.execute(
            select(AgentPermissionsORM).where(AgentPermissionsORM.agent_id == agent_id)
        )
        perms      = perms_result.scalar_one_or_none()
        target_os  = perms.target_os  if perms else "linux"
        can_write  = perms.can_write  if perms else False
        can_delete = perms.can_delete if perms else False

        # Filter to eligible rules (respect permissions)
        active_rules = [
            r for r in event.rules
            if r.status == "active"
            and _permission_ok(r.action_type, can_write, can_delete)
        ]

        if not active_rules:
            agent_logger.warning(
                "No eligible rules for event '%s' (check permissions or rule status)", event.name
            )
            return

        # ── AI decides which rule to fire ───────────────────────────────────

        api_key = os.environ.get("OPENROUTER_API_KEY")
        model   = os.environ.get("OPENROUTER_MODEL", "openrouter/owl-alpha")

        chosen_rule, reasoning = await _ai_choose_action(
            event_name=event.name,
            breach_description=breach_description,
            rules=active_rules,
            discovered_data=discovered_data,
            runtime_commands=runtime_commands,
            target_os=target_os,
            model=model,
            api_key=api_key,
        )

        agent_logger.info("AI reasoning: %s", reasoning)

        if not chosen_rule:
            agent_logger.info("AI chose not to fire any rule — no action taken")
            _write_log(db, agent_id, event_id, None, "skipped", reasoning, "", "", False, None)
            await db.commit()
            return

        # ── Cooldown check ──────────────────────────────────────────────────

        on_cooldown = await _is_on_cooldown(db, chosen_rule.id, chosen_rule.cooldown_minutes)
        if on_cooldown:
            msg = (f"Rule '{chosen_rule.name}' is on cooldown "
                   f"({chosen_rule.cooldown_minutes}m) — skipping")
            agent_logger.info(msg)
            _write_log(db, agent_id, event_id, chosen_rule.id, "cooldown", reasoning, "", "", False, None)
            await db.commit()
            return

        # ── Max triggers per hour check ─────────────────────────────────────

        one_hour_ago = datetime.now(timezone.utc) - timedelta(hours=1)
        count_result = await db.execute(
            select(AgentActionLogORM).where(
                AgentActionLogORM.rule_id == chosen_rule.id,
                AgentActionLogORM.fired_at >= one_hour_ago,
                AgentActionLogORM.outcome.in_(["success", "failed"]),
            )
        )
        fires_this_hour = len(count_result.scalars().all())
        if fires_this_hour >= chosen_rule.max_triggers_per_hour:
            msg = (f"Rule '{chosen_rule.name}' exceeded max triggers/hr "
                   f"({fires_this_hour}/{chosen_rule.max_triggers_per_hour}) — skipping")
            agent_logger.warning(msg)
            _write_log(db, agent_id, event_id, chosen_rule.id, "skipped", reasoning, "", "", False, msg)
            await db.commit()
            return

        # ── Execute the action ──────────────────────────────────────────────

        agent_logger.info(
            "Firing rule '%s' (action=%s) on host=%s",
            chosen_rule.name, chosen_rule.action_type, agent.server_host
        )

        cmd_used, cmd_output = await _execute_action(
            rule=chosen_rule,
            runtime_commands=runtime_commands,
            permissions=perms,
            server_host=agent.server_host,
            agent_logger=agent_logger,
        )

        # ── Verify resolution ───────────────────────────────────────────────
        # Re-run the check on the same host to see if the action fixed things

        resolved = await _verify_resolved(
            event=event,
            runtime_commands=runtime_commands,
            verify_after=chosen_rule.verify_after_seconds,
            server_host=agent.server_host,
            credential_ref=perms.credential_ref if perms else None,
            agent_logger=agent_logger,
        )

        outcome = "success" if resolved else "failed"
        agent_logger.info(
            "Rule '%s' outcome: %s | resolved: %s",
            chosen_rule.name, outcome, resolved
        )

        # ── Persist action log ──────────────────────────────────────────────

        _write_log(
            db, agent_id, event_id, chosen_rule.id,
            outcome, reasoning, cmd_used, cmd_output, resolved, None
        )
        await db.commit()


def _write_log(
    db, agent_id, event_id, rule_id, outcome,
    reasoning, action_taken, command_output, resolved, error_message
):
    """Insert an AgentActionLog row (not committed — caller does that)."""
    db.add(AgentActionLogORM(
        agent_id=agent_id,
        event_id=event_id,
        rule_id=rule_id or "none",
        outcome=outcome,
        ai_reasoning=reasoning,
        action_taken=action_taken,
        command_output=command_output[:2000] if command_output else None,
        resolved=resolved,
        error_message=error_message,
    ))
