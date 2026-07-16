import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, CheckCircle2, Database, FolderCheck, Layers3, LoaderCircle, Save, Server, TestTube2, XCircle } from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { getProject, saveProject, testDatabase, validateProjectPath } from "../lib/api";
import type { ProjectPayload, StackType } from "../types/project";

const INITIAL: ProjectPayload = {
  owner: "", name: "", description: "", root_path: "", stacks: [], create_directory: false,
  frontend_config: { technology: "React", custom_technology: "", subdirectory: "frontend" },
  backend_config: { technology: "FastAPI", custom_technology: "", subdirectory: "backend" },
  database_config: { type: "MySQL", host: "localhost", port: 3306, database_name: "", username: "", password: "", parameters: {}, ssl: false },
};

const STACK_OPTIONS: Array<{ id: StackType; label: string; description: string; icon: typeof Layers3 }> = [
  { id: "frontend", label: "前端", description: "页面、组件与前端验证", icon: Layers3 },
  { id: "backend", label: "后端", description: "API、服务与自动化测试", icon: Server },
  { id: "database", label: "数据库", description: "模型、迁移与连接验证", icon: Database },
];

function fullPath(root: string, subdirectory?: string) { if (!root || !subdirectory) return "-"; return `${root.replace(/[\\/]$/, "")}\\${subdirectory.replace(/^[\\/]/, "")}`; }

