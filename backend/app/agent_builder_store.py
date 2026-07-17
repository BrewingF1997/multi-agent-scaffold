from __future__ import annotations

import hashlib
import json
import os
import shutil
import tempfile
import threading
import uuid
from pathlib import Path
from typing import Any

from app.agent_builder_models import DefinitionDraft, DefinitionRecord, DefinitionStatus, utc_now


class DefinitionConflictError(RuntimeError):
    pass


class DefinitionStore:
    """File-backed draft and immutable version store with atomic index updates."""

    def __init__(self, root: Path) -> None:
        self.root = root
        self.drafts_root = root / "drafts"
        self.agents_root = root / "agents"
        self.teams_root = root / "teams"
        self.index_path = root / "index.json"
        self.audit_path = root / "audit.jsonl"
        self._lock = threading.RLock()
        for path in (self.root, self.drafts_root, self.agents_root, self.teams_root):
            path.mkdir(parents=True, exist_ok=True)
        if not self.index_path.exists():
            self._write_json_atomic(self.index_path, {"definitions": {}, "published_keys": {}})

    @staticmethod
    def _safe_id(value: str) -> str:
        if not value or Path(value).name != value or value in {".", ".."}:
            raise ValueError("Invalid identifier")
        return value

    @staticmethod
    def _write_json_atomic(path: Path, payload: Any) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        handle, temporary_name = tempfile.mkstemp(prefix=f".{path.name}.", dir=path.parent)
        try:
            with os.fdopen(handle, "w", encoding="utf-8") as temporary:
                json.dump(payload, temporary, ensure_ascii=False, indent=2)
                temporary.flush()
                os.fsync(temporary.fileno())
            os.replace(temporary_name, path)
        finally:
            if os.path.exists(temporary_name):
                os.unlink(temporary_name)

    def _read_index(self) -> dict[str, Any]:
        try:
            payload = json.loads(self.index_path.read_text(encoding="utf-8"))
            if not isinstance(payload.get("definitions"), dict):
                raise ValueError("Definition index is invalid")
            payload.setdefault("published_keys", {})
            return payload
        except (OSError, json.JSONDecodeError, ValueError) as exc:
            raise RuntimeError("Definition index is damaged; last loaded runtime remains unchanged") from exc

    def create_draft(self, draft: DefinitionDraft) -> DefinitionDraft:
        with self._lock:
            path = self.drafts_root / self._safe_id(draft.id)
            if path.exists():
                raise DefinitionConflictError(f"Draft already exists: {draft.id}")
            path.mkdir()
            self._write_json_atomic(path / "draft.json", draft.model_dump(mode="json"))
            self.audit("draft.created", draft.id, None, "success")
        return draft

    def save_draft(self, draft: DefinitionDraft) -> DefinitionDraft:
        with self._lock:
            path = self.drafts_root / self._safe_id(draft.id) / "draft.json"
            if not path.exists():
                raise FileNotFoundError(f"Draft not found: {draft.id}")
            draft.updated_at = utc_now()
            self._write_json_atomic(path, draft.model_dump(mode="json"))
        return draft

    def load_draft(self, draft_id: str) -> DefinitionDraft | None:
        path = self.drafts_root / self._safe_id(draft_id) / "draft.json"
        if not path.exists():
            return None
        return DefinitionDraft.model_validate_json(path.read_text(encoding="utf-8"))

    def list_drafts(self) -> list[DefinitionDraft]:
        drafts: list[DefinitionDraft] = []
        for path in self.drafts_root.glob("*/draft.json"):
            try:
                drafts.append(DefinitionDraft.model_validate_json(path.read_text(encoding="utf-8")))
            except Exception:
                continue
        return sorted(drafts, key=lambda item: item.updated_at, reverse=True)

    def delete_draft(self, draft_id: str) -> bool:
        with self._lock:
            path = self.drafts_root / self._safe_id(draft_id)
            if not path.exists():
                return False
            shutil.rmtree(path)
            self.audit("draft.deleted", draft_id, None, "success")
            return True

    def list_definitions(self) -> list[DefinitionRecord]:
        index = self._read_index()
        return [DefinitionRecord.model_validate(item) for item in index["definitions"].values()]

    def load_definition(self, definition_id: str) -> DefinitionRecord | None:
        raw = self._read_index()["definitions"].get(self._safe_id(definition_id))
        return DefinitionRecord.model_validate(raw) if raw else None

    def load_version(self, definition_id: str, version: int | None = None) -> dict[str, Any]:
        record = self.load_definition(definition_id)
        if record is None:
            raise FileNotFoundError(f"Definition not found: {definition_id}")
        selected = version or record.current_version
        root = self.agents_root if record.kind == "agent" else self.teams_root
        path = root / record.id / "versions" / str(selected) / "snapshot.json"
        if not path.exists():
            raise FileNotFoundError(f"Version not found: {definition_id}@{selected}")
        return json.loads(path.read_text(encoding="utf-8"))

    def list_versions(self, definition_id: str) -> list[dict[str, Any]]:
        record = self.load_definition(definition_id)
        if record is None:
            raise FileNotFoundError(f"Definition not found: {definition_id}")
        root = self.agents_root if record.kind == "agent" else self.teams_root
        versions = []
        for path in sorted((root / record.id / "versions").glob("*/snapshot.json"), key=lambda item: int(item.parent.name), reverse=True):
            snapshot = json.loads(path.read_text(encoding="utf-8"))
            versions.append({
                "version": int(path.parent.name),
                "published_at": snapshot["published_at"],
                "content_hash": snapshot["content_hash"],
                "created_by": snapshot.get("created_by", "local-user"),
            })
        return versions

    def publish(self, draft: DefinitionDraft, content: dict[str, Any], yaml_text: str, idempotency_key: str) -> DefinitionRecord:
        with self._lock:
            index = self._read_index()
            existing_key = index["published_keys"].get(idempotency_key)
            if existing_key:
                record = index["definitions"].get(existing_key)
                if record:
                    return DefinitionRecord.model_validate(record)
            definition_id = self._safe_id(str(content["id"]))
            raw_record = index["definitions"].get(definition_id)
            if raw_record and raw_record["kind"] != draft.kind:
                raise DefinitionConflictError(f"Definition id is already used by another kind: {definition_id}")
            version = int(raw_record["current_version"]) + 1 if raw_record else 1
            root = self.agents_root if draft.kind == "agent" else self.teams_root
            version_dir = root / definition_id / "versions" / str(version)
            if version_dir.exists():
                raise DefinitionConflictError(f"Version already exists: {definition_id}@{version}")
            staging = version_dir.parent / f".{version}.staging-{uuid.uuid4().hex}"
            staging.mkdir(parents=True)
            published_at = utc_now()
            snapshot_content = json.loads(json.dumps(content, ensure_ascii=False))
            digest = hashlib.sha256(json.dumps(snapshot_content, sort_keys=True, ensure_ascii=False).encode("utf-8")).hexdigest()
            snapshot = {
                "schema_version": 1,
                "kind": draft.kind,
                "id": definition_id,
                "version": version,
                "content": snapshot_content,
                "yaml": yaml_text,
                "created_by": draft.created_by,
                "published_at": published_at,
                "content_hash": digest,
            }
            try:
                self._write_json_atomic(staging / "snapshot.json", snapshot)
                (staging / ("agent.yaml" if draft.kind == "agent" else "team.yaml")).write_text(yaml_text, encoding="utf-8")
                if draft.kind == "agent":
                    (staging / "system-prompt.md").write_text(str(content["system_prompt"]), encoding="utf-8")
                    schema = content.get("output", {}).get("schema")
                    if schema:
                        self._write_json_atomic(staging / "output-schema.json", schema)
                os.replace(staging, version_dir)
            except Exception:
                shutil.rmtree(staging, ignore_errors=True)
                raise
            now = utc_now()
            record = DefinitionRecord(
                id=definition_id,
                kind=draft.kind,
                name=str(content["name"]),
                description=str(content.get("description", "")),
                capabilities=list(content.get("capabilities", [])),
                owner=draft.created_by,
                status=DefinitionStatus.active,
                current_version=version,
                created_at=raw_record.get("created_at", now) if raw_record else now,
                updated_at=now,
            )
            try:
                index["definitions"][definition_id] = record.model_dump(mode="json")
                index["published_keys"][idempotency_key] = definition_id
                self._write_json_atomic(self.index_path, index)
            except Exception:
                shutil.rmtree(version_dir, ignore_errors=True)
                raise
            self.audit("definition.published", definition_id, version, "success")
            return record

    def set_status(self, definition_id: str, status: DefinitionStatus) -> DefinitionRecord:
        with self._lock:
            index = self._read_index()
            raw = index["definitions"].get(self._safe_id(definition_id))
            if raw is None:
                raise FileNotFoundError(f"Definition not found: {definition_id}")
            raw["status"] = status.value
            raw["updated_at"] = utc_now()
            self._write_json_atomic(self.index_path, index)
            self.audit(f"definition.{status.value}", definition_id, raw["current_version"], "success")
            return DefinitionRecord.model_validate(raw)

    def audit(self, action: str, target: str, version: int | None, result: str) -> None:
        event = {"action": action, "target": target, "version": version, "actor": "local-user", "result": result, "timestamp": utc_now()}
        with self.audit_path.open("a", encoding="utf-8") as handle:
            handle.write(json.dumps(event, ensure_ascii=False) + "\n")
