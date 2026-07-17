import type { AgentInfo, HealthStatus, PresetSpec, RunState } from "../types/run";
import type { DatabaseConfig, ExecutionPlan, Page, Project, ProjectPayload, ProjectRun, ProjectTask, ProjectTaskStatus, ProjectTaskType, TaskAttachment } from "../types/project";
import type { CatalogItem, DefinitionDraft, DefinitionRecord, DefinitionStatus, DraftRequirement } from "../types/agentBuilder";

async function parseResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    let message = `HTTP ${response.status}`;
    try {
      const body = await response.json() as { detail?: string };
      message = body.detail || message;
    } catch {
      // Keep the HTTP status fallback.
    }
    throw new Error(message);
  }
  return response.json() as Promise<T>;
}

function queryString(values: Record<string, string | number | undefined>): string {
  const params = new URLSearchParams();
  Object.entries(values).forEach(([key, value]) => { if (value !== undefined && value !== "") params.set(key, String(value)); });
  return params.toString();
}

export function createRun(prompt: string, preset = "test"): Promise<{ id: string; preset: string; status: string }> {
  return fetch("/api/runs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, preset }),
  }).then((response) => parseResponse<{ id: string; preset: string; status: string }>(response));
}

export function getRun(runId: string): Promise<RunState> {
  return fetch(`/api/runs/${encodeURIComponent(runId)}`).then((response) => parseResponse<RunState>(response));
}

export function listRuns(limit = 50): Promise<RunState[]> {
  return fetch(`/api/runs?limit=${encodeURIComponent(String(limit))}`).then((response) => parseResponse<RunState[]>(response));
}

export function deleteRun(runId: string): Promise<void> {
  return fetch(`/api/runs/${encodeURIComponent(runId)}`, { method: "DELETE" }).then(async (response) => {
    if (!response.ok) await parseResponse<never>(response);
  });
}

export function listAgents(): Promise<AgentInfo[]> {
  return fetch("/api/agents").then((response) => parseResponse<AgentInfo[]>(response));
}

export function listPresets(): Promise<PresetSpec[]> {
  return fetch("/api/presets").then((response) => parseResponse<PresetSpec[]>(response));
}

export function getHealth(): Promise<HealthStatus> {
  return fetch("/api/health").then((response) => parseResponse<HealthStatus>(response));
}

export function artifactUrl(runId: string, name: string): string {
  return `/api/runs/${encodeURIComponent(runId)}/artifacts/${encodeURIComponent(name)}`;
}

export function listAgentCatalog(): Promise<CatalogItem[]> {
  return fetch("/api/agent-catalog").then((response) => parseResponse<CatalogItem[]>(response));
}

