import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Bot, Boxes, Check, ChevronRight, Code2, GitBranch, LoaderCircle, Play, Plus, Save, Send, ShieldCheck, Trash2, X } from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { createAgentDraft, generateAgentDraft, getAgentDraft, getRun, publishAgentDraft, testAgentDraft, updateAgentDraft, validateAgentDraft } from "../lib/api";
import type { AgentContent, AgentKind, DefinitionDraft, DraftRequirement, TeamContent } from "../types/agentBuilder";
import type { RunState } from "../types/run";

const EMPTY_REQUIREMENT: DraftRequirement = { kind: "agent", requirement: "", name: "", target_users: "", expected_input: "", expected_output: "", rules: "", requested_tools: [], reuse_existing: true };

function isAgent(content: AgentContent | TeamContent): content is AgentContent { return "system_prompt" in content; }

export function AgentBuilderPage() {
  const navigate = useNavigate();
  const { draftId } = useParams();
  const [mode, setMode] = useState<AgentKind | null>(null);
  const [requirement, setRequirement] = useState<DraftRequirement>(EMPTY_REQUIREMENT);
  const [draft, setDraft] = useState<DefinitionDraft | null>(null);
  const [content, setContent] = useState<AgentContent | TeamContent | null>(null);
  const [yamlText, setYamlText] = useState("");
  const [tab, setTab] = useState<"form" | "yaml">("form");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [testInput, setTestInput] = useState("");
  const [testRun, setTestRun] = useState<RunState | null>(null);
  const [showPublish, setShowPublish] = useState(false);

  useEffect(() => {
    if (!draftId) return;
    setBusy(true);
    void getAgentDraft(draftId).then((loaded) => {
      setDraft(loaded); setMode(loaded.kind); setRequirement(loaded.requirement); setContent(loaded.content); setYamlText(loaded.yaml_text);
    }).catch((caught) => setError(caught instanceof Error ? caught.message : "无法加载草稿")).finally(() => setBusy(false));
  }, [draftId]);

  const step = !draft ? 1 : draft.content ? 3 : 2;
  const valid = Boolean(draft && draft.validation_errors.length === 0 && content);

  async function createAndGenerate() {
    if (!mode || requirement.requirement.trim().length < 10 || busy) return;
    setBusy(true); setError("");
    try {
      const created = await createAgentDraft({ ...requirement, kind: mode, name: requirement.name?.trim() || null });
      let generated = await generateAgentDraft(created.id);
      navigate(`/agent/drafts/${encodeURIComponent(created.id)}`, { replace: true });
      while (generated.status === "generating") {
        await new Promise((resolve) => window.setTimeout(resolve, 500));
        generated = await getAgentDraft(created.id);
      }
      setDraft(generated); setContent(generated.content); setYamlText(generated.yaml_text);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "生成草稿失败");
    } finally { setBusy(false); }
  }

  async function saveStructured(validate = false) {
    if (!draft || !content || busy) return;
    setBusy(true); setError("");
    try {
      let updated = await updateAgentDraft(draft.id, { content: JSON.parse(JSON.stringify(content)) as Record<string, unknown> });
      if (validate) updated = await validateAgentDraft(draft.id);
      setDraft(updated); setContent(updated.content); setYamlText(updated.yaml_text);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "保存失败"); }
    finally { setBusy(false); }
  }

  async function saveYaml() {
    if (!draft || busy) return;
    setBusy(true); setError("");
    try {
      const updated = await updateAgentDraft(draft.id, { yaml_text: yamlText });
      setDraft(updated); setContent(updated.content); setYamlText(updated.yaml_text || yamlText);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "YAML 保存失败"); }
    finally { setBusy(false); }
  }

  async function runTest() {
    if (!draft || !testInput.trim() || !valid || busy) return;
    setBusy(true); setError(""); setTestRun(null);
    try {
      let updated = await updateAgentDraft(draft.id, { content: JSON.parse(JSON.stringify(content)) as Record<string, unknown> });
      updated = await validateAgentDraft(draft.id);
      setDraft(updated); setContent(updated.content); setYamlText(updated.yaml_text);
      if (updated.validation_errors.length) throw new Error("当前编辑内容未通过校验");
      const created = await testAgentDraft(draft.id, testInput.trim());
      let current = await getRun(created.id);
      setTestRun(current);
      while (["pending", "running"].includes(current.status)) {
        await new Promise((resolve) => window.setTimeout(resolve, 350));
        current = await getRun(created.id); setTestRun(current);
      }
    } catch (caught) { setError(caught instanceof Error ? caught.message : "试运行失败"); }
    finally { setBusy(false); }
  }

  async function publish() {
    if (!draft || busy) return;
    setBusy(true); setError("");
    try {
      if (!content) throw new Error("草稿内容为空");
      let updated = await updateAgentDraft(draft.id, { content: JSON.parse(JSON.stringify(content)) as Record<string, unknown> });
      updated = await validateAgentDraft(draft.id);
      setDraft(updated); setContent(updated.content); setYamlText(updated.yaml_text);
      if (updated.validation_errors.length) throw new Error("当前编辑内容未通过校验");
      const key = `publish-${draft.id}-${Date.now()}`;
      const definition = await publishAgentDraft(draft.id, key);
      navigate(`/agent/definitions/${encodeURIComponent(definition.id)}`, { replace: true });
    } catch (caught) { setError(caught instanceof Error ? caught.message : "发布失败"); setShowPublish(false); }
    finally { setBusy(false); }
  }

  function updateBase(field: "id" | "name" | "description", value: string) { if (content) setContent({ ...content, [field]: value }); }
  function updateCapabilities(value: string) { if (content) setContent({ ...content, capabilities: value.split(",").map((item) => item.trim()).filter(Boolean) }); }

  if (!draftId && !mode) return (
    <div className="content-page builder-page">
      <header className="content-header"><div><h1>新增智能体</h1><p>选择适合目标的创建模式</p></div><button className="secondary-button" onClick={() => navigate("/agent")}><ArrowLeft size={15} />返回目录</button></header>
      <div className="builder-narrow">
        <div className="builder-mode-intro"><span>第一步</span><h2>你希望创建什么？</h2><p>选择后仍可返回切换，已填写的需求会保留。</p></div>
        <div className="builder-mode-grid">
          <button onClick={() => { setMode("agent"); setRequirement((current) => ({ ...current, kind: "agent" })); }}><i><Bot size={24} /></i><strong>单智能体</strong><span>一个清晰角色独立接收输入并交付结果</span><small>适合设计师、审查员、内容生成器</small><ChevronRight size={18} /></button>
          <button onClick={() => { setMode("team"); setRequirement((current) => ({ ...current, kind: "team" })); }}><i><Boxes size={24} /></i><strong>联合智能体</strong><span>多个专业角色通过 DAG 串并行协作</span><small>适合分阶段交付、复核和汇总流程</small><ChevronRight size={18} /></button>
        </div>
      </div>
    </div>
  );

  if (!draft) return (
    <div className="content-page builder-page">
      <header className="content-header"><div><h1>描述{mode === "team" ? "联合" : "单"}智能体目标</h1><p>系统只生成声明式草稿，不会自动发布或执行</p></div><button className="secondary-button" onClick={() => setMode(null)}><ArrowLeft size={15} />切换模式</button></header>
      <div className="builder-form-shell">
        <BuilderSteps current={step} />
        <section className="builder-form-section">
          <div className="builder-section-title"><span><SparkIcon /></span><div><h2>需求说明</h2><p>目标越具体，生成的配置越容易直接使用。</p></div></div>
          <label className="builder-field required"><span>智能体用途</span><textarea rows={6} value={requirement.requirement} onChange={(event) => setRequirement({ ...requirement, requirement: event.target.value })} placeholder="说明要解决的问题、工作边界以及成功标准..." /><small>{requirement.requirement.length}/20000，至少 10 个字符</small></label>
          <div className="builder-two-columns">
            <label className="builder-field"><span>名称</span><input value={requirement.name || ""} onChange={(event) => setRequirement({ ...requirement, name: event.target.value })} placeholder="留空由 AI 建议" /></label>
            <label className="builder-field"><span>目标用户或场景</span><input value={requirement.target_users} onChange={(event) => setRequirement({ ...requirement, target_users: event.target.value })} placeholder="例如：研发团队的需求评审" /></label>
          </div>
          <div className="builder-two-columns">
            <label className="builder-field"><span>期望输入</span><textarea rows={3} value={requirement.expected_input} onChange={(event) => setRequirement({ ...requirement, expected_input: event.target.value })} placeholder="输入字段或示例" /></label>
            <label className="builder-field"><span>期望输出</span><textarea rows={3} value={requirement.expected_output} onChange={(event) => setRequirement({ ...requirement, expected_output: event.target.value })} placeholder="输出格式或示例" /></label>
          </div>
          <label className="builder-field"><span>必须遵守的规则</span><textarea rows={3} value={requirement.rules} onChange={(event) => setRequirement({ ...requirement, rules: event.target.value })} placeholder="业务限制、不能执行的操作或质量要求" /></label>
          {mode === "team" && <label className="builder-check"><input type="checkbox" checked={requirement.reuse_existing} onChange={(event) => setRequirement({ ...requirement, reuse_existing: event.target.checked })} /><span><strong>优先复用已发布智能体</strong><small>联合体会固定引用选中成员的版本</small></span></label>}
        </section>
        {error && <div className="builder-alert error">{error}</div>}
        <div className="builder-actions"><button className="secondary-button" onClick={() => setMode(null)}>上一步</button><button className="primary-button" disabled={busy || requirement.requirement.trim().length < 10} onClick={() => void createAndGenerate()}>{busy ? <LoaderCircle className="spin" size={15} /> : <Send size={15} />}生成配置</button></div>
      </div>
    </div>
  );

  return (
    <div className="content-page builder-page">
      <header className="content-header"><div><h1>{content?.name || "智能体草稿"}</h1><p>{draft.kind === "agent" ? "单智能体" : "联合智能体"} · {draft.id}</p></div><button className="secondary-button" onClick={() => navigate("/agent")}><ArrowLeft size={15} />返回目录</button></header>
      <div className="builder-editor-shell">
        <BuilderSteps current={testRun ? 4 : 3} />
        <div className="builder-editor-tabs"><button className={tab === "form" ? "active" : ""} onClick={() => setTab("form")}><EditIcon />结构化编辑</button><button className={tab === "yaml" ? "active" : ""} onClick={() => setTab("yaml")}><Code2 size={15} />高级 YAML</button></div>
        {content && tab === "form" ? (
          <div className="builder-editor-layout">
            <section className="builder-form-section">
              <div className="builder-section-title"><span>{draft.kind === "agent" ? <Bot size={17} /> : <Boxes size={17} />}</span><div><h2>基本信息</h2><p>ID 创建后不可更改，发布版本由服务端生成。</p></div></div>
              <div className="builder-two-columns"><label className="builder-field required"><span>名称</span><input value={content.name} onChange={(event) => updateBase("name", event.target.value)} /></label><label className="builder-field required"><span>稳定 ID</span><input value={content.id} disabled={Boolean(draft.base_definition_id)} onChange={(event) => updateBase("id", event.target.value)} /></label></div>
              <label className="builder-field required"><span>简介</span><textarea rows={3} value={content.description} onChange={(event) => updateBase("description", event.target.value)} /></label>
              <label className="builder-field"><span>能力标签</span><input value={content.capabilities.join(", ")} onChange={(event) => updateCapabilities(event.target.value)} /><small>使用英文逗号分隔</small></label>
              {isAgent(content) ? <AgentFields content={content} onChange={setContent} /> : <TeamFields content={content} onChange={setContent} />}
            </section>
            <aside className="builder-validation-panel"><h3><ShieldCheck size={16} />校验状态</h3><span className={valid ? "valid" : "invalid"}>{valid ? <Check size={14} /> : <X size={14} />}{valid ? "当前草稿可校验" : `${draft.validation_errors.length} 个问题`}</span>{draft.validation_errors.map((issue, index) => <div key={`${issue.field}-${index}`}><code>{issue.field}</code><p>{issue.message}</p></div>)}<button className="secondary-button" disabled={busy} onClick={() => void saveStructured(true)}><ShieldCheck size={14} />保存并校验</button></aside>
          </div>
        ) : (
          <section className="builder-yaml-panel"><header><div><h2>{draft.kind === "agent" ? "agent.yaml" : "team.yaml"}</h2><p>使用安全 YAML 解析；错误配置不能试运行或发布。</p></div><button className="primary-button" disabled={busy} onClick={() => void saveYaml()}><Save size={14} />解析并保存</button></header><textarea spellCheck={false} value={yamlText} onChange={(event) => setYamlText(event.target.value)} />{draft.validation_errors.length > 0 && <div className="builder-alert error">{draft.validation_errors.map((issue) => `${issue.field}: ${issue.message}`).join("；")}</div>}</section>
        )}

        <section className="builder-test-panel"><div><h2><Play size={17} />试运行</h2><p>草稿在只读安全模式运行，不会加入正式目录。</p></div><textarea rows={4} value={testInput} onChange={(event) => setTestInput(event.target.value)} placeholder="输入一条可验证智能体行为的示例..." /><button className="secondary-button" disabled={!valid || !testInput.trim() || busy} onClick={() => void runTest()}>{busy ? <LoaderCircle className="spin" size={15} /> : <Play size={14} />}试运行</button>{testRun && <div className="builder-run-result"><header><strong>运行结果</strong><span className={`builder-status status-${testRun.status}`}>{testRun.status}</span></header>{testRun.tasks.map((task) => <div key={task.id}><span>{task.id}</span><b>{task.status}</b>{task.output && <pre>{task.output}</pre>}{task.error && <p>{task.error}</p>}</div>)}</div>}</section>
        {error && <div className="builder-alert error">{error}</div>}
        <div className="builder-actions sticky"><span>发布前必须通过 Schema、权限和依赖校验</span><button className="secondary-button" disabled={busy || !content} onClick={() => void saveStructured()}><Save size={14} />保存草稿</button><button className="primary-button" disabled={!valid || busy} onClick={() => setShowPublish(true)}><ShieldCheck size={14} />确认发布</button></div>
      </div>
      {showPublish && content && <PublishDialog draft={draft} content={content} busy={busy} onClose={() => setShowPublish(false)} onPublish={() => void publish()} />}
    </div>
  );
}

