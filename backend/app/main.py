from __future__ import annotations

import asyncio
import json

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse

from app.agents import build_agent_registry
from app.config import get_settings
from app.database import Database
from app.llm import LLMClient
from app.models import CreateRunRequest, CreateRunResponse, RunStatus
from app.orchestrator import DagOrchestrator
from app.presets import PresetLoader
from app.project_routes import build_project_router
from app.project_service import ProjectService
from app.project_store import ProjectStore
from app.store import RunStore
from app.agent_builder_routes import build_agent_builder_router
from app.agent_builder_service import AgentBuilderService
from app.agent_builder_store import DefinitionStore


settings = get_settings()
database = Database(settings.database_url)
store = RunStore(database, settings.data_dir / "runs")
presets = PresetLoader(settings.preset_dir)
llm = LLMClient(settings)
agents = build_agent_registry(llm)
orchestrator = DagOrchestrator(store, presets, agents)
project_store = ProjectStore(database, settings.data_dir / "projects")
project_service = ProjectService(project_store, orchestrator, llm, set(agents))
definition_store = DefinitionStore(settings.data_dir / "definitions")
agent_builder_service = AgentBuilderService(definition_store, llm, agents, presets, orchestrator)

app = FastAPI(title="Multi-Agent Scaffold API", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(build_project_router(project_service))
app.include_router(build_agent_builder_router(agent_builder_service))


@app.get("/api/health")
async def health() -> dict[str, str | bool]:
    return {
        "status": "ok",
        "llm_mode": settings.llm_mode,
        "model": settings.openai_model,
        "base_url": settings.openai_base_url,
        "key_configured": bool(settings.openai_api_key),
        "database": database.engine.dialect.name,
    }


@app.get("/api/presets")
async def list_presets() -> list[dict]:
    return [preset.model_dump() for preset in presets.list()]


@app.get("/api/agents")
async def list_agents() -> list[dict]:
    return [item.model_dump(mode="json") for item in agent_builder_service.catalog() if item.kind == "agent" and item.source != "draft"]


@app.post("/api/runs", response_model=CreateRunResponse, status_code=202)
async def create_run(payload: CreateRunRequest) -> CreateRunResponse:
    try:
        run = orchestrator.create_run(payload.prompt, payload.preset)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    asyncio.create_task(orchestrator.execute(run.id))
    return CreateRunResponse(id=run.id, preset=run.preset, status=run.status)


@app.get("/api/runs")
async def list_runs(limit: int = 50) -> list[dict]:
    bounded_limit = min(max(limit, 1), 200)
    return [run.model_dump() for run in store.list(bounded_limit)]


@app.get("/api/runs/{run_id}")
async def get_run(run_id: str) -> dict:
    try:
        run = store.load(run_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if run is None:
        raise HTTPException(status_code=404, detail="Run not found")
    return run.model_dump()


@app.delete("/api/runs/{run_id}", status_code=204)
async def delete_run(run_id: str) -> None:
    try:
        run = store.load(run_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if run is None:
        raise HTTPException(status_code=404, detail="Run not found")
    if run.status in {RunStatus.pending, RunStatus.queued, RunStatus.running}:
        raise HTTPException(status_code=409, detail="A running session cannot be deleted")
    store.delete(run_id)


@app.get("/api/runs/{run_id}/events")
async def run_events(run_id: str, request: Request) -> StreamingResponse:
    if store.load(run_id) is None:
        raise HTTPException(status_code=404, detail="Run not found")
    header_index = request.headers.get("Last-Event-ID", "0")
    try:
        start_index = max(0, int(header_index))
    except ValueError:
        start_index = 0

    async def stream():
        index = start_index
        while True:
            if await request.is_disconnected():
                break
            events = store.read_events(run_id, after_index=index)
            for event in events:
                index += 1
                payload = json.dumps(event.model_dump(), ensure_ascii=False)
                yield f"id: {index}\nevent: {event.type}\ndata: {payload}\n\n"
            run = store.load(run_id)
            if run and run.status in {RunStatus.completed, RunStatus.failed, RunStatus.cancelled} and not events:
                yield f"event: done\ndata: {json.dumps({'status': run.status.value})}\n\n"
                break
            await asyncio.sleep(0.25)

    return StreamingResponse(stream(), media_type="text/event-stream")


@app.get("/api/runs/{run_id}/artifacts/{name}")
async def get_artifact(run_id: str, name: str) -> FileResponse:
    try:
        path = store.artifact_path(run_id, name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not path.exists():
        raise HTTPException(status_code=404, detail="Artifact not found")
    return FileResponse(path, filename=name)
