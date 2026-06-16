# AgentMonitor — Phase 1

A fullstack application to create, configure and manage agentic monitoring agents.
Each agent attaches to a server (AWS, GCP, Azure, or physical), watches for events,
and executes rules (actions) when those events fire.

---

## Stack

| Layer    | Tech                                        |
|----------|---------------------------------------------|
| Backend  | Python 3.12, FastAPI, SQLAlchemy 2 (async), SQLite |
| Frontend | React 18, Vite, React Router, Axios, Lucide |
| DB       | SQLite (file: `backend/agentic_monitor.db`) |

---

## Quick start

### 1 — Backend (Terminal 1)

```bash
cd backend
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

API is live at **http://localhost:8000**
Interactive docs at **http://localhost:8000/docs**

### 2 — Frontend (Terminal 2)

```bash
cd frontend
npm install
npm run dev
```

UI is live at **http://localhost:5173**

---

## Project structure

```
agentic-monitor/
├── backend/
│   ├── main.py                  # FastAPI app + lifespan (DB init)
│   ├── requirements.txt
│   ├── db/
│   │   └── database.py          # Async SQLite engine + session factory
│   ├── models/
│   │   ├── orm_models.py        # SQLAlchemy ORM: Agent, Event, Rule
│   │   └── schemas.py           # Pydantic v2 request/response schemas
│   ├── routes/
│   │   ├── agents.py            # CRUD for agents
│   │   └── events.py            # CRUD for events and rules
│   └── core/
│       └── agent_service.py     # Business logic (create, read, update)
│
└── frontend/
    └── src/
        ├── api/
        │   └── client.js        # All axios calls to the backend
        ├── hooks/
        │   └── useToast.jsx     # Toast notification context
        ├── components/
        │   ├── shared/          # Sidebar, StatusBadge, ConfirmDialog, Spinner
        │   ├── agents/
        │   │   ├── CreateAgentWizard.jsx  # 3-step creation modal
        │   │   └── AgentDetail.jsx        # Full agent view + inline event editor
        │   ├── events/
        │   │   └── EventForm.jsx          # Event trigger form
        │   └── rules/
        │       └── RuleForm.jsx           # Rule (action) form with dynamic params
        └── pages/
            ├── DashboardPage.jsx  # Overview stats
            └── AgentsPage.jsx     # Agent list + detail router
```

---

## Data model

```
Agent
  ├─ id, name, server_host, server_type (aws/gcp/azure/physical)
  ├─ server_label, poll_interval (seconds), status, connection_meta
  └─ events []
       ├─ id, name, category, target_metric
       ├─ condition, threshold, grace_period_seconds, status
       └─ rules []
            ├─ id, name, action_type, action_params (JSON)
            ├─ cooldown_minutes, max_triggers_per_hour
            └─ verify_after_seconds, status
```

---

## API reference

| Method | Endpoint                               | Description                  |
|--------|----------------------------------------|------------------------------|
| GET    | `/api/health`                          | Liveness check               |
| GET    | `/api/agents/`                         | List all agents (summary)    |
| POST   | `/api/agents/`                         | Create agent + events + rules|
| GET    | `/api/agents/{id}`                     | Get one agent (full detail)  |
| PATCH  | `/api/agents/{id}`                     | Update agent fields          |
| DELETE | `/api/agents/{id}`                     | Delete agent (cascade)       |
| GET    | `/api/agents/{id}/events`              | List events for an agent     |
| POST   | `/api/agents/{id}/events`              | Add event to agent           |
| DELETE | `/api/agents/{id}/events/{event_id}`   | Remove event                 |
| POST   | `/api/events/{event_id}/rules`         | Add rule to event            |
| DELETE | `/api/events/{event_id}/rules/{rule_id}` | Remove rule               |

---

## Supported event categories

| Category       | target_metric example | Conditions              |
|----------------|-----------------------|-------------------------|
| process_health | `kafka`               | not_running             |
| port           | `9092`                | not_running             |
| cpu            | `cpu_percent`         | gt, lt                  |
| memory         | `mem_percent`         | gt, lt                  |
| disk           | `/data`               | gt, lt                  |
| log_pattern    | `/var/log/app.log`    | pattern_match           |
| custom         | any                   | gt, lt, eq, not_running |

## Supported action types

| Action type     | Required params                         |
|-----------------|-----------------------------------------|
| restart_service | `service`, `command`                    |
| send_alert      | `channel`, `webhook_url`, `message`     |
| run_script      | `script_path`, `args`                   |
| scale_up        | `target_group`, `increment`             |
| send_webhook    | `url`, `method`, `payload`              |

---

## Upgrading to Postgres

Replace the `DATABASE_URL` in `backend/db/database.py`:

```python
# SQLite (default, dev)
DATABASE_URL = "sqlite+aiosqlite:///./agentic_monitor.db"

# Postgres (production)
DATABASE_URL = "postgresql+asyncpg://user:password@host/dbname"
```

Install `asyncpg` and remove `aiosqlite` from requirements.txt.
