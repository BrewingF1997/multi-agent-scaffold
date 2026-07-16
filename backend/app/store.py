from __future__ import annotations

import json
import mimetypes
import shutil
import threading
from pathlib import Path

from sqlalchemy import delete, func, insert, select, update

from app.database import Database, run_artifacts, run_events, runs
from app.models import RunEvent, RunState


class RunStore:
    def __init__(self, database: Database | Path, artifact_root: Path | None = None) -> None:
        if isinstance(database, Path):
            root = database
            database = Database(f"sqlite+pysqlite:///{(root.parent / 'app.db').as_posix()}")
        else:
            root = artifact_root or Path(".data/run-cache")
        self.database = database
        self.root = root
        self.root.mkdir(parents=True, exist_ok=True)
        self._write_lock = threading.RLock()
        self._migrate_legacy_files()

    def run_dir(self, run_id: str) -> Path:
        if not run_id or Path(run_id).name != run_id:
            raise ValueError("Invalid run id")
        return self.root / run_id

    def artifact_dir(self, run_id: str) -> Path:
        path = self.run_dir(run_id) / "artifacts"
        path.mkdir(parents=True, exist_ok=True)
        return path

    def create(self, run: RunState) -> None:
        payload = run.model_dump_json()
        with self.database.begin() as connection:
            connection.execute(insert(runs).values(
                id=run.id,
                preset=run.preset,
                status=run.status.value,
                created_at=run.created_at,
                payload=payload,
            ))
        self.artifact_dir(run.id)

    def save(self, run: RunState) -> None:
        with self.database.begin() as connection:
            result = connection.execute(update(runs).where(runs.c.id == run.id).values(
                preset=run.preset,
                status=run.status.value,
                created_at=run.created_at,
                payload=run.model_dump_json(),
            ))
            if result.rowcount == 0:
                raise FileNotFoundError(f"Run not found: {run.id}")

    def load(self, run_id: str) -> RunState | None:
        if not run_id or Path(run_id).name != run_id:
            raise ValueError("Invalid run id")
        with self.database.connect() as connection:
            payload = connection.execute(select(runs.c.payload).where(runs.c.id == run_id)).scalar_one_or_none()
        return RunState.model_validate_json(payload) if payload else None

    def list(self, limit: int = 50) -> list[RunState]:
        with self.database.connect() as connection:
            payloads = connection.execute(
                select(runs.c.payload).order_by(runs.c.created_at.desc()).limit(limit)
            ).scalars().all()
        return [RunState.model_validate_json(payload) for payload in payloads]

    def delete(self, run_id: str) -> bool:
        with self.database.begin() as connection:
            result = connection.execute(delete(runs).where(runs.c.id == run_id))
        directory = self.run_dir(run_id)
        if directory.exists():
            shutil.rmtree(directory)
        return bool(result.rowcount)

    def append_event(self, event: RunEvent) -> None:
        with self._write_lock, self.database.begin() as connection:
            connection.execute(select(runs.c.id).where(runs.c.id == event.run_id).with_for_update()).scalar_one()
            last_index = connection.execute(
                select(func.max(run_events.c.event_index)).where(run_events.c.run_id == event.run_id)
            ).scalar_one()
            connection.execute(insert(run_events).values(
                run_id=event.run_id,
                event_index=(last_index or 0) + 1,
                event_type=event.type,
                created_at=event.timestamp,
                payload=event.model_dump_json(),
            ))

    def read_events(self, run_id: str, after_index: int = 0) -> list[RunEvent]:
        with self.database.connect() as connection:
            payloads = connection.execute(
                select(run_events.c.payload)
                .where(run_events.c.run_id == run_id, run_events.c.event_index > after_index)
                .order_by(run_events.c.event_index)
            ).scalars().all()
        return [RunEvent.model_validate_json(payload) for payload in payloads]

    def persist_artifact(self, run_id: str, name: str) -> None:
        path = self.artifact_dir(run_id) / self._safe_artifact_name(name)
        if not path.exists():
            raise FileNotFoundError(f"Artifact not found: {name}")
        content = path.read_bytes()
        media_type = mimetypes.guess_type(name)[0] or "application/octet-stream"
        with self.database.begin() as connection:
            existing = connection.execute(select(run_artifacts.c.id).where(
                run_artifacts.c.run_id == run_id,
                run_artifacts.c.name == name,
            )).scalar_one_or_none()
            values = {"media_type": media_type, "content": content}
            if existing is None:
                connection.execute(insert(run_artifacts).values(run_id=run_id, name=name, **values))
            else:
                connection.execute(update(run_artifacts).where(run_artifacts.c.id == existing).values(**values))

    def artifact_path(self, run_id: str, name: str) -> Path:
        name = self._safe_artifact_name(name)
        path = self.artifact_dir(run_id) / name
        with self.database.connect() as connection:
            content = connection.execute(select(run_artifacts.c.content).where(
                run_artifacts.c.run_id == run_id,
                run_artifacts.c.name == name,
            )).scalar_one_or_none()
        if content is not None and (not path.exists() or path.read_bytes() != content):
            path.write_bytes(content)
        return path

    def artifact_exists(self, run_id: str, name: str) -> bool:
        with self.database.connect() as connection:
            return connection.execute(select(run_artifacts.c.id).where(
                run_artifacts.c.run_id == run_id,
                run_artifacts.c.name == name,
            )).scalar_one_or_none() is not None

    @staticmethod
    def _safe_artifact_name(name: str) -> str:
        if not name or Path(name).name != name:
            raise ValueError("Invalid artifact name")
        return name

    def _migrate_legacy_files(self) -> None:
        for directory in self.root.iterdir():
            state_path = directory / "run.json"
            if not directory.is_dir() or not state_path.exists():
                continue
            try:
                run = RunState.model_validate_json(state_path.read_text(encoding="utf-8"))
                if self.load(run.id) is None:
                    self.create(run)
                events_path = directory / "events.jsonl"
                if events_path.exists() and not self.read_events(run.id):
                    for line in events_path.read_text(encoding="utf-8").splitlines():
                        if line.strip():
                            self.append_event(RunEvent.model_validate_json(line))
                artifact_directory = directory / "artifacts"
                if artifact_directory.exists():
                    for artifact in artifact_directory.iterdir():
                        if artifact.is_file() and not self.artifact_exists(run.id, artifact.name):
                            self.persist_artifact(run.id, artifact.name)
            except Exception:
                # A malformed legacy record must not prevent the database-backed app from starting.
                continue
