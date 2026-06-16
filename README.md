# SentinelAI

> Agentic infrastructure monitoring — watches your servers, reasons about failures, and acts on your rulebook automatically.

SentinelAI is a fullstack monitoring system that combines a lightweight always-on poller with an AI-powered actor. The poller wakes every few seconds to check your servers; the actor only wakes when something is wrong, reasons over your rulebook using a free LLM, and executes the right fix — then verifies it worked.

**No cloud lock-in. No per-seat pricing. Runs anywhere.**

---

## How it works

```
┌─────────────────────────────────────────────────────────────────────┐
│  User configures agents, events, rules, and permissions via the UI  │
└───────────────────────────────┬─────────────────────────────────────┘
                                │
                    ┌───────────▼───────────┐
                    │  Preprocessing agent  │  runs once per event
                    │  (OpenRouter free AI) │  discovers service metadata,
                    │                       │  generates OS-aware commands
                    └───────────┬───────────┘
                                │
              ┌─────────────────▼──────────────────┐
              │         Monitor poller              │  always-on, zero AI cost
              │  sleep(poll_interval) → run cmd     │  local or SSH
              │  evaluate condition → ok / breach   │
              └──────────────┬──┬───────────────────┘
                     ok      │  │ breach
              (loop back) ◄──┘  │
                                │
                    ┌───────────▼───────────┐
                    │    Agentic actor      │  wakes only on breach
                    │  AI picks which rule  │  cooldown + permission gates
                    │  executes the action  │  then verifies resolution
                    └───────────┬───────────┘
                                │
                    ┌───────────▼───────────┐
                    │  Logs to DB + file    │  AI reasoning, command,
                    │  UI reflects result   │  output, resolved: true/false
                    └───────────────────────┘
```

---

## Full workflow

```
User opens dashboard
        │
        ▼
Create agent ──── name · server host · type · poll interval
        │
        ▼
Set permissions + OS ──── read / write / delete · Linux · macOS · Windows
        │
        ▼
Add events + rules ──── process · port · CPU · disk · memory · log pattern
        │
        ▼
Run preprocessing agent ──── streams live progress via SSE
        │
        ├── AI enrichment via OpenRouter (Llama · Mistral · Gemma · DeepSeek — free)
        │
        ├── Generate OS-aware commands ──── check · verify · restart · info
        │
        └── Save results to DB
                │
                ▼
        Start monitor ──── spawns asyncio task per agent
                │
                ▼
        sleep(poll_interval)
                │
                ▼
        executor.run_command()
                │
                ├── host = 0.0.0.0 ──── local subprocess
                │
                └── any IP ─────────── SSH via asyncssh
                │
                ▼
        Evaluate condition ──── exit code · parse number · count pattern
                │
                ├── No breach → write MonitorRun → loop back to sleep
                │
                └── Breach detected
                        │
                        ▼
                Actor wakes ──── load event · rules · preprocessing data
                        │
                        ▼
                AI reasoning ──── which rule to fire and why?
                        │
                        ▼
                Cooldown? Perms? Max/hr? ──── Blocked → log skipped
                        │ Clear
                        ▼
                Execute action ──── restart · alert · script · scale · webhook
                        │
                        ▼
                Verify resolution ──── re-run check after verify_after seconds
                        │
                        ├── Resolved → outcome=success
                        │
                        └── Still breached → outcome=failed
                        │
                        ▼
                Write AgentActionLog ──── AI reasoning · command · output · resolved
                        │
                        ▼
                Append to rotating log file
                        │
                        ▼
                UI reflects result
```

---

## Features

### Agent configuration
- **Multi-target support** — AWS EC2, GCP VMs, Azure VMs, physical servers, or localhost
- **3-step wizard** — guided setup: server details → events & rules → review & deploy
- **Permission system** — granular read / write / delete gates per agent; prevents runaway actions
- **OS selector** — Linux, macOS, or Windows; commands are generated to match

