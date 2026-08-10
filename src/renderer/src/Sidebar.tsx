import { Archive, Boxes, FolderGit2, FolderOpen, LoaderCircle, MoreHorizontal, Pencil, Pin, PinOff, Plus, RefreshCw, Server, Settings, SquarePen, Trash2, UserRound } from "lucide-react";
import { useState } from "react";
import type { ProjectRecord } from "@shared/types";
import { ContextMenu, type ContextMenuItem } from "./ContextMenu";
import { RenameDialog } from "./RenameDialog";
import type { AppState, Section, ThreadRecord } from "./app-model";
import { sortThreads } from "./reducer";

interface Props {
  state: AppState;
  onAddProject: () => void;
  onProject: (project: ProjectRecord) => void;
  onRenameProject: (project: ProjectRecord, name: string) => void;
  onPinProject: (project: ProjectRecord) => void;
  onRemoveProject: (project: ProjectRecord) => void;
  onRevealProject: (project: ProjectRecord) => void;
  onThread: (thread: ThreadRecord) => void;
  onRenameThread: (thread: ThreadRecord, name: string) => void;
  onPinThread: (thread: ThreadRecord) => void;
  onArchiveThread: (thread: ThreadRecord) => void;
  onNewThread: (project?: ProjectRecord) => void;
  onSection: (section: Section) => void;
  onRefresh: () => void;
  onSettings: () => void;
}

type MenuTarget =
  | { kind: "project"; project: ProjectRecord; position: { x: number; y: number }; returnFocus: HTMLElement | null }
  | { kind: "thread"; thread: ThreadRecord; position: { x: number; y: number }; returnFocus: HTMLElement | null };

type RenameTarget =
  | { kind: "project"; project: ProjectRecord }
  | { kind: "thread"; thread: ThreadRecord };

const currentUserName = "Ben";

function statusClass(thread: ThreadRecord): string {
  if (thread.turns?.some((turn) => turn.error || turn.items.some((item) => item.status === "failed"))) return "error";
  const type = thread.status?.type ?? "notLoaded";
  if (type === "active" && thread.status?.activeFlags?.length) return "attention";
  return type === "active" ? "running" : type === "systemError" ? "error" : "idle";
}

function buttonPosition(button: HTMLElement): { x: number; y: number } {
  const rect = button.getBoundingClientRect();
  return { x: rect.right - 170, y: rect.bottom + 4 };
}

