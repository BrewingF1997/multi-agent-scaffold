import { useEffect, useMemo, useState } from "react";
import { Archive, Bot, Boxes, Edit3, LoaderCircle, PauseCircle, Play, Plus, Search, ShieldCheck, Sparkles, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { changeAgentDefinitionStatus, listAgentCatalog, runAgentCatalogItem } from "../lib/api";
import type { CatalogItem } from "../types/agentBuilder";

type Filter = "all" | "agent" | "team" | "draft" | "disabled";

export function AgentCatalogPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [runTarget, setRunTarget] = useState<CatalogItem | null>(null);
  const [runInput, setRunInput] = useState("");
  const [running, setRunning] = useState(false);

  const load = () => {
    setLoading(true);
    setError("");
    void listAgentCatalog().then(setItems).catch((caught) => setError(caught instanceof Error ? caught.message : "无法加载智能体目录")).finally(() => setLoading(false));
  };
  useEffect(load, []);

  const visible = useMemo(() => items.filter((item) => {
    const matchesFilter = filter === "all" || item.kind === filter || (filter === "draft" && item.source === "draft") || (filter === "disabled" && item.status === "disabled");
    const text = `${item.name} ${item.description} ${item.capabilities.join(" ")}`.toLowerCase();
    return matchesFilter && text.includes(query.trim().toLowerCase());
  }), [filter, items, query]);

  function openItem(item: CatalogItem) {
    if (item.source === "draft") navigate(`/agent/drafts/${encodeURIComponent(item.id)}`);
    else if (item.source === "user") navigate(`/agent/definitions/${encodeURIComponent(item.id)}`);
  }

  async function changeStatus(item: CatalogItem, action: "disable" | "archive") {
    const verb = action === "disable" ? "停用" : "归档";
    if (!window.confirm(`确认${verb}“${item.name}”吗？`)) return;
    try {
      await changeAgentDefinitionStatus(item.id, action);
      load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : `${verb}失败`);
    }
  }

  async function startRun() {
    if (!runTarget || !runInput.trim() || running) return;
    setRunning(true);
    setError("");
    try {
      const run = await runAgentCatalogItem(runTarget.id, runInput.trim());
      window.dispatchEvent(new Event("runs:changed"));
      navigate(`/agent/run?run=${encodeURIComponent(run.id)}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "无法启动运行");
      setRunning(false);
    }
  }

  return (
    <div className="content-page builder-catalog-page">
      <header className="content-header">
        <div><h1>智能体</h1><p>发现、创建和管理可复用的智能体能力</p></div>
        <button className="primary-button" onClick={() => navigate("/agent/create")}><Plus size={16} />新增智能体</button>
      </header>

      <div className="builder-catalog-toolbar">
        <label className="builder-search"><Search size={15} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索名称、简介或能力" /></label>
        <div className="builder-segments" role="tablist">
          {([['all', '全部'], ['agent', '单智能体'], ['team', '联合智能体'], ['draft', '我的草稿'], ['disabled', '已停用']] as Array<[Filter, string]>).map(([value, label]) => (
            <button key={value} className={filter === value ? "active" : ""} onClick={() => setFilter(value)}>{label}</button>
          ))}
        </div>
      </div>

      {error && <div className="builder-alert error">{error}</div>}
      {loading ? <div className="builder-loading"><LoaderCircle className="spin" size={18} />正在加载目录</div> : (
        <div className="builder-catalog-grid">
          {visible.map((item) => (
            <article className="builder-agent-card" key={`${item.source}-${item.kind}-${item.id}`}>
              <header>
                <span className={`builder-kind-icon ${item.kind}`} >{item.kind === "agent" ? <Bot size={18} /> : <Boxes size={18} />}</span>
                <div><h2>{item.name}</h2><p>{item.role || (item.kind === "team" ? "协作工作流" : "声明式智能体")}</p></div>
                <span className={`builder-status status-${item.status}`}>{item.status === "active" ? "已启用" : item.status === "disabled" ? "已停用" : item.status === "archived" ? "已归档" : "草稿"}</span>
              </header>
              <p className="builder-card-description">{item.description || "暂无简介"}</p>
              <div className="builder-tags">{item.capabilities.slice(0, 4).map((capability) => <span key={capability}>{capability}</span>)}</div>
              <div className="builder-card-meta">
                <span>{item.source === "builtin" ? <><ShieldCheck size={12} />系统内置</> : item.source === "draft" ? <><Sparkles size={12} />未发布草稿</> : `v${item.current_version}`}</span>
                <span>{item.created_by}</span>
              </div>
              <footer>
                {item.can_run && <button className="primary-button" onClick={() => { setRunTarget(item); setRunInput(""); }}><Play size={14} />运行</button>}
                {item.can_edit && <button className="secondary-button" onClick={() => openItem(item)}><Edit3 size={14} />{item.source === "draft" ? "继续编辑" : "查看"}</button>}
                {item.can_disable && <button className="icon-button" title="停用" onClick={() => void changeStatus(item, "disable")}><PauseCircle size={15} /></button>}
                {item.can_archive && item.source === "user" && <button className="icon-button" title="归档" onClick={() => void changeStatus(item, "archive")}><Archive size={15} /></button>}
              </footer>
            </article>
          ))}
          {visible.length === 0 && <div className="builder-empty"><Bot size={24} /><strong>没有匹配的智能体</strong><span>调整搜索或筛选条件后重试</span></div>}
        </div>
      )}

      {runTarget && (
        <div className="builder-modal-backdrop" role="presentation" onMouseDown={() => !running && setRunTarget(null)}>
          <section className="builder-modal" role="dialog" aria-modal="true" aria-labelledby="run-dialog-title" onMouseDown={(event) => event.stopPropagation()}>
            <header><div><span>{runTarget.kind === "agent" ? <Bot size={17} /> : <Boxes size={17} />}</span><div><h2 id="run-dialog-title">运行 {runTarget.name}</h2><p>本次运行固定使用版本 {runTarget.current_version || 1}</p></div></div><button className="icon-button" onClick={() => setRunTarget(null)} disabled={running} title="关闭"><X size={16} /></button></header>
            <label className="builder-field"><span>输入内容</span><textarea rows={7} autoFocus value={runInput} onChange={(event) => setRunInput(event.target.value)} placeholder="描述本次需要处理的任务..." /></label>
            <footer><button className="secondary-button" onClick={() => setRunTarget(null)} disabled={running}>取消</button><button className="primary-button" onClick={() => void startRun()} disabled={!runInput.trim() || running}>{running ? <LoaderCircle className="spin" size={15} /> : <Play size={15} />}开始运行</button></footer>
          </section>
        </div>
      )}
    </div>
  );
}
