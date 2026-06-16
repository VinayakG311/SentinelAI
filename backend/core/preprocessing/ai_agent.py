"""
core/preprocessing/ai_agent.py
--------------------------------
Preprocessing AI agent powered by OpenRouter.

OpenRouter is an OpenAI-compatible API gateway that routes to many models,
including several that are completely free. We use the openai Python SDK
pointed at OpenRouter's base URL.

Environment variables:
  OPENROUTER_API_KEY   — required for AI enrichment
  OPENROUTER_MODEL     — optional; overrides the default model at runtime

Free models known to work well for structured JSON tasks:
  meta-llama/llama-3.1-8b-instruct:free
  mistralai/mistral-7b-instruct:free
  google/gemma-2-9b-it:free
  deepseek/deepseek-r1-distill-llama-70b:free
  microsoft/phi-3-mini-128k-instruct:free

The model is read from env at call time, so you can switch it by changing
OPENROUTER_MODEL without restarting the server.

If no API key is set, the agent falls back to deterministic rule-based
enrichment — the system works fully without any API key.
"""

import os
import re
import json
import logging
from dataclasses import dataclass, field
from typing import Any

log = logging.getLogger(__name__)

# ── OpenRouter config ──────────────────────────────────────────────────────

OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1"

# Default free model — good balance of quality and availability
DEFAULT_MODEL = "openrouter/owl-alpha"
OPENROUTER_API_KEY=os.environ.get("OPENROUTER_API_KEY")


def get_active_model() -> str:
    """Return the currently configured model (env override or default)."""
    return os.environ.get("OPENROUTER_MODEL", DEFAULT_MODEL).strip()


# ── Result dataclass ───────────────────────────────────────────────────────

@dataclass
class PreprocessingDiscovery:
    """Structured output from the AI preprocessing agent."""
    success: bool
    ai_model_used: str
    ai_raw_response: str

    discovered_data: dict[str, Any]  = field(default_factory=dict)
    runtime_commands: dict[str, Any] = field(default_factory=dict)
    summary: str                     = ""
    warnings: list[str]              = field(default_factory=list)
    error_message: str | None        = None


# ── Prompt builder ─────────────────────────────────────────────────────────

def _build_prompt(
    agent_name: str,
    server_host: str,
    server_type: str,
    target_os: str,
    event_name: str,
    category: str,
    target_metric: str,
    condition: str,
    threshold: str,
    base_commands: dict[str, Any],
    can_read: bool,
    can_write: bool,
    can_delete: bool,
) -> str:
    perms = [p for p, on in [("READ", can_read), ("WRITE", can_write), ("DELETE", can_delete)] if on]
    
    message = f"""You are a server monitoring expert. Analyse this monitoring event and enrich it.
Respond ONLY with a valid JSON object — no markdown, no code fences, no explanation.

AGENT: {agent_name} on {server_host} ({server_type}, {target_os})
PERMISSIONS: {', '.join(perms) if perms else 'NONE'}
EVENT: {event_name}
CATEGORY: {category}
TARGET: {target_metric}
CONDITION: {condition} {threshold}
BASE CHECK COMMAND: {base_commands.get('check_command', '')}

Return exactly this JSON shape:
{{
  "summary": "One sentence describing what this event watches and why it matters.",
  "discovered_data": {{
    "service_type": "What this service/resource is (e.g. Apache Kafka message broker)",
    "default_port": "Default port number or null",
    "typical_process_name": "Exact process name as it appears in ps/tasklist or null",
    "systemd_unit": "systemd unit name on Linux (e.g. kafka.service) or null",
    "windows_service_name": "Windows service name or null",
    "macos_launchd_label": "launchd label or null",
    "related_processes": ["list of related process names"],
    "config_file_paths": ["common config file locations"],
    "log_file_paths": ["common log file locations"],
    "health_check_notes": "How to properly verify this service is healthy"
  }},
  "refined_commands": {{
    "check_command": "Improved check command valid for {target_os}",
    "verify_command": "Improved verify command valid for {target_os}",
    "info_command": "Improved info command valid for {target_os}",
    "restart_command": "Best restart command for {target_os} or null if WRITE not permitted",
    "runtime_hint": "Human-readable description of the check"
  }},
  "warnings": ["Any warnings about permissions, OS compatibility, edge cases"],
  "permission_notes": "What is allowed/blocked given the permission set"
}}

Rules: all commands must be valid {target_os} shell. If WRITE is not in permissions, restart_command must be null."""
    print("message", message)
    return message
# ── Main AI call ───────────────────────────────────────────────────────────