function BuilderSteps({ current }: { current: number }) { const steps: Array<[number, string]> = [[1, "描述目标"], [2, "生成草稿"], [3, "确认编辑"], [4, "试运行与发布"]]; return <div className="builder-steps">{steps.map(([number, label]) => <div key={number} className={current >= number ? "active" : ""}><span>{current > number ? <Check size={13} /> : number}</span><b>{label}</b></div>)}</div>; }
function SparkIcon() { return <Bot size={17} />; }
function EditIcon() { return <GitBranch size={15} />; }

function AgentFields({ content, onChange }: { content: AgentContent; onChange: (content: AgentContent) => void }) {
  return <><div className="builder-divider" /><div className="builder-section-title compact"><span><Bot size={16} /></span><div><h2>指令与运行参数</h2></div></div><label className="builder-field required"><span>角色</span><input value={content.role} onChange={(event) => onChange({ ...content, role: event.target.value })} /></label><label className="builder-field required"><span>系统 Prompt</span><textarea rows={10} value={content.system_prompt} onChange={(event) => onChange({ ...content, system_prompt: event.target.value })} /></label><div className="builder-four-columns"><label className="builder-field"><span>温度</span><input type="number" min="0" max="1" step="0.1" value={content.model.temperature} onChange={(event) => onChange({ ...content, model: { ...content.model, temperature: Number(event.target.value) } })} /></label><label className="builder-field"><span>最大输入</span><input type="number" value={content.input.max_length} onChange={(event) => onChange({ ...content, input: { ...content.input, max_length: Number(event.target.value) } })} /></label><label className="builder-field"><span>超时（秒）</span><input type="number" value={content.runtime.timeout_seconds} onChange={(event) => onChange({ ...content, runtime: { ...content.runtime, timeout_seconds: Number(event.target.value) } })} /></label><label className="builder-field"><span>重试次数</span><input type="number" min="0" max="3" value={content.runtime.max_retries} onChange={(event) => onChange({ ...content, runtime: { ...content.runtime, max_retries: Number(event.target.value) } })} /></label></div><div className="builder-two-columns"><label className="builder-field"><span>输出格式</span><select value={content.output.format} onChange={(event) => onChange({ ...content, output: { ...content.output, format: event.target.value as AgentContent["output"]["format"] } })}><option value="markdown">Markdown</option><option value="text">Text</option><option value="json">JSON</option></select></label><label className="builder-field"><span>产物文件名</span><input value={content.output.artifact_name} onChange={(event) => onChange({ ...content, output: { ...content.output, artifact_name: event.target.value } })} /></label></div></>;
}

