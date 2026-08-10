import { Bot, Bug, Check, CheckCircle2, ChevronDown, ChevronRight, CircleOff, Copy, File, FileCode2, FileImage, FileText, Gamepad2, LoaderCircle, Network, Presentation, Sparkles, TerminalSquare, Users } from "lucide-react";
import ReactMarkdown from "react-markdown";
import { useEffect, useRef, useState } from "react";
import type { AppState, ItemRecord } from "./app-model";
import { artifactPathFromHref, parseArtifactMessage, type ArtifactRecord } from "./artifact-links";
import { hasReasoningOutput, itemDisplayTitle, reasoningPreview, statusLabel } from "./item-display";
import { flattenItems } from "./reducer";
import { RequestCard } from "./RequestCard";
import { subagentActivityIconStatus, subagentActivityText } from "./subagent-status";
import { subagentCardTitle, unrepresentedSubagentItems } from "./subagent-display";
import type { ProjectRecord, RequestId } from "@shared/types";

interface Props {
  state: AppState;
  onSelectItem: (item: ItemRecord) => void;
  onResolve: (id: RequestId, result: unknown) => Promise<void>;
  onSelectArtifact: (artifact: ArtifactRecord) => void;
  onProject: (project: ProjectRecord) => void;
  onQuickChat: () => void;
  onAddProject: () => void;
}

