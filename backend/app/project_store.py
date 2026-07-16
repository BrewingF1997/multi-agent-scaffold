from __future__ import annotations

import json
from pathlib import Path

from sqlalchemy import delete, insert, select, update

from app.database import Database, project_runs, project_tasks, projects, task_attachments
from app.project_models import Project, ProjectRun, ProjectTask, TaskAttachment


class ProjectStore:
    def __init__(self, database: Database | Path, legacy_root: Path | None = None) -> None:
        if isinstance(database, Path):
            root = database
            database = Database(f"sqlite+pysqlite:///{(root.parent / 'app.db').as_posix()}")
        else:
            root = legacy_root or Path(".data/projects")
        self.database = database
        self.root = root
        self.root.mkdir(parents=True, exist_ok=True)
        self._migrate_legacy_files()

    @staticmethod
    def _safe_id(value: str) -> str:
        if not value or Path(value).name != value:
            raise ValueError("Invalid resource id")
        return value

    def project_dir(self, project_id: str) -> Path:
        return self.root / self._safe_id(project_id)

    def task_dir(self, project_id: str, task_id: str) -> Path:
        return self.project_dir(project_id) / "tasks" / self._safe_id(task_id)

    def create_project(self, project: Project) -> None:
        with self.database.begin() as connection:
            connection.execute(insert(projects).values(**self._project_values(project)))

    def save_project(self, project: Project) -> None:
        with self.database.begin() as connection:
            result = connection.execute(update(projects).where(projects.c.id == project.id).values(**self._project_values(project)))
            if result.rowcount == 0:
                raise FileNotFoundError("Project not found")

    def load_project(self, project_id: str) -> Project | None:
        self._safe_id(project_id)
        with self.database.connect() as connection:
            payload = connection.execute(select(projects.c.payload).where(projects.c.id == project_id)).scalar_one_or_none()
        return Project.model_validate_json(payload) if payload else None

    def list_projects(self) -> list[Project]:
        with self.database.connect() as connection:
            payloads = connection.execute(select(projects.c.payload).order_by(projects.c.updated_at.desc())).scalars().all()
        return [Project.model_validate_json(payload) for payload in payloads]

    def delete_project(self, project_id: str) -> bool:
        with self.database.begin() as connection:
            result = connection.execute(delete(projects).where(projects.c.id == project_id))
        return bool(result.rowcount)

    def save_task(self, task: ProjectTask) -> None:
        values = self._task_values(task)
        with self.database.begin() as connection:
            exists = connection.execute(select(project_tasks.c.id).where(project_tasks.c.id == task.id)).scalar_one_or_none()
            if exists is None:
                connection.execute(insert(project_tasks).values(**values))
            else:
                connection.execute(update(project_tasks).where(project_tasks.c.id == task.id).values(**values))

    def load_task(self, project_id: str, task_id: str) -> ProjectTask | None:
        self._safe_id(project_id)
        self._safe_id(task_id)
        with self.database.connect() as connection:
            payload = connection.execute(select(project_tasks.c.payload).where(
                project_tasks.c.id == task_id,
                project_tasks.c.project_id == project_id,
            )).scalar_one_or_none()
        return ProjectTask.model_validate_json(payload) if payload else None

    def list_tasks(self, project_id: str) -> list[ProjectTask]:
        with self.database.connect() as connection:
            payloads = connection.execute(select(project_tasks.c.payload).where(
                project_tasks.c.project_id == project_id,
            ).order_by(project_tasks.c.created_at.desc())).scalars().all()
        return [ProjectTask.model_validate_json(payload) for payload in payloads]

    def delete_task(self, project_id: str, task_id: str) -> bool:
        with self.database.begin() as connection:
            result = connection.execute(delete(project_tasks).where(
                project_tasks.c.project_id == project_id,
                project_tasks.c.id == task_id,
            ))
        return bool(result.rowcount)

    def save_run(self, run: ProjectRun) -> None:
        values = self._run_values(run)
        with self.database.begin() as connection:
            exists = connection.execute(select(project_runs.c.id).where(project_runs.c.id == run.id)).scalar_one_or_none()
            if exists is None:
                connection.execute(insert(project_runs).values(**values))
            else:
                connection.execute(update(project_runs).where(project_runs.c.id == run.id).values(**values))

    def load_run(self, project_id: str, run_id: str) -> ProjectRun | None:
        with self.database.connect() as connection:
            payload = connection.execute(select(project_runs.c.payload).where(
                project_runs.c.id == run_id,
                project_runs.c.project_id == project_id,
            )).scalar_one_or_none()
        return ProjectRun.model_validate_json(payload) if payload else None

    def list_runs(self, project_id: str) -> list[ProjectRun]:
        with self.database.connect() as connection:
            payloads = connection.execute(select(project_runs.c.payload).where(
                project_runs.c.project_id == project_id,
            ).order_by(project_runs.c.created_at.desc())).scalars().all()
        return [ProjectRun.model_validate_json(payload) for payload in payloads]

    def save_attachment_data(self, project_id: str, task_id: str, attachment: TaskAttachment, content: bytes, extracted_text: str) -> None:
        with self.database.begin() as connection:
            connection.execute(insert(task_attachments).values(
                id=attachment.id,
                project_id=project_id,
                task_id=task_id,
                original_name=attachment.original_name,
                media_type=attachment.media_type,
                size=attachment.size,
                sha256=attachment.sha256,
                created_at=attachment.created_at,
                content=content,
                extracted_text=extracted_text,
            ))

    def read_attachment_text(self, project_id: str, task_id: str, attachment_id: str) -> str | None:
        with self.database.connect() as connection:
            return connection.execute(select(task_attachments.c.extracted_text).where(
                task_attachments.c.id == attachment_id,
                task_attachments.c.project_id == project_id,
                task_attachments.c.task_id == task_id,
            )).scalar_one_or_none()

    def read_attachment_content(self, project_id: str, task_id: str, attachment_id: str) -> bytes | None:
        with self.database.connect() as connection:
            return connection.execute(select(task_attachments.c.content).where(
                task_attachments.c.id == attachment_id,
                task_attachments.c.project_id == project_id,
                task_attachments.c.task_id == task_id,
            )).scalar_one_or_none()

    @staticmethod
    def _project_values(project: Project) -> dict:
        return {"id": project.id, "name": project.name, "owner": project.owner, "created_at": project.created_at, "updated_at": project.updated_at, "payload": project.model_dump_json()}

    @staticmethod
    def _task_values(task: ProjectTask) -> dict:
        return {"id": task.id, "project_id": task.project_id, "name": task.name, "task_type": task.type.value, "status": task.status.value, "created_at": task.created_at, "updated_at": task.updated_at, "payload": task.model_dump_json()}

    @staticmethod
    def _run_values(run: ProjectRun) -> dict:
        return {"id": run.id, "project_id": run.project_id, "task_id": run.task_id, "orchestrator_run_id": run.orchestrator_run_id, "status": run.status.value, "created_at": run.created_at, "payload": run.model_dump_json()}

    def _migrate_legacy_files(self) -> None:
        for directory in self.root.iterdir():
            project_path = directory / "project.json"
            if not directory.is_dir() or not project_path.exists():
                continue
            try:
                project = Project.model_validate_json(project_path.read_text(encoding="utf-8"))
                if self.load_project(project.id) is None:
                    self.create_project(project)
                task_root = directory / "tasks"
                if task_root.exists():
                    for task_directory in task_root.iterdir():
                        task_path = task_directory / "task.json"
                        if not task_path.exists():
                            continue
                        task = ProjectTask.model_validate_json(task_path.read_text(encoding="utf-8"))
                        self.save_task(task)
                        for attachment in task.attachments:
                            if self.read_attachment_text(project.id, task.id, attachment.id) is not None:
                                continue
                            stored = task_directory / "attachments" / attachment.stored_name
                            extracted = task_directory / attachment.extracted_text_path
                            if stored.exists() and extracted.exists():
                                self.save_attachment_data(project.id, task.id, attachment, stored.read_bytes(), extracted.read_text(encoding="utf-8"))
                run_root = directory / "project-runs"
                if run_root.exists():
                    for run_directory in run_root.iterdir():
                        run_path = run_directory / "run.json"
                        if run_path.exists():
                            self.save_run(ProjectRun.model_validate_json(run_path.read_text(encoding="utf-8")))
            except Exception:
                continue
