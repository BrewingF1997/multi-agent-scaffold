from __future__ import annotations

import re
from enum import Enum
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.models import utc_now


IDENTIFIER = re.compile(r"^[a-z][a-z0-9_]{2,63}$")
TASK_IDENTIFIER = re.compile(r"^[a-z][a-z0-9_-]{1,63}$")


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True, serialize_by_alias=True)


class DraftStatus(str, Enum):
    generating = "generating"
    draft = "draft"
    invalid = "invalid"
    testing = "testing"
    ready = "ready"


class DefinitionStatus(str, Enum):
    active = "active"
    disabled = "disabled"
    archived = "archived"


class ModelSpec(StrictModel):
    provider: Literal["inherit"] = "inherit"
    name: Literal["inherit"] = "inherit"
    temperature: float = Field(default=0.2, ge=0, le=1)
    max_output_tokens: int = Field(default=4096, ge=128, le=32_768)


class InputSpec(StrictModel):
    type: Literal["text"] = "text"
    max_length: int = Field(default=20_000, ge=1, le=100_000)


class OutputSpec(StrictModel):
    format: Literal["markdown", "text", "json"] = "markdown"
    artifact_name: str = Field(default="result.md", min_length=1, max_length=100)
    output_schema: dict[str, Any] | None = Field(default=None, alias="schema", serialization_alias="schema")

    @field_validator("artifact_name")
    @classmethod
    def safe_artifact_name(cls, value: str) -> str:
        if "/" in value or "\\" in value or value in {".", ".."}:
            raise ValueError("artifact_name must be a filename without a path")
        return value


class ToolSpec(StrictModel):
    allow: list[str] = Field(default_factory=list, max_length=20)


class RuntimeSpec(StrictModel):
    timeout_seconds: int = Field(default=120, ge=5, le=600)
    max_retries: int = Field(default=1, ge=0, le=3)


class AgentDraftContent(StrictModel):
    id: str
    name: str = Field(min_length=1, max_length=100)
    role: str = Field(min_length=1, max_length=100)
    description: str = Field(min_length=1, max_length=500)
    capabilities: list[str] = Field(default_factory=list, max_length=12)
    system_prompt: str = Field(min_length=20, max_length=30_000)
    model: ModelSpec = Field(default_factory=ModelSpec)
    input: InputSpec = Field(default_factory=InputSpec)
    output: OutputSpec = Field(default_factory=OutputSpec)
    tools: ToolSpec = Field(default_factory=ToolSpec)
    runtime: RuntimeSpec = Field(default_factory=RuntimeSpec)

    @field_validator("id")
    @classmethod
    def valid_id(cls, value: str) -> str:
        if not IDENTIFIER.fullmatch(value):
            raise ValueError("id must contain lowercase letters, numbers, and underscores")
        return value

    @field_validator("capabilities")
    @classmethod
    def clean_capabilities(cls, values: list[str]) -> list[str]:
        result = [value.strip() for value in values if value.strip()]
        if len(result) != len(set(result)):
            raise ValueError("capabilities must be unique")
        return result


class TeamMember(StrictModel):
    alias: str
    agent_id: str
    agent_version: int = Field(ge=1)

    @field_validator("alias", "agent_id")
    @classmethod
    def valid_id(cls, value: str) -> str:
        if not IDENTIFIER.fullmatch(value):
            raise ValueError("must contain lowercase letters, numbers, and underscores")
        return value


class TeamTask(StrictModel):
    id: str
    member: str
    description: str = Field(default="", max_length=500)
    depends_on: list[str] = Field(default_factory=list)
    input_from: dict[str, str] = Field(default_factory=dict)

    @field_validator("id")
    @classmethod
    def valid_task_id(cls, value: str) -> str:
        if not TASK_IDENTIFIER.fullmatch(value):
            raise ValueError("task id contains unsupported characters")
        return value