export function Timeline({ state, onSelectItem, onResolve, onSelectArtifact, onProject, onQuickChat, onAddProject }: Props) {
  const items = flattenItems(state.activeThread);
  const fallbackSubagentItems = unrepresentedSubagentItems(state, items);
  const endRef = useRef<HTMLDivElement>(null);
  const projectMenuRef = useRef<HTMLDivElement>(null);
  const [projectMenuVisible, setProjectMenuVisible] = useState(false);
  const threadRequests = state.pendingRequests.filter((request) =>
    !state.activeThread || request.params.threadId === state.activeThread.id
  );
  const latestTextLength = items.at(-1)?.text?.length ?? 0;

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [items.length, fallbackSubagentItems.length, latestTextLength, state.runningTurnId, threadRequests.length]);

  useEffect(() => {
    if (!projectMenuVisible) return;
    const closeOutside = (event: PointerEvent) => {
      if (!projectMenuRef.current?.contains(event.target as Node)) setProjectMenuVisible(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setProjectMenuVisible(false);
    };
    window.addEventListener("pointerdown", closeOutside);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      window.removeEventListener("pointerdown", closeOutside);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [projectMenuVisible]);

  if (!state.activeThread) {
    const project = state.projects.find((candidate) => candidate.id === state.selectedProjectId);
    const suggestions = [
      { icon: <Gamepad2 size={16} />, label: "创建一个经典贪吃蛇游戏" },
      { icon: <Bug size={16} />, label: "查找并修复代码中的 4 个问题" },
      { icon: <FileText size={16} />, label: "总结这个项目的结构和入口" }
    ];
    return (
      <div className="empty-stage">
        <div className="empty-stage-copy">
          <div className="empty-orb"><Sparkles size={22} /></div>
          <h1>Let's build</h1>
          <div className="project-switcher-shell" ref={projectMenuRef}>
            <button className="project-switcher" type="button" aria-haspopup="menu" aria-expanded={projectMenuVisible} onClick={() => setProjectMenuVisible((visible) => !visible)}>{project?.name ?? "Quick chat"}<ChevronDown size={16} /></button>
            {projectMenuVisible && (
              <div className="project-switcher-menu" role="menu" aria-label="选择任务项目">
                <button role="menuitem" onClick={() => { onQuickChat(); setProjectMenuVisible(false); }}>Quick chat{!project ? " ✓" : ""}</button>
                {state.projects.map((candidate) => <button role="menuitem" key={candidate.id} onClick={() => { onProject(candidate); setProjectMenuVisible(false); }}>{candidate.name}{candidate.id === project?.id ? " ✓" : ""}</button>)}
                <button className="separated" role="menuitem" onClick={() => { onAddProject(); setProjectMenuVisible(false); }}>打开文件夹…</button>
              </div>
            )}
          </div>
        </div>
        <div className="starter-suggestions" aria-label="任务建议">
          {suggestions.map((suggestion) => <button key={suggestion.label} onClick={() => window.dispatchEvent(new CustomEvent("codex:composer-draft", { detail: suggestion.label }))}>{suggestion.icon}<span>{suggestion.label}</span></button>)}
        </div>
      </div>
    );
  }

  return (
    <div className="timeline" data-testid="timeline">
      {items.length === 0 && fallbackSubagentItems.length === 0 && threadRequests.length === 0 && (
        state.loadingThreadId === state.activeThread.id
          ? <div className="thread-intro" role="status"><LoaderCircle className="spin" size={18} /><span>正在载入任务…</span></div>
          : <div className="thread-intro"><Bot size={20} /><span>任务已就绪。描述你希望完成的工作。</span></div>
      )}
      {items.map((item) => <ItemCard key={item.id} item={item} state={state} onSelect={() => onSelectItem(item)} onSelectArtifact={onSelectArtifact} />)}
      {fallbackSubagentItems.map((item) => <ItemCard key={item.id} item={item} state={state} onSelect={() => onSelectItem(item)} onSelectArtifact={onSelectArtifact} />)}
      {threadRequests.map((request) => <RequestCard key={String(request.id)} request={request} onResolve={onResolve} />)}
      {state.runningTurnId && <div className="thinking-row"><span /><span /><span /><em>Agent 正在工作</em></div>}
      <div ref={endRef} className="timeline-end" />
    </div>
  );
}

function ItemCard({ item, state, onSelect, onSelectArtifact }: { item: ItemRecord; state: AppState; onSelect: () => void; onSelectArtifact: (artifact: ArtifactRecord) => void }) {
  if (item.type === "userMessage") {
    const parts = userParts(item);
    const copyText = parts.text || parts.attachments.map((attachment) => attachment.name).join("\n");
    return <div className="user-message"><div className="message-bubble">{parts.text && <div>{parts.text}</div>}{parts.attachments.length > 0 && <div className="message-attachments">{parts.attachments.map((attachment) => <span key={`${attachment.type}:${attachment.path}`}><AttachmentGlyph type={attachment.type} path={attachment.path} />{attachment.name}</span>)}</div>}<MessageCopyButton text={copyText} /></div></div>;
  }
  if (item.type === "agentMessage") {
    const parsed = parseArtifactMessage(item.text ?? "", state.activeThread?.cwd);
    return <article className="agent-message"><ReactMarkdown components={{ a: ({ href, children }) => {
      const path = artifactPathFromHref(href);
      return path
        ? <button className="artifact-inline-link" data-testid="artifact-inline-link" onClick={() => onSelectArtifact({ path, purpose: "output" })}>{children}</button>
        : <a href={href} target="_blank" rel="noreferrer">{children}</a>;
    } }}>{parsed.text}</ReactMarkdown>{parsed.artifacts.length > 0 && <div className="artifact-list">{parsed.artifacts.map((artifact) => <button className="artifact-card" data-testid="artifact-card" key={artifact.path} onClick={() => onSelectArtifact(artifact)}><AttachmentGlyph type="mention" path={artifact.path} /><span><strong>{artifact.path.split("/").pop()}</strong><small>{artifact.purpose === "output" ? "生成的文件" : "引用的文件"}</small></span><ChevronRight size={15} /></button>)}</div>}<MessageCopyButton text={visibleMessageText(parsed.text)} /></article>;
  }
  if (item.type === "reasoning") {
    if (!hasReasoningOutput(item)) return null;
    return (
      <button className="tool-card quiet" onClick={onSelect} data-testid="reasoning-card">
        <span className="tool-icon"><Sparkles size={16} /></span><span><strong>推理过程</strong><small>{reasoningPreview(item)}</small></span><ChevronRight size={15} />
      </button>
    );
  }
  if (item.type === "commandExecution") {
    return (
      <button className="tool-card" onClick={onSelect} data-testid="command-card">
        <span className="tool-icon"><TerminalSquare size={16} /></span><span><strong>{item.command || "运行命令"}</strong><small>{statusLabel(item.status)}{item.durationMs ? ` · ${item.durationMs}ms` : ""}</small></span><StateIcon status={item.status} /><ChevronRight size={15} />
      </button>
    );
  }
  if (item.type === "fileChange") {
    return (
      <button className="tool-card" onClick={onSelect} data-testid="file-card">
        <span className="tool-icon"><FileCode2 size={16} /></span><span><strong>修改文件</strong><small>{item.changes?.length ?? 0} 项变更 · {statusLabel(item.status)}</small></span><StateIcon status={item.status} /><ChevronRight size={15} />
      </button>
    );
  }
  if (item.type === "mcpToolCall") {
    return (
      <button className="tool-card mcp" onClick={onSelect} data-testid="mcp-card">
        <span className="tool-icon"><Network size={16} /></span><span><strong>{item.server} / {item.tool}</strong><small>{item.progress || `MCP · ${statusLabel(item.status)}`}</small></span><StateIcon status={item.status} /><ChevronRight size={15} />
      </button>
    );
  }
  if (item.type === "collabAgentToolCall" || item.type === "subAgentActivity") {
    const count = item.receiverThreadIds?.length ?? (item.agentThreadId ? 1 : 0);
    const activity = item.type === "subAgentActivity";
    const displayStatus = activity ? subagentActivityText(item.kind) : statusLabel(item.status);
    const iconStatus = activity ? subagentActivityIconStatus(item.kind) : item.status;
    return (
      <button className="tool-card agent" onClick={onSelect} data-testid="subagent-card">
        <span className="tool-icon"><Users size={16} /></span><span><strong>{subagentCardTitle(state, item)}</strong><small>{count} 个 Agent · {displayStatus}</small></span><StateIcon status={iconStatus} /><ChevronRight size={15} />
      </button>
    );
  }
  if (item.type === "plan") {
    return <button className="tool-card quiet" onClick={onSelect} data-testid="plan-card"><span className="tool-icon"><CheckCircle2 size={16} /></span><span><strong>执行计划</strong><small>{item.text?.replace(/\s+/g, " ").slice(0, 90) || "展开查看步骤"}</small></span><ChevronRight size={15} /></button>;
  }
  if (item.type === "dynamicToolCall") {
    return <button className="tool-card" onClick={onSelect} data-testid="dynamic-tool-card"><span className="tool-icon"><Network size={16} /></span><span><strong>{itemDisplayTitle(item)}</strong><small>{statusLabel(item.status)} · 查看结果</small></span><StateIcon status={item.status} /><ChevronRight size={15} /></button>;
  }
  if (item.type === "webSearch") {
    return <button className="tool-card quiet" onClick={onSelect} data-testid="web-search-card"><span className="tool-icon"><Network size={16} /></span><span><strong>网页搜索</strong><small>{item.query || "查看搜索结果"}</small></span><ChevronRight size={15} /></button>;
  }
  if (item.type === "imageView" || item.type === "imageGeneration") {
    return <button className="tool-card quiet" onClick={onSelect} data-testid="image-detail-card"><span className="tool-icon"><FileImage size={16} /></span><span><strong>{itemDisplayTitle(item)}</strong><small>{item.path || item.savedPath || statusLabel(item.status)}</small></span><ChevronRight size={15} /></button>;
  }
  if (["enteredReviewMode", "exitedReviewMode", "contextCompaction", "sleep", "hookPrompt"].includes(item.type)) {
    return <button className="tool-card quiet" onClick={onSelect} data-testid="event-detail-card"><span className="tool-icon"><Bot size={16} /></span><span><strong>{itemDisplayTitle(item)}</strong><small>{eventPreview(item)}</small></span><ChevronRight size={15} /></button>;
  }
  return <button className="tool-card quiet" onClick={onSelect}><span className="tool-icon"><Bot size={16} /></span><span><strong>{itemDisplayTitle(item)}</strong><small>查看详细信息</small></span><ChevronRight size={15} /></button>;
}

function MessageCopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return <button className="message-copy" data-testid="message-copy" aria-label={copied ? "已复制消息" : "复制消息"} title={copied ? "已复制" : "复制"} onClick={() => {
    void window.desktop.clipboard.writeText(text).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1_500);
    });
  }}>{copied ? <Check size={13} /> : <Copy size={13} />}</button>;
}

