import {
  CheckCircle2,
  Circle,
  Clock3,
  FileCode2,
  LoaderCircle,
  LockKeyhole,
  XCircle,
} from "lucide-react";
import type { TaskState, TaskStatus } from "../types/run";

const statusMeta: Record<TaskStatus, { label: string; className: string; icon: typeof Circle }> = {
  pending: { label: "Pending", className: "status-neutral", icon: Circle },
  waiting: { label: "Waiting", className: "status-waiting", icon: Clock3 },
  running: { label: "Running", className: "status-running", icon: LoaderCircle },
  completed: { label: "Completed", className: "status-completed", icon: CheckCircle2 },
  failed: { label: "Failed", className: "status-failed", icon: XCircle },
  blocked: { label: "Blocked", className: "status-blocked", icon: LockKeyhole },
};

function elapsed(task: TaskState): string {
  if (!task.started_at) return "-";
  const end = task.completed_at ? new Date(task.completed_at).getTime() : Date.now();
  const seconds = Math.max(0, Math.round((end - new Date(task.started_at).getTime()) / 1000));
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

interface Props {
  task: TaskState;
  index: number;
}

export function TaskStatusCard({ task, index }: Props) {
  const meta = statusMeta[task.status];
  const Icon = meta.icon;
  return (
    <article className="task-card">
      <div className="task-index">{index + 1}</div>
      <div className="task-main">
        <div className="task-heading">
          <div>
            <h3>{task.agent_id.replaceAll("_", " ")}</h3>
            <p>{task.description}</p>
          </div>
          <span className={`status-pill ${meta.className}`}>
            <Icon className={task.status === "running" ? "spin" : ""} size={14} />
            {meta.label}
          </span>
        </div>
        <div className="task-meta">
          <span><Clock3 size={13} /> {elapsed(task)}</span>
          <span><FileCode2 size={13} /> {task.artifact || "No artifact yet"}</span>
        </div>
        {task.error && <div className="task-error">{task.error}</div>}
      </div>
    </article>
  );
}

