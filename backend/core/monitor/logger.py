"""
core/monitor/logger.py
-----------------------
Per-agent rotating log file setup.

Each agent gets its own log file at:
  logs/agent_<agent_id[:8]>_<safe_name>.log

Logs rotate at 5 MB, keeping 3 backups.
The same logger also streams to stdout so uvicorn captures it.

Usage:
  from core.monitor.logger import get_agent_logger
  log = get_agent_logger(agent_id, agent_name)
  log.info("something happened")
"""

import logging
import logging.handlers
import os
import re

# Where log files live — relative to where uvicorn is launched from
LOG_DIR = os.path.join(os.path.dirname(__file__), "..", "..", "logs")

# Already-created loggers — one per agent_id
_loggers: dict[str, logging.Logger] = {}


def _safe_name(name: str) -> str:
    """Strip characters that aren't safe in filenames."""
    return re.sub(r"[^a-zA-Z0-9_\-]", "_", name)[:32]


def get_agent_logger(agent_id: str, agent_name: str = "agent") -> logging.Logger:
    """
    Return (or create) a logger for a specific agent.
    Thread-safe — Python's logging module handles concurrent writes.
    """
    if agent_id in _loggers:
        return _loggers[agent_id]

    os.makedirs(LOG_DIR, exist_ok=True)

    log_name = f"agent.{agent_id[:8]}"
    logger   = logging.getLogger(log_name)
    logger.setLevel(logging.DEBUG)
    logger.propagate = False   # don't double-log to root

    # ── Rotating file handler ───────────────────────────────────────────────
    filename = os.path.join(
        LOG_DIR,
        f"agent_{agent_id[:8]}_{_safe_name(agent_name)}.log"
    )
    file_handler = logging.handlers.RotatingFileHandler(
        filename,
        maxBytes=5 * 1024 * 1024,   # 5 MB
        backupCount=3,
        encoding="utf-8",
    )
    file_handler.setLevel(logging.DEBUG)
    file_handler.setFormatter(_build_formatter(agent_name))

    # ── Console handler (captured by uvicorn) ───────────────────────────────
    console_handler = logging.StreamHandler()
    console_handler.setLevel(logging.INFO)
    console_handler.setFormatter(_build_formatter(agent_name, color=True))

    logger.addHandler(file_handler)
    logger.addHandler(console_handler)

    _loggers[agent_id] = logger
    return logger


def _build_formatter(agent_name: str, color: bool = False) -> logging.Formatter:
    """Build a log formatter that includes the agent name."""
    prefix = f"[{agent_name[:20]}]" if not color else f"\033[36m[{agent_name[:20]}]\033[0m"
    fmt = f"%(asctime)s {prefix} %(levelname)-8s %(message)s"
    return logging.Formatter(fmt, datefmt="%Y-%m-%d %H:%M:%S")


def get_log_file_path(agent_id: str, agent_name: str = "agent") -> str:
    """Return the path to an agent's log file (may not exist yet)."""
    os.makedirs(LOG_DIR, exist_ok=True)
    return os.path.join(
        LOG_DIR,
        f"agent_{agent_id[:8]}_{_safe_name(agent_name)}.log"
    )