function TeamFields({ content, onChange }: { content: TeamContent; onChange: (content: TeamContent) => void }) {
  const aliases = content.members.map((member) => member.alias);
  return <><div className="builder-divider" /><div className="builder-list-heading"><div><h2>成员</h2><p>发布后固定引用成员版本。</p></div><button className="secondary-button" onClick={() => onChange({ ...content, members: [...content.members, { alias: `member_${content.members.length + 1}`, agent_id: "software_designer", agent_version: 1 }] })}><Plus size={14} />成员</button></div><div className="builder-member-list">{content.members.map((member, index) => <div key={`${member.alias}-${index}`}><input aria-label="成员别名" value={member.alias} onChange={(event) => onChange({ ...content, members: content.members.map((item, position) => position === index ? { ...item, alias: event.target.value } : item) })} /><input aria-label="智能体 ID" value={member.agent_id} onChange={(event) => onChange({ ...content, members: content.members.map((item, position) => position === index ? { ...item, agent_id: event.target.value } : item) })} /><input aria-label="版本" type="number" min="1" value={member.agent_version} onChange={(event) => onChange({ ...content, members: content.members.map((item, position) => position === index ? { ...item, agent_version: Number(event.target.value) } : item) })} /><button className="icon-button" title="移除成员" disabled={content.members.length <= 2 || content.tasks.some((task) => task.member === member.alias)} onClick={() => onChange({ ...content, members: content.members.filter((_, position) => position !== index) })}><Trash2 size={14} /></button></div>)}</div><div className="builder-divider" /><div className="builder-list-heading"><div><h2>工作流 DAG</h2><p>依赖变化会在服务端重新执行无环校验。</p></div><button className="secondary-button" onClick={() => onChange({ ...content, tasks: [...content.tasks, { id: `task-${content.tasks.length + 1}`, member: aliases[0], description: "", depends_on: [], input_from: {} }] })}><Plus size={14} />步骤</button></div><div className="builder-task-list">{content.tasks.map((task, index) => <div key={`${task.id}-${index}`}><span className="builder-task-index">{index + 1}</span><div><div className="builder-two-columns"><label className="builder-field"><span>步骤 ID</span><input value={task.id} onChange={(event) => onChange({ ...content, tasks: content.tasks.map((item, position) => position === index ? { ...item, id: event.target.value } : item) })} /></label><label className="builder-field"><span>执行成员</span><select value={task.member} onChange={(event) => onChange({ ...content, tasks: content.tasks.map((item, position) => position === index ? { ...item, member: event.target.value } : item) })}>{aliases.map((alias) => <option key={alias}>{alias}</option>)}</select></label></div><label className="builder-field"><span>说明</span><input value={task.description} onChange={(event) => onChange({ ...content, tasks: content.tasks.map((item, position) => position === index ? { ...item, description: event.target.value } : item) })} /></label><label className="builder-field"><span>依赖步骤（逗号分隔）</span><input value={task.depends_on.join(", ")} onChange={(event) => onChange({ ...content, tasks: content.tasks.map((item, position) => position === index ? { ...item, depends_on: event.target.value.split(",").map((value) => value.trim()).filter(Boolean) } : item) })} /></label></div><button className="icon-button" title="移除步骤" disabled={content.tasks.length <= 1} onClick={() => onChange({ ...content, tasks: content.tasks.filter((_, position) => position !== index) })}><Trash2 size={14} /></button></div>)}</div><label className="builder-field"><span>最终输出步骤</span><select value={content.final_task} onChange={(event) => onChange({ ...content, final_task: event.target.value })}>{content.tasks.map((task) => <option key={task.id}>{task.id}</option>)}</select></label></>;
}

