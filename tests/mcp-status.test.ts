import { describe, expect, it } from "vitest";
import type { McpServerRecord } from "../src/renderer/src/app-model";
import { initialState, type ThreadRecord } from "../src/renderer/src/app-model";
import { mcpAuthText, mcpDisplayStatus, mcpStartupForServer } from "../src/renderer/src/mcp-status";

const connected: McpServerRecord = {
  name: "acceptance",
  serverInfo: { name: "acceptance", version: "1.0.0" },
  tools: { echo: {} },
  resources: [],
  resourceTemplates: [],
  authStatus: "unsupported"
};

describe("MCP display status", () => {
  it("does not confuse unsupported authentication with a failed connection", () => {
    expect(mcpDisplayStatus(connected)).toEqual({ kind: "connected", label: "已连接", detail: null });
    expect(mcpAuthText("unsupported")).toBe("无需认证");
  });

  it("reports missing server info as a connection failure", () => {
    expect(mcpDisplayStatus({ ...connected, serverInfo: null, tools: {} })).toEqual({
      kind: "failed",
      label: "连接失败",
      detail: "MCP Server 未返回服务器信息；请检查启动命令、参数和服务日志。"
    });
  });

  it("surfaces the protocol error before a translated authentication reason", () => {
    expect(mcpDisplayStatus(connected, { status: "failed", error: "OAuth credentials expired", failureReason: "reauthenticationRequired" })).toEqual({
      kind: "failed",
      label: "连接失败",
      detail: "OAuth credentials expired"
    });
  });

  it("handles ready inventory lag and cancelled startup explicitly", () => {
    expect(mcpDisplayStatus({ ...connected, serverInfo: null }, { status: "ready" })).toEqual({ kind: "starting", label: "正在同步", detail: null });
    expect(mcpDisplayStatus(connected, { status: "cancelled" })).toEqual({ kind: "failed", label: "已取消", detail: "MCP Server 启动已取消。" });
    expect(mcpDisplayStatus(connected, { status: "failed", failureReason: "reauthenticationRequired" }).detail).toBe("MCP Server 需要重新认证。");
  });

  it("selects startup state for the active thread instead of another same-name server", () => {
    const activeThread = { id: "thread-1", turns: [], status: { type: "idle" } } as ThreadRecord;
    const state = {
      ...initialState,
      activeThread,
      mcpStartup: {
        "thread-1": { acceptance: { threadId: "thread-1", status: "ready" } },
        "thread-2": { acceptance: { threadId: "thread-2", status: "failed", error: "wrong thread" } }
      }
    };

    expect(mcpStartupForServer(state, "acceptance")).toEqual({ threadId: "thread-1", status: "ready" });
    expect(mcpStartupForServer({ ...state, activeThread: { ...activeThread, id: "thread-3" } }, "acceptance")).toBeUndefined();
    expect(mcpStartupForServer({ ...state, activeThread: null }, "acceptance")).toBeUndefined();
  });

  it("uses app-scoped startup state only when no thread is active", () => {
    const global = { threadId: "", status: "failed", error: "global failure" };
    const state = {
      ...initialState,
      mcpStartup: {
        "": { acceptance: global },
        "thread-1": { acceptance: { threadId: "thread-1", status: "ready" } }
      }
    };

    expect(mcpStartupForServer(state, "acceptance")).toEqual(global);
    expect(mcpStartupForServer({
      ...state,
      activeThread: { id: "thread-2", turns: [], status: { type: "idle" } } as ThreadRecord
    }, "acceptance")).toBeUndefined();
  });
});
