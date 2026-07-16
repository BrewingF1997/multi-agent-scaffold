import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, ArrowRight, CheckCircle2, Clock3, Download, FileCode2, FolderRoot, LoaderCircle, Pause, Play, Plus, RefreshCw, Search, Settings, Trash2, UserRound, XCircle } from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { deleteProjectTask, getProject, listProjectTasks, projectArtifactUrl } from "../lib/api";
import type { Project, ProjectTask, ProjectTaskStatus, ProjectTaskType } from "../types/project";

const STATUS_LABELS: Record<string, string> = { draft: "草稿", planning: "生成计划", ready: "待执行", queued: "排队中", running: "执行中", completed: "已完成", failed: "失败", cancelled: "已取消", pending: "待执行", waiting: "等待依赖", blocked: "已阻塞", skipped: "已跳过" };
const TYPE_LABELS: Record<ProjectTaskType, string> = { initialization: "初始化项目", feature: "新增功能", change: "修改功能" };

export function ProjectWorkspacePage() {
  const { projectId = "" } = useParams();
  const navigate = useNavigate();
  const [project, setProject] = useState<Project | null>(null);
  const [tasks, setTasks] = useState<ProjectTask[]>([]);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<ProjectTaskStatus | "">("");
  const [type, setType] = useState<ProjectTaskType | "">("");
  const [taskPage, setTaskPage] = useState(1);
  const [taskTotal, setTaskTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [deletingTaskId, setDeletingTaskId] = useState("");
  const [logs, setLogs] = useState<Array<{ type: string; text: string; time: string }>>([]);
  const [autoScroll, setAutoScroll] = useState(true);
  const logRef = useRef<HTMLDivElement>(null);
  const load = useCallback(() => {
    setError("");
    void Promise.all([getProject(projectId), listProjectTasks(projectId, { page: taskPage, search: query, status, type })]).then(([projectData, taskData]) => { setProject(projectData); setTasks(taskData.items); setTaskTotal(taskData.total); }).catch((caught) => setError(caught instanceof Error ? caught.message : "加载项目失败")).finally(() => setLoading(false));
  }, [projectId, query, status, taskPage, type]);
  useEffect(load, [load]);
  const active = useMemo(() => tasks.find((task) => ["queued", "running"].includes(task.status)), [tasks]);
  useEffect(() => {
    if (!active?.latest_run_id) return;
    const source = new EventSource(`/api/projects/${encodeURIComponent(projectId)}/runs/${encodeURIComponent(active.latest_run_id)}/events`);
    const eventTypes = ["run.created", "run.started", "layer.started", "task.started", "task.completed", "task.failed", "task.blocked", "run.completed"];
    eventTypes.forEach((eventType) => source.addEventListener(eventType, (event) => {
      const payload = JSON.parse((event as MessageEvent).data) as { task_id?: string; data?: { error?: string; artifact?: string; role?: string } ; timestamp?: string };
      const detail = payload.data?.error || payload.data?.artifact || payload.data?.role || payload.task_id || eventType;
      setLogs((current) => [...current.slice(-299), { type: eventType, text: String(detail), time: payload.timestamp || new Date().toISOString() }]);
      load();
    }));
    source.addEventListener("done", () => { source.close(); load(); });
    return () => source.close();
  }, [active?.latest_run_id, load, projectId]);
  useEffect(() => { if (autoScroll && logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight; }, [autoScroll, logs]);
  async function removeTask(task: ProjectTask) {
    if (["queued", "running"].includes(task.status)) return;
    if (!window.confirm(`确定删除任务“${task.name}”吗？\n\n任务需求、附件、执行记录、事件和产物都会删除，此操作无法恢复。`)) return;
    setDeletingTaskId(task.id);
    setError("");
    try {
      await deleteProjectTask(projectId, task.id);
      if (tasks.length === 1 && taskPage > 1) setTaskPage((value) => value - 1);
      else load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "删除任务失败");
    } finally {
      setDeletingTaskId("");
    }
  }
  if (loading && !project) return <div className="centered-loading"><LoaderCircle className="spin" size={22} />正在加载项目工作台</div>;
  if (!project) return <div className="content-page"><div className="notice danger-notice">{error || "项目不存在"}</div></div>;
  const run = active?.progress?.run;
  const completed = run?.tasks.filter((item) => item.status === "completed").length || 0;
  const total = run?.tasks.length || active?.plan?.steps.length || 0;
  const percent = total ? Math.round(completed / total * 100) : 0;
  return <div className="project-workspace">
    <div className="workspace-head"><div><button onClick={() => navigate("/projects")}><FolderRoot size={14} />项目管理</button><h1>{project.name}</h1><p><UserRound size={12} />{project.owner}<span />{project.stacks.join(" · ")}<span />{project.root_path}</p></div><div><button className="secondary-button" onClick={() => navigate(`/projects/${projectId}/settings`)}><Settings size={15} />项目设置</button><button className="primary-button" onClick={() => navigate(`/projects/${projectId}/tasks/new`)}><Plus size={15} />新建任务</button></div></div>
    {error && <div className="workspace-inner"><div className="notice danger-notice">{error}</div></div>}
    <section className="current-execution"><div className="workspace-section-head"><div><span className="section-index">01</span><div><h2>当前执行</h2><p>实时步骤、Agent 与事件日志</p></div></div><button className="icon-button" onClick={load} title="刷新"><RefreshCw size={15} /></button></div>
      {!active ? <div className="execution-empty"><CheckCircle2 size={24} /><div><strong>当前没有执行中的任务</strong><span>可以创建新任务，或从草稿计划继续。</span></div><button className="secondary-button" onClick={() => navigate(`/projects/${projectId}/tasks/new`)}><Plus size={15} />新建任务</button></div> : <>
        <div className="execution-summary"><div><span className={`status-pill status-${active.status}`}>{STATUS_LABELS[active.status]}</span><h3>{active.name}</h3><p>{TYPE_LABELS[active.type]} · {run?.tasks.find((item) => item.status === "running")?.agent_id || "等待调度"}</p></div><div className="execution-progress"><strong>{percent}%</strong><span>{completed}/{total} 步骤完成</span><div><i style={{ width: `${percent}%` }} /></div></div><div><span>开始时间</span><strong>{active.started_at ? new Date(active.started_at).toLocaleString("zh-CN") : "等待中"}</strong></div></div>
        <div className="execution-body"><div className="dag-list"><header><span>执行步骤</span><small>依赖按拓扑层并行调度</small></header>{(run?.tasks || []).map((step, index) => <div className={`dag-step status-${step.status}`} key={step.id}><i>{step.status === "completed" ? <CheckCircle2 size={15} /> : step.status === "failed" ? <XCircle size={15} /> : step.status === "running" ? <LoaderCircle className="spin" size={15} /> : step.status === "blocked" ? <AlertCircle size={15} /> : <Clock3 size={15} />}</i><span><strong>{index + 1}. {active.plan?.steps.find((item) => item.id === step.id)?.title || step.id}</strong><small>{step.agent_id} · {step.depends_on.length ? `依赖 ${step.depends_on.join(", ")}` : "无前置依赖"}</small></span><em className={`status-pill status-${step.status}`}>{STATUS_LABELS[step.status] || step.status}</em>{step.artifact && active.latest_run_id && <a href={projectArtifactUrl(projectId, active.latest_run_id, step.artifact)} title="下载产物"><Download size={14} /></a>}</div>)}</div>
          <div className="event-log"><header><div><span>事件日志</span><i className={active.status === "running" ? "online" : ""} /></div><button onClick={() => setAutoScroll((value) => !value)} title={autoScroll ? "暂停自动滚动" : "恢复自动滚动"}>{autoScroll ? <Pause size={14} /> : <Play size={14} />}</button></header><div ref={logRef}>{logs.length ? logs.map((item, index) => <p key={`${item.time}-${index}`}><time>{new Date(item.time).toLocaleTimeString("zh-CN")}</time><b>{item.type}</b><span>{item.text}</span></p>) : <div className="log-empty">等待新的执行事件</div>}</div></div></div>
      </>}
    </section>
    <section className="task-history"><div className="workspace-section-head"><div><span className="section-index">02</span><div><h2>任务记录</h2><p>需求、计划、执行日志与产物</p></div></div></div>
      <div className="task-toolbar"><label><Search size={14} /><input value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { setTaskPage(1); load(); } }} placeholder="搜索任务名称" /></label><select value={status} onChange={(e) => { setTaskPage(1); setStatus(e.target.value as ProjectTaskStatus | ""); }}><option value="">全部状态</option><option value="draft">草稿</option><option value="ready">待执行</option><option value="running">执行中</option><option value="completed">已完成</option><option value="failed">失败</option></select><select value={type} onChange={(e) => { setTaskPage(1); setType(e.target.value as ProjectTaskType | ""); }}><option value="">全部类型</option><option value="initialization">初始化项目</option><option value="feature">新增功能</option><option value="change">修改功能</option></select></div>
      <div className="task-table"><div className="task-table-head"><span>任务</span><span>类型</span><span>状态</span><span>步骤进度</span><span>创建时间</span><span>操作</span></div>{tasks.map((task) => { const taskUrl = task.status === "ready" ? `/projects/${projectId}/tasks/${task.id}/plan` : `/projects/${projectId}/tasks/${task.id}`; const deletionDisabled = ["queued", "running"].includes(task.status) || deletingTaskId === task.id; return <div className="task-table-row" key={task.id} role="button" tabIndex={0} onClick={() => navigate(taskUrl)} onKeyDown={(event) => { if (event.key === "Enter") navigate(taskUrl); }}><span><i><FileCode2 size={14} /></i><strong>{task.name}</strong></span><span>{TYPE_LABELS[task.type]}</span><span><em className={`status-pill status-${task.status}`}>{STATUS_LABELS[task.status]}</em></span><span>{task.progress?.completed || 0}/{task.progress?.total || task.plan?.steps.length || 0}</span><span>{new Date(task.created_at).toLocaleString("zh-CN")}</span><span className="task-row-actions"><ArrowRight size={14} /><button disabled={deletionDisabled} onClick={(event) => { event.stopPropagation(); void removeTask(task); }} title={deletionDisabled ? "运行中的任务不能删除" : "删除任务"} aria-label={`删除任务：${task.name}`}>{deletingTaskId === task.id ? <LoaderCircle className="spin" size={14} /> : <Trash2 size={14} />}</button></span></div>; })}{tasks.length === 0 && <div className="empty-state">没有匹配的任务记录</div>}</div>
      {taskTotal > 10 && <div className="pagination"><button className="secondary-button" disabled={taskPage === 1} onClick={() => setTaskPage((value) => value - 1)}>上一页</button><span>第 {taskPage} / {Math.ceil(taskTotal / 10)} 页</span><button className="secondary-button" disabled={taskPage >= Math.ceil(taskTotal / 10)} onClick={() => setTaskPage((value) => value + 1)}>下一页</button></div>}
    </section>
  </div>;
}
