import { defaultAppPreferences, type AppPreferences, type JsonObject, type ProjectRecord, type RequestId, type RpcMessage, type RuntimeInfo, type ThreadUiMetadata } from "../../shared/types";

export type ThreadStatus = { type: string; activeFlags?: string[] };

export interface ThreadRecord extends JsonObject {
  id: string;
  preview?: string;
  name?: string | null;
  cwd?: string;
  updatedAt?: number;
  createdAt?: number;
  parentThreadId?: string | null;
  agentNickname?: string | null;
  agentRole?: string | null;
  status?: ThreadStatus;
  turns?: TurnRecord[];
  pinned?: boolean;
}

export interface ArchivedThreadUndo {
  thread: ThreadRecord;
  projectId: string | null;
  wasActive: boolean;
}

export interface TurnRecord extends JsonObject {
  id: string;
  status: string;
  items: ItemRecord[];
  error?: { message?: string } | null;
  startedAt?: number | null;
  completedAt?: number | null;
  durationMs?: number | null;
}

export interface ItemRecord extends JsonObject {
  id: string;
  type: string;
  text?: string;
  status?: string;
  command?: string;
  cwd?: string;
  exitCode?: number | null;
  aggregatedOutput?: string | null;
  content?: unknown[];
  server?: string;
  tool?: string;
  namespace?: string | null;
  arguments?: unknown;
  result?: unknown;
  error?: unknown;
  contentItems?: unknown[] | null;
  success?: boolean | null;
  changes?: unknown[];
  summary?: string[];
  prompt?: string | null;
  receiverThreadIds?: string[];
  agentsStates?: Record<string, unknown>;
  agentThreadId?: string;
  agentPath?: string;
  kind?: string;
  durationMs?: number | null;
  progress?: string;
  path?: string;
  query?: string;
  action?: unknown;
  results?: unknown[] | null;
  revisedPrompt?: string | null;
  savedPath?: string;
  review?: string;
  fragments?: unknown[];
}

export interface SkillRecord extends JsonObject {
  name: string;
  description: string;
  path: string;
  scope: string;
  enabled: boolean;
  shortDescription?: string;
}

export interface McpServerRecord extends JsonObject {
  name: string;
  authStatus: unknown;
  tools: Record<string, unknown>;
  resources: unknown[];
  resourceTemplates: unknown[];
  serverInfo?: unknown;
}

export interface McpStartupRecord extends JsonObject {
  status: string;
  error?: string | null;
  failureReason?: string | null;
  threadId?: string;
}

export interface ModelRecord {
  id: string;
  model: string;
  displayName: string;
  description: string;
  supportedReasoningEfforts: Array<{ reasoningEffort: string; description: string }>;
  defaultReasoningEffort: string;
}

export interface PendingRequest {
  id: RequestId;
  method: string;
  params: JsonObject;
}

export type Section = "chat" | "skills" | "mcp";

export interface AppState {
  runtime: RuntimeInfo | null;
  projects: ProjectRecord[];
  selectedProjectId: string | null;
  threads: ThreadRecord[];
  threadUi: Record<string, ThreadUiMetadata>;
  archivedThreadIds: Record<string, true>;
  subagentThreads: Record<string, ThreadRecord>;
  activeThread: ThreadRecord | null;
  parentAgentThread: ThreadRecord | null;
  loadingThreadId: string | null;
  archivedUndo: ArchivedThreadUndo | null;
  skills: SkillRecord[];
  skillErrors: JsonObject[];
  mcpServers: McpServerRecord[];
  mcpStartup: Record<string, Record<string, McpStartupRecord>>;
  models: ModelRecord[];
  preferences: AppPreferences;
  pendingRequests: PendingRequest[];
  section: Section;
  selectedItem: ItemRecord | null;
  selectedSkill: SkillRecord | null;
  selectedMcp: McpServerRecord | null;
  runningTurnId: string | null;
  busy: boolean;
  error: string | null;
}

export type AppAction =
  | { type: "fixture"; state: AppState }
  | { type: "runtime"; runtime: RuntimeInfo }
  | { type: "projects"; projects: ProjectRecord[] }
  | { type: "selectProject"; id: string | null }
  | { type: "threads"; threads: ThreadRecord[] }
  | { type: "threadUi"; metadata: ThreadUiMetadata[] }
  | { type: "threadPinned"; threadId: string; pinned: boolean }
  | { type: "threadRenamed"; id: string; name: string }
  | { type: "beginNewThread" }
  | { type: "archiveUndo"; undo: ArchivedThreadUndo | null }
  | { type: "threadSelectionStarted"; thread: ThreadRecord }
  | { type: "threadSelectionCompleted"; thread: ThreadRecord }
  | { type: "threadSelectionFailed"; threadId: string }
  | { type: "activeThread"; thread: ThreadRecord | null }
  | { type: "cacheSubagent"; thread: ThreadRecord }
  | { type: "enterSubagent"; thread: ThreadRecord; parentThread: ThreadRecord }
  | { type: "exitSubagent"; thread: ThreadRecord }
  | { type: "reconciledThread"; thread: ThreadRecord }
  | { type: "skills"; skills: SkillRecord[]; errors: JsonObject[] }
  | { type: "mcp"; servers: McpServerRecord[] }
  | { type: "models"; models: ModelRecord[] }
  | { type: "preferences"; preferences: AppPreferences }
  | { type: "section"; section: Section }
  | { type: "selectItem"; item: ItemRecord | null }
  | { type: "selectSkill"; skill: SkillRecord | null }
  | { type: "selectMcp"; server: McpServerRecord | null }
  | { type: "busy"; busy: boolean }
  | { type: "error"; error: string | null }
  | { type: "rpc"; message: RpcMessage }
  | { type: "resolveRequest"; id: RequestId };

export const initialState: AppState = {
  runtime: null,
  projects: [],
  selectedProjectId: null,
  threads: [],
  threadUi: {},
  archivedThreadIds: {},
  subagentThreads: {},
  activeThread: null,
  parentAgentThread: null,
  loadingThreadId: null,
  archivedUndo: null,
  skills: [],
  skillErrors: [],
  mcpServers: [],
  mcpStartup: {},
  models: [],
  preferences: { ...defaultAppPreferences, providerConfigs: structuredClone(defaultAppPreferences.providerConfigs) },
  pendingRequests: [],
  section: "chat",
  selectedItem: null,
  selectedSkill: null,
  selectedMcp: null,
  runningTurnId: null,
  busy: false,
  error: null
};