class TeamDraftContent(StrictModel):
    id: str
    name: str = Field(min_length=1, max_length=100)
    description: str = Field(min_length=1, max_length=500)
    capabilities: list[str] = Field(default_factory=list, max_length=12)
    members: list[TeamMember] = Field(min_length=2, max_length=10)
    tasks: list[TeamTask] = Field(min_length=1, max_length=20)
    final_task: str

    @field_validator("id")
    @classmethod
    def valid_id(cls, value: str) -> str:
        if not IDENTIFIER.fullmatch(value):
            raise ValueError("id must contain lowercase letters, numbers, and underscores")
        return value

    @model_validator(mode="after")
    def validate_graph_shape(self) -> "TeamDraftContent":
        aliases = [member.alias for member in self.members]
        if len(aliases) != len(set(aliases)):
            raise ValueError("member aliases must be unique")
        task_ids = [task.id for task in self.tasks]
        if len(task_ids) != len(set(task_ids)):
            raise ValueError("task ids must be unique")
        ids = set(task_ids)
        alias_set = set(aliases)
        for task in self.tasks:
            if task.member not in alias_set:
                raise ValueError(f"task {task.id} uses unknown member {task.member}")
            missing = set(task.depends_on) - ids
            if missing:
                raise ValueError(f"task {task.id} has unknown dependencies: {sorted(missing)}")
            invalid_sources = set(task.input_from.values()) - set(task.depends_on)
            if invalid_sources:
                raise ValueError(f"task {task.id} input_from must reference dependencies: {sorted(invalid_sources)}")
        if self.final_task not in ids:
            raise ValueError("final_task does not exist")
        indegree = {task.id: len(task.depends_on) for task in self.tasks}
        dependents = {task.id: [] for task in self.tasks}
        for task in self.tasks:
            for dependency in task.depends_on:
                dependents[dependency].append(task.id)
        queue = [task_id for task_id, degree in indegree.items() if degree == 0]
        visited = 0
        while queue:
            current = queue.pop(0)
            visited += 1
            for dependent in dependents[current]:
                indegree[dependent] -= 1
                if indegree[dependent] == 0:
                    queue.append(dependent)
        if visited != len(self.tasks):
            raise ValueError("team task graph contains a cycle")
        return self


class DraftCreate(StrictModel):
    kind: Literal["agent", "team"]
    requirement: str = Field(min_length=10, max_length=20_000)
    name: str | None = Field(default=None, max_length=100)
    target_users: str = Field(default="", max_length=500)
    expected_input: str = Field(default="", max_length=2_000)
    expected_output: str = Field(default="", max_length=2_000)
    rules: str = Field(default="", max_length=5_000)
    requested_tools: list[str] = Field(default_factory=list, max_length=20)
    reuse_existing: bool = True


class DraftPatch(StrictModel):
    content: dict[str, Any] | None = None
    yaml_text: str | None = Field(default=None, max_length=100_000)

    @model_validator(mode="after")
    def has_update(self) -> "DraftPatch":
        if self.content is None and self.yaml_text is None:
            raise ValueError("content or yaml_text is required")
        return self


class DefinitionDraft(BaseModel):
    id: str
    kind: Literal["agent", "team"]
    requirement: DraftCreate
    content: dict[str, Any] | None = None
    yaml_text: str = ""
    status: DraftStatus = DraftStatus.draft
    validation_errors: list[dict[str, str]] = Field(default_factory=list)
    created_by: str = "local-user"
    created_at: str = Field(default_factory=utc_now)
    updated_at: str = Field(default_factory=utc_now)
    events: list[dict[str, Any]] = Field(default_factory=list)
    published_definition_id: str | None = None
    published_version: int | None = None
    publish_key: str | None = None
    base_definition_id: str | None = None


class CatalogItem(BaseModel):
    id: str
    kind: Literal["agent", "team"]
    name: str
    role: str = ""
    description: str = ""
    capabilities: list[str] = Field(default_factory=list)
    source: Literal["builtin", "user", "draft"]
    status: str
    current_version: int | None = None
    created_by: str = "system"
    updated_at: str = ""
    can_run: bool = False
    can_edit: bool = False
    can_create_version: bool = False
    can_disable: bool = False
    can_archive: bool = False


class DefinitionRecord(BaseModel):
    id: str
    kind: Literal["agent", "team"]
    name: str
    description: str = ""
    capabilities: list[str] = Field(default_factory=list)
    owner: str = "local-user"
    visibility: Literal["private", "workspace"] = "workspace"
    status: DefinitionStatus = DefinitionStatus.active
    current_version: int = 1
    created_at: str = Field(default_factory=utc_now)
    updated_at: str = Field(default_factory=utc_now)


class TestRunRequest(StrictModel):
    input: str = Field(min_length=1, max_length=20_000)


class PublishRequest(StrictModel):
    confirmation: bool
    idempotency_key: str = Field(min_length=8, max_length=100)