function visibleMessageText(text: string): string {
  return text.replace(/\[([^\]]+)]\(#artifact-[^)]+\)/g, "$1");
}

function userParts(item: ItemRecord): { text: string; attachments: Array<{ type: string; name: string; path: string }> } {
  const content = Array.isArray(item.content) ? item.content : [];
  const text: string[] = [];
  const attachments: Array<{ type: string; name: string; path: string }> = [];
  for (const raw of content) {
    if (!raw || typeof raw !== "object") continue;
    const entry = raw as Record<string, unknown>;
    if (entry.type === "text" && typeof entry.text === "string") text.push(entry.text);
    else if (entry.type === "skill" && typeof entry.name === "string") text.push(`$${entry.name}`);
    else if ((entry.type === "mention" || entry.type === "localImage") && typeof entry.path === "string") {
      attachments.push({ type: String(entry.type), name: typeof entry.name === "string" ? entry.name : entry.path.split("/").pop() || "附件", path: entry.path });
    }
  }
  return { text: text.join("\n"), attachments };
}

function AttachmentGlyph({ type, path }: { type: string; path: string }) {
  const extension = path.split(".").pop()?.toLowerCase();
  if (type === "localImage" || ["png", "jpg", "jpeg", "gif", "webp"].includes(extension ?? "")) return <FileImage size={18} />;
  if (["ppt", "pptx"].includes(extension ?? "")) return <Presentation size={18} />;
  if (["pdf", "doc", "docx", "txt", "md"].includes(extension ?? "")) return <FileText size={18} />;
  return <File size={18} />;
}

function StateIcon({ status }: { status?: string }) {
  if (status && ["completed", "success", "applied"].includes(status)) return <CheckCircle2 className="success-icon" size={16} />;
  if (status && ["failed", "declined"].includes(status)) return <CircleOff className="danger-icon" size={16} />;
  return null;
}

function eventPreview(item: ItemRecord): string {
  if (item.review) return item.review.replace(/\s+/g, " ").slice(0, 90);
  if (item.type === "sleep" && item.durationMs !== undefined) return `等待 ${item.durationMs}ms`;
  if (item.type === "contextCompaction") return "已整理较长任务的上下文";
  if (item.type === "hookPrompt") return "查看系统提示内容";
  return "展开查看";
}
