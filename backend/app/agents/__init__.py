from app.agents.base import BaseAgent
from app.agents.software_design import SoftwareDesignAgent
from app.agents.sql_generator import SqlGeneratorAgent
from app.agents.project_worker import ProjectWorkerAgent
from app.agents.agent_architect import AgentArchitect
from app.llm import LLMClient


def build_agent_registry(llm: LLMClient) -> dict[str, BaseAgent]:
    agents: list[BaseAgent] = [
        SoftwareDesignAgent(llm),
        SqlGeneratorAgent(llm),
        AgentArchitect(llm),
        ProjectWorkerAgent(llm, "backend_engineer", "Backend Engineer", "Implement and validate backend changes."),
        ProjectWorkerAgent(llm, "frontend_engineer", "Frontend Engineer", "Implement and validate frontend changes."),
        ProjectWorkerAgent(llm, "quality_engineer", "Quality Engineer", "Run controlled verification and summarize results."),
        ProjectWorkerAgent(llm, "project_reporter", "Delivery Reporter", "Summarize artifacts, risks, and follow-up work."),
    ]
    return {agent.id: agent for agent in agents}


__all__ = ["BaseAgent", "build_agent_registry"]
