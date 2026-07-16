export type TaskStatus = "pending" | "waiting" | "running" | "completed" | "failed" | "blocked";
export type RunStatus = "pending" | "running" | "completed" | "failed";

export interface TaskState {
  id: string;
  agent_id: string;
  description: string;
  depends_on: string[];
  input_from: Record<string, string>;
  status: TaskStatus;
  output: string | null;
  artifact: string | null;
  error: string | null;
  started_at: string | null;
  completed_at: string | null;
}

export interface RunState {
  id: string;
  preset: string;
  prompt: string;
  status: RunStatus;
  tasks: TaskState[];
  final_output: string | null;
  error: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface RunEvent {
  type: string;
  run_id: string;
  task_id: string | null;
  agent_id: string | null;
  data: Record<string, unknown>;
  timestamp: string;
}

export interface HealthStatus {
  status: string;
  llm_mode: string;
  model: string;
  base_url: string;
  key_configured: boolean;
  database: string;
}

export interface AgentInfo {
  id: string;
  role: string;
  description: string;
}

export interface PresetSpec {
  name: string;
  title: string;
  description: string;
  tasks: Array<{
    id: string;
    agent_id: string;
    description: string;
    depends_on: string[];
    input_from: Record<string, string>;
  }>;
}
