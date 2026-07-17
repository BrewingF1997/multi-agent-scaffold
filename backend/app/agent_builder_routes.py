from __future__ import annotations

import asyncio
import json

from fastapi import APIRouter, HTTPException, Request, status
from fastapi.responses import StreamingResponse

from app.agent_builder_models import (
    DefinitionStatus,
    DraftCreate,
    DraftPatch,
    PublishRequest,
    TestRunRequest,
)
from app.agent_builder_service import AgentBuilderService
from app.agent_builder_store import DefinitionConflictError


def build_agent_builder_router(service: AgentBuilderService) -> APIRouter:
    router = APIRouter(prefix="/api")

    def call(action):
        try:
            return action()
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except DefinitionConflictError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @router.get("/agent-catalog")
    async def catalog() -> list[dict]:
        return [item.model_dump(mode="json") for item in service.catalog()]

    @router.get("/agent-builder/capabilities")
    async def capabilities() -> dict:
        return service.capabilities()

    @router.post("/agent-builder/drafts", status_code=status.HTTP_201_CREATED)
    async def create_draft(payload: DraftCreate) -> dict:
        return service.create_draft(payload).model_dump(mode="json")

    @router.get("/agent-builder/drafts")
    async def list_drafts() -> list[dict]:
        return [draft.model_dump(mode="json") for draft in service.store.list_drafts()]

    @router.get("/agent-builder/drafts/{draft_id}")
    async def get_draft(draft_id: str) -> dict:
        return call(lambda: service.require_draft(draft_id).model_dump(mode="json"))

    @router.patch("/agent-builder/drafts/{draft_id}")
    async def patch_draft(draft_id: str, payload: DraftPatch) -> dict:
        return call(lambda: service.patch_draft(draft_id, payload).model_dump(mode="json"))

    @router.delete("/agent-builder/drafts/{draft_id}", status_code=204)
    async def delete_draft(draft_id: str) -> None:
        if not service.store.delete_draft(draft_id):
            raise HTTPException(status_code=404, detail="Draft not found")

    @router.post("/agent-builder/drafts/{draft_id}/generate", status_code=202)
    async def generate_draft(draft_id: str) -> dict:
        try:
            draft = service.start_generation(draft_id)
            asyncio.create_task(service.generate(draft_id))
            return draft.model_dump(mode="json")
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc

    @router.post("/agent-builder/drafts/{draft_id}/validate")
    async def validate_draft(draft_id: str) -> dict:
        return call(lambda: service.validate(draft_id).model_dump(mode="json"))

    @router.get("/agent-builder/drafts/{draft_id}/events")
    async def draft_events(draft_id: str, request: Request) -> StreamingResponse:
        call(lambda: service.require_draft(draft_id))
        try:
            cursor = max(0, int(request.headers.get("Last-Event-ID", "0")))
        except ValueError:
            cursor = 0

        async def stream():
            nonlocal cursor
            while True:
                if await request.is_disconnected():
                    break
                draft = service.require_draft(draft_id)
                events = [event for event in draft.events if int(event["id"]) > cursor]
                for event in events:
                    cursor = int(event["id"])
                    yield f"id: {cursor}\nevent: {event['type']}\ndata: {json.dumps(event, ensure_ascii=False)}\n\n"
                if draft.status.value != "generating" and not events:
                    yield f"event: done\ndata: {json.dumps({'status': draft.status.value})}\n\n"
                    break
                await asyncio.sleep(0.25)

        return StreamingResponse(stream(), media_type="text/event-stream")

    @router.post("/agent-builder/drafts/{draft_id}/test-runs", status_code=202)
    async def test_draft(draft_id: str, payload: TestRunRequest) -> dict:
        try:
            run = service.build_draft_test_run(draft_id, payload.input)
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        asyncio.create_task(service.orchestrator.execute(run.id))
        return {"id": run.id, "status": run.status.value}

    @router.get("/agent-builder/drafts/{draft_id}/test-runs/{run_id}")
    async def get_test_run(draft_id: str, run_id: str) -> dict:
        call(lambda: service.require_draft(draft_id))
        run = service.orchestrator.store.load(run_id)
        if run is None or run.preset != f"draft:{draft_id}":
            raise HTTPException(status_code=404, detail="Draft test run not found")
        return run.model_dump(mode="json")

    @router.get("/agent-builder/drafts/{draft_id}/test-runs/{run_id}/events")
    async def test_run_events(draft_id: str, run_id: str) -> dict:
        call(lambda: service.require_draft(draft_id))
        run = service.orchestrator.store.load(run_id)
        if run is None or run.preset != f"draft:{draft_id}":
            raise HTTPException(status_code=404, detail="Draft test run not found")
        return {"events_url": f"/api/runs/{run_id}/events"}

    @router.post("/agent-builder/drafts/{draft_id}/publish")
    async def publish_draft(draft_id: str, payload: PublishRequest) -> dict:
        if not payload.confirmation:
            raise HTTPException(status_code=400, detail="Explicit publish confirmation is required")
        return call(lambda: service.publish(draft_id, payload.idempotency_key).model_dump(mode="json"))

    @router.get("/agent-definitions/{definition_id}")
    async def get_definition(definition_id: str) -> dict:
        def load():
            record = service.require_definition(definition_id)
            return {
                **record.model_dump(mode="json"),
                "snapshot": service.store.load_version(definition_id),
                "dependencies": service.dependencies(definition_id),
            }
        return call(load)

    @router.get("/agent-definitions/{definition_id}/versions")
    async def list_versions(definition_id: str) -> list[dict]:
        return call(lambda: service.store.list_versions(definition_id))

    @router.post("/agent-definitions/{definition_id}/new-version", status_code=201)
    async def new_version(definition_id: str) -> dict:
        return call(lambda: service.new_version(definition_id).model_dump(mode="json"))

    @router.post("/agent-definitions/{definition_id}/disable")
    async def disable(definition_id: str) -> dict:
        return call(lambda: service.set_status(definition_id, DefinitionStatus.disabled).model_dump(mode="json"))

    @router.post("/agent-definitions/{definition_id}/enable")
    async def enable(definition_id: str) -> dict:
        return call(lambda: service.set_status(definition_id, DefinitionStatus.active).model_dump(mode="json"))

    @router.post("/agent-definitions/{definition_id}/archive")
    async def archive(definition_id: str) -> dict:
        return call(lambda: service.set_status(definition_id, DefinitionStatus.archived).model_dump(mode="json"))

    @router.post("/agent-definitions/{definition_id}/runs", status_code=202)
    async def run_definition(definition_id: str, payload: TestRunRequest) -> dict:
        try:
            run = service.build_run(definition_id, payload.input)
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        asyncio.create_task(service.orchestrator.execute(run.id))
        return {"id": run.id, "status": run.status.value}

    @router.post("/agent-catalog/{catalog_id}/runs", status_code=202)
    async def run_catalog_item(catalog_id: str, payload: TestRunRequest) -> dict:
        try:
            run = service.build_catalog_run(catalog_id, payload.input)
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        asyncio.create_task(service.orchestrator.execute(run.id))
        return {"id": run.id, "status": run.status.value}

    return router
