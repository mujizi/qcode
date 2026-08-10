import { Boxes, ExternalLink, FileJson, FileText, Network, Server, X } from "lucide-react";
import type { AppState, ItemRecord, McpServerRecord, McpStartupRecord } from "./app-model";
import type { ArtifactRecord } from "./artifact-links";
import type { TextFileRecord } from "@shared/types";
import { ItemDetails } from "./ItemDetails";
import { MarkdownArtifactDetails } from "./MarkdownArtifactDetails";
import { itemDisplayTitle } from "./item-display";
import { mcpAuthText, mcpDisplayStatus, mcpStartupForServer } from "./mcp-status";

interface Props {
  state: AppState;
  artifacts: ArtifactRecord[];
  artifact: ArtifactRecord | null;
  onSelectArtifact: (artifact: ArtifactRecord) => void;
  onCloseArtifact: (path: string) => void;
  onClose: () => void;
  onOpenPath: (path: string) => void;
  onOpenThread: (id: string) => void;
  onReadArtifact: (path: string) => Promise<TextFileRecord>;
  onWriteArtifact: (path: string, text: string) => Promise<TextFileRecord>;
}

export function DetailPanel({ state, artifacts, artifact, onSelectArtifact, onCloseArtifact, onClose, onOpenPath, onOpenThread, onReadArtifact, onWriteArtifact }: Props) {
  const selectedItem = liveSelectedItem(state);
  const object = artifact ?? selectedItem ?? state.selectedSkill ?? state.selectedMcp;
  const title = artifact?.path.split("/").pop() ?? (selectedItem ? itemDisplayTitle(selectedItem) : state.selectedSkill?.name ?? state.selectedMcp?.name ?? "任务详情");
  return (
    <aside className="detail-panel" aria-label="详情">
      {artifacts.length > 0 ? (
        <div className="detail-tabbar">
          <div className="detail-tabs" role="tablist" aria-label="已打开文件">
            {artifacts.map((tab) => {
              const name = tab.path.split("/").pop() ?? tab.path;
              const active = artifact?.path === tab.path;
              return <div className={`detail-tab${active ? " active" : ""}`} key={tab.path}>
                <button role="tab" aria-selected={active} title={tab.path} onClick={() => onSelectArtifact(tab)}><FileText size={13} /><span>{name}</span></button>
                <button className="detail-tab-close" aria-label={`关闭 ${name}`} title={`关闭 ${name}`} onClick={() => onCloseArtifact(tab.path)}><X size={12} /></button>
              </div>;
            })}
          </div>
          <button className="icon-button detail-panel-close" aria-label="关闭详情" title="关闭详情" onClick={onClose}><X size={15} /></button>
        </div>
      ) : <div className="detail-header"><div className="detail-title-icon">{detailIcon(state, artifact)}</div><strong>{title}</strong>{object && <button className="icon-button" aria-label="关闭详情" title="关闭详情" onClick={onClose}><X size={15} /></button>}</div>}
      {artifacts.length > 0 && !artifact && object && <div className="detail-context-header"><div className="detail-title-icon">{detailIcon(state, artifact)}</div><strong>{title}</strong></div>}
      {!object ? <ThreadOverview state={state} /> : (
        <div className="detail-content">
          {artifact && <MarkdownArtifactDetails artifact={artifact} onOpenPath={onOpenPath} onRead={onReadArtifact} onWrite={onWriteArtifact} />}
          {state.selectedSkill && <>
            <p>{state.selectedSkill.description}</p>
            <div className="kv"><span>范围</span><strong>{state.selectedSkill.scope}</strong></div>
            <div className="kv"><span>状态</span><strong>{state.selectedSkill.enabled ? "已启用" : "已停用"}</strong></div>
            <button className="path-button" onClick={() => onOpenPath(state.selectedSkill!.path)}><ExternalLink size={14} /> 打开 SKILL.md</button>
          </>}
          {state.selectedMcp && <McpDetails server={state.selectedMcp} startup={mcpStartupForServer(state, state.selectedMcp.name)} />}
          {selectedItem && <ItemDetails item={selectedItem} state={state} onOpenPath={onOpenPath} onOpenThread={onOpenThread} />}
        </div>
      )}
    </aside>
  );
}

function McpDetails({ server, startup }: { server: McpServerRecord; startup?: McpStartupRecord }) {
  const status = mcpDisplayStatus(server, startup);
  return <>
    <div className="kv"><span>连接状态</span><strong data-status={status.kind}>{status.label}</strong></div>
    <div className="kv"><span>Tools</span><strong>{Object.keys(server.tools ?? {}).length}</strong></div>
    <div className="kv"><span>Resources</span><strong>{server.resources?.length ?? 0}</strong></div>
    {status.detail && <div className="detail-error" role="alert">{status.detail}</div>}
    {startup && <><h3>启动状态</h3><pre>{pretty(startup)}</pre></>}
    <h3>认证状态</h3><pre>{mcpAuthText(server.authStatus)}</pre>
    <h3>工具</h3><div className="tag-list">{Object.keys(server.tools ?? {}).map((tool) => <span key={tool}>{tool}</span>)}</div>
  </>;
}

function ThreadOverview({ state }: { state: AppState }) {
  const thread = state.activeThread;
  return <div className="detail-content overview">
    {thread ? <>
      <div className="kv"><span>状态</span><strong>{thread.status?.type ?? "idle"}</strong></div>
      <div className="kv"><span>Turns</span><strong>{thread.turns?.length ?? 0}</strong></div>
      <div className="kv"><span>Provider</span><strong>{state.runtime?.modelProvider ?? "—"}</strong></div>
      <div className="kv"><span>Model</span><strong>{state.runtime?.model ?? "—"}</strong></div>
      <h3>工作目录</h3><button className="path-button" onClick={() => thread.cwd && window.desktop.openPath(thread.cwd)}>{thread.cwd}</button>
    </> : <p>选择任务或时间线卡片，查看结构化输入、输出和运行状态。</p>}
  </div>;
}

function detailIcon(state: AppState, artifact?: ArtifactRecord | null) {
  if (artifact) return <FileText size={15} />;
  if (state.selectedSkill) return <Boxes size={15} />;
  if (state.selectedMcp) return <Server size={15} />;
  if (state.selectedItem?.type === "mcpToolCall") return <Network size={15} />;
  return <FileJson size={15} />;
}

function pretty(value: unknown): string {
  if (value === undefined) return "—";
  return typeof value === "string" ? value : JSON.stringify(value, null, 2);
}

function liveSelectedItem(state: AppState): ItemRecord | null {
  if (!state.selectedItem) return null;
  return state.activeThread?.turns
    ?.flatMap((turn) => turn.items)
    .find((item) => item.id === state.selectedItem?.id) ?? state.selectedItem;
}