function PublishDialog({ draft, content, busy, onClose, onPublish }: { draft: DefinitionDraft; content: AgentContent | TeamContent; busy: boolean; onClose: () => void; onPublish: () => void }) {
  const [confirmed, setConfirmed] = useState(false);
  return <div className="builder-modal-backdrop" onMouseDown={() => !busy && onClose()}><section className="builder-modal publish" role="dialog" aria-modal="true" onMouseDown={(event) => event.stopPropagation()}><header><div><span><ShieldCheck size={17} /></span><div><h2>确认发布</h2><p>发布后形成不可变的版本快照</p></div></div><button className="icon-button" onClick={onClose}><X size={16} /></button></header><dl><div><dt>名称</dt><dd>{content.name}</dd></div><div><dt>类型</dt><dd>{draft.kind === "agent" ? "单智能体" : "联合智能体"}</dd></div><div><dt>权限</dt><dd>{isAgent(content) ? (content.tools.allow.join(", ") || "无工具权限") : `${content.members.length} 个固定版本成员`}</dd></div><div><dt>风险摘要</dt><dd>已禁止动态代码、Shell、绝对路径和未知工具</dd></div></dl><label className="builder-check"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /><span><strong>我已检查配置并确认发布</strong><small>后续修改将创建新版本，不覆盖本版本。</small></span></label><footer><button className="secondary-button" onClick={onClose} disabled={busy}>返回检查</button><button className="primary-button" onClick={onPublish} disabled={!confirmed || busy}>{busy ? <LoaderCircle className="spin" size={15} /> : <ShieldCheck size={15} />}发布版本</button></footer></section></div>;
}
