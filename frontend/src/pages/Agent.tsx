import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  Bot,
  Braces,
  Check,
  Database,
  Download,
  FileText,
  LoaderCircle,
  Network,
  PenTool,
  Plus,
  Send,
  Sparkles,
  UserRound,
} from "lucide-react";
import { useLocation, useSearchParams } from "react-router-dom";
import { WorkflowCard } from "../components/WorkflowCard";
import { artifactUrl, createRun, getRun, listAgents, listPresets } from "../lib/api";
import type { AgentInfo, RunEvent, RunState, TaskState } from "../types/run";

const AGENT_CHOICES = [
  {
    preset: "test",
    agentId: null,
    name: "软件设计联队",
    role: "多智能体协作",
    description: "先完成软件方案设计，再基于设计生成可执行的 MySQL 数据库结构。",
    capabilities: ["需求分析", "系统设计", "MySQL 建模"],
    icon: Network,
  },
  {
    preset: "software-design",
    agentId: "software_designer",
    name: "软件设计师",
    role: "Software Designer",
    description: "把产品需求整理为可直接实施的软件设计文档，覆盖模块、数据模型与接口。",
    capabilities: ["架构设计", "模块拆分", "验收标准"],
    icon: PenTool,
  },
  {
    preset: "sql-generator",
    agentId: "sql_generator",
    name: "SQL 生成器",
    role: "SQL Generator",
    description: "根据业务数据需求或现有设计，生成包含约束与索引的 MySQL 8 脚本。",
    capabilities: ["表结构", "索引设计", "外键约束"],
    icon: Database,
  },
] as const;

const EXAMPLES: Record<string, string[]> = {
  test: [
    "设计一个轻量级项目管理系统，支持项目、任务、负责人和状态流转。",
    "设计一个设备巡检平台，支持巡检计划、异常记录和整改跟踪。",
    "设计一个内部知识库，支持文档分类、全文搜索和访问权限。",
    "设计一个客户工单系统，支持优先级、分派、处理记录和 SLA。",
  ],
  "software-design": [
    "为多租户工单平台输出软件设计方案，重点说明权限与数据隔离。",
    "设计企业设备资产管理系统，包含模块边界、接口和验收标准。",
  ],
  "sql-generator": [
    "为商品、仓库、库存流水和盘点单设计 MySQL 8 表结构。",
    "根据订单、订单项、支付和退款关系生成建表 SQL。",
  ],
};
const EVENT_TYPES = ["run.created", "run.started", "layer.started", "task.started", "task.completed", "task.failed", "task.blocked", "run.completed"];

function updateTask(task: TaskState, event: RunEvent): TaskState {
  if (task.id !== event.task_id) return task;
  if (event.type === "task.started") return { ...task, status: "running", started_at: event.timestamp, error: null };
  if (event.type === "task.completed") return { ...task, status: "completed", completed_at: event.timestamp, output: String(event.data.output || ""), artifact: String(event.data.artifact || "") || null };
  if (event.type === "task.failed") return { ...task, status: "failed", completed_at: event.timestamp, error: String(event.data.error || "Task failed") };
  if (event.type === "task.blocked") return { ...task, status: "blocked", completed_at: event.timestamp, error: `Blocked by ${String(event.data.blocked_by || "dependency")}` };
  return task;
}

