import { useEffect, useState } from "react";
import { CheckCircle2, KeyRound, Moon, Server, Sun } from "lucide-react";
import { getHealth } from "../lib/api";
import { getSidebarCompact, getTheme, setSidebarCompact, setTheme, type ThemePreference } from "../lib/preferences";
import type { HealthStatus } from "../types/run";

export function SettingsPage() {
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [theme, setThemeState] = useState<ThemePreference>(getTheme);
  const [compact, setCompact] = useState(getSidebarCompact);
  useEffect(() => { void getHealth().then(setHealth).catch(() => setHealth(null)); }, []);
  function changeTheme(value: ThemePreference) { setThemeState(value); setTheme(value); }
  function changeCompact(value: boolean) { setCompact(value); setSidebarCompact(value); }
  return (
    <div className="content-page settings-page">
      <header className="content-header"><div><h1>设置</h1><p>运行环境与界面偏好</p></div></header>
      <section className="settings-group">
        <div className="settings-heading"><Server size={18} /><div><h2>LLM 运行环境</h2><p>当前后端进程</p></div></div>
        <div className="setting-row"><span><strong>连接状态</strong><small>FastAPI</small></span><i className={`connection-chip ${health ? "online" : ""}`}>{health ? <CheckCircle2 size={13} /> : null}{health ? "Connected" : "Offline"}</i></div>
        <div className="setting-row"><span><strong>模式</strong><small>LLM_MODE</small></span><code>{health?.llm_mode || "-"}</code></div>
        <div className="setting-row"><span><strong>模型</strong><small>OPENAI_MODEL</small></span><code>{health?.model || "-"}</code></div>
        <div className="setting-row"><span><strong>持久化数据库</strong><small>DATABASE_URL / MYSQL_HOST</small></span><code>{health?.database || "-"}</code></div>
        <div className="setting-row"><span><strong>网关</strong><small>OPENAI_BASE_URL</small></span><code>{health?.base_url || "-"}</code></div>
        <div className="setting-row"><span><strong>密钥</strong><small>OPENAI_API_KEY</small></span><i className="key-state"><KeyRound size={13} />{health?.key_configured ? "Configured" : "Missing"}</i></div>
      </section>
      <section className="settings-group">
        <div className="settings-heading"><Sun size={18} /><div><h2>界面</h2><p>本地偏好</p></div></div>
        <div className="setting-row"><span><strong>主题</strong><small>显示模式</small></span><div className="segment-control"><button className={theme === "light" ? "active" : ""} onClick={() => changeTheme("light")}><Sun size={13} />浅色</button><button className={theme === "dark" ? "active" : ""} onClick={() => changeTheme("dark")}><Moon size={13} />深色</button></div></div>
        <div className="setting-row"><span><strong>侧边栏</strong><small>默认宽度</small></span><button className={`toggle ${compact ? "on" : ""}`} onClick={() => changeCompact(!compact)} aria-pressed={compact}><span /></button></div>
      </section>
    </div>
  );
}
