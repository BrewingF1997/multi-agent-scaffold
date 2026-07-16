from __future__ import annotations

import asyncio
import json
import socket
from pathlib import Path

from fastapi import APIRouter, File, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse, StreamingResponse

from app.models import RunStatus
from app.project_files import MAX_ATTACHMENTS, process_attachment
from app.project_models import (
    DatabaseConfigInput,
    ExecutePlanRequest,
    ExecutionPlan,
    PathValidationRequest,
    ProjectTaskStatus,
    ProjectUpsert,
    RetryRunRequest,
    TaskCreate,
    utc_now,
)
from app.project_service import ProjectService


def build_project_router(service: ProjectService) -> APIRouter:
    router = APIRouter(prefix="/api/projects", tags=["projects"])

    def fail(exc: Exception) -> HTTPException:
        if isinstance(exc, FileNotFoundError):
            return HTTPException(404, str(exc))
        if isinstance(exc, PermissionError):
            return HTTPException(409, str(exc))
        if isinstance(exc, RuntimeError):
            return HTTPException(409, str(exc))
        return HTTPException(400, str(exc))

    def task_progress(task) -> dict:
        total = len(task.plan.steps) if task.plan else 0
        completed = 0
        run_state = None
        if task.latest_run_id:
            project_run = service.store.load_run(task.project_id, task.latest_run_id)
            if project_run:
                run_state = service.orchestrator.store.load(project_run.orchestrator_run_id)
                if run_state:
                    completed = sum(item.status.value == "completed" for item in run_state.tasks)
                    total = len(run_state.tasks)
        return {"completed": completed, "total": total, "run": run_state.model_dump() if run_state else None}

    @router.get("")
    async def list_projects(
        page: int = Query(1, ge=1),
        page_size: int = Query(12, ge=1, le=100),
        search: str = "",
        sort: str = Query("updated_at", pattern="^(updated_at|created_at)$"),
        order: str = Query("desc", pattern="^(asc|desc)$"),
    ) -> dict:
        projects = service.store.list_projects()
        query = search.strip().casefold()
        if query:
            projects = [item for item in projects if query in item.name.casefold() or query in item.owner.casefold()]
        projects.sort(key=lambda item: getattr(item, sort), reverse=order == "desc")
        total = len(projects)
        start = (page - 1) * page_size
        items = []
        for project in projects[start:start + page_size]:
            tasks = [service.refresh_task(task) for task in service.store.list_tasks(project.id)]
            counts = {status.value: 0 for status in ProjectTaskStatus}
            for task in tasks:
                counts[task.status.value] += 1
            items.append({**project.model_dump(mode="json"), "task_stats": counts})
        return {"items": items, "total": total, "page": page, "page_size": page_size}

    @router.post("", status_code=201)
    async def create_project(payload: ProjectUpsert) -> dict:
        try:
            return service.create_project(payload).model_dump(mode="json")
        except Exception as exc:
            raise fail(exc) from exc

    @router.post("/validate-path")
    async def validate_path(payload: PathValidationRequest) -> dict:
        try:
            return service.validate_paths(payload.root_path, payload.frontend_subdirectory, payload.backend_subdirectory, payload.create)
        except Exception as exc:
            raise fail(exc) from exc

    @router.post("/test-database")
    async def test_database(payload: DatabaseConfigInput) -> dict:
        if payload.type == "SQLite":
            return {"success": True, "message": "SQLite configuration is valid; no server connection is required.", "server_only": True}
        try:
            await asyncio.wait_for(asyncio.to_thread(socket.create_connection, (payload.host, payload.port), 3), timeout=4)
            return {"success": True, "message": "Database server is reachable.", "server_only": not bool(payload.database_name)}
        except Exception:
            return {"success": False, "message": "Database server is not reachable with the supplied host and port.", "server_only": not bool(payload.database_name)}

    @router.get("/{project_id}")
    async def get_project(project_id: str) -> dict:
        try:
            return service.require_project(project_id).model_dump(mode="json")
        except Exception as exc:
            raise fail(exc) from exc

    @router.patch("/{project_id}")
    async def update_project(project_id: str, payload: ProjectUpsert) -> dict:
        try:
            return service.update_project(project_id, payload).model_dump(mode="json")
        except Exception as exc:
            raise fail(exc) from exc

    @router.delete("/{project_id}", status_code=204)
    async def delete_project(project_id: str) -> None:
        try:
            service.require_project(project_id)
            project_runs = service.store.list_runs(project_id)
            active = [run for run in project_runs if service._run_status(run) in {RunStatus.pending, RunStatus.queued, RunStatus.running}]
            if active:
                raise RuntimeError("A project with a queued or running task cannot be deleted")
            service.store.delete_project(project_id)
            for project_run in project_runs:
                service.orchestrator.store.delete(project_run.orchestrator_run_id)
        except Exception as exc:
            raise fail(exc) from exc

    @router.get("/{project_id}/tasks")
    async def list_tasks(
        project_id: str,
        page: int = Query(1, ge=1),
        page_size: int = Query(10, ge=1, le=100),
        search: str = "",
        status: str = "",
        task_type: str = "",
    ) -> dict:
        try:
            service.require_project(project_id)
            tasks = [service.refresh_task(item) for item in service.store.list_tasks(project_id)]
            query = search.strip().casefold()
            tasks = [item for item in tasks if (not query or query in item.name.casefold()) and (not status or item.status.value == status) and (not task_type or item.type.value == task_type)]
            tasks.sort(key=lambda item: item.created_at, reverse=True)
            total = len(tasks)
            start = (page - 1) * page_size
            items = [{**item.model_dump(mode="json"), "progress": task_progress(item)} for item in tasks[start:start + page_size]]
            return {"items": items, "total": total, "page": page, "page_size": page_size}
        except Exception as exc:
            raise fail(exc) from exc

    @router.post("/{project_id}/tasks", status_code=201)
    async def create_task(project_id: str, payload: TaskCreate) -> dict:
        try:
            return service.create_task(project_id, payload).model_dump(mode="json")
        except Exception as exc:
            raise fail(exc) from exc

    @router.get("/{project_id}/tasks/{task_id}")
    async def get_task(project_id: str, task_id: str) -> dict:
        try:
            task = service.require_task(project_id, task_id)
            return {**task.model_dump(mode="json"), "progress": task_progress(task)}
        except Exception as exc:
            raise fail(exc) from exc

    @router.patch("/{project_id}/tasks/{task_id}")
    async def update_task(project_id: str, task_id: str, payload: TaskCreate) -> dict:
        try:
            task = service.require_task(project_id, task_id)
            if task.status in {ProjectTaskStatus.queued, ProjectTaskStatus.running}:
                raise RuntimeError("A running task cannot be edited")
            task.name = payload.name
            task.type = payload.type
            task.requirement_text = payload.requirement_text.strip()
            task.updated_at = utc_now()
            service.store.save_task(task)
            return task.model_dump(mode="json")
        except Exception as exc:
            raise fail(exc) from exc

    @router.delete("/{project_id}/tasks/{task_id}", status_code=204)
    async def delete_task(project_id: str, task_id: str) -> None:
        try:
            task = service.require_task(project_id, task_id)
            if task.status in {ProjectTaskStatus.queued, ProjectTaskStatus.running}:
                raise RuntimeError("A running task cannot be deleted")
            task_runs = [run for run in service.store.list_runs(project_id) if run.task_id == task_id]
            service.store.delete_task(project_id, task_id)
            for project_run in task_runs:
                service.orchestrator.store.delete(project_run.orchestrator_run_id)
        except Exception as exc:
            raise fail(exc) from exc

    @router.post("/{project_id}/tasks/{task_id}/attachments", status_code=201)
    async def upload_attachment(project_id: str, task_id: str, file: UploadFile = File(...)) -> dict:
        try:
            task = service.require_task(project_id, task_id)
            if len(task.attachments) >= MAX_ATTACHMENTS:
                raise ValueError("A task can contain at most 5 attachments")
            content = await file.read(20 * 1024 * 1024 + 1)
            processed = process_attachment(file.filename or "attachment", content)
            attachment = processed.attachment
            service.store.save_attachment_data(project_id, task_id, attachment, processed.content, processed.extracted_text)
            task.attachments.append(attachment)
            task.updated_at = utc_now()
            service.store.save_task(task)
            return attachment.model_dump(mode="json")
        except Exception as exc:
            raise fail(exc) from exc

    @router.post("/{project_id}/tasks/{task_id}/generate-plan")
    async def generate_plan(project_id: str, task_id: str) -> dict:
        try:
            return (await service.generate_plan(project_id, task_id)).model_dump(mode="json")
        except Exception as exc:
            raise fail(exc) from exc

    @router.put("/{project_id}/tasks/{task_id}/plan")
    async def save_plan(project_id: str, task_id: str, payload: ExecutionPlan) -> dict:
        try:
            return service.save_plan(project_id, task_id, payload).model_dump(mode="json")
        except Exception as exc:
            raise fail(exc) from exc

    @router.post("/{project_id}/tasks/{task_id}/execute", status_code=202)
    async def execute_plan(project_id: str, task_id: str, payload: ExecutePlanRequest) -> dict:
        try:
            task, project_run = service.execute_plan(project_id, task_id, payload.selected_step_ids, payload.confirm_high_risk)
            asyncio.create_task(service.orchestrator.execute(project_run.orchestrator_run_id))
            return {"task": task.model_dump(mode="json"), "run": project_run.model_dump(mode="json")}
        except Exception as exc:
            raise fail(exc) from exc

    @router.get("/{project_id}/runs/{run_id}")
    async def get_project_run(project_id: str, run_id: str) -> dict:
        try:
            service.require_project(project_id)
            project_run = service.store.load_run(project_id, run_id)
            if not project_run or project_run.project_id != project_id:
                raise FileNotFoundError("Project run not found")
            state = service.orchestrator.store.load(project_run.orchestrator_run_id)
            if not state:
                raise FileNotFoundError("Execution state not found")
            return {**project_run.model_dump(mode="json"), "execution": state.model_dump(mode="json")}
        except Exception as exc:
            raise fail(exc) from exc

    @router.get("/{project_id}/runs/{run_id}/events")
    async def project_run_events(project_id: str, run_id: str, request: Request) -> StreamingResponse:
        project_run = service.store.load_run(project_id, run_id)
        if not project_run or project_run.project_id != project_id:
            raise HTTPException(404, "Project run not found")
        try:
            index = max(0, int(request.headers.get("Last-Event-ID", "0")))
        except ValueError:
            index = 0

        async def stream():
            nonlocal index
            while True:
                if await request.is_disconnected():
                    break
                events = service.orchestrator.store.read_events(project_run.orchestrator_run_id, after_index=index)
                for event in events:
                    index += 1
                    yield f"id: {index}\nevent: {event.type}\ndata: {json.dumps(event.model_dump(), ensure_ascii=False)}\n\n"
                run = service.orchestrator.store.load(project_run.orchestrator_run_id)
                if run and run.status in {RunStatus.completed, RunStatus.failed, RunStatus.cancelled} and not events:
                    task = service.store.load_task(project_id, project_run.task_id)
                    if task:
                        service.refresh_task(task)
                    yield f"event: done\ndata: {json.dumps({'status': run.status.value})}\n\n"
                    break
                await asyncio.sleep(0.25)

        return StreamingResponse(stream(), media_type="text/event-stream")

    @router.get("/{project_id}/runs/{run_id}/artifacts/{artifact_id}")
    async def project_artifact(project_id: str, run_id: str, artifact_id: str) -> FileResponse:
        try:
            project_run = service.store.load_run(project_id, run_id)
            if not project_run or project_run.project_id != project_id:
                raise FileNotFoundError("Project run not found")
            path = service.orchestrator.store.artifact_path(project_run.orchestrator_run_id, artifact_id)
            if not path.exists():
                raise FileNotFoundError("Artifact not found")
            return FileResponse(path, filename=artifact_id)
        except Exception as exc:
            raise fail(exc) from exc

    @router.post("/{project_id}/runs/{run_id}/retry", status_code=202)
    async def retry_project_run(project_id: str, run_id: str, payload: RetryRunRequest) -> dict:
        try:
            task, retry = service.retry_run(project_id, run_id, payload.confirm_high_risk)
            asyncio.create_task(service.orchestrator.execute(retry.orchestrator_run_id))
            return {"task": task.model_dump(mode="json"), "run": retry.model_dump(mode="json")}
        except Exception as exc:
            raise fail(exc) from exc

    return router