export function ProjectFormPage() {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const [form, setForm] = useState<ProjectPayload>(INITIAL);
  const [loading, setLoading] = useState(Boolean(projectId));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [pathState, setPathState] = useState<{ ok: boolean; message: string } | null>(null);
  const [dbState, setDbState] = useState<{ ok: boolean; message: string } | null>(null);
  useEffect(() => { if (!projectId) return; void getProject(projectId).then((project) => setForm({
    owner: project.owner, name: project.name, description: project.description, root_path: project.root_path, stacks: project.stacks, create_directory: false,
    frontend_config: project.frontend_config || INITIAL.frontend_config,
    backend_config: project.backend_config || INITIAL.backend_config,
    database_config: project.database_config ? { ...project.database_config, password: "" } : INITIAL.database_config,
  })).catch((caught) => setError(caught instanceof Error ? caught.message : "加载项目失败")).finally(() => setLoading(false)); }, [projectId]);
  const selected = useMemo(() => new Set(form.stacks), [form.stacks]);
  function toggleStack(stack: StackType) { setForm((current) => ({ ...current, stacks: current.stacks.includes(stack) ? current.stacks.filter((item) => item !== stack) : [...current.stacks, stack] })); }
  async function checkPath() {
    setPathState(null);
    try { const result = await validateProjectPath({ root_path: form.root_path, frontend_subdirectory: selected.has("frontend") ? form.frontend_config?.subdirectory : undefined, backend_subdirectory: selected.has("backend") ? form.backend_config?.subdirectory : undefined, create: form.create_directory }); setPathState({ ok: true, message: `目录可用：${String(result.root_path)}` }); }
    catch (caught) { setPathState({ ok: false, message: caught instanceof Error ? caught.message : "目录验证失败" }); }
  }
  async function checkDatabase() {
    if (!form.database_config) return;
    setDbState(null);
    try { const result = await testDatabase(form.database_config); setDbState({ ok: result.success, message: result.message }); } catch (caught) { setDbState({ ok: false, message: caught instanceof Error ? caught.message : "连接测试失败" }); }
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault(); setError("");
    if (form.stacks.length === 0) { setError("请至少选择一项技术栈"); return; }
    setSaving(true);
    try { const saved = await saveProject(form, projectId); navigate(`/projects/${saved.id}`); } catch (caught) { setError(caught instanceof Error ? caught.message : "保存项目失败"); } finally { setSaving(false); }
  }
  if (loading) return <div className="project-form-page centered-loading"><LoaderCircle className="spin" size={22} />正在读取项目配置</div>;
  return <div className="project-form-page">
    <div className="page-topbar"><div><h1>{projectId ? "项目设置" : "新建项目"}</h1><span>配置项目边界、代码目录和执行上下文</span></div><button className="secondary-button" onClick={() => navigate(projectId ? `/projects/${projectId}` : "/projects")}><ArrowLeft size={15} />返回</button></div>
    <form className="project-form" onSubmit={(event) => void submit(event)}>
      <section className="form-section"><header><span>01</span><div><h2>基本信息</h2><p>用于识别项目和明确责任边界</p></div></header><div className="form-grid two-columns">
        <label className="field"><span>项目负责人 <b>*</b></span><input required maxLength={100} value={form.owner} onChange={(e) => setForm({ ...form, owner: e.target.value })} placeholder="例如：张明" /></label>
        <label className="field"><span>项目名称 <b>*</b></span><input required maxLength={100} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="例如：供应链协同平台" /></label>
        <label className="field full"><span>项目简介</span><textarea maxLength={2000} rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="说明项目目标、用户和关键范围" /><small>{form.description.length}/2000</small></label>
      </div></section>
      <section className="form-section"><header><span>02</span><div><h2>项目目录</h2><p>所有计划工作目录必须位于此目录内</p></div></header><div className="form-grid">
        <label className="field"><span>绝对路径 <b>*</b></span><div className="input-action"><input required value={form.root_path} onChange={(e) => { setForm({ ...form, root_path: e.target.value }); setPathState(null); }} placeholder="E:\\PROJECTS\\supply-chain" /><button type="button" onClick={() => void checkPath()}><FolderCheck size={15} />验证</button></div></label>
        <label className="check-line"><input type="checkbox" checked={form.create_directory} onChange={(e) => setForm({ ...form, create_directory: e.target.checked })} /><span>目录不存在时创建</span></label>
        {pathState && <div className={`validation-result ${pathState.ok ? "success" : "danger"}`}>{pathState.ok ? <CheckCircle2 size={15} /> : <XCircle size={15} />}{pathState.message}</div>}
      </div></section>
      <section className="form-section"><header><span>03</span><div><h2>技术栈</h2><p>只为勾选的能力生成计划步骤</p></div></header>
        <div className="stack-selector">{STACK_OPTIONS.map(({ id, label, description, icon: Icon }) => <label className={selected.has(id) ? "selected" : ""} key={id}><input type="checkbox" checked={selected.has(id)} onChange={() => toggleStack(id)} /><Icon size={18} /><span><strong>{label}</strong><small>{description}</small></span></label>)}</div>
        {selected.has("frontend") && form.frontend_config && <div className="config-band"><h3><Layers3 size={16} />前端配置</h3><div className="form-grid two-columns"><label className="field"><span>技术栈</span><select value={form.frontend_config.technology} onChange={(e) => setForm({ ...form, frontend_config: { ...form.frontend_config!, technology: e.target.value as typeof form.frontend_config.technology } })}><option>Vue 3</option><option>React</option><option>Angular</option><option>Other</option></select></label>{form.frontend_config.technology === "Other" && <label className="field"><span>自定义技术栈</span><input value={form.frontend_config.custom_technology || ""} onChange={(e) => setForm({ ...form, frontend_config: { ...form.frontend_config!, custom_technology: e.target.value } })} /></label>}<label className="field"><span>前端代码子目录</span><input value={form.frontend_config.subdirectory} onChange={(e) => setForm({ ...form, frontend_config: { ...form.frontend_config!, subdirectory: e.target.value } })} /></label><div className="computed-path"><span>完整路径</span><code>{fullPath(form.root_path, form.frontend_config.subdirectory)}</code></div></div></div>}
        {selected.has("backend") && form.backend_config && <div className="config-band"><h3><Server size={16} />后端配置</h3><div className="form-grid two-columns"><label className="field"><span>技术栈</span><select value={form.backend_config.technology} onChange={(e) => setForm({ ...form, backend_config: { ...form.backend_config!, technology: e.target.value as typeof form.backend_config.technology } })}><option>Spring Boot</option><option>FastAPI</option><option>NestJS</option><option>Other</option></select></label>{form.backend_config.technology === "Other" && <label className="field"><span>自定义技术栈</span><input value={form.backend_config.custom_technology || ""} onChange={(e) => setForm({ ...form, backend_config: { ...form.backend_config!, custom_technology: e.target.value } })} /></label>}<label className="field"><span>后端代码子目录</span><input value={form.backend_config.subdirectory} onChange={(e) => setForm({ ...form, backend_config: { ...form.backend_config!, subdirectory: e.target.value } })} /></label><div className="computed-path"><span>完整路径</span><code>{fullPath(form.root_path, form.backend_config.subdirectory)}</code></div></div></div>}
        {selected.has("database") && form.database_config && <div className="config-band"><h3><Database size={16} />数据库配置</h3><div className="form-grid three-columns"><label className="field"><span>类型</span><select value={form.database_config.type} onChange={(e) => setForm({ ...form, database_config: { ...form.database_config!, type: e.target.value } })}><option>MySQL</option><option>PostgreSQL</option><option>SQL Server</option><option>SQLite</option><option>Other</option></select></label><label className="field"><span>主机</span><input value={form.database_config.host} onChange={(e) => setForm({ ...form, database_config: { ...form.database_config!, host: e.target.value } })} /></label><label className="field"><span>端口</span><input type="number" min={1} max={65535} value={form.database_config.port} onChange={(e) => setForm({ ...form, database_config: { ...form.database_config!, port: Number(e.target.value) } })} /></label><label className="field"><span>数据库名</span><input value={form.database_config.database_name} onChange={(e) => setForm({ ...form, database_config: { ...form.database_config!, database_name: e.target.value } })} placeholder="可留空，仅测试服务器" /></label><label className="field"><span>用户名</span><input value={form.database_config.username} onChange={(e) => setForm({ ...form, database_config: { ...form.database_config!, username: e.target.value } })} /></label><label className="field"><span>密码</span><input type="password" autoComplete="new-password" value={form.database_config.password || ""} onChange={(e) => setForm({ ...form, database_config: { ...form.database_config!, password: e.target.value } })} placeholder={projectId && form.database_config.credential_configured ? "已配置，留空则保持" : "不会由 API 回显"} /></label></div><div className="database-actions"><label className="check-line"><input type="checkbox" checked={form.database_config.ssl} onChange={(e) => setForm({ ...form, database_config: { ...form.database_config!, ssl: e.target.checked } })} /><span>启用 SSL</span></label><button className="secondary-button" type="button" onClick={() => void checkDatabase()}><TestTube2 size={15} />测试连接</button>{dbState && <span className={dbState.ok ? "text-success" : "text-danger"}>{dbState.message}</span>}</div></div>}
      </section>
      {error && <div className="notice danger-notice">{error}</div>}
      <div className="form-actions"><button className="secondary-button" type="button" onClick={() => navigate(projectId ? `/projects/${projectId}` : "/projects")}>取消</button><button className="primary-button" disabled={saving} type="submit">{saving ? <LoaderCircle className="spin" size={15} /> : <Save size={15} />}{saving ? "保存中" : "保存项目"}</button></div>
    </form>
  </div>;
}
