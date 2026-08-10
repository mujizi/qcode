import { ArrowUp, File as FileIcon, FileImage, FileText, LoaderCircle, Paperclip, Presentation, ShieldCheck, Sparkles, Square, X } from "lucide-react";
import { useEffect, useRef, useState, type ClipboardEvent } from "react";
import type { AttachmentRecord } from "@shared/types";
import type { ModelProviderId } from "@shared/providers";
import type { ModelRecord, SkillRecord } from "./app-model";
import { ModelPicker } from "./ModelPicker";
import { findSkillCommand, removeSkillCommand } from "./skill-command";

interface Props {
  disabled: boolean;
  loading: boolean;
  running: boolean;
  skills: SkillRecord[];
  projectPath?: string;
  model: string;
  models: ModelRecord[];
  provider: ModelProviderId;
  reasoningEffort: string;
  permissionMode: "read-only" | "workspace-write" | "full-access";
  onSend: (text: string, skill: SkillRecord | null, mode: "default" | "plan", attachments: AttachmentRecord[]) => Promise<boolean>;
  onStop: () => void;
  onModelChange: (model: string) => void;
  onReasoningEffortChange: (effort: string) => void;
  onPermissionModeChange: (permissionMode: Props["permissionMode"]) => void;
  onRefreshModels: () => Promise<void>;
}

