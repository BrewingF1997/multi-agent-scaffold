import { useEffect, useState } from "react";
import { ArrowRight, CalendarDays, FolderKanban, FolderRoot, Plus, RefreshCw, Search, Trash2, UserRound } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { deleteProject, listProjects } from "../lib/api";
import type { Page, Project } from "../types/project";

const EMPTY_PAGE: Page<Project> = { items: [], total: 0, page: 1, page_size: 12 };
const STACK_LABELS = { frontend: "前端", backend: "后端", database: "数据库" };

export function ProjectsPage() {
  const navigate = useNavigate();
  const [data, setData] = useState(EMPTY_PAGE);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("updated_at");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = () => {
    setLoading(true); setError("");
    void listProjects({ page, search, sort }).then(setData).catch((caught) => setError(caught instanceof Error ? caught.message : "加载项目失败")).finally(() => setLoading(false));
  };
  useEffect(load, [page, search, sort]);
  async function remove(project: Project) {
    if (!window.confirm(`确定删除项目“${project.name}”吗？\n\n将删除系统中的项目元数据、附件、执行记录和产物；不会删除 ${project.root_path} 中的源码。`)) return;
    try { await deleteProject(project.id); load(); } catch (caught) { setError(caught instanceof Error ? caught.message : "删除项目失败"); }
  }
  return <div className="content-page projects-page">
    <header className="content-header"><div><h1>项目管理</h1><p>长期软件项目与多智能体交付工作台</p></div><button className="primary-button" onClick={() => navigate("/projects/new")}><Plus size={15} />新建项目</button></header>
    <div className="project-toolbar">
      <form onSubmit={(event) => { event.preventDefault(); setPage(1); setSearch(query); }}><Search size={15} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索项目名称或负责人" /></form>
      <label><span>排序</span><select value={sort} onChange={(event) => { setPage(1); setSort(event.target.value); }}><option value="updated_at">最近更新</option><option value="created_at">创建时间</option></select></label>
      <button className="icon-button" onClick={load} title="刷新" aria-label="刷新项目"><RefreshCw className={loading ? "spin" : ""} size={16} /></button>
    </div>
    {error && <div className="notice danger-notice">{error}</div>}
    {loading && data.items.length === 0 ? <div className="project-empty"><RefreshCw className="spin" size={20} /><strong>正在加载项目</strong></div> : data.items.length === 0 ? <div className="project-empty"><FolderKanban size={30} /><strong>还没有项目</strong><span>创建一个项目，配置代码目录和技术栈后开始规划任务。</span><button className="primary-button" onClick={() => navigate("/projects/new")}><Plus size={15} />新建项目</button></div> :
      <><div className="project-grid">{data.items.map((project) => <article className="project-card" key={project.id}>
        <header><div className="project-mark"><FolderKanban size={18} /></div><div><h2>{project.name}</h2><span><UserRound size={12} />{project.owner}</span></div><button className="project-delete" onClick={() => void remove(project)} title="删除项目" aria-label={`删除项目：${project.name}`}><Trash2 size={15} /></button></header>
        <p>{project.description || "暂无项目简介"}</p>
        <div className="stack-tags">{project.stacks.map((stack) => <span key={stack}>{STACK_LABELS[stack]}</span>)}</div>
        <div className="project-path" title={project.root_path}><FolderRoot size={13} /><code>{project.root_path}</code></div>
        <div className="project-stats"><span><i className="stat-running" />执行中 <strong>{project.task_stats?.running || 0}</strong></span><span><i className="stat-ready" />待执行 <strong>{(project.task_stats?.ready || 0) + (project.task_stats?.queued || 0)}</strong></span><span><i className="stat-failed" />失败 <strong>{project.task_stats?.failed || 0}</strong></span><span><i className="stat-completed" />完成 <strong>{project.task_stats?.completed || 0}</strong></span></div>
        <footer><span><CalendarDays size={12} />更新于 {new Date(project.updated_at).toLocaleString("zh-CN")}</span><button onClick={() => navigate(`/projects/${project.id}`)}>进入项目<ArrowRight size={14} /></button></footer>
      </article>)}</div>{data.total > data.page_size && <div className="pagination"><button className="secondary-button" disabled={page === 1} onClick={() => setPage((value) => value - 1)}>上一页</button><span>第 {page} / {Math.ceil(data.total / data.page_size)} 页</span><button className="secondary-button" disabled={page >= Math.ceil(data.total / data.page_size)} onClick={() => setPage((value) => value + 1)}>下一页</button></div>}</>}
  </div>;
}
