import { defaultAppPreferences, type AttachmentRecord, type ProjectRecord, type RequestId } from "@shared/types";
import type { AppAction, AppState, SkillRecord, ThreadRecord } from "./app-model";

export type UiScenario = "empty" | "timeline" | "management" | "request-input";

const project: ProjectRecord = {
  id: "fixture-project",
  name: "codex_app_server",
  path: "/workspace/codex_app_server",
  createdAt: 1_786_337_400,
  pinned: true
};

const skills: SkillRecord[] = [
  {
    name: "codex-desktop-ui",
    description: "设计、实现并验证 Codex Desktop 的专业原生工具界面。",
    shortDescription: "Codex Desktop 设计系统与视觉质量工作流",
    path: "/workspace/codex_app_server/.agents/skills/codex-desktop-ui/references/very-long-project-specific-desktop-interface-design-system-and-verification-contract/SKILL.md",
    scope: "project",
    enabled: true
  },
  {
    name: "frontend-design",
    description: "为生产级前端建立明确视觉立场和可复用实现语言。",
    path: "/workspace/skills/frontend-design/SKILL.md",
    scope: "user",
    enabled: true
  },
  {
    name: "release-notes",
    description: "从合并记录生成结构化发布说明。",
    path: "/workspace/skills/release-notes/SKILL.md",
    scope: "user",
    enabled: false
  }
];

const timelineThread: ThreadRecord = {
  id: "thread-ui-compare",
  name: "完善桌面端 UI 质量闭环",
  preview: "完善桌面端 UI 质量闭环",
  cwd: project.path,
  updatedAt: 1_786_344_960,
  status: { type: "active", activeFlags: ["waitingOnApproval"] },
  turns: [{
    id: "turn-ui-compare",
    status: "inProgress",
    startedAt: 1_786_344_930,
    items: [
      {
        id: "user-1",
        type: "userMessage",
        content: [
          { type: "text", text: "请把设置、Skills 和 MCP 做成一致的高密度管理界面，并保留所有键盘行为。" },
          { type: "mention", name: "UI_BENCHMARK.md", path: `${project.path}/UI_BENCHMARK.md` }
        ]
      },
      {
        id: "agent-1",
        type: "agentMessage",
        text: "我先冻结交互契约，再把视觉变化限制在语义 Token 和可复用原语内。当前正在核对焦点恢复与窄窗布局。"
      },
      {
        id: "reasoning-1",
        type: "reasoning",
        status: "completed",
        summary: ["检查组件边界", "保持 app-server 状态模型", "定义截图矩阵"]
      },
      {
        id: "reasoning-empty",
        type: "reasoning",
        summary: [],
        content: []
      },
      {
        id: "command-1",
        type: "commandExecution",
        command: "pnpm typecheck && pnpm test",
        aggregatedOutput: "19 tests passed",
        status: "completed",
        durationMs: 2_184
      },
      {
        id: "files-1",
        type: "fileChange",
        status: "applied",
        changes: [
          { path: `${project.path}/desktop-app/src/renderer/src/styles/tokens.css`, kind: "update" },
          { path: `${project.path}/desktop-app/src/renderer/src/ExtensionViews.tsx`, kind: "update" }
        ]
      },
      {
        id: "mcp-1",
        type: "mcpToolCall",
        server: "figma",
        tool: "get_design_context",
        progress: "正在读取组件变量和深色模式 Token",
        status: "inProgress",
        arguments: { nodeId: "88:204" }
      },
      {
        id: "subagent-1",
        type: "collabAgentToolCall",
        tool: "spawnAgent",
        receiverThreadIds: ["thread-a11y"],
        agentsStates: { "thread-a11y": { status: "completed", result: "2 个建议" } },
        status: "completed"
      },
      {
        id: "agent-output",
        type: "agentMessage",
        text: "审核已完成，生成可继续编辑的交付稿：\n\n`UI质量审核终稿.md`\n\n`UI复核记录.md`"
      },
      {
        id: "command-error",
        type: "commandExecution",
        command: "pnpm exec playwright test tests/ui-comparison.e2e.ts",
        aggregatedOutput: "snapshot differs at narrow viewport",
        status: "failed",
        durationMs: 734
      }
    ]
  }]
};

