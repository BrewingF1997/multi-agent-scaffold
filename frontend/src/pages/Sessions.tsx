import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Bot, Clock3, RefreshCw, Search, Trash2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { deleteRun, listRuns } from "../lib/api";
import type { RunState, RunStatus } from "../types/run";

type Filter = "all" | RunStatus;

export function SessionsPage() {
  const navigate = useNavigate();
  const [runs, setRuns] = useState<RunState[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = () => { setLoading(true); void listRuns(100).then(setRuns).finally(() => setLoading(false)); };
  useEffect(load, []);
  const visible = useMemo(() => runs.filter((run) => (filter === "all" || run.status === filter) && run.prompt.toLowerCase().includes(query.toLowerCase())), [filter, query, runs]);
  async function removeRun(run: RunState) {
    if (["pending", "running"].includes(run.status)) return;
    if (!window.confirm("确定删除这条会话记录吗？删除后无法恢复。")) return;
    setError("");
    try {
      await deleteRun(run.id);
      setRuns((current) => current.filter((item) => item.id !== run.id));
      window.dispatchEvent(new Event("runs:changed"));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "删除会话失败");
    }
  }
  return (
    <div className="content-page sessions-page">
      <header className="content-header"><div><h1>会话</h1><p>{runs.length} 个运行记录</p></div><button className="icon-button" onClick={load} title="刷新"><RefreshCw className={loading ? "spin" : ""} size={16} /></button></header>
      <div className="session-tools">
        <label><Search size={15} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索会话" /></label>
        <div className="segment-control">
          {(["all", "running", "completed", "failed"] as Filter[]).map((value) => <button key={value} className={filter === value ? "active" : ""} onClick={() => setFilter(value)}>{value === "all" ? "全部" : value}</button>)}
        </div>
      </div>
      <div className="session-table">
        <div className="session-table-head"><span>会话</span><span>预设</span><span>状态</span><span>创建时间</span><span /></div>
        {visible.map((run) => (
          <div
            className="session-table-row"
            key={run.id}
            role="button"
            tabIndex={0}
            onClick={() => navigate(`/agent/run?run=${encodeURIComponent(run.id)}`)}
            onKeyDown={(event) => { if (event.key === "Enter") navigate(`/agent/run?run=${encodeURIComponent(run.id)}`); }}
          >
            <span className="session-title"><i><Bot size={15} /></i><strong>{run.prompt}</strong></span>
            <span>{run.preset}</span><span><i className={`run-status status-${run.status}`}>{run.status}</i></span>
            <span className="session-date"><Clock3 size={12} />{new Date(run.created_at).toLocaleString("zh-CN")}</span>
            <button
              className="session-delete-button"
              disabled={["pending", "running"].includes(run.status)}
              onClick={(event) => { event.stopPropagation(); void removeRun(run); }}
              title={["pending", "running"].includes(run.status) ? "运行中的会话暂不能删除" : "删除会话"}
              aria-label={`删除会话：${run.prompt}`}
            >{["pending", "running"].includes(run.status) ? <ArrowRight size={14} /> : <Trash2 size={14} />}</button>
          </div>
        ))}
        {!loading && visible.length === 0 && <div className="empty-state">没有匹配的会话</div>}
      </div>
      {error && <div className="inline-error sessions-error">{error}</div>}
    </div>
  );
}
