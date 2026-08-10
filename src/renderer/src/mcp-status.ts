import type { AppState, McpServerRecord, McpStartupRecord } from "./app-model";

export interface McpDisplayStatus {
  kind: "connected" | "starting" | "failed";
  label: string;
  detail: string | null;
}

export function mcpDisplayStatus(server: McpServerRecord, startup?: McpStartupRecord): McpDisplayStatus {
  const startupStatus = startup?.status.toLowerCase();
  const startupError = startup?.error || startupFailureText(startup?.failureReason) || null;
  if (startupStatus === "failed" || startupStatus === "error") {
    return { kind: "failed", label: "连接失败", detail: startupError || "MCP Server 启动失败。" };
  }
  if (startupStatus === "cancelled") {
    return { kind: "failed", label: "已取消", detail: startupError || "MCP Server 启动已取消。" };
  }
  if (startupStatus === "starting") {
    return { kind: "starting", label: "正在连接", detail: null };
  }
  if (startupStatus === "ready" && server.serverInfo == null) {
    return { kind: "starting", label: "正在同步", detail: null };
  }
  if (server.serverInfo == null) {
    return {
      kind: "failed",
      label: "连接失败",
      detail: startupError || "MCP Server 未返回服务器信息；请检查启动命令、参数和服务日志。"
    };
  }
  return { kind: "connected", label: "已连接", detail: null };
}

export function mcpStartupForServer(state: AppState, name: string): McpStartupRecord | undefined {
  const activeThreadId = state.activeThread?.id;
  if (activeThreadId) return state.mcpStartup[activeThreadId]?.[name];
  return state.mcpStartup[""]?.[name];
}

export function mcpAuthText(auth: unknown): string {
  if (auth == null) return "状态未知";
  if (typeof auth === "string") return auth === "unsupported" ? "无需认证" : auth;
  return JSON.stringify(auth);
}

function startupFailureText(reason?: string | null): string | null {
  return reason === "reauthenticationRequired" ? "MCP Server 需要重新认证。" : reason || null;
}
