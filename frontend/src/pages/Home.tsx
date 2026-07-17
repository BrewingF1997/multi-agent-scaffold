import { useEffect, useState } from "react";
import { ArrowRight, Bot, Braces, Clock3, FileText, Plus, Workflow } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { listRuns } from "../lib/api";
import type { RunState } from "../types/run";

const STARTERS = [
  { title: "项目管理系统", prompt: "设计一个项目管理系统，支持项目、任务、负责人、截止日期和状态流转。", icon: Workflow },
  { title: "客户工单平台", prompt: "设计一个客户工单平台，支持工单创建、分派、优先级、处理记录和 SLA。", icon: FileText },
  { title: "资产管理系统", prompt: "设计一个企业资产管理系统，支持资产入库、领用、盘点、维修和报废。", icon: Braces },
];

export function HomePage() {
  const navigate = useNavigate();
  const [runs, setRuns] = useState<RunState[]>([]);
  useEffect(() => { void listRuns(4).then(setRuns).catch(() => setRuns([])); }, []);
  return (
    <div className="content-page home-page">
      <header className="content-header"><div><h1>首页</h1><p>工作台</p></div><button className="primary-button" onClick={() => navigate("/agent/run")}><Plus size={15} />新建会话</button></header>
      <section className="home-primary">
        <div className="home-agent-mark"><Bot size={22} /></div>
        <div><h2>软件设计联队</h2><p>test preset · 2 agents</p></div>
        <button onClick={() => navigate("/agent/run")}><ArrowRight size={17} /></button>
      </section>
      <section className="page-section">
        <div className="section-heading"><h2>快速开始</h2></div>
        <div className="starter-grid">
          {STARTERS.map(({ title, prompt, icon: Icon }) => (
            <button key={title} onClick={() => navigate("/agent/run", { state: { prompt } })}><Icon size={18} /><strong>{title}</strong><span>{prompt}</span><ArrowRight size={14} /></button>
          ))}
        </div>
      </section>
      <section className="page-section">
        <div className="section-heading"><h2>最近会话</h2><button onClick={() => navigate("/sessions")}>查看全部</button></div>
        <div className="recent-runs">
          {runs.map((run) => (
            <button key={run.id} onClick={() => navigate(`/agent/run?run=${encodeURIComponent(run.id)}`)}>
              <span className={`run-icon status-${run.status}`}><Bot size={16} /></span>
              <span className="run-copy"><strong>{run.prompt}</strong><small><Clock3 size={12} />{new Date(run.created_at).toLocaleString("zh-CN")}</small></span>
              <i className={`run-status status-${run.status}`}>{run.status}</i><ArrowRight size={14} />
            </button>
          ))}
          {runs.length === 0 && <div className="empty-state">暂无会话</div>}
        </div>
      </section>
    </div>
  );
}
