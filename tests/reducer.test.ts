import { describe, expect, it } from "vitest";
import { initialState } from "../src/renderer/src/app-model";
import { appReducer, flattenItems, sortThreads } from "../src/renderer/src/reducer";

describe("app-server event projection", () => {
  it("records MCP startup status notifications before the server list is available", () => {
    const next = appReducer(initialState, {
      type: "rpc",
      message: {
        method: "mcpServer/startupStatus/updated",
        params: {
          threadId: "thread-1",
          name: "broken",
          status: "failed",
          error: "process exited",
          failureReason: null
        }
      }
    });

    expect(next.mcpStartup).toEqual({
      "thread-1": {
        broken: {
          threadId: "thread-1",
          status: "failed",
          error: "process exited",
          failureReason: null
        }
      }
    });
  });

  it("keeps same-name MCP startup states isolated by thread", () => {
    const first = appReducer(initialState, {
      type: "rpc",
      message: { method: "mcpServer/startupStatus/updated", params: { threadId: "thread-1", name: "shared", status: "ready", error: null, failureReason: null } }
    });
    const second = appReducer(first, {
      type: "rpc",
      message: { method: "mcpServer/startupStatus/updated", params: { threadId: "thread-2", name: "shared", status: "failed", error: "thread 2 failed", failureReason: null } }
    });

    expect(second.mcpStartup).toEqual({
      "thread-1": { shared: { threadId: "thread-1", status: "ready", error: null, failureReason: null } },
      "thread-2": { shared: { threadId: "thread-2", status: "failed", error: "thread 2 failed", failureReason: null } }
    });
  });

  it("merges streamed agent deltas into one item", () => {
    let state = appReducer(initialState, {
      type: "activeThread",
      thread: { id: "thread-1", turns: [], status: { type: "idle" } }
    });
    state = appReducer(state, {
      type: "rpc",
      message: { method: "turn/started", params: { threadId: "thread-1", turn: { id: "turn-1", status: "inProgress", items: [] } } }
    });
    state = appReducer(state, {
      type: "rpc",
      message: { method: "item/agentMessage/delta", params: { threadId: "thread-1", turnId: "turn-1", itemId: "item-1", delta: "hello " } }
    });
    state = appReducer(state, {
      type: "rpc",
      message: { method: "item/agentMessage/delta", params: { threadId: "thread-1", turnId: "turn-1", itemId: "item-1", delta: "world" } }
    });
    expect(flattenItems(state.activeThread)).toEqual([{ id: "item-1", type: "agentMessage", text: "hello world" }]);
  });

  it("queues server requests until explicitly resolved", () => {
    const state = appReducer(initialState, {
      type: "rpc",
      message: { id: 7, method: "item/commandExecution/requestApproval", params: { threadId: "thread-1", command: "echo ok" } }
    });
    expect(state.pendingRequests).toHaveLength(1);
    expect(appReducer(state, { type: "resolveRequest", id: 7 }).pendingRequests).toHaveLength(0);
  });

  it("preserves live-only tool items when reconciling a persisted snapshot", () => {
    const running = {
      ...initialState,
      activeThread: {
        id: "thread-1",
        turns: [{
          id: "turn-1",
          status: "inProgress",
          items: [{
            id: "spawn-1",
            type: "collabAgentToolCall",
            tool: "spawnAgent",
            status: "completed",
            receiverThreadIds: ["child-1"]
          }]
        }]
      }
    };
    const next = appReducer(running, {
      type: "reconciledThread",
      thread: {
        id: "thread-1",
        turns: [{ id: "turn-1", status: "completed", items: [{ id: "message-1", type: "agentMessage", text: "done" }] }]
      }
    });

    expect(next.activeThread?.turns?.[0].items.map((item) => item.id)).toEqual(["spawn-1", "message-1"]);
    expect(next.runningTurnId).toBeNull();
  });

  it("does not erase streamed items when turn/completed declares items not loaded", () => {
    let state = appReducer(initialState, {
      type: "activeThread",
      thread: { id: "thread-1", turns: [{ id: "turn-1", status: "inProgress", items: [{ id: "tool-1", type: "mcpToolCall" }] }] }
    });
    state = appReducer(state, {
      type: "rpc",
      message: {
        method: "turn/completed",
        params: { threadId: "thread-1", turn: { id: "turn-1", status: "completed", items: [], itemsView: "notLoaded" } }
      }
    });

    expect(flattenItems(state.activeThread).map((item) => item.id)).toEqual(["tool-1"]);
  });

  it("keeps a newly started active thread visible before thread/list catches up", () => {
    const state = appReducer(initialState, {
      type: "activeThread",
      thread: { id: "thread-new", preview: "new task", turns: [] }
    });
    const afterEmptyList = appReducer(state, { type: "threads", threads: [] });

    expect(afterEmptyList.threads.map((thread) => thread.id)).toEqual(["thread-new"]);
  });

  it("selects a cached thread immediately and ignores a stale resume response", () => {
    const first = {
      id: "thread-1",
      preview: "first",
      turns: [{ id: "turn-1", status: "completed", items: [{ id: "message-1", type: "agentMessage", text: "cached" }] }]
    };
    const second = { id: "thread-2", preview: "second", turns: [] };
    const state = { ...initialState, threads: [first, second], activeThread: first };
    const selectingSecond = appReducer(state, { type: "threadSelectionStarted", thread: second });
    const selectingFirstAgain = appReducer(selectingSecond, { type: "threadSelectionStarted", thread: first });
    const staleCompletion = appReducer(selectingFirstAgain, {
      type: "threadSelectionCompleted",
      thread: { ...second, turns: [{ id: "turn-2", status: "completed", items: [] }] }
    });

    expect(staleCompletion).toEqual(selectingFirstAgain);
    expect(staleCompletion.activeThread).toEqual({ ...first, pinned: false });
    expect(staleCompletion.loadingThreadId).toBe(first.id);
  });

  it("keeps loaded turns cached when thread/list only returns summaries", () => {
    const loaded = {
      id: "thread-1",
      preview: "old preview",
      turns: [{ id: "turn-1", status: "completed", items: [{ id: "message-1", type: "agentMessage", text: "cached" }] }]
    };
    const state = { ...initialState, threads: [loaded], activeThread: loaded };
    const next = appReducer(state, {
      type: "threads",
      threads: [{ id: loaded.id, preview: "fresh preview", status: { type: "idle" }, turns: [] }]
    });

    expect(next.threads).toEqual([{ ...loaded, preview: "fresh preview", status: { type: "idle" }, pinned: false }]);
  });

  it("keeps other loaded roots visible across a transient empty thread/list response", () => {
    const loaded = { id: "thread-loaded", preview: "loaded", turns: [], status: { type: "idle" } };
    const state = { ...initialState, threads: [loaded] };

    expect(appReducer(state, { type: "threads", threads: [] }).threads).toEqual([
      { ...loaded, pinned: false }
    ]);
  });

  it("adds root thread/started notifications to the task list without adding subagents", () => {
    const root = appReducer(initialState, {
      type: "rpc",
      message: { method: "thread/started", params: { thread: { id: "thread-root", turns: [] } } }
    });
    const withSubagent = appReducer(root, {
      type: "rpc",
      message: {
        method: "thread/started",
        params: { thread: { id: "thread-child", parentThreadId: "thread-root", turns: [] } }
      }
    });

    expect(withSubagent.threads.map((thread) => thread.id)).toEqual(["thread-root"]);
    expect(withSubagent.subagentThreads["thread-child"]).toEqual({
      id: "thread-child",
      parentThreadId: "thread-root",
      turns: []
    });
  });

  it("enters a subagent without replacing the root task and restores the parent snapshot", () => {
    const parent = { id: "thread-root", name: "主任务", turns: [] };
    const child = { id: "thread-child", parentThreadId: parent.id, agentNickname: "审核", turns: [] };
    const entered = appReducer({ ...initialState, threads: [parent], activeThread: parent }, {
      type: "enterSubagent",
      thread: child,
      parentThread: parent
    });

    expect(entered.activeThread).toEqual(child);
    expect(entered.parentAgentThread).toEqual(parent);
    expect(entered.threads).toEqual([parent]);

    const exited = appReducer(entered, { type: "exitSubagent", thread: parent });
    expect(exited.activeThread).toEqual({ ...parent, pinned: false });
    expect(exited.parentAgentThread).toBeNull();
  });

  it("ignores a late reconciliation snapshot from the previously active thread", () => {
    const state = {
      ...initialState,
      activeThread: { id: "thread-new", preview: "new", turns: [] },
      runningTurnId: null
    };
    const next = appReducer(state, {
      type: "reconciledThread",
      thread: { id: "thread-old", preview: "old", turns: [{ id: "turn-old", status: "completed", items: [] }] }
    });

    expect(next.activeThread?.id).toBe("thread-new");
  });

  it("deduplicates persisted user and agent messages that have new ids", () => {
    const content = [{ type: "text", text: "same prompt" }, { type: "mention", name: "brief.pdf", path: "/tmp/brief.pdf" }];
    const persistedContent = [{ type: "text", text: "same prompt" }];
    const state = {
      ...initialState,
      activeThread: {
        id: "thread-1",
        turns: [{
          id: "turn-1",
          status: "inProgress",
          items: [
            { id: "live-user", type: "userMessage", content },
            { id: "live-agent", type: "agentMessage", text: "same answer", phase: "final_answer" }
          ]
        }]
      }
    };
    const next = appReducer(state, {
      type: "reconciledThread",
      thread: {
        id: "thread-1",
        turns: [{
          id: "turn-1",
          status: "completed",
          items: [
            { id: "stored-user", type: "userMessage", content: persistedContent },
            { id: "stored-agent", type: "agentMessage", text: "same answer", phase: "final_answer" }
          ]
        }]
      }
    });

    expect(next.activeThread?.turns?.[0].items.map((item) => item.id)).toEqual(["live-user", "live-agent"]);
    expect(next.activeThread?.turns?.[0].items[0].content).toEqual(content);
  });

  it("enters a new task draft without creating or removing persisted threads", () => {
    const thread = { id: "thread-1", preview: "existing", turns: [], status: { type: "idle" } };
    const state = { ...initialState, threads: [thread], activeThread: thread, runningTurnId: "turn-1" };

    expect(appReducer(state, { type: "beginNewThread" })).toEqual({
      ...state,
      activeThread: null,
      runningTurnId: null,
      section: "chat",
      selectedItem: null,
      selectedSkill: null,
      selectedMcp: null
    });
  });

  it("projects thread name notifications into both list and active thread", () => {
    const thread = { id: "thread-1", preview: "old", turns: [], status: { type: "idle" } };
    const state = { ...initialState, threads: [thread], activeThread: thread };
    const next = appReducer(state, {
      type: "rpc",
      message: { method: "thread/name/updated", params: { threadId: "thread-1", threadName: "New name" } }
    });

    expect({ threads: next.threads, activeThread: next.activeThread }).toEqual({
      threads: [{ ...thread, name: "New name" }],
      activeThread: { ...thread, name: "New name" }
    });
  });

  it("removes archived threads and only clears the matching active thread", () => {
    const first = { id: "thread-1", turns: [], status: { type: "idle" } };
    const second = { id: "thread-2", turns: [], status: { type: "idle" } };
    const state = { ...initialState, threads: [first, second], activeThread: second };
    const next = appReducer(state, {
      type: "rpc",
      message: { method: "thread/archived", params: { threadId: "thread-1" } }
    });

    expect({ threads: next.threads, activeThread: next.activeThread }).toEqual({ threads: [second], activeThread: second });
  });

  it("does not resurrect an archived task from a late thread/started notification", () => {
    const thread = { id: "thread-archived", turns: [], status: { type: "idle" } };
    const archived = appReducer({ ...initialState, threads: [thread], activeThread: thread }, {
      type: "rpc",
      message: { method: "thread/archived", params: { threadId: thread.id } }
    });
    const lateStart = appReducer(archived, {
      type: "rpc",
      message: { method: "thread/started", params: { thread } }
    });

    expect({ threads: lateStart.threads, activeThread: lateStart.activeThread }).toEqual({ threads: [], activeThread: null });
    expect(lateStart.archivedThreadIds).toEqual({ "thread-archived": true });
  });

  it("allows a restored task after thread/unarchived clears the archive marker", () => {
    const thread = { id: "thread-restored", turns: [], status: { type: "idle" } };
    const archived = { ...initialState, archivedThreadIds: { [thread.id]: true as const } };
    const unarchived = appReducer(archived, {
      type: "rpc",
      message: { method: "thread/unarchived", params: { threadId: thread.id } }
    });
    const restored = appReducer(unarchived, {
      type: "rpc",
      message: { method: "thread/started", params: { thread } }
    });

    expect(restored.archivedThreadIds).toEqual({});
    expect(restored.threads.map((candidate) => candidate.id)).toEqual([thread.id]);
  });

  it("deduplicates repeated thread/list entries by thread id", () => {
    const older = { id: "thread-1", preview: "older", turns: [], status: { type: "notLoaded" } };
    const newer = { ...older, preview: "newer" };
    const next = appReducer(initialState, { type: "threads", threads: [older, newer] });

    expect(next.threads).toEqual([{ ...newer, pinned: false }]);
  });

  it("merges persisted pin metadata and sorts pins before recent threads", () => {
    const state = appReducer({
      ...initialState,
      threads: [
        { id: "recent", updatedAt: 20, turns: [] },
        { id: "pinned", updatedAt: 10, turns: [] }
      ]
    }, { type: "threadUi", metadata: [{ threadId: "pinned", pinned: true }] });

    expect(sortThreads(state.threads)).toEqual([
      { id: "pinned", updatedAt: 10, turns: [], pinned: true },
      { id: "recent", updatedAt: 20, turns: [], pinned: false }
    ]);
  });
});
