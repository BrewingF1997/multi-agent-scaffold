from __future__ import annotations

import json

from app.agents.base import AgentContext, AgentResult, BaseAgent


class AgentArchitect(BaseAgent):
    id = "agent_architect"
    role = "Agent Architect"
    description = "Transforms a requirement into a strict declarative Agent or Team draft."

    async def run(self, context: AgentContext) -> AgentResult:
        if self.llm.is_mock:
            output = json.dumps({"kind": "draft", "requirement": context.user_prompt}, ensure_ascii=False)
        else:
            output = await self.llm.complete(
                "Return strict JSON only. Never emit code, shell commands, credentials, or permissions.",
                context.user_prompt,
            )
        name = "agent-draft.json"
        self.write_artifact(context, name, output)
        return AgentResult(output=output, artifact_name=name)