function fixtureState(scenario: UiScenario): AppState {
  const preferences = {
    ...defaultAppPreferences,
    providerConfigs: structuredClone(defaultAppPreferences.providerConfigs),
    model: "openai/gpt-5.6-luna",
    theme: "light" as const
  };
  const activeThread = scenario === "timeline" || scenario === "request-input" ? structuredClone(timelineThread) : null;
  return {
    runtime: {
      status: "ready",
      codexBinary: "/usr/local/bin/codex",
      codexVersion: "0.89.0",
      modelProvider: "openrouter",
      model: "openai/gpt-5.6-luna",
      baseUrl: preferences.providerConfigs.openrouter.baseUrl,
      hasApiKey: true,
      authMode: "chatgpt",
      defaultCwd: project.path,
      error: null
    },
    projects: [project],
    selectedProjectId: project.id,
    threads: [timelineThread, {
      id: "thread-secondary",
      name: "验证附件与产物预览",
      preview: "验证附件与产物预览",
      cwd: project.path,
      updatedAt: 1_786_344_000,
      status: { type: "idle" },
      turns: []
    }],
    threadUi: { "thread-ui-compare": { threadId: "thread-ui-compare", pinned: true } },
    archivedThreadIds: {},
    subagentThreads: {
      "thread-a11y": {
        id: "thread-a11y",
        parentThreadId: timelineThread.id,
        agentNickname: "无障碍审核",
        agentRole: "reviewer",
        cwd: project.path,
        turns: []
      }
    },
    activeThread,
    parentAgentThread: null,
    loadingThreadId: null,
    archivedUndo: null,
    skills,
    skillErrors: [],
    mcpServers: [
      {
        name: "figma",
        authStatus: "authenticated",
        tools: { get_design_context: {}, get_screenshot: {}, get_variable_defs: {} },
        resources: [{ uri: "figma://design-system" }],
        resourceTemplates: []
      },
      {
        name: "local-files",
        authStatus: "not_required",
        tools: { read_file: {}, search_files: {} },
        resources: [],
        resourceTemplates: []
      }
    ],
    mcpStartup: {},
    models: [
      { id: "openai/gpt-5.6-luna", model: "openai/gpt-5.6-luna", displayName: "GPT-5.6 Luna", description: "OpenRouter default", supportedReasoningEfforts: [], defaultReasoningEffort: "medium" },
      { id: "anthropic/claude-opus-4.1", model: "anthropic/claude-opus-4.1", displayName: "Claude Opus 4.1", description: "Anthropic", supportedReasoningEfforts: [], defaultReasoningEffort: "medium" }
    ],
    preferences,
    pendingRequests: scenario === "timeline" ? [{
      id: "approval-fixture",
      method: "item/commandExecution/requestApproval",
      params: {
        threadId: timelineThread.id,
        command: "pnpm exec playwright test --update-snapshots",
        reason: "更新 11 张固定视觉基线；仅写入当前候选分支的截图快照。"
      }
    }] : scenario === "request-input" ? [{
      id: "request-input-fixture",
      method: "item/tool/requestUserInput",
      params: {
        threadId: timelineThread.id,
        questions: [
          {
            id: "format",
            header: "作品形式",
            question: "你想做哪一种漫剧？",
            options: [
              { label: "竖屏短漫剧", description: "适合移动端快速观看（推荐）" },
              { label: "横屏系列剧", description: "适合更完整的场景调度" }
            ],
            isOther: false
          },
          {
            id: "genre",
            header: "题材类型",
            question: "你更想做哪类题材？",
            options: [
              { label: "悬疑反转", description: "依靠谜题和真相推进剧情" },
              { label: "都市情感", description: "聚焦关系冲突和人物成长" }
            ],
            isOther: false
          },
          {
            id: "scale",
            header: "启动规模",
            question: "你准备以什么规模启动？",
            options: [
              { label: "3 集试播", description: "先验证内容方向和用户反馈" },
              { label: "12 集整季", description: "一次完成完整故事弧" }
            ],
            isOther: false
          }
        ]
      }
    }] : [],
    section: scenario === "management" ? "skills" : "chat",
    selectedItem: null,
    selectedSkill: null,
    selectedMcp: null,
    runningTurnId: scenario === "timeline" ? "turn-ui-compare" : null,
    busy: false,
    error: null
  };
}

export class DesktopController {
  readonly scenario: UiScenario;

  constructor(scenario: UiScenario) {
    this.scenario = scenario;
  }

  static fromLocation(search: string): DesktopController | null {
    const candidate = new URLSearchParams(search).get("uiScenario");
    return candidate === "empty" || candidate === "timeline" || candidate === "management" || candidate === "request-input"
      ? new DesktopController(candidate)
      : null;
  }

  initialState(): AppState {
    return fixtureState(this.scenario);
  }

  resolveRequest(state: AppState, id: RequestId): AppState {
    return { ...state, pendingRequests: state.pendingRequests.filter((request) => request.id !== id) };
  }

  toggleSkill(state: AppState, skill: SkillRecord): AppState {
    return {
      ...state,
      skills: state.skills.map((candidate) => candidate.path === skill.path ? { ...candidate, enabled: !candidate.enabled } : candidate)
    };
  }

  sendTurn(state: AppState, text: string, attachments: AttachmentRecord[]): AppState {
    const nextThread: ThreadRecord = {
      id: "fixture-new-thread",
      name: text.slice(0, 42) || "附件任务",
      preview: text || "附件任务",
      cwd: project.path,
      status: { type: "idle" },
      turns: [{
        id: "fixture-new-turn",
        status: "completed",
        items: [{
          id: "fixture-user-message",
          type: "userMessage",
          content: [
            ...(text ? [{ type: "text", text }] : []),
            ...attachments.map((attachment) => ({
              type: attachment.kind === "image" ? "localImage" : "mention",
              name: attachment.name,
              path: attachment.path
            }))
          ]
        }]
      }]
    };
    return { ...state, activeThread: nextThread, threads: [nextThread, ...state.threads], section: "chat" };
  }

  interrupt(state: AppState): AppState {
    return { ...state, runningTurnId: null, activeThread: state.activeThread ? { ...state.activeThread, status: { type: "idle" } } : null };
  }

  dispatchState(dispatch: (action: AppAction) => void, state: AppState): void {
    dispatch({ type: "fixture", state });
  }
}