### Preprocessing AI agent
- **Auto-discovery** — given a service name like `kafka`, the AI finds the process name, systemd unit, default port, config paths, log paths, restart command, and health check notes
- **Free models via OpenRouter** — Llama 3.1 8B, Mistral 7B, Gemma 2 9B, DeepSeek R1 70B, and more; switchable at runtime without a restart
- **OS-aware command generation** — produces the right `pgrep` / `lsof` / `tasklist` / `ss` / `wmic` variant for the target OS
- **Rule-based fallback** — works fully without an API key; falls back to deterministic command templates
- **Live progress stream** — SSE stream shows every discovery step in real time in the UI

### Monitor poller
- **Zero-cost idle** — the poller is a thin asyncio loop; no AI calls, no heavy compute when everything is healthy
- **Remote execution** — `host = 0.0.0.0` runs locally; any other IP SSHes via `asyncssh`
- **Condition types** — `not_running` (exit code), `gt / lt / eq` (numeric parse), `pattern_match` (log line count)
- **Per-agent tasks** — each agent runs in its own isolated asyncio task; one crash doesn't affect others
- **Dynamic interval** — picks up `poll_interval` changes from DB without a restart

### Agentic actor
- **AI rule selection** — given the breach description, available rules, and preprocessing context, the AI picks which rule to fire and explains why in one sentence
- **Safety gates** — cooldown minutes, max triggers per hour, and permission checks all run before any action
- **Action types** — `restart_service`, `send_alert`, `run_script`, `scale_up`, `send_webhook`
- **Verification** — re-runs the check command after `verify_after_seconds` to confirm resolution; logs `resolved: true/false`
- **Full audit trail** — every actor decision is stored: AI reasoning, command run, stdout/stderr, outcome

### Observability
- **Per-agent rotating log files** — `logs/agent_<id>_<name>.log`, 5 MB × 3 backups
- **Poll run history** — every tick stored in DB; expandable in the UI with per-event results
- **Action log** — browsable list of every rule fired with collapsible AI reasoning and command output
- **Live log viewer** — tail the last N lines of the log file from the Monitor tab

---

## Tech stack

| Layer | Technology |
|---|---|
| Backend | Python 3.12, FastAPI, SQLAlchemy 2 (async), SQLite |
| Frontend | React 18, Vite, React Router, Axios, Lucide |
| AI | OpenRouter (free tier) — openai SDK, model switchable via env |
| Remote exec | asyncssh |
| Scheduling | asyncio tasks (one per agent) |
| Streaming | Server-Sent Events (SSE) for preprocessing progress |
| Database | SQLite (swap URL for Postgres in one line) |

---

## Quick start

