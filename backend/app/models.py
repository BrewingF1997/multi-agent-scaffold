from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from typing import Any

from pydantic import BaseModel, Field


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


class TaskStatus(str, Enum):
    pending = "pending"
    waiting = "waiting"
    queued = "queued"
    running = "running"
    completed = "completed"
    failed = "failed"
    blocked = "blocked"
    cancelled = "cancelled"
    skipped = "skipped"


class RunStatus(str, Enum):
    pending = "pending"
    queued = "queued"
    running = "running"
    completed = "completed"
    failed = "failed"
    cancelled = "cancelled"


class TaskSpec(BaseModel):
    id: str
    agent_id: str
    description: str = ""
    depends_on: list[str] = Field(default_factory=list)
    input_from: dict[str, str] = Field(default_factory=dict)


class PresetSpec(BaseModel):
    name: str
    title: str
    description: str = ""
    tasks: list[TaskSpec]


class TaskState(BaseModel):
    id: str
    agent_id: str
    description: str = ""
    depends_on: list[str] = Field(default_factory=list)
    input_from: dict[str, str] = Field(default_factory=dict)
    status: TaskStatus = TaskStatus.pending
    output: str | None = None
    artifact: str | None = None
    error: str | None = None
    started_at: str | None = None
    completed_at: str | None = None


class RunState(BaseModel):
    id: str
    preset: str
    prompt: str
    status: RunStatus = RunStatus.pending
    tasks: list[TaskState]
    final_output: str | None = None
    error: str | None = None
    created_at: str = Field(default_factory=utc_now)
    completed_at: str | None = None
    final_task_id: str | None = None
    config_snapshot: dict[str, Any] | None = None


class RunEvent(BaseModel):
    type: str
    run_id: str
    task_id: str | None = None
    agent_id: str | None = None
    data: dict[str, Any] = Field(default_factory=dict)
    timestamp: str = Field(default_factory=utc_now)


class CreateRunRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=20_000)
    preset: str = "test"


class CreateRunResponse(BaseModel):
    id: str
    preset: str
    status: RunStatus
