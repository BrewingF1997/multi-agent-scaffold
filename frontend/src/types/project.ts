import type { RunState } from "./run";

export type StackType = "frontend" | "backend" | "database";
export type ProjectTaskStatus = "draft" | "planning" | "ready" | "queued" | "running" | "completed" | "failed" | "cancelled";
export type ProjectTaskType = "initialization" | "feature" | "change";
export type RiskLevel = "low" | "medium" | "high";

export interface FrontendConfig { technology: "Vue 3" | "React" | "Angular" | "Other"; custom_technology?: string | null; subdirectory: string; }
export interface BackendConfig { technology: "Spring Boot" | "FastAPI" | "NestJS" | "Other"; custom_technology?: string | null; subdirectory: string; }
export interface DatabaseConfig { type: string; host: string; port: number; database_name: string; username: string; parameters: Record<string, string>; ssl: boolean; credential_configured: boolean; password?: string; }

export interface Project {
  id: string;
  owner: string;
  name: string;
  description: string;
  root_path: string;
  stacks: StackType[];
  frontend_config: FrontendConfig | null;
  backend_config: BackendConfig | null;
  database_config: DatabaseConfig | null;
  created_at: string;
  updated_at: string;
  task_stats?: Record<ProjectTaskStatus, number>;
}

export interface ProjectPayload {
  owner: string;
  name: string;
  description: string;
  root_path: string;
  stacks: StackType[];
  frontend_config: FrontendConfig | null;
  backend_config: BackendConfig | null;
  database_config: (Omit<DatabaseConfig, "credential_configured"> & { password?: string; credential_configured?: boolean }) | null;
  create_directory: boolean;
}

export interface TaskAttachment { id: string; original_name: string; stored_name: string; media_type: string; size: number; sha256: string; created_at: string; }
export interface PlanStep { id: string; title: string; description: string; agent_id: string; depends_on: string[]; working_directory: string; inputs: Record<string, unknown>; expected_artifacts: string[]; risk_level: RiskLevel; selected_by_default: boolean; }
export interface ExecutionPlan { version: number; summary: string; assumptions: string[]; risks: string[]; steps: PlanStep[]; generated_model: string; generated_at: string; }

export interface ProjectTask {
  id: string;
  project_id: string;
  name: string;
  type: ProjectTaskType;
  requirement_text: string;
  status: ProjectTaskStatus;
  attachments: TaskAttachment[];
  plan: ExecutionPlan | null;
  latest_run_id: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  started_at: string | null;
  completed_at: string | null;
  progress?: { completed: number; total: number; run: RunState | null };
}

export interface Page<T> { items: T[]; total: number; page: number; page_size: number; }
export interface ProjectRun { id: string; project_id: string; task_id: string; orchestrator_run_id: string; selected_step_ids: string[]; status: string; execution?: RunState; }
