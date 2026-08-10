import { Boxes, CheckCircle2, CircleOff, LoaderCircle, RefreshCw, Search, Server, TriangleAlert } from "lucide-react";
import { useMemo, useState } from "react";
import type { AppState, McpServerRecord, SkillRecord } from "./app-model";
import { mcpDisplayStatus, mcpStartupForServer } from "./mcp-status";
import { Switch } from "./ui";

interface Props {
  state: AppState;
  onSkill: (skill: SkillRecord) => void;
  onMcp: (server: McpServerRecord) => void;
  onToggleSkill: (skill: SkillRecord) => void;
  onRefresh: () => void;
}

export function ExtensionViews({ state, onSkill, onMcp, onToggleSkill, onRefresh }: Props) {
  const [query, setQuery] = useState("");
  const isSkills = state.section === "skills";
  const skills = useMemo(() => state.skills.filter((skill) => `${skill.name} ${skill.description}`.toLowerCase().includes(query.toLowerCase())), [query, state.skills]);
  const servers = useMemo(() => state.mcpServers.filter((server) => server.name.toLowerCase().includes(query.toLowerCase())), [query, state.mcpServers]);
  return (
    <div className="extensions-page">
      <div className="extensions-header">
        <div><div className="eyebrow">EXTENSIONS</div><h1>{isSkills ? "Skills" : "MCP Servers"}</h1><p>{isSkills ? "为 Agent 注入可复用的工作流和领域知识。" : "查看 Agent 可调用的本地与远程工具。"}</p></div>
        <button className="secondary-button" onClick={onRefresh}><RefreshCw size={14} /> 刷新</button>
      </div>
      <label className="search-box"><Search size={15} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={isSkills ? "搜索 Skills" : "搜索 MCP Servers"} /></label>
      {isSkills && state.skillErrors.length > 0 && (
        <div className="extension-errors" role="alert" aria-label="Skill 加载错误">
          <TriangleAlert size={16} />
          <div><strong>{state.skillErrors.length} 个 Skill 加载失败</strong>{state.skillErrors.map((error, index) => <span key={`${String(error.path ?? "skill")}-${index}`}>{skillErrorText(error)}</span>)}</div>
        </div>
      )}
      <div className="extension-list">
        {isSkills ? skills.map((skill) => (
          <div className="extension-row" key={skill.path}>
            <button className="extension-select" type="button" onClick={() => onSkill(skill)}>
              <span className="extension-avatar"><Boxes size={18} /></span>
              <span className="extension-copy"><strong>{skill.name}</strong><span>{skill.shortDescription || skill.description}</span><small>{skill.scope} · {skill.path}</small></span>
            </button>
            <Switch checked={skill.enabled} onClick={(event) => event.stopPropagation()} onCheckedChange={() => onToggleSkill(skill)} aria-label={`${skill.enabled ? "停用" : "启用"} ${skill.name}`} />
          </div>
        )) : servers.map((server) => {
          const status = mcpDisplayStatus(server, mcpStartupForServer(state, server.name));
          return (
            <div className="extension-row" data-status={status.kind} key={server.name}>
              <button className="extension-select" type="button" onClick={() => onMcp(server)}>
                <span className="extension-avatar"><Server size={18} /></span>
                <span className="extension-copy"><strong>{server.name}</strong><span>{Object.keys(server.tools ?? {}).length} tools · {server.resources?.length ?? 0} resources</span><small>{status.label}</small></span>
              </button>
              {status.kind === "connected" ? <CheckCircle2 className="success-icon" size={18} /> : status.kind === "starting" ? <LoaderCircle className="muted-icon spin" size={18} /> : <CircleOff className="danger-icon" size={18} />}
            </div>
          );
        })}
        {((isSkills && !skills.length) || (!isSkills && !servers.length)) && <div className="empty-list">没有匹配项。</div>}
      </div>
    </div>
  );
}

function skillErrorText(error: Record<string, unknown>): string {
  const path = typeof error.path === "string" ? error.path : "未知路径";
  const message = typeof error.message === "string" ? error.message : "无法解析 SKILL.md";
  return `${path}：${message}`;
}
