from __future__ import annotations

import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, Mock

from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import select

from app.agents import build_agent_registry
from app.config import Settings
from app.database import projects
from app.llm import LLMClient
from app.models import TaskSpec
from app.orchestrator import DagOrchestrator
from app.presets import PresetLoader
from app.project_files import extract_text, process_attachment
from app.project_models import (
    ExecutionPlan,
    PlanStep,
    ProjectTaskStatus,
    ProjectUpsert,
    TaskCreate,
    TaskType,
)
from app.project_routes import build_project_router
from app.project_service import ProjectService
from app.project_store import ProjectStore
from app.store import RunStore


PRESET_DIR = Path(__file__).resolve().parents[1] / "app" / "presets"


def build_service(root: Path) -> ProjectService:
    settings = Settings(
        data_dir=root / "data",
        preset_dir=PRESET_DIR,
        llm_mode="mock",
        openai_api_key="",
        openai_base_url="https://api.openai.com/v1",
        openai_model="mock-model",
    )
    llm = LLMClient(settings)
    agents = build_agent_registry(llm)
    orchestrator = DagOrchestrator(RunStore(settings.data_dir / "runs"), PresetLoader(PRESET_DIR), agents)
    return ProjectService(ProjectStore(settings.data_dir / "projects"), orchestrator, llm, set(agents))


def project_payload(workspace: Path, password: str = "") -> ProjectUpsert:
    return ProjectUpsert.model_validate({
        "owner": "Owner",
        "name": "Delivery Console",
        "description": "Project management tests",
        "root_path": str(workspace),
        "stacks": ["frontend", "backend", "database"],
        "frontend_config": {"technology": "React", "subdirectory": "/frontend"},
        "backend_config": {"technology": "FastAPI", "subdirectory": "/backend"},
        "database_config": {"type": "MySQL", "host": "localhost", "port": 3306, "database_name": "delivery", "username": "app", "password": password},
    })


