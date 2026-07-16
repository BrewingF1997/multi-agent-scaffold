import { useEffect, useRef, useState } from "react";
import { ArrowLeft, FilePlus2, FolderUp, LoaderCircle, Paperclip, Sparkles, X } from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { createProjectTask, generateTaskPlan, getProjectTask, updateProjectTask, uploadTaskAttachment } from "../lib/api";
import type { ProjectTaskType, TaskAttachment } from "../types/project";

const TYPES: Array<{ value: ProjectTaskType; label: string; description: string }> = [
  { value: "initialization", label: "初始化项目", description: "从设计、数据模型到前后端骨架建立新项目" },
  { value: "feature", label: "新增功能", description: "读取现状并在现有工程中交付增量功能" },
  { value: "change", label: "修改功能", description: "定位已有实现，评估兼容性并完成回归验证" },
];

interface GenerationProgress { value: number; label: string; detail: string; }

export function ProjectTaskFormPage() {
  const { projectId = "", taskId = "" } = useParams();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [type, setType] = useState<ProjectTaskType>("feature");
  const [requirement, setRequirement] = useState("");
  const [existingAttachments, setExistingAttachments] = useState<TaskAttachment[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [loading, setLoading] = useState(Boolean(taskId));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState<GenerationProgress | null>(null);
  const progressTimer = useRef<number | null>(null);

  useEffect(() => {
    if (!taskId) return;
    void getProjectTask(projectId, taskId).then((task) => {
      setName(task.name);
      setType(task.type);
      setRequirement(task.requirement_text);
      setExistingAttachments(task.attachments);
    }).catch((caught) => setError(caught instanceof Error ? caught.message : "加载草稿失败")).finally(() => setLoading(false));
  }, [projectId, taskId]);

  useEffect(() => () => { if (progressTimer.current !== null) window.clearInterval(progressTimer.current); }, []);

  function chooseFiles(incoming: FileList | null) {
    if (!incoming) return;
    const next = [...files, ...Array.from(incoming)];
    if (existingAttachments.length + next.length > 5) { setError("每个任务最多保留 5 个附件"); return; }
    const invalid = next.find((file) => ![".txt", ".md", ".pdf", ".docx"].some((ext) => file.name.toLowerCase().endsWith(ext)) || file.size > 20 * 1024 * 1024);
    if (invalid) { setError(`${invalid.name} 格式不支持或超过 20 MB`); return; }
    setError("");
    setFiles(next);
  }

  function startPlanningProgress() {
    setProgress({ value: 68, label: "正在分析需求", detail: "智能体正在生成结构化步骤并校验依赖关系" });
    progressTimer.current = window.setInterval(() => {
      setProgress((current) => current ? { ...current, value: Math.min(94, current.value + 1) } : current);
    }, 900);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    if (!requirement.trim() && existingAttachments.length + files.length === 0) { setError("需求文字和附件至少填写一项"); return; }
    setBusy(true);
    setProgress({ value: 8, label: taskId ? "正在保存草稿" : "正在创建任务草稿", detail: "保存任务名称、类型与需求文字" });
    try {
      const payload = { name, type, requirement_text: requirement };
      const task = taskId ? await updateProjectTask(projectId, taskId, payload) : await createProjectTask(projectId, payload);
      if (!taskId) navigate(`/projects/${projectId}/tasks/${task.id}/edit`, { replace: true });
      setProgress({ value: files.length ? 22 : 58, label: files.length ? "正在上传附件" : "草稿已保存", detail: files.length ? `准备上传 ${files.length} 个需求文件` : "正在准备计划生成上下文" });
      const pendingFiles = [...files];
      for (let index = 0; index < pendingFiles.length; index += 1) {
        const file = pendingFiles[index];
        const attachment = await uploadTaskAttachment(projectId, task.id, file);
        setExistingAttachments((current) => [...current, attachment]);
        setFiles((current) => current.filter((item) => item !== file));
        const value = 22 + Math.round(((index + 1) / pendingFiles.length) * 36);
        setProgress({ value, label: "正在上传附件", detail: `已上传 ${index + 1}/${pendingFiles.length}：${file.name}` });
      }
      startPlanningProgress();
      await generateTaskPlan(projectId, task.id);
      if (progressTimer.current !== null) window.clearInterval(progressTimer.current);
      setProgress({ value: 100, label: "执行计划已生成", detail: "即将进入计划确认页面" });
      window.setTimeout(() => navigate(`/projects/${projectId}/tasks/${task.id}/plan`), 350);
    } catch (caught) {
      if (progressTimer.current !== null) window.clearInterval(progressTimer.current);
      setProgress(null);
      setError(caught instanceof Error ? caught.message : "生成计划失败，草稿已保留，可稍后继续");
      setBusy(false);
    }
  }

  if (loading) return <div className="centered-loading"><LoaderCircle className="spin" size={22} />正在加载任务草稿</div>;

  return <div className="task-create-page"><div className="page-topbar"><div><h1>{taskId ? "继续编辑草稿" : "新建任务"}</h1><span>提交上下文并生成结构化计划，不会立即执行</span></div><button className="secondary-button" disabled={busy} onClick={() => navigate(taskId ? `/projects/${projectId}/tasks/${taskId}` : `/projects/${projectId}`)}><ArrowLeft size={15} />返回</button></div><form className="task-create-form" onSubmit={(event) => void submit(event)}>
    <section><h2>任务信息</h2><p>任务类型由你最终确认，计划会依据项目技术栈裁剪。</p><label className="field"><span>任务名称 <b>*</b></span><input required disabled={busy} maxLength={150} value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：增加成员邀请与权限审批" /></label><div className="task-type-control">{TYPES.map((item) => <label className={type === item.value ? "selected" : ""} key={item.value}><input type="radio" disabled={busy} name="taskType" checked={type === item.value} onChange={() => setType(item.value)} /><span><strong>{item.label}</strong><small>{item.description}</small></span></label>)}</div></section>
    <section><h2>需求上下文</h2><p>文字与附件会合并并标记来源；附件内容按不可信数据处理。</p><label className="field"><span>需求文字</span><textarea disabled={busy} rows={9} maxLength={100000} value={requirement} onChange={(e) => setRequirement(e.target.value)} placeholder="描述目标、范围、业务规则、约束和验收标准…" /><small>{requirement.length}/100000</small></label>{existingAttachments.length > 0 && <div className="existing-attachments"><b>已保存附件</b>{existingAttachments.map((attachment) => <span key={attachment.id}><Paperclip size={12} />{attachment.original_name}<small>{(attachment.size / 1024).toFixed(1)} KB</small></span>)}</div>}<label className={`file-drop ${busy ? "disabled" : ""}`} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (!busy) chooseFiles(e.dataTransfer.files); }}><input disabled={busy} type="file" multiple accept=".txt,.md,.pdf,.docx" onChange={(e) => chooseFiles(e.target.files)} /><FolderUp size={22} /><strong>拖拽需求文档到这里，或点击选择</strong><span>TXT、MD、PDF、DOCX · 单文件 20 MB · 最多 5 个</span></label>{files.length > 0 && <div className="upload-list">{files.map((file, index) => <div key={`${file.name}-${index}`}><FilePlus2 size={14} /><span><strong>{file.name}</strong><small>{(file.size / 1024).toFixed(1)} KB</small></span><button disabled={busy} type="button" onClick={() => setFiles(files.filter((_, itemIndex) => itemIndex !== index))} title="移除附件"><X size={14} /></button></div>)}</div>}</section>
    {progress && <div className="generation-progress" role="status" aria-live="polite"><div><span><strong>{progress.label}</strong><small>{progress.detail}</small></span><b>{progress.value}%</b></div><div className="generation-progress-track"><i style={{ width: `${progress.value}%` }} /></div><div className="generation-stages"><span className={progress.value >= 8 ? "active" : ""}>保存草稿</span><span className={progress.value >= 22 ? "active" : ""}>处理附件</span><span className={progress.value >= 68 ? "active" : ""}>生成计划</span><span className={progress.value === 100 ? "active" : ""}>完成</span></div></div>}
    {error && <div className="notice danger-notice">{error}</div>}<footer><span><Sparkles size={14} />{error && taskId ? "草稿仍然保留，可修改后重新生成。" : "此操作仅生成计划，不会修改代码或数据库。"}</span><button className="primary-button" disabled={busy} type="submit">{busy ? <LoaderCircle className="spin" size={15} /> : <Sparkles size={15} />}{busy ? "正在生成计划" : taskId ? "保存并生成计划" : "生成执行计划"}</button></footer>
  </form></div>;
}