export function Composer({ disabled, loading, running, skills, projectPath, model, models, provider, reasoningEffort, permissionMode, onSend, onStop, onModelChange, onReasoningEffortChange, onPermissionModeChange, onRefreshModels }: Props) {
  const [text, setText] = useState("");
  const [skillPath, setSkillPath] = useState("");
  const [mode, setMode] = useState<"default" | "plan">("default");
  const [attachments, setAttachments] = useState<AttachmentRecord[]>([]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [caretIndex, setCaretIndex] = useState(0);
  const [skillMenuOpen, setSkillMenuOpen] = useState(false);
  const [activeSkillIndex, setActiveSkillIndex] = useState(0);
  const ref = useRef<HTMLTextAreaElement>(null);
  const skillMenuRef = useRef<HTMLDivElement>(null);
  const submittingRef = useRef(false);
  const skillSelectionRef = useRef<"automatic" | "manual" | null>(null);
  const skill = skills.find((candidate) => candidate.path === skillPath) ?? null;
  const interactionDisabled = disabled || loading;
  const skillCommand = findSkillCommand(text, caretIndex);
  const matchingSkills = skillCommand ? skills
    .filter((candidate) => candidate.enabled)
    .filter((candidate) => {
      const query = skillCommand.query.toLocaleLowerCase();
      return candidate.name.toLocaleLowerCase().includes(query)
        || candidate.description.toLocaleLowerCase().includes(query);
    })
    .sort((left, right) => {
      const query = skillCommand.query.toLocaleLowerCase();
      const leftStarts = left.name.toLocaleLowerCase().startsWith(query);
      const rightStarts = right.name.toLocaleLowerCase().startsWith(query);
      return Number(rightStarts) - Number(leftStarts) || left.name.localeCompare(right.name);
    }) : [];
  const resolvedActiveSkillIndex = Math.min(activeSkillIndex, Math.max(0, matchingSkills.length - 1));
  const showSkillMenu = skillMenuOpen && Boolean(skillCommand) && !interactionDisabled && !running && !submitting;

  useEffect(() => {
    const focus = () => ref.current?.focus();
    const draft = (event: Event) => {
      const value = (event as CustomEvent<string>).detail;
      if (typeof value === "string") { setText(value); requestAnimationFrame(() => ref.current?.focus()); }
    };
    window.addEventListener("codex:focus-composer", focus);
    window.addEventListener("codex:composer-draft", draft);
    return () => {
      window.removeEventListener("codex:focus-composer", focus);
      window.removeEventListener("codex:composer-draft", draft);
    };
  }, []);

  useEffect(() => {
    setActiveSkillIndex(0);
  }, [skillCommand?.query]);

  useEffect(() => {
    if (!showSkillMenu) return;
    const closeOutside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (target === ref.current || skillMenuRef.current?.contains(target)) return;
      setSkillMenuOpen(false);
    };
    window.addEventListener("pointerdown", closeOutside);
    return () => window.removeEventListener("pointerdown", closeOutside);
  }, [showSkillMenu]);

  useEffect(() => {
    if (!showSkillMenu) return;
    skillMenuRef.current
      ?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [resolvedActiveSkillIndex, showSkillMenu]);

  useEffect(() => {
    if ((skillPath && skill) || skillSelectionRef.current === "manual") return;
    const wantsPresentation = attachments.some((item) => item.kind === "presentation");
    const wantsPdf = attachments.some((item) => item.kind === "pdf");
    if (!wantsPresentation && !wantsPdf) return;
    const recommended = skills.find((candidate) => {
      const leafName = candidate.name.split(":").pop()?.toLowerCase();
      return candidate.enabled && (wantsPresentation ? leafName === "presentations" : leafName === "pdf");
    });
    if (!recommended) return;
    skillSelectionRef.current = "automatic";
    setSkillPath(recommended.path);
  }, [attachments, skill, skillPath, skills]);

  const selectSkill = (selected: SkillRecord) => {
    if (!skillCommand) return;
    const next = removeSkillCommand(text, skillCommand);
    setText(next.text);
    setCaretIndex(next.cursor);
    skillSelectionRef.current = "manual";
    setSkillPath(selected.path);
    setSkillMenuOpen(false);
    requestAnimationFrame(() => {
      ref.current?.focus();
      ref.current?.setSelectionRange(next.cursor, next.cursor);
    });
  };

  const addAttachments = (next: AttachmentRecord[]) => {
    setAttachmentError(null);
    setAttachments((current) => {
      const unique = next.filter((item) => !current.some((candidate) => candidate.path === item.path));
      return [...current, ...unique].slice(0, 20);
    });
  };

  const pickAttachments = async () => {
    try {
      addAttachments(await window.desktop.attachments.pick(projectPath));
    } catch (error) {
      setAttachmentError(error instanceof Error ? error.message : String(error));
    }
  };

  const submit = async () => {
    if ((!text.trim() && attachments.length === 0) || interactionDisabled || running || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const sent = await onSend(text.trim(), skill, mode, attachments);
      if (sent) {
        setText("");
        skillSelectionRef.current = null;
        setSkillPath("");
        setAttachments([]);
        setAttachmentError(null);
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const receiveDroppedFiles = async (files: File[]) => {
    try {
      const paths = files.map((file) => window.desktop.attachments.pathForFile(file)).filter(Boolean);
      addAttachments(await window.desktop.attachments.inspect(paths));
    } catch (error) {
      setAttachmentError(error instanceof Error ? error.message : String(error));
    } finally {
      setDragging(false);
    }
  };

  const pasteImages = async (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const images = Array.from(event.clipboardData.items).filter((item) => item.kind === "file" && item.type.startsWith("image/"));
    if (images.length === 0) return;
    event.preventDefault();
    try {
      const added: AttachmentRecord[] = [];
      for (const item of images) {
        const file = item.getAsFile();
        if (!file) continue;
        const extension = file.type.split("/")[1]?.replace("jpeg", "jpg") || "png";
        added.push(await window.desktop.attachments.saveClipboardImage(new Uint8Array(await file.arrayBuffer()), extension));
      }
      addAttachments(added);
    } catch (error) {
      setAttachmentError(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <div
      className={`composer-shell${dragging ? " dragging" : ""}`}
      aria-busy={submitting}
      onDragEnter={(event) => { event.preventDefault(); setDragging(true); }}
      onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; }}
      onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
      onDrop={(event) => { event.preventDefault(); void receiveDroppedFiles(Array.from(event.dataTransfer.files)); }}
    >
      {skill && <div className="composer-chip"><Sparkles size={13} /> ${skill.name}</div>}
      {attachments.length > 0 && (
        <div className="attachment-list" data-testid="attachment-list">
          {attachments.map((attachment) => (
            <div className="attachment-chip" data-kind={attachment.kind} key={attachment.id}>
              <AttachmentIcon attachment={attachment} />
              <span><strong>{attachment.name}</strong><small>{kindLabel(attachment.kind)} · {formatBytes(attachment.size)}</small></span>
              <button type="button" title={`移除 ${attachment.name}`} onClick={() => setAttachments((items) => items.filter((item) => item.id !== attachment.id))}><X size={13} /></button>
            </div>
          ))}
        </div>
      )}
      {dragging && <div className="drop-overlay">松开即可添加文件</div>}
      <textarea
        ref={ref}
        data-testid="composer"
        value={text}
        onChange={(event) => {
          const cursor = event.target.selectionStart;
          setText(event.target.value);
          setCaretIndex(cursor);
          setSkillMenuOpen(Boolean(findSkillCommand(event.target.value, cursor)));
        }}
        onClick={(event) => {
          const cursor = event.currentTarget.selectionStart;
          setCaretIndex(cursor);
          setSkillMenuOpen(Boolean(findSkillCommand(event.currentTarget.value, cursor)));
        }}
        onSelect={(event) => setCaretIndex(event.currentTarget.selectionStart)}
        aria-autocomplete="list"
        aria-controls={showSkillMenu ? "composer-skill-menu" : undefined}
        aria-expanded={showSkillMenu}
        aria-activedescendant={showSkillMenu && matchingSkills[resolvedActiveSkillIndex] ? `composer-skill-${resolvedActiveSkillIndex}` : undefined}
        onPaste={(event) => void pasteImages(event)}
        onKeyDown={(event) => {
          if (showSkillMenu) {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              if (matchingSkills.length > 0) {
                const direction = event.key === "ArrowDown" ? 1 : -1;
                setActiveSkillIndex((current) => (current + direction + matchingSkills.length) % matchingSkills.length);
              }
              return;
            }
            if ((event.key === "Enter" || event.key === "Tab") && matchingSkills[resolvedActiveSkillIndex]) {
              event.preventDefault();
              selectSkill(matchingSkills[resolvedActiveSkillIndex]);
              return;
            }
            if (event.key === "Escape") {
              event.preventDefault();
              setSkillMenuOpen(false);
              return;
            }
          }
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            void submit();
          }
        }}
        placeholder={disabled ? "等待 app-server 就绪…" : loading ? "正在载入任务…" : projectPath ? "描述任务，输入 / 选择 Skill，或添加文件…" : "直接聊天，输入 / 选择 Skill…"}
        disabled={interactionDisabled}
        rows={3}
      />
      {showSkillMenu && (
        <div className="skill-command-menu" id="composer-skill-menu" role="listbox" aria-label="快速选择 Skill" ref={skillMenuRef}>
          <div className="skill-command-header"><span>Skills</span><kbd>↑↓ 选择 · Enter 使用 · Esc 关闭</kbd></div>
          <div className="skill-command-options">
            {matchingSkills.map((candidate, index) => (
              <button
                id={`composer-skill-${index}`}
                type="button"
                role="option"
                aria-selected={index === resolvedActiveSkillIndex}
                className={index === resolvedActiveSkillIndex ? "active" : ""}
                key={candidate.path}
                onPointerMove={() => setActiveSkillIndex(index)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => selectSkill(candidate)}
              >
                <span className="skill-command-icon"><Sparkles size={14} /></span>
                <span><strong>/{candidate.name}</strong><small>{candidate.shortDescription || candidate.description}</small></span>
                <em>{candidate.scope}</em>
              </button>
            ))}
            {matchingSkills.length === 0 && <div className="skill-command-empty">没有匹配的 Skill</div>}
          </div>
        </div>
      )}
      {attachmentError && <div className="attachment-error" role="alert">{attachmentError}</div>}
      <div className="composer-toolbar">
        <input className="attachment-input" data-testid="attachment-input" type="file" multiple accept="image/*,.pdf,.ppt,.pptx,.doc,.docx,.xls,.xlsx,.csv,.txt,.md" onChange={(event) => { void receiveDroppedFiles(Array.from(event.currentTarget.files ?? [])); event.currentTarget.value = ""; }} />
        <button className="attach-button" type="button" onClick={() => void pickAttachments()} disabled={interactionDisabled || running || submitting} title="添加图片或文件" aria-label="添加附件"><Paperclip size={15} /></button>
        <label className="access-selector" data-permission={permissionMode} title="访问权限">
          <ShieldCheck size={14} />
          <select value={permissionMode} onChange={(event) => onPermissionModeChange(event.target.value as Props["permissionMode"])} disabled={interactionDisabled || running || submitting} aria-label="访问权限">
            <option value="read-only">只读访问</option>
            <option value="workspace-write">工作区访问</option>
            <option value="full-access">完全访问</option>
          </select>
        </label>
        <select className="skill-select" value={skillPath} onChange={(event) => { skillSelectionRef.current = "manual"; setSkillPath(event.target.value); }} disabled={interactionDisabled || running || submitting} aria-label="选择 Skill">
          <option value="">＋ Skill</option>
          {skills.filter((candidate) => candidate.enabled).map((candidate) => (
            <option value={candidate.path} key={candidate.path}>${candidate.name}</option>
          ))}
        </select>
        <select className="mode-select" value={mode} onChange={(event) => setMode(event.target.value as "default" | "plan")} disabled={interactionDisabled || running || submitting} aria-label="选择模式">
          <option value="default">Default</option>
          <option value="plan">Plan</option>
        </select>
        <div className="composer-spacer" />
        <ModelPicker
          disabled={interactionDisabled || running || submitting}
          model={model}
          models={models}
          provider={provider}
          reasoningEffort={reasoningEffort}
          onModelChange={onModelChange}
          onReasoningEffortChange={onReasoningEffortChange}
          onRefresh={onRefreshModels}
        />
        {running ? (
          <button className="send-button stop" onClick={onStop} title="停止" aria-label="停止"><Square size={12} strokeWidth={2.2} /></button>
        ) : submitting ? (
          <button className="send-button" disabled title="正在创建任务" aria-label="正在创建任务"><LoaderCircle className="spin" size={17} /></button>
        ) : (
          <button className="send-button" onClick={() => void submit()} disabled={(!text.trim() && attachments.length === 0) || interactionDisabled} title="发送" aria-label="发送"><ArrowUp size={17} /></button>
        )}
      </div>
    </div>
  );
}

function AttachmentIcon({ attachment }: { attachment: AttachmentRecord }) {
  if (attachment.previewDataUrl) return <img src={attachment.previewDataUrl} alt="" />;
  if (attachment.kind === "image") return <FileImage size={19} />;
  if (attachment.kind === "presentation") return <Presentation size={19} />;
  if (attachment.kind === "pdf" || attachment.kind === "document") return <FileText size={19} />;
  return <FileIcon size={19} />;
}

function kindLabel(kind: AttachmentRecord["kind"]): string {
  return { image: "图片", pdf: "PDF", presentation: "演示文稿", document: "文档", spreadsheet: "表格", file: "文件" }[kind];
}

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}
