export type AgentKind = "agent" | "team";
export type DraftStatus = "generating" | "draft" | "invalid" | "testing" | "ready";
export type DefinitionStatus = "active" | "disabled" | "archived";

export interface CatalogItem {
  id: string;
  kind: AgentKind;
  name: string;
  role: string;
  description: string;
  capabilities: string[];
  source: "builtin" | "user" | "draft";
  status: string;
  current_version: number | null;
  created_by: string;
  updated_at: string;
  can_run: boolean;
  can_edit: boolean;
  can_create_version: boolean;
  can_disable: boolean;
  can_archive: boolean;
}

export interface DraftRequirement {
  kind: AgentKind;
  requirement: string;
  name?: string | null;
  target_users: string;
  expected_input: string;
  expected_output: string;
  rules: string;
  requested_tools: string[];
  reuse_existing: boolean;
}

export interface AgentContent {
  id: string;
  name: string;
  role: string;
  description: string;
  capabilities: string[];
  system_prompt: string;
  model: { provider: "inherit"; name: "inherit"; temperature: number; max_output_tokens: number };
  input: { type: "text"; max_length: number };
  output: { format: "markdown" | "text" | "json"; artifact_name: string; schema?: Record<string, unknown> | null };
  tools: { allow: string[] };
  runtime: { timeout_seconds: number; max_retries: number };
}

export interface TeamMember { alias: string; agent_id: string; agent_version: number; }
export interface TeamTask { id: string; member: string; description: string; depends_on: string[]; input_from: Record<string, string>; }
export interface TeamContent {
  id: string;
  name: string;
  description: string;
  capabilities: string[];
  members: TeamMember[];
  tasks: TeamTask[];
  final_task: string;
}

export interface DefinitionDraft {
  id: string;
  kind: AgentKind;
  requirement: DraftRequirement;
  content: AgentContent | TeamContent | null;
  yaml_text: string;
  status: DraftStatus;
  validation_errors: Array<{ field: string; message: string }>;
  created_by: string;
  created_at: string;
  updated_at: string;
  events: Array<{ id: number; type: string; timestamp: string; data: Record<string, unknown> }>;
  published_definition_id?: string | null;
  published_version?: number | null;
  base_definition_id?: string | null;
}

export interface DefinitionRecord {
  id: string;
  kind: AgentKind;
  name: string;
  description: string;
  capabilities: string[];
  owner: string;
  visibility: string;
  status: DefinitionStatus;
  current_version: number;
  created_at: string;
  updated_at: string;
  snapshot?: { content: AgentContent | TeamContent; yaml: string; content_hash: string; published_at: string };
  dependencies?: string[];
}
