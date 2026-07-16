from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from pathlib import Path

from app.llm import LLMClient


@dataclass(frozen=True)
class AgentContext:
    run_id: str
    task_id: str
    user_prompt: str
    inputs: dict[str, str] = field(default_factory=dict)
    artifact_dir: Path = Path(".")


@dataclass(frozen=True)
class AgentResult:
    output: str
    artifact_name: str


class BaseAgent(ABC):
    id: str
    role: str
    description: str = ""

    def __init__(self, llm: LLMClient) -> None:
        self.llm = llm

    @abstractmethod
    async def run(self, context: AgentContext) -> AgentResult:
        raise NotImplementedError

    @staticmethod
    def write_artifact(context: AgentContext, name: str, content: str) -> Path:
        if Path(name).name != name:
            raise ValueError("Artifact name must not contain a path")
        target = context.artifact_dir / name
        target.write_text(content, encoding="utf-8")
        return target
