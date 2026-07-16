import {
  CheckCircle2,
  Circle,
  Clock3,
  Download,
  FileCode2,
  LoaderCircle,
  LockKeyhole,
  Users,
  XCircle,
} from "lucide-react";
import { artifactUrl } from "../lib/api";
import type { RunState, TaskState, TaskStatus } from "../types/run";

const STATUS: Record<TaskStatus, { label: string; icon: typeof Circle }> = {
  pending: { label: "Pending", icon: Circle },
  waiting: { label: "Waiting", icon: Clock3 },
  running: { label: "Running", icon: LoaderCircle },
  completed: { label: "Completed", icon: CheckCircle2 },
  failed: { label: "Failed", icon: XCircle },
  blocked: { label: "Blocked", icon: LockKeyhole },
};

function elapsed(task: TaskState): string {
  if (!task.started_at) return "-";
  const end = task.completed_at ? new Date(task.completed_at).getTime() : Date.now();
  const seconds = Math.max(0, Math.round((end - new Date(task.started_at).getTime()) / 1000));
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

interface Props {
  run: RunState;
  layer: { current: number; total: number };
  connected: boolean;
}

export function WorkflowCard({ run, layer, connected }: Props) {
  const settled = run.tasks.filter((task) => ["completed", "failed", "blocked"].includes(task.status)).length;
  const progress = run.tasks.length ? Math.round((settled / run.tasks.length) * 100) : 0;
  return (
    <div className="assistant-row">
      <div className="agent-avatar"><Users size={17} /></div>
      <section className="workflow-card">
        <header className="workflow-head">
          <div><strong>{run.preset}</strong><span className={`run-state state-${run.status}`}>{run.status}</span></div>
          <span className="connection-state"><i className={connected ? "online" : ""} /> {connected ? "Live" : "Stored"}</span>
        </header>
        <div className="workflow-progress-row">
          <div className="workflow-progress"><span style={{ width: `${progress}%` }} /></div>
          <small>{settled}/{run.tasks.length} 智能体</small>
          <small>第 {layer.current || 1}/{layer.total || 2} 层</small>
        </div>
        <div className="workflow-table">
          <div className="workflow-table-head"><span>智能体</span><span>状态</span><span>耗时</span><span>输出</span></div>
          {run.tasks.map((task) => {
            const meta = STATUS[task.status];
            const Icon = meta.icon;
            return (
              <div className="workflow-task" key={task.id}>
                <span className="task-agent"><strong>{task.agent_id}</strong><small>{task.description}</small></span>
                <span><i className={`task-status status-${task.status}`}><Icon className={task.status === "running" ? "spin" : ""} size={12} />{meta.label}</i></span>
                <span className="task-time">{elapsed(task)}</span>
                <span className={task.error ? "task-output error" : "task-output"} title={task.error || task.artifact || ""}>
                  {task.artifact ? <a href={artifactUrl(run.id, task.artifact)}><FileCode2 size={12} />{task.artifact}<Download size={11} /></a> : task.error || "-"}
                </span>
              </div>
            );
          })}
        </div>
        {run.error && <div className="workflow-error">{run.error}</div>}
      </section>
    </div>
  );
}