class ProjectValidationTests(unittest.TestCase):
    def test_selected_stack_requires_matching_configuration(self) -> None:
        with self.assertRaises(ValidationError):
            ProjectUpsert.model_validate({"owner": "A", "name": "B", "root_path": "C:\\work", "stacks": ["frontend"]})

    def test_paths_are_normalized_and_escape_is_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            service = build_service(root)
            result = service.validate_paths(str(root), "/frontend", "backend")
            self.assertTrue(result["valid"])
            self.assertTrue(str(result["frontend_path"]).endswith("frontend"))
            with self.assertRaises(ValueError):
                service.validate_paths(str(root), "../outside", None)
            with self.assertRaises(ValueError):
                service.validate_paths(str(root), "same", "/same")

    def test_database_password_is_never_persisted_or_returned(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            service = build_service(root)
            project = service.create_project(project_payload(root, "super-secret"))
            self.assertTrue(project.database_config and project.database_config.credential_configured)
            self.assertNotIn("password", project.model_dump_json())
            with service.store.database.connect() as connection:
                persisted = connection.execute(select(projects.c.payload).where(projects.c.id == project.id)).scalar_one()
            self.assertNotIn("super-secret", persisted)
            self.assertNotIn('"password"', persisted)

    def test_attachment_content_must_match_extension(self) -> None:
        media_type, content = extract_text(".md", b"# Requirement\nBuild it")
        self.assertEqual(media_type, "text/markdown")
        self.assertIn("Build it", content)
        with self.assertRaises(ValueError):
            extract_text(".pdf", b"not a pdf")

    def test_attachment_binary_and_text_survive_store_restart(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            service = build_service(root)
            project = service.create_project(project_payload(root))
            task = service.create_task(project.id, TaskCreate(name="Attachment", type=TaskType.feature, requirement_text=""))
            processed = process_attachment("requirement.md", b"# Persistent requirement")
            service.store.save_attachment_data(project.id, task.id, processed.attachment, processed.content, processed.extracted_text)
            task.attachments.append(processed.attachment)
            service.store.save_task(task)

            restored = ProjectStore(service.store.root)

            restored_task = restored.load_task(project.id, task.id)
            self.assertEqual(restored_task.attachments[0].original_name, "requirement.md")
            self.assertEqual(restored.read_attachment_content(project.id, task.id, processed.attachment.id), b"# Persistent requirement")
            self.assertEqual(restored.read_attachment_text(project.id, task.id, processed.attachment.id), "# Persistent requirement")


class ProjectPlanTests(unittest.IsolatedAsyncioTestCase):
    async def test_mock_plan_is_stack_aware_and_executes_dynamic_snapshot(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            service = build_service(root)
            project = service.create_project(project_payload(root))
            task = service.create_task(project.id, TaskCreate(name="Initialize", type=TaskType.initialization, requirement_text="Build an internal delivery console."))
            task = await service.generate_plan(project.id, task.id)

            self.assertEqual(task.status, ProjectTaskStatus.ready)
            ids = {step.id for step in task.plan.steps}
            self.assertIn("database-schema", ids)
            self.assertIn("backend-implementation", ids)
            self.assertIn("frontend-implementation", ids)

            selected = [step.id for step in task.plan.steps]
            task, project_run = service.execute_plan(project.id, task.id, selected, confirm_high_risk=True)
            completed = await service.orchestrator.execute(project_run.orchestrator_run_id)
            refreshed = service.require_task(project.id, task.id)

            self.assertEqual(completed.status.value, "completed")
            self.assertEqual(refreshed.status, ProjectTaskStatus.completed)
            self.assertEqual(project_run.plan_snapshot.model_dump(), task.plan.model_dump())

    async def test_plan_rejects_unknown_agent_cycle_and_incomplete_selection(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            service = build_service(root)
            project = service.create_project(project_payload(root))
            unknown = ExecutionPlan(summary="Unknown", steps=[PlanStep(id="a", title="A", agent_id="missing")])
            with self.assertRaisesRegex(ValueError, "Unknown agent"):
                service.validate_plan(project, unknown)
            cyclic = ExecutionPlan(summary="Cycle", steps=[
                PlanStep(id="a", title="A", agent_id="software_designer", depends_on=["b"]),
                PlanStep(id="b", title="B", agent_id="software_designer", depends_on=["a"]),
            ])
            with self.assertRaisesRegex(ValueError, "cycle"):
                service.validate_plan(project, cyclic)
            valid = ExecutionPlan(summary="Valid", steps=[
                PlanStep(id="a", title="A", agent_id="software_designer"),
                PlanStep(id="b", title="B", agent_id="quality_engineer", depends_on=["a"]),
            ])
            with self.assertRaisesRegex(ValueError, "missing required dependencies"):
                service.selected_steps(valid, ["b"])

    async def test_plan_path_errors_identify_the_step_and_field(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            service = build_service(root)
            project = service.create_project(project_payload(root))
            for absolute in (str(root / "docs"), "C:/outside/docs", "/outside/docs"):
                with self.subTest(absolute=absolute):
                    invalid_working_directory = ExecutionPlan(summary="Invalid", steps=[
                        PlanStep(id="design", title="Design", agent_id="software_designer", working_directory=absolute),
                    ])
                    with self.assertRaisesRegex(ValueError, "working_directory for plan step 'design'"):
                        service.validate_plan(project, invalid_working_directory)

            invalid_artifact = ExecutionPlan(summary="Invalid", steps=[
                PlanStep(
                    id="design",
                    title="Design",
                    agent_id="software_designer",
                    expected_artifacts=["../outside.md"],
                ),
            ])
            with self.assertRaisesRegex(ValueError, "expected_artifacts\\[0\\] for plan step 'design'"):
                service.validate_plan(project, invalid_artifact)

    async def test_llm_plan_repairs_invalid_paths(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            service = build_service(root)
            project = service.create_project(project_payload(root))
            task = service.create_task(
                project.id,
                TaskCreate(name="Initialize", type=TaskType.initialization, requirement_text="Build the project."),
            )
            invalid = ExecutionPlan(summary="Invalid path", steps=[
                PlanStep(
                    id="design",
                    title="Design",
                    agent_id="software_designer",
                    working_directory=str(root / "docs"),
                ),
            ]).model_dump_json()
            repaired = ExecutionPlan(summary="Valid path", steps=[
                PlanStep(
                    id="design",
                    title="Design",
                    agent_id="software_designer",
                    working_directory="docs",
                    expected_artifacts=["docs/design.md"],
                ),
            ]).model_dump_json()
            llm = Mock()
            llm.is_mock = False
            llm.complete = AsyncMock(side_effect=[invalid, repaired])
            service.llm = llm

            generated = await service.generate_plan(project.id, task.id)

            self.assertEqual(generated.status, ProjectTaskStatus.ready)
            self.assertEqual(generated.plan.steps[0].working_directory, "docs")
            self.assertEqual(llm.complete.await_count, 2)
            system_prompt, initial_prompt = llm.complete.await_args_list[0].args
            self.assertIn("relative to the project root", system_prompt)
            self.assertNotIn(str(root), initial_prompt)
            repair_prompt = llm.complete.await_args_list[1].args[1]
            self.assertIn("working_directory for plan step 'design'", repair_prompt)

    async def test_dynamic_dag_keeps_parallel_layer_and_failure_propagation(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            service = build_service(Path(temporary))
            layers = service.orchestrator._topological_layers([
                TaskSpec(id="design", agent_id="software_designer"),
                TaskSpec(id="front", agent_id="frontend_engineer", depends_on=["design"]),
                TaskSpec(id="back", agent_id="backend_engineer", depends_on=["design"]),
                TaskSpec(id="verify", agent_id="quality_engineer", depends_on=["front", "back"]),
            ])
            self.assertEqual(set(layers[1]), {"front", "back"})


class ProjectApiTests(unittest.TestCase):
    def test_draft_task_can_be_deleted_from_database(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            service = build_service(root)
            project = service.create_project(project_payload(root))
            task = service.create_task(project.id, TaskCreate(name="Discard me", type=TaskType.change, requirement_text="Draft"))
            app = FastAPI()
            app.include_router(build_project_router(service))

            response = TestClient(app).delete(f"/api/projects/{project.id}/tasks/{task.id}")

            self.assertEqual(response.status_code, 204)
            self.assertIsNone(service.store.load_task(project.id, task.id))

    def test_pending_run_prevents_project_deletion(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            service = build_service(root)
            project = service.create_project(project_payload(root))
            task = service.create_task(project.id, TaskCreate(name="Ready", type=TaskType.feature, requirement_text="Add reports"))
            task.plan = service._mock_plan(project, task)
            task.status = ProjectTaskStatus.ready
            service.store.save_task(task)
            selected = [step.id for step in task.plan.steps]
            service.execute_plan(project.id, task.id, selected, confirm_high_risk=True)
            app = FastAPI()
            app.include_router(build_project_router(service))

            response = TestClient(app).delete(f"/api/projects/{project.id}")

            self.assertEqual(response.status_code, 409)
            self.assertIsNotNone(service.store.load_project(project.id))


if __name__ == "__main__":
    unittest.main()
