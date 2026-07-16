from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from app.agents import build_agent_registry
from app.agents.base import AgentContext, AgentResult, BaseAgent
from app.config import Settings
from app.llm import LLMClient
from app.models import RunStatus, TaskStatus
from app.orchestrator import DagOrchestrator
from app.presets import PresetLoader
from app.store import RunStore


PRESET_DIR = Path(__file__).resolve().parents[1] / "app" / "presets"


def mock_settings(data_dir: Path) -> Settings:
    return Settings(
        data_dir=data_dir,
        preset_dir=PRESET_DIR,
        llm_mode="mock",
        openai_api_key="",
        openai_base_url="https://api.openai.com/v1",
        openai_model="gpt-4.1-mini",
    )


class FailingDesignAgent(BaseAgent):
    id = "software_designer"
    role = "Failing Designer"

    async def run(self, context: AgentContext) -> AgentResult:
        del context
        raise RuntimeError("simulated design failure")


class DagOrchestratorTests(unittest.IsolatedAsyncioTestCase):
    async def test_two_step_workflow_generates_design_and_sql(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            llm = LLMClient(mock_settings(root))
            store = RunStore(root / "runs")
            orchestrator = DagOrchestrator(store, PresetLoader(PRESET_DIR), build_agent_registry(llm))

            run = orchestrator.create_run("Build a compact issue tracker.")
            completed = await orchestrator.execute(run.id)

            self.assertEqual(completed.status, RunStatus.completed)
            self.assertEqual([task.status for task in completed.tasks], [TaskStatus.completed, TaskStatus.completed])
            self.assertTrue((store.artifact_dir(run.id) / "software-design.md").exists())
            sql_path = store.artifact_dir(run.id) / "schema.sql"
            self.assertIn("CREATE TABLE", sql_path.read_text(encoding="utf-8"))
            event_types = [event.type for event in store.read_events(run.id)]
            self.assertLess(event_types.index("task.completed"), len(event_types) - 1)
            self.assertEqual(event_types[-1], "run.completed")

            sql_path.unlink()
            restored_store = RunStore(root / "runs")
            self.assertEqual(restored_store.load(run.id).status, RunStatus.completed)
            self.assertEqual([event.type for event in restored_store.read_events(run.id)], event_types)
            self.assertIn("CREATE TABLE", restored_store.artifact_path(run.id, "schema.sql").read_text(encoding="utf-8"))

    async def test_failed_upstream_blocks_sql_agent(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            llm = LLMClient(mock_settings(root))
            agents = build_agent_registry(llm)
            agents[FailingDesignAgent.id] = FailingDesignAgent(llm)
            store = RunStore(root / "runs")
            orchestrator = DagOrchestrator(store, PresetLoader(PRESET_DIR), agents)

            run = orchestrator.create_run("This run should fail.")
            failed = await orchestrator.execute(run.id)

            self.assertEqual(failed.status, RunStatus.failed)
            self.assertEqual(failed.tasks[0].status, TaskStatus.failed)
            self.assertEqual(failed.tasks[1].status, TaskStatus.blocked)
            self.assertFalse((store.artifact_dir(run.id) / "schema.sql").exists())

    async def test_individual_agent_presets_can_run(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            llm = LLMClient(mock_settings(root))
            store = RunStore(root / "runs")
            orchestrator = DagOrchestrator(store, PresetLoader(PRESET_DIR), build_agent_registry(llm))

            design = await orchestrator.execute(orchestrator.create_run("Build an inventory tool.", "software-design").id)
            sql = await orchestrator.execute(orchestrator.create_run("Store products and stock movements.", "sql-generator").id)

            self.assertEqual(design.status, RunStatus.completed)
            self.assertEqual(sql.status, RunStatus.completed)
            self.assertTrue((store.artifact_dir(design.id) / "software-design.md").exists())
            self.assertTrue((store.artifact_dir(sql.id) / "schema.sql").exists())

    async def test_completed_run_can_be_deleted(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            llm = LLMClient(mock_settings(root))
            store = RunStore(root / "runs")
            orchestrator = DagOrchestrator(store, PresetLoader(PRESET_DIR), build_agent_registry(llm))

            run = await orchestrator.execute(orchestrator.create_run("Build a small tracker.", "software-design").id)

            self.assertTrue(store.delete(run.id))
            self.assertIsNone(store.load(run.id))
            self.assertFalse(store.delete(run.id))


if __name__ == "__main__":
    unittest.main()
