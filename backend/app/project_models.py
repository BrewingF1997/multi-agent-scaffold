from __future__ import annotations

from enum import Enum
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from app.models import RunStatus, utc_now


class StackType(str, Enum):
    frontend = "frontend"
    backend = "backend"
    database = "database"


class FrontendConfig(BaseModel):
    technology: Literal["Vue 3", "React", "Angular", "Other"]
    custom_technology: str | None = Field(default=None, max_length=100)
    subdirectory: str = "frontend"

    @model_validator(mode="after")
    def require_custom_technology(self) -> "FrontendConfig":
        if self.technology == "Other" and not (self.custom_technology or "").strip():
            raise ValueError("Custom frontend technology is required")
        return self


class BackendConfig(BaseModel):
    technology: Literal["Spring Boot", "FastAPI", "NestJS", "Other"]
    custom_technology: str | None = Field(default=None, max_length=100)
    subdirectory: str = "backend"

    @model_validator(mode="after")
    def require_custom_technology(self) -> "BackendConfig":
        if self.technology == "Other" and not (self.custom_technology or "").strip():
            raise ValueError("Custom backend technology is required")
        return self


class DatabaseConfigInput(BaseModel):
    type: Literal["MySQL", "PostgreSQL", "SQL Server", "SQLite", "Other"]
    host: str = Field(default="localhost", max_length=255)
    port: int = Field(default=3306, ge=1, le=65535)
    database_name: str = Field(default="", max_length=128)
    username: str = Field(default="", max_length=128)
    password: str | None = Field(default=None, max_length=1024)
    parameters: dict[str, str] = Field(default_factory=dict)
    ssl: bool = False


class DatabaseConfig(BaseModel):
    type: str
    host: str
    port: int
    database_name: str
    username: str
    parameters: dict[str, str] = Field(default_factory=dict)
    ssl: bool = False
    credential_configured: bool = False


class ProjectUpsert(BaseModel):
    owner: str = Field(min_length=1, max_length=100)
    name: str = Field(min_length=1, max_length=100)
    description: str = Field(default="", max_length=2000)
    root_path: str = Field(min_length=1, max_length=2048)
    stacks: list[StackType] = Field(min_length=1)
    frontend_config: FrontendConfig | None = None
    backend_config: BackendConfig | None = None
    database_config: DatabaseConfigInput | None = None
    create_directory: bool = False

    @field_validator("owner", "name")
    @classmethod
    def non_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Value must not be blank")
        return value

    @field_validator("stacks")
    @classmethod
    def unique_stacks(cls, value: list[StackType]) -> list[StackType]:
        if len(set(value)) != len(value):
            raise ValueError("Technology stack choices must be unique")
        return value

    @model_validator(mode="after")
    def validate_conditional_configs(self) -> "ProjectUpsert":
        selected = set(self.stacks)
        required = {
            StackType.frontend: self.frontend_config,
            StackType.backend: self.backend_config,
            StackType.database: self.database_config,
        }
        for stack, config in required.items():
            if stack in selected and config is None:
                raise ValueError(f"{stack.value}_config is required when {stack.value} is selected")
        return self


class Project(BaseModel):
    id: str
    owner: str
    name: str
    description: str = ""
    root_path: str
    stacks: list[StackType]
    frontend_config: FrontendConfig | None = None
    backend_config: BackendConfig | None = None
    database_config: DatabaseConfig | None = None
    created_at: str = Field(default_factory=utc_now)
    updated_at: str = Field(default_factory=utc_now)


class TaskType(str, Enum):
    initialization = "initialization"
    feature = "feature"
    change = "change"


class ProjectTaskStatus(str, Enum):
    draft = "draft"
    planning = "planning"
    ready = "ready"
    queued = "queued"
    running = "running"
    completed = "completed"
    failed = "failed"
    cancelled = "cancelled"


class TaskCreate(BaseModel):
    name: str = Field(min_length=1, max_length=150)
    type: TaskType
    requirement_text: str = Field(default="", max_length=100_000)

    @field_validator("name")
    @classmethod
    def task_name_not_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Task name must not be blank")
        return value


class TaskAttachment(BaseModel):
    id: str
    original_name: str
    stored_name: str
    media_type: str
    size: int
    sha256: str
    extracted_text_path: str
    created_at: str = Field(default_factory=utc_now)


class RiskLevel(str, Enum):
    low = "low"
    medium = "medium"
    high = "high"


class PlanStep(BaseModel):
    id: str = Field(pattern=r"^[a-z0-9][a-z0-9_-]{0,63}$")
    title: str = Field(min_length=1, max_length=150)
    description: str = Field(default="", max_length=4000)
    agent_id: str = Field(min_length=1, max_length=100)
    depends_on: list[str] = Field(default_factory=list)
    working_directory: str = Field(
        default=".",
        max_length=1024,
        description="Directory relative to the project root. Use '.' for the project root; absolute paths and '..' are forbidden.",
    )
    inputs: dict[str, Any] = Field(default_factory=dict)
    expected_artifacts: list[str] = Field(
        default_factory=list,
        description="Artifact paths relative to the project root. Absolute paths and '..' are forbidden.",
    )
    risk_level: RiskLevel = RiskLevel.low
    selected_by_default: bool = True


class ExecutionPlan(BaseModel):
    version: int = Field(default=1, ge=1)
    summary: str = Field(min_length=1, max_length=4000)
    assumptions: list[str] = Field(default_factory=list)
    risks: list[str] = Field(default_factory=list)
    steps: list[PlanStep] = Field(min_length=1)
    generated_model: str = "mock"
    generated_at: str = Field(default_factory=utc_now)


class ProjectTask(BaseModel):
    id: str
    project_id: str
    name: str
    type: TaskType
    requirement_text: str = ""
    status: ProjectTaskStatus = ProjectTaskStatus.draft
    attachments: list[TaskAttachment] = Field(default_factory=list)
    plan: ExecutionPlan | None = None
    latest_run_id: str | None = None
    created_by: str = "Local user"
    created_at: str = Field(default_factory=utc_now)
    updated_at: str = Field(default_factory=utc_now)
    started_at: str | None = None
    completed_at: str | None = None


class ProjectRun(BaseModel):
    id: str
    project_id: str
    task_id: str
    orchestrator_run_id: str
    plan_snapshot: ExecutionPlan
    selected_step_ids: list[str]
    status: RunStatus = RunStatus.pending
    created_at: str = Field(default_factory=utc_now)
    completed_at: str | None = None


class Page(BaseModel):
    items: list[Any]
    total: int
    page: int
    page_size: int


class PathValidationRequest(BaseModel):
    root_path: str
    frontend_subdirectory: str | None = None
    backend_subdirectory: str | None = None
    create: bool = False


class ExecutePlanRequest(BaseModel):
    selected_step_ids: list[str] = Field(min_length=1)
    confirm_high_risk: bool = False


class RetryRunRequest(BaseModel):
    confirm_high_risk: bool = False
