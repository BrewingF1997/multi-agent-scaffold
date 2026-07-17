import { useEffect, useState } from "react";
import { Archive, ArrowLeft, Bot, Boxes, CopyPlus, LoaderCircle, PauseCircle, Play, Power, ShieldCheck } from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { changeAgentDefinitionStatus, createAgentVersion, getAgentDefinition, listAgentVersions, runAgentDefinition } from "../lib/api";
import type { DefinitionRecord } from "../types/agentBuilder";

export function AgentDefinitionPage() {
  const { definitionId = "" } = useParams();
  const navigate = useNavigate();
  const [definition, setDefinition] = useState<DefinitionRecord | null>(null);
  const [versions, setVersions] = useState<Array<{ version: number; published_at: string; content_hash: string; created_by: string }>>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [runInput, setRunInput] = useState("");

  const load = () => {
    setBusy(true); setError("");
    void Promise.all([getAgentDefinition(definitionId), listAgentVersions(definitionId)]).then(([record, items]) => { setDefinition(record); setVersions(items); }).catch((caught) => setError(caught instanceof Error ? caught.message : "无法加载定义")).finally(() => setBusy(false));
  };
  useEffect(load, [definitionId]);

  async function newVersion() {
    setBusy(true);
    try { const draft = await createAgentVersion(definitionId); navigate(`/agent/drafts/${encodeURIComponent(draft.id)}`); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "无法创建新版本"); setBusy(false); }
  }
  async function status(action: "disable" | "enable" | "archive") {
    if (action === "archive" && !window.confirm("归档后不能直接恢复为活动版本，确认继续吗？")) return;
    setBusy(true);
    try { await changeAgentDefinitionStatus(definitionId, action); load(); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "状态更新失败"); setBusy(false); }
  }
  async function run() {
    if (!runInput.trim()) return;
    setBusy(true);
    try { const created = await runAgentDefinition(definitionId, runInput.trim()); window.dispatchEvent(new Event("runs:changed")); navigate(`/agent/run?run=${encodeURIComponent(created.id)}`); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "运行失败"); setBusy(false); }
  }

  if (busy && !definition) return <div className="builder-loading full"><LoaderCircle className="spin" size={18} />正在加载定义</div>;
  if (!definition) return <div className="content-page"><div className="builder-alert error">{error || "定义不存在"}</div></div>;
  const content = definition.snapshot?.content;
  return (
    <div className="content-page definition-page">
      <header className="content-header"><div><h1>{definition.name}</h1><p>{definition.kind === "agent" ? "单智能体" : "联合智能体"} · v{definition.current_version}</p></div><button className="secondary-button" onClick={() => navigate("/agent")}><ArrowLeft size={15} />返回目录</button></header>
      {error && <div className="builder-alert error">{error}</div>}
      <section className="definition-summary">
        <span className={`builder-kind-icon ${definition.kind}`}>{definition.kind === "agent" ? <Bot size={22} /> : <Boxes size={22} />}</span>
        <div><div className="definition-title-row"><h2>{definition.name}</h2><span className={`builder-status status-${definition.status}`}>{definition.status}</span></div><p>{definition.description}</p><div className="builder-tags">{definition.capabilities.map((item) => <span key={item}>{item}</span>)}</div></div>
        <div className="definition-actions"><button className="primary-button" disabled={definition.status !== "active"} onClick={() => document.getElementById("definition-run")?.scrollIntoView({ behavior: "smooth" })}><Play size={14} />运行</button><button className="secondary-button" onClick={() => void newVersion()} disabled={busy}><CopyPlus size={14} />创建新版本</button>{definition.status === "active" ? <button className="secondary-button" onClick={() => void status("disable")}><PauseCircle size={14} />停用</button> : definition.status === "disabled" ? <button className="secondary-button" onClick={() => void status("enable")}><Power size={14} />启用</button> : null}<button className="icon-button" title="归档" disabled={definition.status === "archived"} onClick={() => void status("archive")}><Archive size={15} /></button></div>
      </section>

      <div className="definition-grid">
        <section className="definition-panel"><header><h2>当前配置</h2><span><ShieldCheck size={13} />不可变快照</span></header><dl><div><dt>定义 ID</dt><dd><code>{definition.id}</code></dd></div><div><dt>所有者</dt><dd>{definition.owner}</dd></div><div><dt>可见性</dt><dd>{definition.visibility}</dd></div><div><dt>更新时间</dt><dd>{new Date(definition.updated_at).toLocaleString("zh-CN")}</dd></div>{content && "role" in content && <div><dt>角色</dt><dd>{content.role}</dd></div>}{content && "members" in content && <div><dt>成员</dt><dd>{content.members.map((member) => `${member.agent_id}@${member.agent_version}`).join("、")}</dd></div>}</dl>{definition.snapshot?.yaml && <pre className="definition-yaml">{definition.snapshot.yaml}</pre>}</section>
        <section className="definition-panel"><header><h2>版本历史</h2><span>{versions.length} 个版本</span></header><div className="version-list">{versions.map((version) => <div key={version.version}><span>v{version.version}</span><div><strong>{new Date(version.published_at).toLocaleString("zh-CN")}</strong><small>{version.created_by} · {version.content_hash.slice(0, 12)}</small></div>{version.version === definition.current_version && <i>当前</i>}</div>)}</div>{(definition.dependencies?.length || 0) > 0 && <div className="dependency-warning"><strong>活动依赖</strong><p>{definition.dependencies?.join("、")}</p></div>}</section>
      </div>

      <section id="definition-run" className="builder-test-panel definition-run"><div><h2><Play size={17} />运行当前版本</h2><p>启动时保存 v{definition.current_version} 配置快照，之后的版本变化不会影响本次运行。</p></div><textarea rows={5} value={runInput} onChange={(event) => setRunInput(event.target.value)} placeholder="输入本次任务内容..." disabled={definition.status !== "active"} /><button className="primary-button" disabled={busy || definition.status !== "active" || !runInput.trim()} onClick={() => void run()}>{busy ? <LoaderCircle className="spin" size={15} /> : <Play size={14} />}开始运行</button></section>
    </div>
  );
}
