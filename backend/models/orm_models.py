"""
models/orm_models.py
--------------------
SQLAlchemy ORM table definitions.

Schema overview:
  Agent  →  has many  →  Event  →  has many  →  Rule

Each table uses a text UUID primary key for portability.
JSON columns store flexible config without extra join tables.
"""

import uuid
from datetime import datetime, timezone

from sqlalchemy import String, Integer, Float, Text, DateTime, ForeignKey, JSON
from sqlalchemy.orm import Mapped, mapped_column, relationship

from db.database import Base


def _now() -> datetime:
    """Return current UTC time (timezone-aware)."""
    return datetime.now(timezone.utc)


def _uuid() -> str:
    """Return a fresh UUID4 string."""
    return str(uuid.uuid4())


# ---------------------------------------------------------------------------
# Agent
# ---------------------------------------------------------------------------

class AgentORM(Base):
    """
    Represents one monitoring agent.
    An agent is attached to a single server/target and owns multiple events.
    """
    __tablename__ = "agents"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=_uuid)
    name: Mapped[str] = mapped_column(String(120), nullable=False)

    # Target server details
    server_host: Mapped[str] = mapped_column(String(255), nullable=False)
    server_type: Mapped[str] = mapped_column(String(50), nullable=False)   # aws | gcp | azure | physical
    server_label: Mapped[str] = mapped_column(String(120), nullable=True)  # friendly display name

    # Polling config (seconds)
    poll_interval: Mapped[int] = mapped_column(Integer, default=30, nullable=False)

    # Status: active | paused | error
    status: Mapped[str] = mapped_column(String(30), default="active", nullable=False)

    # Optional: extra connection metadata (region, credentials key name, etc.)
    connection_meta: Mapped[dict] = mapped_column(JSON, default=dict)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)

    # Relationships — cascade delete so orphan events/rules are cleaned up
    events: Mapped[list["EventORM"]] = relationship(
        "EventORM", back_populates="agent", cascade="all, delete-orphan", lazy="selectin"
    )


# ---------------------------------------------------------------------------
# Event (trigger definition)
# ---------------------------------------------------------------------------

class EventORM(Base):
    """
    A monitored condition attached to an agent.
    Examples: "kafka process is not running", "CPU > 80% for 5 min".
    """
    __tablename__ = "events"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=_uuid)
    agent_id: Mapped[str] = mapped_column(String, ForeignKey("agents.id"), nullable=False)

    name: Mapped[str] = mapped_column(String(120), nullable=False)

    # Category: process_health | port | cpu | memory | disk | log_pattern | custom
    category: Mapped[str] = mapped_column(String(60), nullable=False)

    # The specific metric being watched (e.g. "kafka", "/dev/sda1")
    target_metric: Mapped[str] = mapped_column(String(255), nullable=False)

    # Condition operator: gt | lt | eq | not_running | pattern_match
    condition: Mapped[str] = mapped_column(String(60), nullable=False)

    # Threshold value — numeric or string depending on category
    threshold: Mapped[str] = mapped_column(String(120), nullable=False)

    # How long the condition must persist before firing (seconds)
    grace_period_seconds: Mapped[int] = mapped_column(Integer, default=30)

    # Status: active | paused
    status: Mapped[str] = mapped_column(String(30), default="active")

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)

    # Relationships
    agent: Mapped["AgentORM"] = relationship("AgentORM", back_populates="events")
    rules: Mapped[list["RuleORM"]] = relationship(
        "RuleORM", back_populates="event", cascade="all, delete-orphan", lazy="selectin"
    )


# ---------------------------------------------------------------------------
# Rule (action definition)
# ---------------------------------------------------------------------------

class RuleORM(Base):
    """
    An action to take when a specific event fires.
    Each rule belongs to one event.
    """
    __tablename__ = "rules"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=_uuid)
    event_id: Mapped[str] = mapped_column(String, ForeignKey("events.id"), nullable=False)

    name: Mapped[str] = mapped_column(String(120), nullable=False)

    # Action type: restart_service | send_alert | run_script | scale_up | send_webhook
    action_type: Mapped[str] = mapped_column(String(60), nullable=False)

    # Flexible JSON bag for action-specific params (command, url, channel, etc.)
    action_params: Mapped[dict] = mapped_column(JSON, default=dict)

    # Cooldown in minutes — prevent action storms
    cooldown_minutes: Mapped[int] = mapped_column(Integer, default=10)

    # Max times this rule can fire per hour
    max_triggers_per_hour: Mapped[int] = mapped_column(Integer, default=3)

    # Whether to verify success after acting and escalate on failure
    verify_after_seconds: Mapped[int] = mapped_column(Integer, default=0)

    # Status: active | paused
    status: Mapped[str] = mapped_column(String(30), default="active")

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)

    # Relationship
    event: Mapped["EventORM"] = relationship("EventORM", back_populates="rules")