export function createAgentDraft(payload: DraftRequirement): Promise<DefinitionDraft> {
  return fetch("/api/agent-builder/drafts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }).then((response) => parseResponse<DefinitionDraft>(response));
}

export function getAgentDraft(draftId: string): Promise<DefinitionDraft> {
  return fetch(`/api/agent-builder/drafts/${encodeURIComponent(draftId)}`).then((response) => parseResponse<DefinitionDraft>(response));
}

export function generateAgentDraft(draftId: string): Promise<DefinitionDraft> {
  return fetch(`/api/agent-builder/drafts/${encodeURIComponent(draftId)}/generate`, { method: "POST" }).then((response) => parseResponse<DefinitionDraft>(response));
}

export function updateAgentDraft(draftId: string, payload: { content?: Record<string, unknown>; yaml_text?: string }): Promise<DefinitionDraft> {
  return fetch(`/api/agent-builder/drafts/${encodeURIComponent(draftId)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }).then((response) => parseResponse<DefinitionDraft>(response));
}

export function validateAgentDraft(draftId: string): Promise<DefinitionDraft> {
  return fetch(`/api/agent-builder/drafts/${encodeURIComponent(draftId)}/validate`, { method: "POST" }).then((response) => parseResponse<DefinitionDraft>(response));
}

export function deleteAgentDraft(draftId: string): Promise<void> {
  return fetch(`/api/agent-builder/drafts/${encodeURIComponent(draftId)}`, { method: "DELETE" }).then(async (response) => { if (!response.ok) await parseResponse<never>(response); });
}

export function testAgentDraft(draftId: string, input: string): Promise<{ id: string; status: string }> {
  return fetch(`/api/agent-builder/drafts/${encodeURIComponent(draftId)}/test-runs`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ input }) }).then((response) => parseResponse<{ id: string; status: string }>(response));
}

export function publishAgentDraft(draftId: string, idempotencyKey: string): Promise<DefinitionRecord> {
  return fetch(`/api/agent-builder/drafts/${encodeURIComponent(draftId)}/publish`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirmation: true, idempotency_key: idempotencyKey }) }).then((response) => parseResponse<DefinitionRecord>(response));
}

export function getAgentDefinition(definitionId: string): Promise<DefinitionRecord> {
  return fetch(`/api/agent-definitions/${encodeURIComponent(definitionId)}`).then((response) => parseResponse<DefinitionRecord>(response));
}

export function listAgentVersions(definitionId: string): Promise<Array<{ version: number; published_at: string; content_hash: string; created_by: string }>> {
  return fetch(`/api/agent-definitions/${encodeURIComponent(definitionId)}/versions`).then((response) => parseResponse<Array<{ version: number; published_at: string; content_hash: string; created_by: string }>>(response));
}

export function createAgentVersion(definitionId: string): Promise<DefinitionDraft> {
  return fetch(`/api/agent-definitions/${encodeURIComponent(definitionId)}/new-version`, { method: "POST" }).then((response) => parseResponse<DefinitionDraft>(response));
}

export function changeAgentDefinitionStatus(definitionId: string, action: "disable" | "enable" | "archive"): Promise<DefinitionRecord> {
  return fetch(`/api/agent-definitions/${encodeURIComponent(definitionId)}/${action}`, { method: "POST" }).then((response) => parseResponse<DefinitionRecord>(response));
}

export function runAgentDefinition(definitionId: string, input: string): Promise<{ id: string; status: string }> {
  return fetch(`/api/agent-definitions/${encodeURIComponent(definitionId)}/runs`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ input }) }).then((response) => parseResponse<{ id: string; status: string }>(response));
}

export function runAgentCatalogItem(catalogId: string, input: string): Promise<{ id: string; status: string }> {
  return fetch(`/api/agent-catalog/${encodeURIComponent(catalogId)}/runs`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ input }) }).then((response) => parseResponse<{ id: string; status: string }>(response));
}

export function listProjects(options: { page?: number; pageSize?: number; search?: string; sort?: string } = {}): Promise<Page<Project>> {
  const query = queryString({ page: options.page ?? 1, page_size: options.pageSize ?? 12, search: options.search, sort: options.sort ?? "updated_at" });
  return fetch(`/api/projects?${query}`).then((response) => parseResponse<Page<Project>>(response));
}

export function getProject(projectId: string): Promise<Project> {
  return fetch(`/api/projects/${encodeURIComponent(projectId)}`).then((response) => parseResponse<Project>(response));
}

export function saveProject(payload: ProjectPayload, projectId?: string): Promise<Project> {
  return fetch(projectId ? `/api/projects/${encodeURIComponent(projectId)}` : "/api/projects", {
    method: projectId ? "PATCH" : "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }).then((response) => parseResponse<Project>(response));
}

export function deleteProject(projectId: string): Promise<void> {
  return fetch(`/api/projects/${encodeURIComponent(projectId)}`, { method: "DELETE" }).then(async (response) => { if (!response.ok) await parseResponse<never>(response); });
}

export function validateProjectPath(payload: { root_path: string; frontend_subdirectory?: string; backend_subdirectory?: string; create?: boolean }): Promise<Record<string, string | boolean>> {
  return fetch("/api/projects/validate-path", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }).then((response) => parseResponse<Record<string, string | boolean>>(response));
}

export function testDatabase(payload: Partial<DatabaseConfig>): Promise<{ success: boolean; message: string; server_only: boolean }> {
  return fetch("/api/projects/test-database", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }).then((response) => parseResponse<{ success: boolean; message: string; server_only: boolean }>(response));
}

export function listProjectTasks(projectId: string, options: { page?: number; search?: string; status?: ProjectTaskStatus | ""; type?: ProjectTaskType | "" } = {}): Promise<Page<ProjectTask>> {
  const query = queryString({ page: options.page ?? 1, page_size: 10, search: options.search, status: options.status, task_type: options.type });
  return fetch(`/api/projects/${encodeURIComponent(projectId)}/tasks?${query}`).then((response) => parseResponse<Page<ProjectTask>>(response));
}

export function createProjectTask(projectId: string, payload: { name: string; type: ProjectTaskType; requirement_text: string }): Promise<ProjectTask> {
  return fetch(`/api/projects/${encodeURIComponent(projectId)}/tasks`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }).then((response) => parseResponse<ProjectTask>(response));
}

export function updateProjectTask(projectId: string, taskId: string, payload: { name: string; type: ProjectTaskType; requirement_text: string }): Promise<ProjectTask> {
  return fetch(`/api/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }).then((response) => parseResponse<ProjectTask>(response));
}

export function deleteProjectTask(projectId: string, taskId: string): Promise<void> {
  return fetch(`/api/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}`, { method: "DELETE" }).then(async (response) => { if (!response.ok) await parseResponse<never>(response); });
}

export function getProjectTask(projectId: string, taskId: string): Promise<ProjectTask> {
  return fetch(`/api/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}`).then((response) => parseResponse<ProjectTask>(response));
}

export function uploadTaskAttachment(projectId: string, taskId: string, file: File): Promise<TaskAttachment> {
  const body = new FormData(); body.append("file", file);
  return fetch(`/api/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/attachments`, { method: "POST", body }).then((response) => parseResponse<TaskAttachment>(response));
}

export function generateTaskPlan(projectId: string, taskId: string): Promise<ProjectTask> {
  return fetch(`/api/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/generate-plan`, { method: "POST" }).then((response) => parseResponse<ProjectTask>(response));
}

export function updateTaskPlan(projectId: string, taskId: string, plan: ExecutionPlan): Promise<ProjectTask> {
  return fetch(`/api/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/plan`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(plan) }).then((response) => parseResponse<ProjectTask>(response));
}

export function executeTaskPlan(projectId: string, taskId: string, selectedStepIds: string[], confirmHighRisk: boolean): Promise<{ task: ProjectTask; run: ProjectRun }> {
  return fetch(`/api/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/execute`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ selected_step_ids: selectedStepIds, confirm_high_risk: confirmHighRisk }) }).then((response) => parseResponse<{ task: ProjectTask; run: ProjectRun }>(response));
}

export function projectArtifactUrl(projectId: string, projectRunId: string, name: string): string {
  return `/api/projects/${encodeURIComponent(projectId)}/runs/${encodeURIComponent(projectRunId)}/artifacts/${encodeURIComponent(name)}`;
}

export function retryProjectRun(projectId: string, projectRunId: string, confirmHighRisk: boolean): Promise<{ task: ProjectTask; run: ProjectRun }> {
  return fetch(`/api/projects/${encodeURIComponent(projectId)}/runs/${encodeURIComponent(projectRunId)}/retry`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirm_high_risk: confirmHighRisk }) }).then((response) => parseResponse<{ task: ProjectTask; run: ProjectRun }>(response));
}
