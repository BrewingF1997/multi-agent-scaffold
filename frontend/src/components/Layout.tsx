import { useCallback, useEffect, useState } from "react";
import {
  Bot,
  ChevronLeft,
  ChevronRight,
  CircleGauge,
  History,
  Home,
  Moon,
  Plus,
  FolderKanban,
  Settings,
  Sun,
  Trash2,
  Workflow,
} from "lucide-react";
import { NavLink, Outlet, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { deleteRun, getHealth, listRuns } from "../lib/api";
import { getSidebarCompact, getTheme, setSidebarCompact, setTheme } from "../lib/preferences";
import type { HealthStatus, RunState } from "../types/run";

const NAV = [
  { to: "/", label: "首页", icon: Home },
  { to: "/agent", label: "智能体", icon: Bot },
  { to: "/projects", label: "项目管理", icon: FolderKanban },
  { to: "/sessions", label: "会话", icon: History },
  { to: "/settings", label: "设置", icon: Settings },
];

export function Layout() {
  const [compact, setCompact] = useState(getSidebarCompact);
  const [theme, setThemeState] = useState(getTheme);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [recent, setRecent] = useState<RunState[]>([]);
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const activeRun = searchParams.get("run");

  const refresh = useCallback(() => {
    void listRuns(5).then(setRecent).catch(() => setRecent([]));
    void getHealth().then(setHealth).catch(() => setHealth(null));
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    refresh();
    window.addEventListener("runs:changed", refresh);
    return () => window.removeEventListener("runs:changed", refresh);
  }, [refresh, theme]);

  useEffect(() => {
    const syncPreferences = () => {
      setCompact(getSidebarCompact());
      setThemeState(getTheme());
    };
    window.addEventListener("preferences:changed", syncPreferences);
    return () => window.removeEventListener("preferences:changed", syncPreferences);
  }, []);

  function toggleCompact() {
    const next = !compact;
    setCompact(next);
    setSidebarCompact(next);
  }

  function toggleTheme() {
    const next = theme === "light" ? "dark" : "light";
    setThemeState(next);
    setTheme(next);
  }

  async function removeRun(run: RunState) {
    if (["pending", "running"].includes(run.status)) return;
    if (!window.confirm("确定删除这条会话记录吗？删除后无法恢复。")) return;
    try {
      await deleteRun(run.id);
      setRecent((current) => current.filter((item) => item.id !== run.id));
      window.dispatchEvent(new Event("runs:changed"));
      if (activeRun === run.id) navigate("/agent", { replace: true });
    } catch (caught) {
      window.alert(caught instanceof Error ? caught.message : "删除会话失败");
    }
  }

  return (
    <div className={`app-layout ${compact ? "sidebar-compact" : ""}`}>
      <aside className="sidebar">
        <div className="sidebar-brand">
          <span className="brand-symbol"><Workflow size={19} /></span>
          {!compact && <span className="brand-copy"><strong>Agent Workshop</strong><small>Multi-agent console</small></span>}
        </div>

        <nav className="primary-nav" aria-label="主导航">
          {NAV.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} end={to === "/"} title={compact ? label : undefined}>
              <Icon size={17} /> {!compact && <span>{label}</span>}
            </NavLink>
          ))}
        </nav>

        {!compact && (
          <div className="sidebar-sessions">
            <div className="sidebar-section-head">
              <span>最近会话</span>
              <button onClick={() => navigate("/agent/run")} title="新建会话"><Plus size={14} /></button>
            </div>
            <div className="recent-session-list">
              {recent.map((run) => (
                <div className="recent-session-item" key={run.id}>
                  <button
                    className={`recent-session-open ${activeRun === run.id && location.pathname === "/agent/run" ? "active" : ""}`}
                    onClick={() => navigate(`/agent/run?run=${encodeURIComponent(run.id)}`)}
                    title={run.prompt}
                  >
                    <span className={`session-dot status-${run.status}`} />
                    <span>{run.prompt}</span>
                  </button>
                  <button
                    className="recent-session-delete"
                    disabled={["pending", "running"].includes(run.status)}
                    onClick={() => void removeRun(run)}
                    title={["pending", "running"].includes(run.status) ? "运行中的会话暂不能删除" : "删除会话"}
                    aria-label={`删除会话：${run.prompt}`}
                  ><Trash2 size={14} /></button>
                </div>
              ))}
              {recent.length === 0 && <span className="sidebar-empty">暂无会话</span>}
            </div>
          </div>
        )}

        <div className="sidebar-footer">
          {!compact && (
            <div className="runtime-mini">
              <CircleGauge size={15} />
              <span><strong>{health?.model || "Backend offline"}</strong><small>{health ? health.llm_mode : "Disconnected"}</small></span>
              <i className={health ? "online" : ""} />
            </div>
          )}
          <div className="sidebar-actions">
            <button onClick={toggleTheme} title={theme === "dark" ? "浅色模式" : "深色模式"}>
              {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
            </button>
            <button onClick={toggleCompact} title={compact ? "展开侧边栏" : "收起侧边栏"}>
              {compact ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
            </button>
          </div>
        </div>
      </aside>
      <main className="main-surface"><Outlet /></main>
    </div>
  );
}