# ---------------------------------------------------------------------------
# PreprocessingResult  (one per event — stores what the agent discovered)
# ---------------------------------------------------------------------------

class PreprocessingResultORM(Base):
    """
    Stores the result of the preprocessing agent run for a single event.

    Status lifecycle:
      pending  → agent hasn't run yet
      running  → agent is currently discovering
      success  → agent completed; data is in discovered_data
      error    → agent failed; error_message has the reason
    """
    __tablename__ = "preprocessing_results"

    id: Mapped[str]          = mapped_column(String, primary_key=True, default=_uuid)
    event_id: Mapped[str]    = mapped_column(String, ForeignKey("events.id"), nullable=False)
    agent_id: Mapped[str]    = mapped_column(String, ForeignKey("agents.id"), nullable=False)

    status: Mapped[str]      = mapped_column(String(30), default="pending")   # pending|running|success|error
    error_message: Mapped[str] = mapped_column(Text, nullable=True)

    # Raw JSON blob — everything the agent discovered about the event target
    discovered_data: Mapped[dict] = mapped_column(JSON, default=dict)

    # The exact commands / checks the agent will use at runtime (filled on success)
    runtime_commands: Mapped[dict] = mapped_column(JSON, default=dict)

    # AI model used and raw AI response (for debugging)
    ai_model_used: Mapped[str]     = mapped_column(String(120), nullable=True)
    ai_raw_response: Mapped[str]   = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime]   = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime]   = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)

    # Relationship
    event: Mapped["EventORM"] = relationship("EventORM", backref="preprocessing_results")


# ---------------------------------------------------------------------------
# AgentPermissions  (one per agent — read / write / delete flags)
# ---------------------------------------------------------------------------

class AgentPermissionsORM(Base):
    """
    Defines what actions an agent is allowed to take on its target.

    Checked by the actor before executing any rule action:
      can_read   — allowed to fetch metrics, run read-only commands
      can_write  — allowed to restart services, run scripts, scale
      can_delete — allowed to terminate instances, delete resources
    """
    __tablename__ = "agent_permissions"

    id: Mapped[str]          = mapped_column(String, primary_key=True, default=_uuid)
    agent_id: Mapped[str]    = mapped_column(String, ForeignKey("agents.id"), nullable=False, unique=True)

    can_read: Mapped[bool]   = mapped_column(default=True)
    can_write: Mapped[bool]  = mapped_column(default=False)
    can_delete: Mapped[bool] = mapped_column(default=False)

    # OS of the target — affects which commands the agent sends
    target_os: Mapped[str]   = mapped_column(String(30), default="linux")  # linux|macos|windows

    # Optional: SSH key name / credential reference (not the secret itself)
    credential_ref: Mapped[str] = mapped_column(String(255), nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)

    agent: Mapped["AgentORM"] = relationship("AgentORM", backref="permissions")


# ---------------------------------------------------------------------------
# MonitorRun  — one record per agent poll tick (lightweight heartbeat log)
# ---------------------------------------------------------------------------

class MonitorRunORM(Base):
    """
    Written on every poll tick.
    Keeps a rolling history of what the monitor checked and what it found.
    """
    __tablename__ = "monitor_runs"

    id: Mapped[str]       = mapped_column(String, primary_key=True, default=_uuid)
    agent_id: Mapped[str] = mapped_column(String, ForeignKey("agents.id"), nullable=False)

    # poll outcome: ok | alert | error
    status: Mapped[str]   = mapped_column(String(20), default="ok")

    # JSON map  event_id → {status, value, message}
    event_results: Mapped[dict] = mapped_column(JSON, default=dict)

    ran_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


# ---------------------------------------------------------------------------
# AgentActionLog  — one record per rule execution
# ---------------------------------------------------------------------------

class AgentActionLogORM(Base):
    """
    Written every time the agentic actor fires a rule action.
    Includes the AI reasoning trace and the outcome.
    """
    __tablename__ = "agent_action_logs"

    id: Mapped[str]        = mapped_column(String, primary_key=True, default=_uuid)
    agent_id: Mapped[str]  = mapped_column(String, ForeignKey("agents.id"), nullable=False)
    event_id: Mapped[str]  = mapped_column(String, ForeignKey("events.id"), nullable=False)
    rule_id: Mapped[str]   = mapped_column(String, ForeignKey("rules.id"),  nullable=False)

    # outcome: success | failed | skipped | cooldown
    outcome: Mapped[str]   = mapped_column(String(30), default="success")

    # What the AI decided to do and why
    ai_reasoning: Mapped[str]  = mapped_column(Text, nullable=True)
    action_taken: Mapped[str]  = mapped_column(String(255), nullable=True)

    # Stdout / stderr from the executed command
    command_output: Mapped[str] = mapped_column(Text, nullable=True)

    # Was the issue resolved after the action?
    resolved: Mapped[bool]     = mapped_column(default=False)
    error_message: Mapped[str] = mapped_column(Text, nullable=True)

    fired_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