async def run_ai_preprocessing(
    agent_name: str,
    server_host: str,
    server_type: str,
    target_os: str,
    event_name: str,
    category: str,
    target_metric: str,
    condition: str,
    threshold: str,
    base_commands: dict[str, Any],
    can_read: bool  = True,
    can_write: bool = False,
    can_delete: bool = False,
) -> PreprocessingDiscovery:
    """
    Main entry point. Calls OpenRouter with the active model.
    Falls back to rule-based enrichment if no API key is configured.
    """
    api_key = OPENROUTER_API_KEY
    model   = get_active_model()

    if not api_key:
        log.warning("OPENROUTER_API_KEY not set — using rule-based fallback")
        return _rule_based_fallback(
            event_name=event_name,
            category=category,
            target_metric=target_metric,
            target_os=target_os,
            base_commands=base_commands,
            can_write=can_write,
        )

    prompt = _build_prompt(
        agent_name=agent_name,
        server_host=server_host,
        server_type=server_type,
        target_os=target_os,
        event_name=event_name,
        category=category,
        target_metric=target_metric,
        condition=condition,
        threshold=threshold,
        base_commands=base_commands,
        can_read=can_read,
        can_write=can_write,
        can_delete=can_delete,
    )

    try:
        # Lazy import so the module loads even if openai isn't installed yet
        from openai import AsyncOpenAI

        client = AsyncOpenAI(
            api_key=api_key,
            base_url=OPENROUTER_BASE_URL,
            # OpenRouter asks for these headers to track usage in their dashboard
            default_headers={
                "HTTP-Referer": "https://agentic-monitor.local",
                "X-Title":      "AgentMonitor",
            },
        )

        response = await client.chat.completions.create(
            model=model,
            messages=[{"role": "user", "content": prompt}],
            max_tokens=1024,
            temperature=0.1,   # low temp = more deterministic JSON
        )

        raw_text = response.choices[0].message.content.strip()
        log.debug("OpenRouter raw response (%s): %s", model, raw_text[:300])

        # Strip any accidental markdown fences some models add
        cleaned = re.sub(r"^```(?:json)?\s*", "", raw_text, flags=re.MULTILINE)
        cleaned = re.sub(r"\s*```\s*$",       "", cleaned,  flags=re.MULTILINE).strip()

        # Some models wrap JSON in <response>…</response> tags
        tag_match = re.search(r"<response>(.*?)</response>", cleaned, re.DOTALL)
        if tag_match:
            cleaned = tag_match.group(1).strip()

        # Find the first complete {...} block if there's preamble text
        brace_match = re.search(r"\{.*\}", cleaned, re.DOTALL)
        if brace_match:
            cleaned = brace_match.group(0)

        parsed = json.loads(cleaned)

        # Merge AI-refined commands on top of base_commands (base is fallback)
        refined  = parsed.get("refined_commands", {})
        merged   = {**base_commands, **{k: v for k, v in refined.items() if v}}

        return PreprocessingDiscovery(
            success=True,
            ai_model_used=model,
            ai_raw_response=raw_text,
            discovered_data=parsed.get("discovered_data", {}),
            runtime_commands=merged,
            summary=parsed.get("summary", ""),
            warnings=parsed.get("warnings", []),
        )

    except json.JSONDecodeError as exc:
        log.warning("Model returned non-JSON — falling back. Error: %s", exc)
        # AI responded but didn't produce valid JSON — use base commands + note it
        return _rule_based_fallback(
            event_name=event_name,
            category=category,
            target_metric=target_metric,
            target_os=target_os,
            base_commands=base_commands,
            can_write=can_write,
            warning=f"AI model ({model}) returned non-JSON response; rule-based commands used.",
        )

    except Exception as exc:
        # Network error, rate limit, invalid key, etc.
        err_str = str(exc)
        log.error("OpenRouter call failed: %s", err_str)

        # Check for common error types and give a friendlier message
        if "401" in err_str or "authentication" in err_str.lower():
            friendly = "Invalid OPENROUTER_API_KEY — check your key at openrouter.ai/keys"
        elif "429" in err_str or "rate" in err_str.lower():
            friendly = f"Rate limited on model '{model}' — try a different free model via OPENROUTER_MODEL env var"
        elif "model" in err_str.lower() and "not found" in err_str.lower():
            friendly = f"Model '{model}' not found on OpenRouter — set OPENROUTER_MODEL to a valid free model"
        else:
            friendly = f"OpenRouter error: {err_str[:200]}"

        return PreprocessingDiscovery(
            success=False,
            ai_model_used=model,
            ai_raw_response=err_str,
            error_message=friendly,
        )


# ── Deterministic fallback ─────────────────────────────────────────────────

def _rule_based_fallback(
    event_name: str,
    category: str,
    target_metric: str,
    target_os: str,
    base_commands: dict[str, Any],
    can_write: bool = False,
    warning: str | None = None,
) -> PreprocessingDiscovery:
    """
    Used when no API key is set or when the AI returns bad JSON.
    Produces sensible defaults entirely from the event definition — no network calls.
    """
    warnings = []
    if warning:
        warnings.append(warning)

    # Build restart command per OS
    if can_write:
        if target_os == "windows":
            restart_cmd = f"net stop \"{target_metric}\" && net start \"{target_metric}\""
        elif target_os == "macos":
            restart_cmd = f"brew services restart {target_metric}"
        else:  # linux
            restart_cmd = f"systemctl restart {target_metric}"
    else:
        restart_cmd = None
        warnings.append("Agent has READ-only permission — restart_command is disabled.")

    # Systemd unit only makes sense on Linux process checks
    systemd_unit = (
        f"{target_metric}.service"
        if target_os == "linux" and category == "process_health"
        else None
    )

    discovered = {
        "service_type":         f"{category.replace('_', ' ').title()} monitor",
        "typical_process_name": target_metric if category == "process_health" else None,
        "systemd_unit":         systemd_unit,
        "health_check_notes":   base_commands.get("runtime_hint", ""),
    }

    runtime = {
        **base_commands,
        "restart_command": restart_cmd,
    }

    return PreprocessingDiscovery(
        success=True,
        ai_model_used="rule-based-fallback",
        ai_raw_response="",
        discovered_data=discovered,
        runtime_commands=runtime,
        summary=f"Monitoring {category.replace('_', ' ')} for '{target_metric}' on {target_os}.",
        warnings=warnings,
    )
