from __future__ import annotations

import asyncio
import tempfile
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.agent_builder_models import DefinitionStatus, DraftCreate, DraftPatch
from app.agent_builder_service import AgentBuilderService
from app.agent_builder_routes import build_agent_builder_router
from app.agent_builder_store import DefinitionConflictError, DefinitionStore
from app.agents import build_agent_registry
from app.config import Settings
from app.llm import LLMClient
from app.orchestrator import DagOrchestrator
from app.presets import PresetLoader
from app.store import RunStore


PRESET_DIR = Path(__file__).resolve().parents[1] / "app" / "presets"


def build_service(root: Path) -> AgentBuilderService:
    settings = Settings(
        data_dir=root,
        preset_dir=PRESET_DIR,
        llm_mode="mock",
        openai_api_key="",
        openai_base_url="https://api.openai.com/v1",
        openai_model="mock-model",
    )
    llm = LLMClient(settings)
    agents = build_agent_registry(llm)
    orchestrator = DagOrchestrator(RunStore(root / "runs"), PresetLoader(PRESET_DIR), agents)
    return AgentBuilderService(DefinitionStore(root / "definitions"), llm, agents, PresetLoader(PRESET_DIR), orchestrator)


class AgentBuilderTests(unittest.IsolatedAsyncioTestCase):
    async def make_agent(self, service: AgentBuilderService, name: str = "Review Assistant"):
        draft = service.create_draft(DraftCreate(kind="agent", requirement="Review a software requirement and return concrete risks.", name=name))
        return await service.generate(draft.id)

    async def test_agent_generation_validation_publish_and_snapshot_run(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            service = build_service(Path(temporary))
            draft = await self.make_agent(service)
            self.assertEqual(draft.validation_errors, [])
            self.assertIn("system-prompt.md", draft.yaml_text)

            published = service.publish(draft.id, "publish-key-0001")
            version_dir = service.store.agents_root / published.id / "versions" / "1"
            self.assertTrue((version_dir / "agent.yaml").exists())
            self.assertTrue((version_dir / "system-prompt.md").exists())
            original = service.store.load_version(published.id)

            draft.content["name"] = "Locally changed"
            self.assertEqual(service.store.load_version(published.id)["content_hash"], original["content_hash"])
            run = service.build_run(published.id, "Review this requirement")
            self.assertEqual(run.config_snapshot["content_hash"], original["content_hash"])
            completed = await service.orchestrator.execute(run.id)
            self.assertEqual(completed.status.value, "completed")
            self.assertIn("Processed input", completed.final_output)

    async def test_publish_is_idempotent_and_concurrent_duplicate_conflicts(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            service = build_service(Path(temporary))
            draft = await self.make_agent(service)
            first = service.publish(draft.id, "publish-key-0002")
            retried = service.publish(draft.id, "publish-key-0002")
            self.assertEqual(first.current_version, retried.current_version)
            with self.assertRaises(DefinitionConflictError):
                service.publish(draft.id, "publish-key-0003")

            second_draft = await self.make_agent(service, "Concurrent Assistant")
            def publish(key: str):
                return service.publish(second_draft.id, key)
            with ThreadPoolExecutor(max_workers=2) as executor:
                results = list(executor.map(lambda key: self._capture_publish(publish, key), ["publish-key-1001", "publish-key-1002"]))
            self.assertEqual(sum(result == "ok" for result in results), 1)
            self.assertEqual(sum(result == "conflict" for result in results), 1)

    @staticmethod
    def _capture_publish(action, key: str) -> str:
        try:
            action(key)
            return "ok"
        except DefinitionConflictError:
            return "conflict"

    async def test_security_rejects_dangerous_fields_unknown_tools_and_unsafe_yaml(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            service = build_service(Path(temporary))
            draft = await self.make_agent(service)
            dangerous = dict(draft.content)
            dangerous["python_class"] = "os.system"
            self.assertIn("Dangerous field", service.validate_content("agent", dangerous)[0]["message"])

            unauthorized = dict(draft.content)
            unauthorized["tools"] = {"allow": ["shell"]}
            self.assertIn("unauthorized", service.validate_content("agent", unauthorized)[0]["message"])

            updated = service.patch_draft(draft.id, DraftPatch(yaml_text="!!python/object/apply:os.system ['whoami']"))
            self.assertEqual(updated.status.value, "invalid")
            self.assertEqual(updated.validation_errors[0]["field"], "yaml")

            invalid_schema = dict(draft.content)
            invalid_schema["output"] = {**invalid_schema["output"], "format": "json", "schema": {"type": "not-a-json-type"}}
            self.assertIn("Invalid output JSON Schema", service.validate_content("agent", invalid_schema)[0]["message"])

    async def test_team_validation_rejects_cycle_unknown_member_and_invalid_mapping(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            service = build_service(Path(temporary))
            team = (await service.generate(service.create_draft(DraftCreate(kind="team", requirement="Design and review a delivery plan with two specialist roles.", name="Delivery Team")).id)).content
            cyclic = dict(team)
            cyclic["tasks"] = [dict(task) for task in team["tasks"]]
            cyclic["tasks"][0]["depends_on"] = [cyclic["tasks"][1]["id"]]
            self.assertIn("cycle", service.validate_content("team", cyclic)[0]["message"])

            unknown = dict(team)
            unknown["members"] = [dict(member) for member in team["members"]]
            unknown["members"][0]["agent_id"] = "missing_agent"
            self.assertIn("unavailable member version", service.validate_content("team", unknown)[0]["message"])

            bad_mapping = dict(team)
            bad_mapping["tasks"] = [dict(task) for task in team["tasks"]]
            bad_mapping["tasks"][1]["input_from"] = {"bad": "not-a-dependency"}
            self.assertIn("input_from", service.validate_content("team", bad_mapping)[0]["message"])

    async def test_new_version_does_not_mutate_version_one(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            service = build_service(Path(temporary))
            draft = await self.make_agent(service)
            version_one = service.publish(draft.id, "publish-key-2001")
            next_draft = service.new_version(version_one.id)
            changed_id = dict(next_draft.content)
            changed_id["id"] = "different_definition"
            service.patch_draft(next_draft.id, DraftPatch(content=changed_id))
            with self.assertRaisesRegex(ValueError, "cannot change"):
                service.publish(next_draft.id, "publish-key-wrong-id")
            content = dict(next_draft.content)
            content["id"] = version_one.id
            content["description"] = "A changed description for version two."
            service.patch_draft(next_draft.id, DraftPatch(content=content))
            version_two = service.publish(next_draft.id, "publish-key-2002")

            self.assertEqual(version_two.current_version, 2)
            self.assertNotEqual(service.store.load_version(version_one.id, 1)["content_hash"], service.store.load_version(version_one.id, 2)["content_hash"])
            self.assertNotEqual(service.store.load_version(version_one.id, 1)["content"]["description"], "A changed description for version two.")

            service.set_status(version_one.id, DefinitionStatus.archived)
            with self.assertRaisesRegex(ValueError, "cannot be re-enabled"):
                service.set_status(version_one.id, DefinitionStatus.active)

    async def test_builtin_id_collision_is_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            service = build_service(Path(temporary))
            draft = await self.make_agent(service)
            content = dict(draft.content)
            content["id"] = "software_designer"
            service.patch_draft(draft.id, DraftPatch(content=content))
            with self.assertRaises(DefinitionConflictError):
                service.publish(draft.id, "publish-key-2501")

    async def test_active_team_dependency_blocks_agent_archive(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            service = build_service(Path(temporary))
            agent = service.publish((await self.make_agent(service)).id, "publish-key-3001")
            draft = service.create_draft(DraftCreate(kind="team", requirement="Use a custom reviewer and the built-in designer in a fixed workflow.", name="Fixed Team"))
            generated = await service.generate(draft.id)
            content = dict(generated.content)
            content["members"] = [
                {"alias": "custom", "agent_id": agent.id, "agent_version": 1},
                {"alias": "designer", "agent_id": "software_designer", "agent_version": 1},
            ]
            content["tasks"] = [
                {"id": "review", "member": "custom", "description": "Review", "depends_on": [], "input_from": {}},
                {"id": "design", "member": "designer", "description": "Design", "depends_on": ["review"], "input_from": {"review": "review"}},
            ]
            content["final_task"] = "design"
            service.patch_draft(draft.id, DraftPatch(content=content))
            team = service.publish(draft.id, "publish-key-3002")
            self.assertEqual(service.dependencies(agent.id), [team.id])
            with self.assertRaisesRegex(ValueError, "active teams"):
                service.set_status(agent.id, DefinitionStatus.archived)


class AgentBuilderApiTests(unittest.TestCase):
    def test_api_create_generate_validate_publish_catalog_and_conflict(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            service = build_service(Path(temporary))
            app = FastAPI()
            app.include_router(build_agent_builder_router(service))
            with TestClient(app) as client:
                created = client.post("/api/agent-builder/drafts", json={
                    "kind": "agent",
                    "requirement": "Summarize architecture risks and return an actionable review.",
                })
                self.assertEqual(created.status_code, 201)
                draft_id = created.json()["id"]
                generated = client.post(f"/api/agent-builder/drafts/{draft_id}/generate")
                self.assertEqual(generated.status_code, 202)
                self.assertEqual(generated.json()["status"], "generating")
                for _ in range(30):
                    generated = client.get(f"/api/agent-builder/drafts/{draft_id}")
                    if generated.json()["status"] != "generating":
                        break
                    time.sleep(0.02)
                self.assertEqual(generated.json()["validation_errors"], [])
                validated = client.post(f"/api/agent-builder/drafts/{draft_id}/validate")
                self.assertEqual(validated.json()["status"], "ready")

                published = client.post(f"/api/agent-builder/drafts/{draft_id}/publish", json={"confirmation": True, "idempotency_key": "api-publish-0001"})
                self.assertEqual(published.status_code, 200)
                definition_id = published.json()["id"]
                catalog = client.get("/api/agent-catalog").json()
                self.assertTrue(any(item["id"] == definition_id and item["can_run"] for item in catalog))
                self.assertEqual(client.post(f"/api/agent-builder/drafts/{draft_id}/publish", json={"confirmation": True, "idempotency_key": "api-publish-0002"}).status_code, 409)

                disabled = client.post(f"/api/agent-definitions/{definition_id}/disable")
                self.assertEqual(disabled.json()["status"], "disabled")
                run = client.post(f"/api/agent-definitions/{definition_id}/runs", json={"input": "test"})
                self.assertEqual(run.status_code, 400)


if __name__ == "__main__":
    unittest.main()