export function AgentPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const statePrompt = (location.state as { prompt?: string } | null)?.prompt;
  const [prompt, setPrompt] = useState(statePrompt || "");
  const [run, setRun] = useState<RunState | null>(null);
  const [selectedPreset, setSelectedPreset] = useState("test");
  const [availableAgents, setAvailableAgents] = useState<AgentInfo[]>([]);
  const [availablePresets, setAvailablePresets] = useState<string[]>([]);
  const [layer, setLayer] = useState({ current: 0, total: 2 });
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState("");
  const [activeArtifact, setActiveArtifact] = useState<"design" | "sql">("design");
  const sourceRef = useRef<EventSource | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const runId = searchParams.get("run");
  const busy = run?.status === "pending" || run?.status === "running";
  const selectedChoice = AGENT_CHOICES.find((choice) => choice.preset === selectedPreset) || AGENT_CHOICES[0];

  useEffect(() => {
    void Promise.all([listAgents(), listPresets()]).then(([agents, presets]) => {
      setAvailableAgents(agents);
      setAvailablePresets(presets.map((preset) => preset.name));
    }).catch(() => {
      setAvailableAgents([]);
      setAvailablePresets([]);
    });
  }, []);

  const hydrate = useCallback(async (id: string) => {
    const latest = await getRun(id);
    setRun(latest);
    return latest;
  }, []);

  const connect = useCallback((id: string) => {
    sourceRef.current?.close();
    const source = new EventSource(`/api/runs/${encodeURIComponent(id)}/events`);
    sourceRef.current = source;
    source.onopen = () => setConnected(true);
    source.onerror = () => setConnected(false);
    const handle = (raw: MessageEvent) => {
      const event = JSON.parse(raw.data) as RunEvent;
      if (event.type === "run.created") {
        setRun((current) => current ? { ...current, tasks: event.data.tasks as TaskState[] } : current);
      } else if (event.type === "run.started") {
        setRun((current) => current ? { ...current, status: "running" } : current);
        setLayer((current) => ({ ...current, total: Number(event.data.total_layers || 2) }));
      } else if (event.type === "layer.started") {
        setLayer({ current: Number(event.data.layer || 0) + 1, total: Number(event.data.total_layers || 2) });
      } else if (event.type.startsWith("task.")) {
        setRun((current) => current ? { ...current, tasks: current.tasks.map((task) => updateTask(task, event)) } : current);
      } else if (event.type === "run.completed") {
        void hydrate(id).then(() => window.dispatchEvent(new Event("runs:changed")));
      }
      requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }));
    };
    EVENT_TYPES.forEach((type) => source.addEventListener(type, handle as EventListener));
    source.addEventListener("done", () => {
      source.close();
      setConnected(false);
      void hydrate(id).then(() => window.dispatchEvent(new Event("runs:changed")));
    });
  }, [hydrate]);

  useEffect(() => {
    if (!runId) {
      sourceRef.current?.close();
      setRun(null);
      setConnected(false);
      return;
    }
    let cancelled = false;
    setError("");
    void hydrate(runId).then((loaded) => {
      if (cancelled) return;
      setPrompt("");
      setSelectedPreset(loaded.preset);
      if (!loaded.tasks.some((task) => task.id === "create-design")) setActiveArtifact("sql");
      else setActiveArtifact("design");
      if (["pending", "running"].includes(loaded.status)) connect(runId);
    }).catch((caught) => setError(caught instanceof Error ? caught.message : "无法加载会话"));
    return () => {
      cancelled = true;
      sourceRef.current?.close();
    };
  }, [connect, hydrate, runId]);

  async function submit() {
    const content = prompt.trim();
    if (!content || busy) return;
    setError("");
    setPrompt("");
    setLayer({ current: 0, total: 2 });
    setActiveArtifact(selectedPreset === "sql-generator" ? "sql" : "design");
    try {
      const created = await createRun(content, selectedPreset);
      const loaded = await getRun(created.id);
      setRun(loaded);
      setSearchParams({ run: created.id }, { replace: true });
      window.dispatchEvent(new Event("runs:changed"));
      connect(created.id);
    } catch (caught) {
      setPrompt(content);
      setError(caught instanceof Error ? caught.message : "无法启动智能体");
    }
  }

  function newSession() {
    sourceRef.current?.close();
    setSearchParams({}, { replace: true });
    setRun(null);
    setPrompt("");
    setError("");
    setLayer({ current: 0, total: 2 });
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void submit();
    }
  }

  const design = run?.tasks.find((task) => task.id === "create-design");
  const sql = run?.tasks.find((task) => task.id === "create-sql");
  const artifactTask = activeArtifact === "design" ? design : sql;
  const hasOutput = Boolean(design?.output || sql?.output);

  return (
    <div className="agent-page">
      <header className="page-topbar">
        <div><h1>智能体</h1><span>{run ? `${run.preset} · 执行记录` : `${selectedChoice.name} · ${selectedChoice.role}`}</span></div>
        <button className="secondary-button" onClick={newSession}><Plus size={15} />新会话</button>
      </header>

      <div className="chat-scroll">
        <div className="chat-thread">
          {!run && (
            <div className="agent-welcome">
              <div className="agent-catalog-heading">
                <div><span className="catalog-eyebrow">智能体目录</span><h2>选择本次任务的执行方式</h2><p>当前提供 {availableAgents.length || 2} 个智能体，可单独执行或组成联队协作。</p></div>
                <span className="catalog-count"><Bot size={15} />{availableAgents.length || 2} 个可用</span>
              </div>
              <div className="agent-choice-grid">
                {AGENT_CHOICES.map((choice) => {
                  const Icon = choice.icon;
                  const available = availablePresets.length === 0 || availablePresets.includes(choice.preset);
                  return (
                    <button
                      key={choice.preset}
                      className={selectedPreset === choice.preset ? "agent-choice active" : "agent-choice"}
                      onClick={() => { setSelectedPreset(choice.preset); setPrompt(""); }}
                      disabled={!available}
                    >
                      <span className="agent-choice-top"><i><Icon size={20} /></i><em>{selectedPreset === choice.preset ? <><Check size={13} />已选择</> : available ? "可用" : "不可用"}</em></span>
                      <strong>{choice.name}</strong>
                      <small>{choice.role}</small>
                      <p>{choice.description}</p>
                      <span className="agent-capabilities">{choice.capabilities.map((capability) => <i key={capability}>{capability}</i>)}</span>
                    </button>
                  );
                })}
              </div>
              <div className="example-heading"><span>示例任务</span><small>点击填入输入框</small></div>
              <div className="example-grid">
                {(EXAMPLES[selectedPreset] || EXAMPLES.test).map((example) => <button key={example} onClick={() => setPrompt(example)}>{example}</button>)}
              </div>
            </div>
          )}

          {run && (
            <>
              <div className="user-row">
                <div className="user-bubble">{run.prompt}<time>{new Date(run.created_at).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}</time></div>
                <div className="user-avatar"><UserRound size={16} /></div>
              </div>
              <WorkflowCard run={run} layer={layer} connected={connected} />
              {hasOutput && (
                <div className="assistant-row">
                  <div className="agent-avatar"><Sparkles size={17} /></div>
                  <section className="artifact-message">
                    <header>
                      <div className="artifact-tabs">
                        {design && <button className={activeArtifact === "design" ? "active" : ""} onClick={() => setActiveArtifact("design")}><FileText size={14} />设计文档</button>}
                        {sql && <button className={activeArtifact === "sql" ? "active" : ""} onClick={() => setActiveArtifact("sql")}><Braces size={14} />SQL</button>}
                      </div>
                      {artifactTask?.artifact && <a href={artifactUrl(run.id, artifactTask.artifact)} title="下载产物"><Download size={15} /></a>}
                    </header>
                    <pre className={activeArtifact === "sql" ? "sql" : ""}>{artifactTask?.output || "等待生成..."}</pre>
                  </section>
                </div>
              )}
              {busy && <div className="working-line"><LoaderCircle className="spin" size={14} />智能体正在执行</div>}
            </>
          )}
          <div ref={bottomRef} />
        </div>
      </div>

      <div className="composer-dock">
        <div className="composer-box">
          <textarea value={prompt} onChange={(event) => setPrompt(event.target.value)} onKeyDown={onKeyDown} disabled={busy} rows={2} placeholder="输入软件需求..." />
          <div className="composer-footer">
            <span><Bot size={13} />{selectedChoice.name}</span>
            <button onClick={() => void submit()} disabled={busy || !prompt.trim()} title="发送"><Send size={17} /></button>
          </div>
        </div>
        {error && <div className="inline-error">{error}</div>}
      </div>
    </div>
  );
}
