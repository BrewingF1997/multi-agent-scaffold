# Multi-Agent Scaffold

A compact full-stack scaffold for deterministic multi-agent workflows. The bundled `test` preset runs two tasks:

1. Convert a user requirement into a short software design document.
2. Generate a MySQL schema from that completed design.

The workflow is a DAG, not an LLM-controlled sequence. A task runs only when every declared dependency is `completed`; failed upstream work marks downstream tasks as `blocked`.

## Architecture

```text
React UI
  -> POST /api/runs
  -> GET /api/runs/{id}/events (SSE)
FastAPI
  -> DagOrchestrator
  -> YAML preset
  -> Agent registry
  -> persisted run/events/artifacts
```

```text
software_designer -> sql_generator
       design.md       schema.sql
```

## Project layout

```text
backend/app/main.py              FastAPI endpoints and SSE
backend/app/orchestrator.py      DAG validation, layering, gating, execution
backend/app/models.py            Run/task/event contracts
backend/app/store.py             JSON/JSONL/artifact persistence
backend/app/agents/              Pluggable agent classes
backend/app/presets/test.yaml    Two-step workflow definition
frontend/src/App.tsx             Run creation and SSE reducer
frontend/src/components/         Agent status presentation
```

## Run locally

Backend:

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

Frontend, in another terminal:

```powershell
cd frontend
npm install
npm run dev
```

Open `http://127.0.0.1:5173`.

The default `LLM_MODE=mock` executes the whole workflow without credentials. To use an OpenAI-compatible provider, copy `backend/.env.example` to `backend/.env`, export the variables in your shell, and set:

```text
LLM_MODE=openai
OPENAI_API_KEY=...
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_MODEL=gpt-4.1-mini
```

The backend loads `backend/.env` automatically at process startup. Explicit process or deployment environment variables take precedence over values in the file.

## API contract

Create a run:

```http
POST /api/runs
Content-Type: application/json

{"prompt":"Build an issue tracker","preset":"test"}
```

Read state and stream events:

```text
GET /api/runs/{run_id}
GET /api/runs/{run_id}/events
GET /api/runs/{run_id}/artifacts/{filename}
```

Events include `run.created`, `run.started`, `layer.started`, `task.started`, `task.completed`, `task.failed`, `task.blocked`, and `run.completed`.

## Add an agent

1. Create a class under `backend/app/agents/` that extends `BaseAgent`.
2. Give it a stable `id` and implement `async run(context)`.
3. Register it in `build_agent_registry()`.
4. Reference that `agent_id` from a preset task.

Agents receive the original user prompt, named upstream outputs, and an artifact directory. They return an `AgentResult` with output text and an artifact filename.

## Add a workflow

Create another YAML file under `backend/app/presets/`:

```yaml
name: review
title: Review Workflow
tasks:
  - id: draft
    agent_id: writer
    depends_on: []
  - id: review
    agent_id: reviewer
    depends_on: [draft]
    input_from:
      draft_text: draft
```

The orchestrator validates unknown dependencies and cycles before creating a run. Tasks in the same topological layer execute concurrently with `asyncio.gather()`.

## Tests

```powershell
cd backend
python -m unittest discover -s tests -v
```

The tests cover the complete two-step workflow and upstream failure propagation.

## Agent builder

The `/agent` route is a dynamic catalog for built-in agents, YAML presets, user-published definitions, and local drafts. Select **新增智能体** to create either a declarative single agent or a version-pinned Team DAG. The workflow supports structured and YAML editing, server-side schema/security validation, draft test runs, explicit publication, immutable versions, disabling, and dependency-aware archival.

Published definitions are stored outside the source tree:

```text
backend/.data/definitions/
  drafts/{draft_id}/draft.json
  agents/{agent_id}/versions/{version}/
  teams/{team_id}/versions/{version}/
  index.json
  audit.jsonl
```

Model output is accepted only as strict JSON and validated before the server generates YAML, prompt, and optional output-schema files. The configurable runtime does not import generated modules, install packages, execute Shell commands, accept absolute artifact paths, or expand tool permissions. Every formal run records its fixed definition snapshot.

Builder APIs are rooted at `/api/agent-builder`; catalog and lifecycle APIs use `/api/agent-catalog` and `/api/agent-definitions`.

## Project workspace

The `/projects` route adds a persistent software project workspace on top of the original preset runner. SQLAlchemy persists projects, tasks, attachments, plans, immutable execution snapshots, runs, SSE events, and generated artifacts. MySQL is recommended for deployment; when no MySQL settings are present, local development uses `backend/.data/app.db` through SQLite. Existing JSON/JSONL project and run directories are imported automatically on the first database-backed startup. Configured source directories are never removed by normal project deletion.

The project workflow is:

```text
project configuration -> requirement text/attachments -> structured plan
  -> dependency-aware selection -> immutable dynamic DAG run -> SSE status/artifacts
```

Project APIs are rooted at `/api/projects`. Dynamic plans are validated against the registered agents, checked for missing dependencies and cycles, and constrained to the configured project root before they can be executed. Database passwords are accepted only as transient input and are represented in stored/public data by `credential_configured`.

MySQL configuration:

```text
DATABASE_URL=mysql+pymysql://root:password@127.0.0.1:3306/multi_agent_scaffold?charset=utf8mb4
```

Alternatively set `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`, and `MYSQL_DATABASE`. Tables are created on startup. If the database does not exist, the startup account must have permission to create it; an existing database only requires normal schema permissions.

When port `8000` is already occupied, the frontend proxy can target another backend port with either `VITE_API_TARGET` or a Vite mode named `backend-<port>`:

```powershell
npm run dev -- --mode backend-8010
```