export function Sidebar({ state, onAddProject, onProject, onRenameProject, onPinProject, onRemoveProject, onRevealProject, onThread, onRenameThread, onPinThread, onArchiveThread, onNewThread, onSection, onRefresh, onSettings }: Props) {
  const [menuTarget, setMenuTarget] = useState<MenuTarget | null>(null);
  const [renameTarget, setRenameTarget] = useState<RenameTarget | null>(null);
  const selectedProject = state.projects.find((project) => project.id === state.selectedProjectId);
  const threads = sortThreads(state.threads);

  const menuItems = (target: MenuTarget): ContextMenuItem[] => {
    if (target.kind === "project") {
      const { project } = target;
      return [
        { label: "在此项目中新建任务", icon: <Plus size={14} />, onSelect: () => onNewThread(project) },
        { label: "在 Finder 中显示", icon: <FolderOpen size={14} />, onSelect: () => onRevealProject(project) },
        { label: "重命名", icon: <Pencil size={14} />, separatorBefore: true, onSelect: () => setRenameTarget({ kind: "project", project }) },
        { label: project.pinned ? "取消置顶" : "置顶", icon: project.pinned ? <PinOff size={14} /> : <Pin size={14} />, onSelect: () => onPinProject(project) },
        { label: "从列表移除", icon: <Trash2 size={14} />, danger: true, separatorBefore: true, onSelect: () => onRemoveProject(project) }
      ];
    }
    const { thread } = target;
    const running = thread.status?.type === "active";
    return [
      { label: "重命名", icon: <Pencil size={14} />, onSelect: () => setRenameTarget({ kind: "thread", thread }) },
      { label: thread.pinned ? "取消置顶" : "置顶", icon: thread.pinned ? <PinOff size={14} /> : <Pin size={14} />, onSelect: () => onPinThread(thread) },
      {
        label: "归档任务",
        icon: <Archive size={14} />,
        danger: true,
        separatorBefore: true,
        disabled: running,
        title: running ? "请先停止正在运行的任务" : undefined,
        onSelect: () => onArchiveThread(thread)
      }
    ];
  };

  const threadList = (label: string) => (
    <div className="project-thread-list" role="group" aria-label={`${label} 中的任务`}>
      {threads.length === 0 && <p className="sidebar-empty">还没有 task</p>}
      {threads.map((thread) => {
        const displayedThread = state.activeThread?.id === thread.id ? state.activeThread : thread;
        const title = displayedThread.name || displayedThread.preview || "新任务";
        return (
          <div
            className={`thread-row-shell ${state.activeThread?.id === thread.id ? "selected" : ""}`}
            key={thread.id}
            aria-busy={state.loadingThreadId === thread.id}
            onContextMenu={(event) => {
              event.preventDefault();
              const rowButton = event.currentTarget.querySelector<HTMLElement>(".thread-row");
              setMenuTarget({ kind: "thread", thread: displayedThread, position: { x: event.clientX, y: event.clientY }, returnFocus: rowButton });
            }}
          >
            <button data-testid="thread-row" data-thread-id={thread.id} className="thread-row" onClick={() => onThread(thread)}>
              {state.loadingThreadId === thread.id
                ? <LoaderCircle className="thread-loading spin" size={13} />
                : <span className={`status-dot ${statusClass(displayedThread)}`} />}
              <span className="thread-copy"><span>{title}{thread.pinned && <Pin size={10} />}</span></span>
            </button>
            <button
              className="row-menu-button thread-menu-button"
              aria-label={`${title} 任务菜单`}
              title="任务菜单"
              onClick={(event) => {
                event.stopPropagation();
                setMenuTarget({ kind: "thread", thread: displayedThread, position: buttonPosition(event.currentTarget), returnFocus: event.currentTarget });
              }}
            ><MoreHorizontal size={14} /></button>
          </div>
        );
      })}
    </div>
  );

  return (
    <aside className="sidebar" aria-label="项目和任务">
      <div className="traffic-space" />
      <div className="brand-row">
        <div className="brand-mark"><img src="./qcode-icon.png" alt="" /></div>
        <strong>qcode</strong>
        <button className="icon-button" onClick={onRefresh} title="刷新"><RefreshCw size={15} /></button>
      </div>

      <nav className="primary-nav" aria-label="主要功能">
        <button className="primary-nav-item" onClick={() => onNewThread()} disabled={state.runtime?.status !== "ready"}>
          <Plus size={16} /><span>新任务</span><kbd>⌘N</kbd>
        </button>
        <button className={`primary-nav-item ${state.section === "skills" ? "selected" : ""}`} onClick={() => onSection("skills")}>
          <Boxes size={16} /><span>Skills</span><small>{state.skills.length}</small>
        </button>
        <button className={`primary-nav-item ${state.section === "mcp" ? "selected" : ""}`} onClick={() => onSection("mcp")}>
          <Server size={16} /><span>MCP</span><small>{state.mcpServers.length}</small>
        </button>
      </nav>

      <div className="sidebar-section grow projects-section">
        <div className="section-heading">
          <div className="section-label">Projects</div>
          <button className="project-add-button" onClick={onAddProject} aria-label="打开文件夹" title="打开文件夹"><Plus size={16} /></button>
        </div>
        <div className="project-list">
          {[...state.projects].sort((left, right) => Number(right.pinned) - Number(left.pinned)).map((project) => {
            const selected = project.id === state.selectedProjectId;
            return (
              <div className={`project-group${selected ? " selected" : ""}`} key={project.id}>
                <div
                  className={`project-row ${selected ? "selected" : ""}`}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    const rowButton = event.currentTarget.querySelector<HTMLElement>(".project-main");
                    setMenuTarget({ kind: "project", project, position: { x: event.clientX, y: event.clientY }, returnFocus: rowButton });
                  }}
                >
                  <button className="project-main" onClick={() => onProject(project)}><FolderGit2 size={15} /><span>{project.name}</span>{project.pinned && <Pin size={11} />}</button>
                  <button
                    className="project-new-thread"
                    aria-label={`在 ${project.name} 中新建 task`}
                    title="新建 task"
                    disabled={state.runtime?.status !== "ready"}
                    onClick={(event) => { event.stopPropagation(); onNewThread(project); }}
                  ><SquarePen size={14} /></button>
                  <button
                    className="row-menu-button"
                    aria-label={`${project.name} 项目菜单`}
                    title="项目菜单"
                    onClick={(event) => {
                      event.stopPropagation();
                      setMenuTarget({ kind: "project", project, position: buttonPosition(event.currentTarget), returnFocus: event.currentTarget });
                    }}
                  ><MoreHorizontal size={14} /></button>
                </div>
                {selected && threadList(project.name)}
              </div>
            );
          })}
          {!selectedProject && state.projects.length === 0 && (
            <div className="quick-chat-group">
              <div className="quick-chat-label">Quick chat</div>
              {threadList("Quick chat")}
            </div>
          )}
        </div>
      </div>

      <div className="runtime-row" aria-label={`当前用户 ${currentUserName}`}>
        <span className="user-avatar" aria-hidden="true"><UserRound size={14} /></span>
        <span className="current-user-name">{currentUserName}</span>
        <button className="icon-button" onClick={onSettings} aria-label="打开设置" title="设置 ⌘,"><Settings size={15} /></button>
      </div>

      {menuTarget && <ContextMenu label={menuTarget.kind === "project" ? "项目操作" : "任务操作"} items={menuItems(menuTarget)} position={menuTarget.position} returnFocus={menuTarget.returnFocus} onClose={() => setMenuTarget(null)} />}
      {renameTarget && (
        <RenameDialog
          title={renameTarget.kind === "project" ? "重命名项目" : "重命名任务"}
          initialValue={renameTarget.kind === "project" ? renameTarget.project.name : renameTarget.thread.name || renameTarget.thread.preview || "新任务"}
          onClose={() => setRenameTarget(null)}
          onSubmit={(name) => renameTarget.kind === "project" ? onRenameProject(renameTarget.project, name) : onRenameThread(renameTarget.thread, name)}
        />
      )}
    </aside>
  );
}
