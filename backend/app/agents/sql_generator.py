from __future__ import annotations

import re

from app.agents.base import AgentContext, AgentResult, BaseAgent


class SqlGeneratorAgent(BaseAgent):
    id = "sql_generator"
    role = "SQL Generator"
    description = "Turn software designs or data requirements into executable MySQL schemas."

    async def run(self, context: AgentContext) -> AgentResult:
        design = context.inputs.get("design_document", context.user_prompt).strip()
        if not design:
            raise ValueError("The software design document is required")

        if self.llm.is_mock:
            output = self._mock_sql()
        else:
            output = await self.llm.complete(
                "You are a database engineer. Convert the supplied software design into a "
                "MySQL 8 schema. Return executable SQL only. Include primary keys, foreign "
                "keys, useful indexes, timestamps, and safe IF NOT EXISTS clauses.",
                design,
            )
            output = self._strip_fence(output)

        if "create table" not in output.lower():
            raise ValueError("SQL agent did not produce a CREATE TABLE statement")
        self.write_artifact(context, "schema.sql", output)
        return AgentResult(output=output, artifact_name="schema.sql")

    @staticmethod
    def _strip_fence(value: str) -> str:
        match = re.fullmatch(r"```(?:sql)?\s*(.*?)\s*```", value.strip(), flags=re.DOTALL | re.IGNORECASE)
        return match.group(1).strip() if match else value.strip()

    @staticmethod
    def _mock_sql() -> str:
        return """CREATE TABLE IF NOT EXISTS projects (
    id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
    requirement TEXT NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'created',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS design_documents (
    id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
    project_id BIGINT UNSIGNED NOT NULL,
    content MEDIUMTEXT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_design_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    INDEX idx_design_project (project_id)
);

CREATE TABLE IF NOT EXISTS sql_artifacts (
    id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
    design_document_id BIGINT UNSIGNED NOT NULL,
    sql_content MEDIUMTEXT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_sql_design FOREIGN KEY (design_document_id) REFERENCES design_documents(id) ON DELETE CASCADE,
    INDEX idx_sql_design (design_document_id)
);
"""
