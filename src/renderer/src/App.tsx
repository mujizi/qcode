import { AlertCircle, Archive, ArrowLeft, Copy, FolderOpen, LoaderCircle, MoreHorizontal, PanelRight, Pencil, Plus } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { Composer } from "./Composer";
import { ContextMenu, type ContextMenuItem } from "./ContextMenu";
import { DetailPanel } from "./DetailPanel";
import { ExtensionViews } from "./ExtensionViews";
import { RenameDialog } from "./RenameDialog";
import { Sidebar } from "./Sidebar";
import { SettingsDialog } from "./SettingsDialog";
import { Timeline } from "./Timeline";
import { useDesktop } from "./use-desktop";
import { Button, IconButton } from "./ui";
import type { ArtifactRecord } from "./artifact-links";
import { subagentThreadTitle } from "./subagent-display";
import { PanelResizer } from "./PanelResizer";

export function App() {
  const api = useDesktop();
  const { state, dispatch } = api;
  const [detailVisible, setDetailVisible] = useState(false);
  const [artifactTabs, setArtifactTabs] = useState<ArtifactRecord[]>([]);
  const [activeArtifactPath, setActiveArtifactPath] = useState<string | null>(null);
  const [sidebarWidth, setSidebarWidth] = useState(() => storedPanelWidth("qcode.sidebarWidth", 262, 190, 420));
  const [detailWidth, setDetailWidth] = useState(() => storedPanelWidth("qcode.detailWidth", 308, 280, 640));
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [headerMenu, setHeaderMenu] = useState<{ position: { x: number; y: number }; returnFocus: HTMLElement } | null>(null);
  const [renameThread, setRenameThread] = useState(false);
  const initialProjectSelection = useRef(false);
  const selectedProject = state.projects.find((project) => project.id === state.selectedProjectId);
  const selectedArtifact = artifactTabs.find((artifact) => artifact.path === activeArtifactPath) ?? null;
  const selectedDetail = selectedArtifact ?? state.selectedItem ?? state.selectedSkill ?? state.selectedMcp;
  const layoutStyle = { "--sidebar-width": `${sidebarWidth}px`, "--detail-width": `${detailWidth}px` } as CSSProperties;
  const mainMinimumWidth = 440;
  const sidebarMaximum = Math.min(420, window.innerWidth - (detailVisible && window.innerWidth > 980 ? detailWidth : 0) - mainMinimumWidth);
  const detailMaximum = Math.min(640, window.innerWidth - sidebarWidth - mainMinimumWidth);

  const refresh = useCallback(() => {
    if (selectedProject) void api.refreshProject(selectedProject, state.activeThread?.id);
  }, [api, selectedProject, state.activeThread?.id]);

  useEffect(() => {
    if (initialProjectSelection.current || !state.runtime) return;
    initialProjectSelection.current = true;
    if (!state.selectedProjectId && state.projects[0]) void api.selectProject(state.projects[0]);
  }, [api, state.projects, state.runtime, state.selectedProjectId]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey)) return;
      if (event.key === ",") { event.preventDefault(); setSettingsVisible(true); }
      if (event.key.toLowerCase() === "n") { event.preventDefault(); void api.newThread(); }
      if (event.key.toLowerCase() === "k") { event.preventDefault(); window.dispatchEvent(new Event("codex:focus-composer")); }
      if (event.key === "1") { event.preventDefault(); dispatch({ type: "section", section: "chat" }); }
      if (event.shiftKey && event.key.toLowerCase() === "s") { event.preventDefault(); dispatch({ type: "section", section: "skills" }); }
      if (event.shiftKey && event.key.toLowerCase() === "m") { event.preventDefault(); dispatch({ type: "section", section: "mcp" }); }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [api, dispatch]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const applyAppearance = () => {
      const theme = state.preferences.theme === "system" ? (media.matches ? "dark" : "light") : state.preferences.theme;
      document.documentElement.dataset.theme = theme;
      document.documentElement.dataset.font = state.preferences.fontFamily;
      document.documentElement.dataset.motion = state.preferences.reduceMotion ? "reduced" : "full";
      document.documentElement.style.setProperty("--ui-font-size", `${state.preferences.fontSize}px`);
      document.documentElement.style.colorScheme = theme;
    };
    applyAppearance();
    media.addEventListener("change", applyAppearance);
    return () => media.removeEventListener("change", applyAppearance);
  }, [state.preferences]);

  useEffect(() => {
    if (selectedDetail) setDetailVisible(true);
  }, [selectedDetail]);

  useEffect(() => {
    window.localStorage.setItem("qcode.sidebarWidth", String(sidebarWidth));
  }, [sidebarWidth]);

  useEffect(() => {
    window.localStorage.setItem("qcode.detailWidth", String(detailWidth));
  }, [detailWidth]);

  useEffect(() => {
    if (!state.archivedUndo) return;
    const timer = window.setTimeout(() => dispatch({ type: "archiveUndo", undo: null }), 10_000);
    return () => window.clearTimeout(timer);
  }, [dispatch, state.archivedUndo]);

  const headerMenuItems: ContextMenuItem[] = state.activeThread ? [
    {
      label: "在 Finder 中显示",
      icon: <FolderOpen size={14} />,
      disabled: !state.activeThread.cwd && !selectedProject?.path,
      onSelect: () => void window.desktop.openPath(state.activeThread?.cwd ?? selectedProject?.path ?? "")
    },
    { label: "重命名任务", icon: <Pencil size={14} />, separatorBefore: true, onSelect: () => setRenameThread(true) },
    { label: "复制任务 ID", icon: <Copy size={14} />, onSelect: () => void window.desktop.clipboard.writeText(state.activeThread?.id ?? "") },
    {
      label: "归档任务",
      icon: <Archive size={14} />,
      danger: true,
      separatorBefore: true,
      disabled: state.activeThread.status?.type === "active",
      title: state.activeThread.status?.type === "active" ? "请先停止正在运行的任务" : undefined,
      onSelect: () => {
        if (state.activeThread) void api.archiveThread(state.activeThread);
      }
    }
  ] : [];

  const closeArtifact = (path: string) => {
    const index = artifactTabs.findIndex((tab) => tab.path === path);
    const remaining = artifactTabs.filter((tab) => tab.path !== path);
    setArtifactTabs(remaining);
    if (activeArtifactPath === path) setActiveArtifactPath(remaining[Math.min(index, remaining.length - 1)]?.path ?? null);
  };

  return (
    <div className={`app-shell${detailVisible ? " detail-open" : ""}`} style={layoutStyle}>
      <Sidebar
        state={state}
        onAddProject={() => void api.addProject()}
        onProject={(project) => void api.selectProject(project)}
        onRenameProject={(project, name) => void api.renameProject(project, name)}
        onPinProject={(project) => void api.pinProject(project)}
        onRemoveProject={(project) => void api.removeProject(project)}
        onRevealProject={(project) => void window.desktop.openPath(project.path)}
        onThread={(thread) => void api.selectThread(thread)}
        onRenameThread={(thread, name) => void api.renameThread(thread, name)}
        onPinThread={(thread) => void api.pinThread(thread)}
        onArchiveThread={(thread) => void api.archiveThread(thread)}
        onNewThread={(project) => void api.newThread(project)}
        onSection={(section) => dispatch({ type: "section", section })}
        onRefresh={refresh}
        onSettings={() => setSettingsVisible(true)}
      />
      <PanelResizer side="left" value={sidebarWidth} min={190} max={sidebarMaximum} onChange={setSidebarWidth} />
      <main className="main-column" data-testid="main-column" data-thread-id={state.activeThread?.id ?? ""}>
        <header className="topbar">
          <div className="topbar-title">{state.parentAgentThread && <button className="parent-agent-button" aria-label="返回主 Agent" title="返回主 Agent" onClick={() => void api.returnToParentAgent()}><ArrowLeft size={14} /><span>主 Agent</span></button>}<div><strong>{state.section === "chat" ? state.parentAgentThread && state.activeThread ? subagentThreadTitle(state.activeThread) : state.activeThread?.name || state.activeThread?.preview || "新任务" : state.section === "skills" ? "Skills" : "MCP"}</strong><span>{state.parentAgentThread ? `来自 ${state.parentAgentThread.name || state.parentAgentThread.preview || "主 Agent"}` : selectedProject?.name ?? "未打开项目"}</span></div></div>
          <div className="topbar-actions">
            {(state.busy || state.loadingThreadId) && <LoaderCircle className="spin" size={16} />}
            <Button size="compact" onClick={() => void api.newThread()} disabled={state.runtime?.status !== "ready"}><Plus size={14} /> 新任务</Button>
            <IconButton className={`panel-toggle${detailVisible ? " selected" : ""}`} aria-label="切换详情面板" title="切换详情面板" onClick={() => setDetailVisible((visible) => !visible)}><PanelRight size={17} /></IconButton>
            <IconButton
              aria-label="任务更多操作"
              title={state.activeThread ? "任务更多操作" : "打开任务后可用"}
              disabled={!state.activeThread}
              onClick={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                setHeaderMenu({ position: { x: rect.right - 180, y: rect.bottom + 4 }, returnFocus: event.currentTarget });
              }}
            ><MoreHorizontal size={17} /></IconButton>
          </div>
        </header>
        {state.error && <div className="error-banner"><AlertCircle size={15} /><span>{state.error}</span><button onClick={() => dispatch({ type: "error", error: null })}>关闭</button></div>}
        {state.runtime && state.runtime.authMode === "none" && <div className="warning-banner"><AlertCircle size={15} /><span>{state.runtime.modelProvider} 尚未配置 API Key；可浏览界面，发送前请在设置中完成连接。</span></div>}
        <section className="content-area">
          {state.section === "chat" ? <Timeline state={state} onSelectItem={(item) => { setActiveArtifactPath(null); dispatch({ type: "selectItem", item }); }} onResolve={api.resolveRequest} onSelectArtifact={(artifact) => { setArtifactTabs((tabs) => tabs.some((tab) => tab.path === artifact.path) ? tabs : [...tabs, artifact]); setActiveArtifactPath(artifact.path); dispatch({ type: "selectItem", item: null }); dispatch({ type: "selectSkill", skill: null }); dispatch({ type: "selectMcp", server: null }); }} onProject={(project) => void api.selectProject(project)} onQuickChat={() => void api.selectQuickChat()} onAddProject={() => void api.addProject()} /> : (
            <ExtensionViews
              state={state}
              onSkill={(skill) => { setActiveArtifactPath(null); dispatch({ type: "selectSkill", skill }); dispatch({ type: "selectItem", item: null }); dispatch({ type: "selectMcp", server: null }); }}
              onMcp={(server) => { setActiveArtifactPath(null); dispatch({ type: "selectMcp", server }); dispatch({ type: "selectItem", item: null }); dispatch({ type: "selectSkill", skill: null }); }}
              onToggleSkill={(skill) => void api.toggleSkill(skill)}
              onRefresh={state.section === "mcp" ? () => void api.reloadMcp() : refresh}
            />
          )}
        </section>
        {state.section === "chat" && !state.parentAgentThread && <Composer
          disabled={state.runtime?.status !== "ready"}
          loading={Boolean(state.loadingThreadId)}
          running={Boolean(state.runningTurnId)}
          skills={state.skills}
          projectPath={selectedProject?.path}
          model={state.preferences.model ?? state.runtime?.model ?? "—"}
          models={state.models}
          provider={state.preferences.modelProvider}
          reasoningEffort={state.preferences.reasoningEffort}
          permissionMode={state.preferences.permissionMode}
          onSend={api.sendTurn}
          onStop={() => void api.interrupt()}
          onModelChange={(model) => void api.updatePreferences({ ...state.preferences, model })}
          onReasoningEffortChange={(reasoningEffort) => void api.updatePreferences({ ...state.preferences, reasoningEffort })}
          onPermissionModeChange={(permissionMode) => void api.updatePreferences({ ...state.preferences, permissionMode })}
          onRefreshModels={api.refreshModels}
        />}
      </main>
      {detailVisible && <PanelResizer side="right" value={detailWidth} min={280} max={detailMaximum} onChange={setDetailWidth} />}
      {detailVisible && <DetailPanel state={state} artifacts={artifactTabs} artifact={selectedArtifact} onSelectArtifact={(artifact) => { setActiveArtifactPath(artifact.path); dispatch({ type: "selectItem", item: null }); dispatch({ type: "selectSkill", skill: null }); dispatch({ type: "selectMcp", server: null }); }} onCloseArtifact={closeArtifact} onClose={() => setDetailVisible(false)} onOpenPath={(path) => void window.desktop.openPath(path)} onOpenThread={(id) => void api.selectSubagent(id)} onReadArtifact={api.readArtifact} onWriteArtifact={api.writeArtifact} />}
      {settingsVisible && <SettingsDialog state={state} onClose={() => setSettingsVisible(false)} onChange={(preferences) => void api.updatePreferences(preferences)} onSaveProvider={api.updateProvider} onTestProvider={api.testProvider} onPullModels={api.pullProviderModels} />}
      {headerMenu && <ContextMenu label="当前任务操作" items={headerMenuItems} position={headerMenu.position} returnFocus={headerMenu.returnFocus} onClose={() => setHeaderMenu(null)} />}
      {renameThread && state.activeThread && <RenameDialog title="重命名任务" initialValue={state.activeThread.name || state.activeThread.preview || "新任务"} onClose={() => setRenameThread(false)} onSubmit={(name) => { if (state.activeThread) return api.renameThread(state.activeThread, name); }} />}
      {state.archivedUndo && (
        <div className="archive-toast" role="status" data-testid="archive-toast">
          <span>“{state.archivedUndo.thread.name || state.archivedUndo.thread.preview || "任务"}”已归档</span>
          <button onClick={() => void api.undoArchive()}>撤销</button>
          <button className="toast-close" aria-label="关闭归档提示" onClick={() => dispatch({ type: "archiveUndo", undo: null })}>×</button>
        </div>
      )}
    </div>
  );
}

function storedPanelWidth(key: string, fallback: number, min: number, max: number): number {
  const value = Number.parseInt(window.localStorage.getItem(key) ?? "", 10);
  return Number.isFinite(value) ? Math.min(Math.max(value, min), max) : fallback;
}