### Prerequisites
- Python 3.11+
- Node.js 18+
- (Optional) An OpenRouter API key — free at [openrouter.ai/keys](https://openrouter.ai/keys)

### 1 — Clone

```bash
git clone https://github.com/your-username/sentinel-ai.git
cd sentinel-ai
```

### 2 — Backend

```bash
cd backend
pip install -r requirements.txt

# Optional: enable AI enrichment
export OPENROUTER_API_KEY=sk-or-v1-...

# Optional: switch the default free model
export OPENROUTER_MODEL=deepseek/deepseek-r1-distill-llama-70b:free

uvicorn main:app --reload --port 8000
```

API is live at `http://localhost:8000`  
Interactive docs at `http://localhost:8000/docs`

### 3 — Frontend

```bash
cd frontend
npm install
npm run dev
```

UI is live at `http://localhost:5173`

---

## Usage

### Monitoring localhost (no SSH key needed)

1. Create an agent with **server host = `0.0.0.0`**
2. Set OS to **Linux / macOS / Windows** to match your machine
3. Add an event — e.g. category `process_health`, target `nginx`, condition `not_running`
4. Attach a rule — e.g. action `restart_service`, service `nginx`
5. Go to **Preprocessing** tab → Run preprocessing (AI discovers the restart command)
6. Go to **Monitor** tab → Start monitor
7. Watch poll runs and action log update live

### Monitoring a remote server

1. Create an agent with the server's **IP or hostname**
2. On the **Permissions** tab, set `credential_ref` to your SSH key path, e.g. `~/.ssh/prod-key`
3. Set the correct OS
4. Add events, run preprocessing, start monitor — everything else is identical

---

## Project structure

```
sentinel-ai/
├── backend/
│   ├── main.py                          # FastAPI app + lifespan (DB init + scheduler)
│   ├── requirements.txt
│   ├── logs/                            # Per-agent rotating log files (auto-created)
│   ├── db/
│   │   └── database.py                  # Async SQLite engine + session factory
│   ├── models/
│   │   ├── orm_models.py                # Agent, Event, Rule, PreprocessingResult,
│   │   │                                #   AgentPermissions, MonitorRun, AgentActionLog
│   │   └── schemas.py                   # Pydantic v2 request / response schemas
│   ├── routes/
│   │   ├── agents.py                    # CRUD for agents
│   │   ├── events.py                    # CRUD for events and rules
│   │   ├── preprocessing.py             # Permissions + preprocessing trigger + results
│   │   └── monitor.py                   # Start/stop/status/runs/actions/logs
│   └── core/
│       ├── agent_service.py             # Agent creation business logic
│       ├── preprocessing/
│       │   ├── ai_agent.py              # OpenRouter AI enrichment + rule-based fallback
│       │   ├── commands.py              # OS-aware command builder (18 variants)
│       │   └── orchestrator.py          # SSE pipeline coordinator
│       └── monitor/
│           ├── executor.py              # Local subprocess or SSH — single entry point
│           ├── poller.py                # Poll tick: run checks, evaluate conditions
│           ├── actor.py                 # Breach handler: AI reasoning + action execution
│           ├── scheduler.py             # Per-agent asyncio task manager
│           └── logger.py               # Rotating file logger per agent
│
└── frontend/
    └── src/
        ├── api/
        │   ├── client.js                # Agent / event / rule HTTP calls
        │   ├── preprocessing.js         # Permissions + preprocessing + model calls
        │   └── monitor.js               # Monitor control + runs + actions + logs
        ├── hooks/
        │   ├── useToast.jsx             # Global toast notifications
        │   ├── usePreprocessing.js      # SSE stream manager
        │   └── useMonitor.js            # Status polling + control actions
        ├── components/
        │   ├── agents/
        │   │   ├── CreateAgentWizard.jsx  # 3-step creation modal
        │   │   └── AgentDetail.jsx        # Tabbed detail: events · permissions · preprocess · monitor
        │   ├── events/EventForm.jsx        # Smart event form (conditions adapt to category)
        │   ├── rules/RuleForm.jsx          # Dynamic rule params per action type
        │   ├── preprocessing/
        │   │   ├── PermissionsPanel.jsx    # OS picker + permission toggles
        │   │   ├── PreprocessingPanel.jsx  # Live log + per-event discovery cards
        │   │   └── ModelPicker.jsx         # Free model selector with API key status
        │   ├── monitor/
        │   │   └── MonitorPanel.jsx        # Start/stop + poll runs + action log + log viewer
        │   └── shared/                     # Sidebar, StatusBadge, ConfirmDialog, Spinner
        └── pages/
            ├── DashboardPage.jsx           # Overview stats
            └── AgentsPage.jsx              # List + detail state machine
```

---

## API reference

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/health` | Liveness check |
| GET | `/api/agents/` | List all agents (summary) |
| POST | `/api/agents/` | Create agent + events + rules |
| GET | `/api/agents/{id}` | Get one agent (full detail) |
| PATCH | `/api/agents/{id}` | Update agent fields |
| DELETE | `/api/agents/{id}` | Delete agent (cascade) |
| GET | `/api/agents/{id}/events` | List events |
| POST | `/api/agents/{id}/events` | Add event |
| DELETE | `/api/agents/{id}/events/{eid}` | Remove event |
| POST | `/api/events/{id}/rules` | Add rule |
| DELETE | `/api/events/{id}/rules/{rid}` | Remove rule |
| GET | `/api/agents/{id}/permissions` | Get permissions |
| PUT | `/api/agents/{id}/permissions` | Save permissions |
| POST | `/api/agents/{id}/preprocess` | Run preprocessing (SSE stream) |
| GET | `/api/agents/{id}/preprocessing-results` | All preprocessing results |
| GET | `/api/events/{id}/preprocessing-result` | One event's result |
| GET | `/api/models/free` | List free AI models + active model |
| POST | `/api/models/select` | Switch active model at runtime |
| POST | `/api/agents/{id}/monitor/start` | Start polling loop |
| POST | `/api/agents/{id}/monitor/stop` | Stop polling loop |
| POST | `/api/agents/{id}/monitor/restart` | Restart (picks up changes) |
| GET | `/api/agents/{id}/monitor/status` | Running state + next tick |
| GET | `/api/monitors` | All monitor statuses |
| GET | `/api/agents/{id}/monitor/runs` | Poll run history |
| GET | `/api/agents/{id}/monitor/actions` | Action log |
| GET | `/api/agents/{id}/monitor/logs` | Tail log file |

---

## Supported event categories

| Category | Target example | Condition |
|---|---|---|
| `process_health` | `kafka` | `not_running` |
| `port` | `9092` | `not_running` |
| `cpu` | `cpu_percent` | `gt`, `lt` |
| `memory` | `mem_percent` | `gt`, `lt` |
| `disk` | `/var/data` | `gt`, `lt` |
| `log_pattern` | `/var/log/app.log` | `pattern_match` |
| `custom` | any | `gt`, `lt`, `eq`, `not_running` |

## Supported action types

| Action | Required params |
|---|---|
| `restart_service` | `service`, `command` |
| `send_alert` | `channel`, `webhook_url`, `message` |
| `run_script` | `script_path`, `args` |
| `scale_up` | `target_group`, `increment` |
| `send_webhook` | `url`, `method`, `payload` |

## Free AI models (OpenRouter)

| Model | Best for |
|---|---|
| `meta-llama/llama-3.1-8b-instruct:free` | Default — fast, reliable JSON |
| `deepseek/deepseek-r1-distill-llama-70b:free` | Best reasoning quality |
| `mistralai/mistral-7b-instruct:free` | Lightweight alternative |
| `google/gemma-2-9b-it:free` | Good instruction following |
| `microsoft/phi-3-mini-128k-instruct:free` | Smallest, fastest |
| `qwen/qwen-2-7b-instruct:free` | Good multilingual support |

Switch model at runtime — no restart needed:
```bash
export OPENROUTER_MODEL=deepseek/deepseek-r1-distill-llama-70b:free
# or via the UI: Agent → Preprocessing tab → model picker
```

---

## Upgrading to Postgres

Replace one line in `backend/db/database.py`:

```python
# SQLite (default)
DATABASE_URL = "sqlite+aiosqlite:///./agentic_monitor.db"

# Postgres
DATABASE_URL = "postgresql+asyncpg://user:password@host:5432/sentinelai"
```

Then swap `aiosqlite` for `asyncpg` in `requirements.txt`. No other changes needed — the ORM layer is database-agnostic.

---

## Roadmap

- [ ] Grace period enforcement (condition must hold N seconds before firing)
- [ ] Real webhook / Slack / PagerDuty dispatch in the actor
- [ ] Edit-in-place for agents, events, and rules
- [ ] Agent pause / resume toggle
- [ ] SSH via cloud-native APIs (AWS SSM, GCP Run Command, Azure Run Command)
- [ ] Multi-cloud metric sources (CloudWatch, GCP Monitoring, Azure Monitor)
- [ ] Postgres + Redis for production scale
- [ ] Multi-account support + team RBAC
- [ ] Cross-event incident correlation
- [ ] Predictive alerting (trend detection before threshold breach)
- [ ] Natural language rule authoring
- [ ] Self-healing playbooks (escalating action chains)

---

## License

MIT
