from __future__ import annotations

from app.agents.base import AgentContext, AgentResult, BaseAgent


class SoftwareDesignAgent(BaseAgent):
    id = "software_designer"
    role = "Software Designer"
    description = "Turn product requirements into implementation-ready software designs."

    async def run(self, context: AgentContext) -> AgentResult:
        if self.llm.is_mock:
            output = self._mock_design(context.user_prompt)
        else:
            output = await self.llm.complete(
                "You are a senior software architect. Produce a short, implementation-ready "
                "software design document in Markdown. Include scope, modules, data model, "
                "API outline, and acceptance criteria. Do not include SQL.",
                context.user_prompt,
            )
        self.write_artifact(context, "software-design.md", output)
        return AgentResult(output=output, artifact_name="software-design.md")

    @staticmethod
    def _mock_design(requirement: str) -> str:
        return f"""# Software Design

## Requirement
{requirement.strip()}

## Scope
Build a small web application that accepts the stated requirement and persists its core records.

## Modules
- API: validate requests and expose CRUD endpoints.
- Service: implement business rules and orchestration.
- Repository: persist projects and generated documents.

## Data Model
- `projects`: one record per user request.
- `design_documents`: generated design content linked to a project.
- `sql_artifacts`: generated SQL linked to a design document.

## API Outline
- `POST /projects`: create a project from a requirement.
- `GET /projects/{{id}}`: return project and generated artifacts.

## Acceptance Criteria
- A requirement creates one project.
- Design and SQL artifacts remain traceable to the project.
- Invalid or empty requirements are rejected.
"""
