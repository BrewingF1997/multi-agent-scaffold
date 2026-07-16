from __future__ import annotations

from pathlib import Path

from sqlalchemy import (
    BigInteger,
    Column,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    MetaData,
    String,
    Table,
    Text,
    UniqueConstraint,
    create_engine,
    event,
    text,
)
from sqlalchemy.dialects.mysql import LONGBLOB, LONGTEXT
from sqlalchemy.engine import Connection, Engine, make_url
from sqlalchemy.exc import OperationalError
from sqlalchemy.pool import NullPool


metadata = MetaData()
long_text = Text().with_variant(LONGTEXT(), "mysql")
long_binary = LargeBinary().with_variant(LONGBLOB(), "mysql")

runs = Table(
    "runs",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("preset", String(255), nullable=False),
    Column("status", String(32), nullable=False, index=True),
    Column("created_at", String(40), nullable=False, index=True),
    Column("payload", long_text, nullable=False),
)

run_events = Table(
    "run_events",
    metadata,
    Column("id", BigInteger().with_variant(Integer, "sqlite"), primary_key=True, autoincrement=True),
    Column("run_id", String(64), ForeignKey("runs.id", ondelete="CASCADE"), nullable=False),
    Column("event_index", Integer, nullable=False),
    Column("event_type", String(100), nullable=False, index=True),
    Column("created_at", String(40), nullable=False),
    Column("payload", long_text, nullable=False),
    UniqueConstraint("run_id", "event_index", name="uq_run_event_index"),
)
Index("ix_run_events_run_order", run_events.c.run_id, run_events.c.event_index)

run_artifacts = Table(
    "run_artifacts",
    metadata,
    Column("id", BigInteger().with_variant(Integer, "sqlite"), primary_key=True, autoincrement=True),
    Column("run_id", String(64), ForeignKey("runs.id", ondelete="CASCADE"), nullable=False),
    Column("name", String(255), nullable=False),
    Column("media_type", String(255), nullable=False, default="application/octet-stream"),
    Column("content", long_binary, nullable=False),
    UniqueConstraint("run_id", "name", name="uq_run_artifact_name"),
)

projects = Table(
    "projects",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("name", String(100), nullable=False, index=True),
    Column("owner", String(100), nullable=False, index=True),
    Column("created_at", String(40), nullable=False),
    Column("updated_at", String(40), nullable=False, index=True),
    Column("payload", long_text, nullable=False),
)

project_tasks = Table(
    "project_tasks",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("project_id", String(64), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
    Column("name", String(150), nullable=False, index=True),
    Column("task_type", String(32), nullable=False, index=True),
    Column("status", String(32), nullable=False, index=True),
    Column("created_at", String(40), nullable=False),
    Column("updated_at", String(40), nullable=False),
    Column("payload", long_text, nullable=False),
)
Index("ix_project_tasks_project_created", project_tasks.c.project_id, project_tasks.c.created_at)

project_runs = Table(
    "project_runs",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("project_id", String(64), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
    Column("task_id", String(64), ForeignKey("project_tasks.id", ondelete="CASCADE"), nullable=False),
    Column("orchestrator_run_id", String(64), ForeignKey("runs.id", ondelete="CASCADE"), nullable=False),
    Column("status", String(32), nullable=False, index=True),
    Column("created_at", String(40), nullable=False),
    Column("payload", long_text, nullable=False),
)
Index("ix_project_runs_project_created", project_runs.c.project_id, project_runs.c.created_at)

task_attachments = Table(
    "task_attachments",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("project_id", String(64), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
    Column("task_id", String(64), ForeignKey("project_tasks.id", ondelete="CASCADE"), nullable=False),
    Column("original_name", String(255), nullable=False),
    Column("media_type", String(255), nullable=False),
    Column("size", BigInteger, nullable=False),
    Column("sha256", String(64), nullable=False),
    Column("created_at", String(40), nullable=False),
    Column("content", long_binary, nullable=False),
    Column("extracted_text", long_text, nullable=False),
)
Index("ix_task_attachments_task", task_attachments.c.task_id)


class Database:
    def __init__(self, url: str) -> None:
        self.url = url
        if url.startswith("mysql"):
            self._ensure_mysql_database(url)
        if url.startswith("sqlite"):
            database_path = url.split("///", 1)[-1]
            if database_path and database_path != ":memory:":
                Path(database_path).parent.mkdir(parents=True, exist_ok=True)
        options = {"pool_pre_ping": True, "future": True}
        if url.startswith("sqlite"):
            options["connect_args"] = {"check_same_thread": False}
            options["poolclass"] = NullPool
        self.engine: Engine = create_engine(url, **options)
        if url.startswith("sqlite"):
            event.listen(self.engine, "connect", self._enable_sqlite_foreign_keys)
        metadata.create_all(self.engine)

    @staticmethod
    def _ensure_mysql_database(url: str) -> None:
        parsed = make_url(url)
        database_name = parsed.database or ""
        if not database_name or not database_name.replace("_", "").isalnum():
            raise ValueError("MySQL database name must contain only letters, numbers, and underscores")
        database_engine = create_engine(parsed, pool_pre_ping=True, future=True)
        try:
            with database_engine.connect() as connection:
                connection.execute(text("SELECT 1"))
            return
        except OperationalError as exc:
            error_code = getattr(exc.orig, "args", [None])[0]
            if error_code != 1049:
                raise
        finally:
            database_engine.dispose()
        server_engine = create_engine(parsed.set(database=None), pool_pre_ping=True, future=True)
        try:
            with server_engine.begin() as connection:
                connection.execute(text(f"CREATE DATABASE IF NOT EXISTS `{database_name}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"))
        finally:
            server_engine.dispose()

    @staticmethod
    def _enable_sqlite_foreign_keys(dbapi_connection, _connection_record) -> None:
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    def begin(self):
        return self.engine.begin()

    def connect(self) -> Connection:
        return self.engine.connect()

    def dispose(self) -> None:
        self.engine.dispose()
