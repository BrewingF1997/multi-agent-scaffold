from __future__ import annotations

from app.agents.base import AgentContext, AgentResult, BaseAgent


class ProjectWorkerAgent(BaseAgent):
    def __init__(self, llm, agent_id: str, role: str, description: str) -> None:
        super().__init__(llm)
        self.id = agent_id
        self.role = role
        self.description = description

    async def run(self, context: AgentContext) -> AgentResult:
        upstream = "\n\n".join(value for value in context.inputs.values() if value)
        if self.llm.is_mock:
            output = (
                f"# {self.role} execution report\n\n"
                f"Task: `{context.task_id}`\n\n"
                f"Requirement:\n{context.user_prompt.strip()}\n\n"
                f"Upstream context received: {'yes' if upstream else 'no'}.\n"
                "The mock runtime records a deterministic implementation checkpoint without executing shell commands."
            )
        else:
            output = await self.llm.complete(
                f"You are the {self.role} in a controlled software delivery workflow. "
                "Produce a concise implementation report in Markdown. Do not emit shell commands, secrets, "
                "or claim that unverified actions were completed.",
                f"Requirement:\n{context.user_prompt}\n\nTrusted upstream results:\n{upstream[:30000]}",
            )
        artifact_name = f"{context.task_id}-report.md"
        self.write_artifact(context, artifact_name, output)
        return AgentResult(output=output, artifact_name=artifact_name)
