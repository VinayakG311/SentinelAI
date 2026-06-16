"""
models/schemas.py
-----------------
Pydantic v2 schemas used for request validation and response serialization.
Separated from ORM models to keep the API contract decoupled from DB internals.
"""

from __future__ import annotations
from datetime import datetime
from typing import Any
from pydantic import BaseModel, Field, ConfigDict


# ---------------------------------------------------------------------------
# Rule schemas
# ---------------------------------------------------------------------------

class RuleCreate(BaseModel):
    """Payload to create a new rule on an existing event."""
    name: str = Field(..., min_length=1, max_length=120)
    action_type: str = Field(..., description="restart_service | send_alert | run_script | scale_up | send_webhook")
    action_params: dict[str, Any] = Field(default_factory=dict)
    cooldown_minutes: int = Field(default=10, ge=0)
    max_triggers_per_hour: int = Field(default=3, ge=1)
    verify_after_seconds: int = Field(default=0, ge=0)
    status: str = Field(default="active")


class RuleRead(RuleCreate):
    """Rule as returned from the API — includes DB-generated fields."""
    model_config = ConfigDict(from_attributes=True)
    id: str
    event_id: str
    created_at: datetime


# ---------------------------------------------------------------------------
# Event schemas
# ---------------------------------------------------------------------------

class EventCreate(BaseModel):
    """Payload to create a new event on an existing agent."""
    name: str = Field(..., min_length=1, max_length=120)
    category: str = Field(..., description="process_health | port | cpu | memory | disk | log_pattern | custom")
    target_metric: str = Field(..., description="What to watch (process name, mount point, port number…)")
    condition: str = Field(..., description="gt | lt | eq | not_running | pattern_match")
    threshold: str = Field(..., description="Numeric value or string pattern")
    grace_period_seconds: int = Field(default=30, ge=0)
    status: str = Field(default="active")
    rules: list[RuleCreate] = Field(default_factory=list)


class EventRead(BaseModel):
    """Event as returned from the API."""
    model_config = ConfigDict(from_attributes=True)
    id: str
    agent_id: str
    name: str
    category: str
    target_metric: str
    condition: str
    threshold: str
    grace_period_seconds: int
    status: str
    created_at: datetime
    rules: list[RuleRead] = []


# ---------------------------------------------------------------------------
# Agent schemas
# ---------------------------------------------------------------------------

class AgentCreate(BaseModel):
    """
    Payload to create a new agent.
    Events and rules can be embedded or added later via their own endpoints.
    """
    name: str = Field(..., min_length=1, max_length=120)
    server_host: str = Field(..., description="IP, hostname, or cloud resource ID")
    server_type: str = Field(..., description="aws | gcp | azure | physical")
    server_label: str = Field(default="", description="Human-friendly name for the server")
    poll_interval: int = Field(default=30, ge=5, description="Polling interval in seconds")
    status: str = Field(default="active")
    connection_meta: dict[str, Any] = Field(default_factory=dict)
    events: list[EventCreate] = Field(default_factory=list)


class AgentRead(BaseModel):
    """Agent as returned from the API — includes nested events and rules."""
    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str
    server_host: str
    server_type: str
    server_label: str
    poll_interval: int
    status: str
    connection_meta: dict[str, Any]
    created_at: datetime
    updated_at: datetime
    events: list[EventRead] = []


class AgentSummary(BaseModel):
    """Lightweight agent representation for list views."""
    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str
    server_host: str
    server_type: str
    server_label: str
    poll_interval: int
    status: str
    created_at: datetime
    event_count: int = 0
    rule_count: int = 0


# ---------------------------------------------------------------------------
# Agent Permissions schemas
# ---------------------------------------------------------------------------

class AgentPermissionsCreate(BaseModel):
    can_read: bool   = True
    can_write: bool  = False
    can_delete: bool = False
    target_os: str   = Field(default="linux", description="linux | macos | windows")
    credential_ref: str | None = None


class AgentPermissionsRead(AgentPermissionsCreate):
    model_config = ConfigDict(from_attributes=True)
    id: str
    agent_id: str
    created_at: datetime
    updated_at: datetime


# ---------------------------------------------------------------------------
# Preprocessing schemas
# ---------------------------------------------------------------------------

class PreprocessingResultRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    event_id: str
    agent_id: str
    status: str                      # pending | running | success | error
    error_message: str | None
    discovered_data: dict[str, Any]
    runtime_commands: dict[str, Any]
    ai_model_used: str | None
    created_at: datetime
    updated_at: datetime


class PreprocessingTriggerRequest(BaseModel):
    """Payload to manually trigger preprocessing for one or all events."""
    event_ids: list[str] | None = Field(
        default=None,
        description="Specific event IDs to preprocess. None = all events on this agent."
    )


# ---------------------------------------------------------------------------
# Updated AgentCreate / AgentRead to include permissions
# ---------------------------------------------------------------------------

class AgentCreateV2(AgentCreate):
    """Extended create payload that includes permissions."""
    permissions: AgentPermissionsCreate = Field(
        default_factory=AgentPermissionsCreate
    )


class AgentReadV2(AgentRead):
    """Extended read that includes permissions and preprocessing results."""
    model_config = ConfigDict(from_attributes=True)
    permissions: AgentPermissionsRead | None = None
    preprocessing_results: list[PreprocessingResultRead] = []


# ---------------------------------------------------------------------------
# Monitor control
# ---------------------------------------------------------------------------

class MonitorControlRequest(BaseModel):
    action: str = Field(..., description="start | stop | restart")


class MonitorStatusResponse(BaseModel):
    agent_id: str
    running: bool
    poll_interval: int
    last_run_at: datetime | None = None
    next_run_in_seconds: float | None = None


# ---------------------------------------------------------------------------
# Monitor run log
# ---------------------------------------------------------------------------

class MonitorRunRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    agent_id: str
    status: str
    event_results: dict[str, Any]
    ran_at: datetime


# ---------------------------------------------------------------------------
# Action log
# ---------------------------------------------------------------------------

class AgentActionLogRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    agent_id: str
    event_id: str
    rule_id: str
    outcome: str
    ai_reasoning: str | None
    action_taken: str | None
    command_output: str | None
    resolved: bool
    error_message: str | None
    fired_at: datetime
