import { defaultProviderConfigs } from "./providers";

export type JsonObject = Record<string, unknown>;

export type RequestId = number | string;

export interface RpcMessage {
  id?: RequestId;
  method?: string;
  params?: JsonObject;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export interface CodexEvent {
  sequence: number;
  receivedAt: number;
  direction: "server" | "client" | "stderr";
  message: RpcMessage | { text: string };
}

export interface RuntimeInfo {
  status: "starting" | "ready" | "stopped" | "error";
  codexBinary: string;
  codexVersion: string | null;
  modelProvider: import("./providers").ModelProviderId;
  model: string;
  baseUrl: string;
  hasApiKey: boolean;
  authMode: "api-key" | "chatgpt" | "none";
  defaultCwd?: string;
  error: string | null;
}

export type ThemePreference = "system" | "light" | "dark";
export type FontFamilyPreference = "system" | "sans" | "serif" | "mono";

export interface AppPreferences {
  model: string | null;
  modelProvider: import("./providers").ModelProviderId;
  providerConfigs: import("./providers").ProviderConfigs;
  reasoningEffort: string;
  permissionMode: "read-only" | "workspace-write" | "full-access";
  theme: ThemePreference;
  fontFamily: FontFamilyPreference;
  fontSize: number;
  reduceMotion: boolean;
}

export const defaultAppPreferences: AppPreferences = {
  model: null,
  modelProvider: "openrouter",
  providerConfigs: defaultProviderConfigs(),
  reasoningEffort: "medium",
  permissionMode: "workspace-write",
  theme: "system",
  fontFamily: "system",
  fontSize: 13,
  reduceMotion: false
};

export interface ProjectRecord {
  id: string;
  name: string;
  path: string;
  createdAt: number;
  pinned: boolean;
}

export interface ThreadUiMetadata {
  threadId: string;
  pinned: boolean;
}

export type AttachmentKind = "image" | "pdf" | "presentation" | "document" | "spreadsheet" | "file";

export interface AttachmentRecord {
  id: string;
  name: string;
  path: string;
  extension: string;
  mimeType: string;
  size: number;
  kind: AttachmentKind;
  previewDataUrl?: string;
}

export interface TextFileRecord {
  path: string;
  text: string;
  size: number;
  modifiedAt: number;
}

export interface DesktopApi {
  runtime: () => Promise<RuntimeInfo>;
  request: <T = unknown>(method: string, params?: JsonObject) => Promise<T>;
  respond: (id: RequestId, result: unknown) => Promise<void>;
  onCodexEvent: (listener: (event: CodexEvent) => void) => () => void;
  projects: {
    list: () => Promise<ProjectRecord[]>;
    add: () => Promise<ProjectRecord | null>;
    remove: (id: string) => Promise<ProjectRecord[]>;
    rename: (id: string, name: string) => Promise<ProjectRecord[]>;
    pin: (id: string, pinned: boolean) => Promise<ProjectRecord[]>;
  };
  threadUi: {
    list: () => Promise<ThreadUiMetadata[]>;
    setPinned: (threadId: string, pinned: boolean) => Promise<ThreadUiMetadata[]>;
  };
  clipboard: {
    writeText: (text: string) => Promise<void>;
  };
  files: {
    readText: (path: string) => Promise<TextFileRecord>;
    writeText: (path: string, text: string) => Promise<TextFileRecord>;
  };
  preferences: {
    get: () => Promise<AppPreferences>;
    update: (preferences: AppPreferences) => Promise<AppPreferences>;
  };
  providers: {
    update: (connection: import("./providers").ProviderConnectionUpdate) => Promise<import("./providers").ProviderUpdateResponse>;
    test: (connection: import("./providers").ProviderConnectionUpdate) => Promise<import("./providers").ProviderConnectionTestResponse>;
    listModels: (connection?: import("./providers").ProviderConnectionUpdate) => Promise<import("./providers").ProviderModelListResponse>;
  };
  attachments: {
    pick: (defaultPath?: string) => Promise<AttachmentRecord[]>;
    inspect: (paths: string[]) => Promise<AttachmentRecord[]>;
    saveClipboardImage: (bytes: Uint8Array, extension: string) => Promise<AttachmentRecord>;
    pathForFile: (file: File) => string;
  };
  evidence: () => Promise<CodexEvent[]>;
  openPath: (path: string) => Promise<string>;
  openExternal: (url: string) => Promise<void>;
}
