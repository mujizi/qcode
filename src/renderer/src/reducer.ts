import type { JsonObject, RpcMessage } from "@shared/types";
import type { AppAction, AppState, ItemRecord, ThreadRecord, TurnRecord } from "./app-model";

function upsertItem(turn: TurnRecord, item: ItemRecord): TurnRecord {
  const index = turn.items.findIndex((candidate) => candidate.id === item.id);
  const items = [...turn.items];
  if (index >= 0) items[index] = { ...items[index], ...item };
  else items.push(item);
  return { ...turn, items };
}

function updateTurn(thread: ThreadRecord, turnId: string, update: (turn: TurnRecord) => TurnRecord): ThreadRecord {
  const turns = [...(thread.turns ?? [])];
  const index = turns.findIndex((turn) => turn.id === turnId);
  if (index >= 0) turns[index] = update(turns[index]);
  else turns.push(update({ id: turnId, status: "inProgress", items: [] }));
  return { ...thread, turns };
}

function mergeReconciledThread(current: ThreadRecord | null, incoming: ThreadRecord): ThreadRecord {
  if (!current || current.id !== incoming.id) return incoming;
  const incomingTurns = incoming.turns ?? [];
  const mergedTurns = (current.turns ?? []).map((currentTurn) => {
    const incomingTurn = incomingTurns.find((turn) => turn.id === currentTurn.id);
    if (!incomingTurn) return currentTurn;
    const incomingItems = incomingTurn.items ?? [];
    const items = currentTurn.items.map((currentItem) => {
      const incomingItem = incomingItems.find((item) => item.id === currentItem.id);
      return incomingItem ? { ...currentItem, ...incomingItem } : currentItem;
    });
    for (const item of incomingItems) {
      const fingerprint = messageFingerprint(item);
      const duplicate = items.some((candidate) => candidate.id === item.id || (fingerprint && messageFingerprint(candidate) === fingerprint));
      if (!duplicate) items.push(item);
    }
    return { ...currentTurn, ...incomingTurn, items };
  });
  for (const turn of incomingTurns) {
    if (!mergedTurns.some((candidate) => candidate.id === turn.id)) mergedTurns.push(turn);
  }
  return { ...current, ...incoming, turns: mergedTurns };
}

function messageFingerprint(item: ItemRecord): string | null {
  if (item.type === "userMessage" && item.content?.length) {
    // Persisted app-server history can omit mention inputs while the live item
    // contains them. The turn still has one user message, so use its textual
    // content as the stable identity and preserve the richer streamed item.
    const text = item.content
      .filter((entry) => entry && typeof entry === "object" && (entry as { type?: string }).type === "text")
      .map((entry) => String((entry as { text?: unknown }).text ?? ""))
      .join("\n");
    if (text) return `user:${text}`;
    return `user:${JSON.stringify(item.content)}`;
  }
  if (item.type === "agentMessage" && item.text) return `agent:${item.text}:${String(item.phase ?? "")}`;
  return null;
}

function eventThreadId(params: JsonObject): string | null {
  return typeof params.threadId === "string" ? params.threadId : null;
}

function withPinned(state: AppState, thread: ThreadRecord): ThreadRecord {
  return { ...thread, pinned: state.threadUi[thread.id]?.pinned ?? false };
}

function uniqueThreads(threads: ThreadRecord[]): ThreadRecord[] {
  const unique = new Map<string, ThreadRecord>();
  for (const thread of threads) unique.set(thread.id, thread);
  return [...unique.values()];
}

function cacheThread(threads: ThreadRecord[], thread: ThreadRecord | null): ThreadRecord[] {
  if (!thread) return threads;
  if (threads.some((candidate) => candidate.id === thread.id)) {
    return threads.map((candidate) => candidate.id === thread.id ? { ...candidate, ...thread } : candidate);
  }
  return thread.parentThreadId ? threads : [thread, ...threads];
}

function mergeListedThread(cached: ThreadRecord | undefined, listed: ThreadRecord): ThreadRecord {
  if (!cached || listed.turns?.length) return listed;
  return { ...cached, ...listed, turns: cached.turns };
}

function reduceRpc(state: AppState, message: RpcMessage): AppState {
  if (!message.method || !message.params) return state;
  const { method, params } = message;

  if (message.id !== undefined) {
    return {
      ...state,
      pendingRequests: [...state.pendingRequests, { id: message.id, method, params }]
    };
  }

  if (method === "skills/changed") return state;
  if (method === "mcpServer/startupStatus/updated") {
    const name = typeof params.name === "string" ? params.name : null;
    const status = typeof params.status === "string" ? params.status : null;
    if (!name || !status) return state;
    const threadId = typeof params.threadId === "string" ? params.threadId : "";
    return {
      ...state,
      mcpStartup: {
        ...state.mcpStartup,
        [threadId]: {
          ...state.mcpStartup[threadId],
          [name]: {
            status,
            error: typeof params.error === "string" ? params.error : null,
            failureReason: typeof params.failureReason === "string" ? params.failureReason : null,
            threadId: threadId || undefined
          }
        }
      }
    };
  }
  if (method === "thread/started") {
    const thread = params.thread as ThreadRecord | undefined;
    if (!thread?.id || state.archivedThreadIds[thread.id]) return state;
    if (thread.parentThreadId) {
      return { ...state, subagentThreads: { ...state.subagentThreads, [thread.id]: thread } };
    }
    const startedThread = withPinned(state, thread);
    const threads = state.threads.some((candidate) => candidate.id === thread.id)
      ? state.threads.map((candidate) => candidate.id === thread.id ? { ...candidate, ...startedThread } : candidate)
      : [startedThread, ...state.threads];
    return { ...state, threads };
  }
  if (method === "thread/name/updated") {
    const threadId = eventThreadId(params);
    const name = typeof params.threadName === "string" ? params.threadName : null;
    return {
      ...state,
      threads: state.threads.map((thread) => (thread.id === threadId ? { ...thread, name } : thread)),
      activeThread: state.activeThread?.id === threadId ? { ...state.activeThread, name } : state.activeThread
    };
  }
  if (method === "thread/archived") {
    const threadId = eventThreadId(params);
    if (!threadId) return state;
    const wasActive = state.activeThread?.id === threadId;
    return {
      ...state,
      archivedThreadIds: { ...state.archivedThreadIds, [threadId]: true },
      threads: state.threads.filter((thread) => thread.id !== threadId),
      activeThread: wasActive ? null : state.activeThread,
      loadingThreadId: state.loadingThreadId === threadId ? null : state.loadingThreadId,
      runningTurnId: wasActive ? null : state.runningTurnId,
      section: wasActive ? "chat" : state.section
    };
  }
  if (method === "thread/unarchived") {
    const threadId = eventThreadId(params);
    if (!threadId || !state.archivedThreadIds[threadId]) return state;
    const archivedThreadIds = { ...state.archivedThreadIds };
    delete archivedThreadIds[threadId];
    return { ...state, archivedThreadIds };
  }
  if (method === "thread/status/changed") {
    const threadId = eventThreadId(params);
    const status = params.status as ThreadRecord["status"];
    return {
      ...state,
      threads: state.threads.map((thread) => (thread.id === threadId ? { ...thread, status } : thread)),
      activeThread:
        state.activeThread?.id === threadId ? { ...state.activeThread, status } : state.activeThread
    };
  }

  const threadId = eventThreadId(params);
  if (!state.activeThread || threadId !== state.activeThread.id) return state;

  if (method === "turn/started" || method === "turn/completed") {
    const turn = params.turn as TurnRecord;
    if (!turn?.id) return state;
    const activeThread = updateTurn(state.activeThread, turn.id, (old) => ({
      ...old,
      ...turn,
      // Lifecycle notifications commonly use itemsView=notLoaded with an empty
      // items array. That is not an authoritative deletion of streamed items.
      items: turn.items?.length ? turn.items : old.items
    }));
    return {
      ...state,
      activeThread,
      runningTurnId: method === "turn/started" ? turn.id : null
    };
  }

  if (method === "item/started" || method === "item/completed") {
    const item = params.item as ItemRecord;
    const turnId = typeof params.turnId === "string" ? params.turnId : state.runningTurnId;
    if (!turnId || !item?.id) return state;
    return { ...state, activeThread: updateTurn(state.activeThread, turnId, (turn) => upsertItem(turn, item)) };
  }

  if (method === "item/agentMessage/delta") {
    const itemId = typeof params.itemId === "string" ? params.itemId : null;
    const turnId = typeof params.turnId === "string" ? params.turnId : state.runningTurnId;
    const delta = typeof params.delta === "string" ? params.delta : "";
    if (!turnId || !itemId) return state;
    const item: ItemRecord = { id: itemId, type: "agentMessage", text: "" };
    return {
      ...state,
      activeThread: updateTurn(state.activeThread, turnId, (turn) => {
        const existing = turn.items.find((candidate) => candidate.id === itemId);
        return upsertItem(turn, { ...item, ...existing, text: `${existing?.text ?? ""}${delta}` });
      })
    };
  }

  if (method === "item/commandExecution/outputDelta") {
    const itemId = typeof params.itemId === "string" ? params.itemId : null;
    const turnId = typeof params.turnId === "string" ? params.turnId : state.runningTurnId;
    const delta = typeof params.delta === "string" ? params.delta : "";
    if (!turnId || !itemId) return state;
    return {
      ...state,
      activeThread: updateTurn(state.activeThread, turnId, (turn) => {
        const existing = turn.items.find((candidate) => candidate.id === itemId);
        return upsertItem(turn, {
          id: itemId,
          type: "commandExecution",
          ...existing,
          aggregatedOutput: `${existing?.aggregatedOutput ?? ""}${delta}`
        });
      })
    };
  }

  if (method === "item/reasoning/summaryTextDelta" || method === "item/reasoning/textDelta") {
    const itemId = typeof params.itemId === "string" ? params.itemId : null;
    const turnId = typeof params.turnId === "string" ? params.turnId : state.runningTurnId;
    const delta = typeof params.delta === "string" ? params.delta : "";
    if (!turnId || !itemId) return state;
    const field = method.includes("summary") ? "summary" : "content";
    const index = Number(method.includes("summary") ? params.summaryIndex : params.contentIndex) || 0;
    return {
      ...state,
      activeThread: updateTurn(state.activeThread, turnId, (turn) => {
        const existing = turn.items.find((candidate) => candidate.id === itemId);
        const parts = [...((existing?.[field] as string[] | undefined) ?? [])];
        parts[index] = `${parts[index] ?? ""}${delta}`;
        return upsertItem(turn, { id: itemId, type: "reasoning", ...existing, [field]: parts });
      })
    };
  }

  if (method === "item/plan/delta") {
    const itemId = typeof params.itemId === "string" ? params.itemId : null;
    const turnId = typeof params.turnId === "string" ? params.turnId : state.runningTurnId;
    const delta = typeof params.delta === "string" ? params.delta : "";
    if (!turnId || !itemId) return state;
    return {
      ...state,
      activeThread: updateTurn(state.activeThread, turnId, (turn) => {
        const existing = turn.items.find((candidate) => candidate.id === itemId);
        return upsertItem(turn, { id: itemId, type: "plan", ...existing, text: `${existing?.text ?? ""}${delta}` });
      })
    };
  }

  if (method === "item/mcpToolCall/progress") {
    const itemId = typeof params.itemId === "string" ? params.itemId : null;
    const turnId = typeof params.turnId === "string" ? params.turnId : state.runningTurnId;
    if (!turnId || !itemId) return state;
    return {
      ...state,
      activeThread: updateTurn(state.activeThread, turnId, (turn) => {
        const existing = turn.items.find((candidate) => candidate.id === itemId);
        return upsertItem(turn, { id: itemId, type: "mcpToolCall", ...existing, progress: String(params.message ?? "") });
      })
    };
  }

  if (method === "turn/plan/updated") {
    const turnId = typeof params.turnId === "string" ? params.turnId : state.runningTurnId;
    if (!turnId) return state;
    return {
      ...state,
      activeThread: updateTurn(state.activeThread, turnId, (turn) =>
        upsertItem(turn, {
          id: `plan-${turnId}`,
          type: "plan",
          text: JSON.stringify(params.plan ?? [], null, 2)
        })
      )
    };
  }

  return state;
}

export function appReducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case "fixture":
      return action.state;
    case "runtime":
      return { ...state, runtime: action.runtime };
    case "projects":
      return { ...state, projects: action.projects };
    case "selectProject":
      return {
        ...state,
        selectedProjectId: action.id,
        threads: [],
        subagentThreads: {},
        activeThread: null,
        parentAgentThread: null,
        loadingThreadId: null,
        runningTurnId: null,
        section: "chat",
        selectedItem: null,
        selectedSkill: null,
        selectedMcp: null,
        mcpStartup: {}
      };
    case "threads": {
      // A just-started loaded thread can precede its persisted list entry by a
      // notification cycle. Keep loaded roots until an explicit archive event
      // removes them; project switches already clear this collection.
      const cachedThreads = cacheThread(state.threads, state.activeThread);
      const listed = uniqueThreads(action.threads)
        .filter((thread) => !state.archivedThreadIds[thread.id])
        .map((thread) => mergeListedThread(cachedThreads.find((cached) => cached.id === thread.id), thread));
      const listedIds = new Set(listed.map((thread) => thread.id));
      const locallyLoaded = cachedThreads.filter((thread) =>
        !listedIds.has(thread.id) && !state.archivedThreadIds[thread.id] && thread.status?.type !== "notLoaded"
      );
      return {
        ...state,
        threads: [...locallyLoaded, ...listed].map((thread) => withPinned(state, thread))
      };
    }
    case "threadUi": {
      const threadUi = Object.fromEntries(action.metadata.map((entry) => [entry.threadId, entry]));
      return {
        ...state,
        threadUi,
        threads: state.threads.map((thread) => ({ ...thread, pinned: threadUi[thread.id]?.pinned ?? false })),
        activeThread: state.activeThread
          ? { ...state.activeThread, pinned: threadUi[state.activeThread.id]?.pinned ?? false }
          : null
      };
    }
    case "threadPinned":
      return {
        ...state,
        threadUi: { ...state.threadUi, [action.threadId]: { threadId: action.threadId, pinned: action.pinned } },
        threads: state.threads.map((thread) => thread.id === action.threadId ? { ...thread, pinned: action.pinned } : thread),
        activeThread: state.activeThread?.id === action.threadId
          ? { ...state.activeThread, pinned: action.pinned }
          : state.activeThread
      };
    case "threadRenamed":
      return {
        ...state,
        threads: state.threads.map((thread) => thread.id === action.id ? { ...thread, name: action.name } : thread),
        activeThread: state.activeThread?.id === action.id ? { ...state.activeThread, name: action.name } : state.activeThread
      };
    case "beginNewThread":
      return {
        ...state,
        threads: cacheThread(state.threads, state.activeThread),
        activeThread: null,
        parentAgentThread: null,
        loadingThreadId: null,
        runningTurnId: null,
        section: "chat",
        selectedItem: null,
        selectedSkill: null,
        selectedMcp: null
      };
    case "archiveUndo":
      return { ...state, archivedUndo: action.undo };
    case "threadSelectionStarted": {
      const threads = cacheThread(state.threads, state.activeThread);
      const cached = threads.find((thread) => thread.id === action.thread.id);
      const activeThread = withPinned(state, cached ? mergeListedThread(cached, action.thread) : action.thread);
      return {
        ...state,
        threads,
        activeThread,
        parentAgentThread: null,
        loadingThreadId: action.thread.id,
        runningTurnId: activeThread.turns?.find((turn) => turn.status === "inProgress")?.id ?? null,
        section: "chat",
        selectedItem: null,
        selectedSkill: null,
        selectedMcp: null
      };
    }
    case "threadSelectionCompleted": {
      if (state.loadingThreadId !== action.thread.id || state.activeThread?.id !== action.thread.id) return state;
      const activeThread = withPinned(state, mergeReconciledThread(state.activeThread, action.thread));
      return {
        ...state,
        activeThread,
        threads: cacheThread(state.threads, activeThread),
        loadingThreadId: null,
        runningTurnId: activeThread.turns?.find((turn) => turn.status === "inProgress")?.id ?? null
      };
    }
    case "threadSelectionFailed":
      return state.loadingThreadId === action.threadId ? { ...state, loadingThreadId: null } : state;
    case "activeThread":
      if (action.thread && state.archivedThreadIds[action.thread.id]) return state;
      return {
        ...state,
        activeThread: action.thread ? withPinned(state, action.thread) : null,
        parentAgentThread: null,
        threads: action.thread ? cacheThread(state.threads, withPinned(state, action.thread)) : state.threads,
        loadingThreadId: null,
        runningTurnId: null,
        section: "chat"
      };
    case "cacheSubagent":
      return {
        ...state,
        subagentThreads: {
          ...state.subagentThreads,
          [action.thread.id]: { ...state.subagentThreads[action.thread.id], ...action.thread }
        }
      };
    case "enterSubagent":
      return {
        ...state,
        activeThread: action.thread,
        parentAgentThread: action.parentThread,
        subagentThreads: { ...state.subagentThreads, [action.thread.id]: action.thread },
        loadingThreadId: null,
        runningTurnId: action.thread.turns?.find((turn) => turn.status === "inProgress")?.id ?? null,
        section: "chat",
        selectedItem: null,
        selectedSkill: null,
        selectedMcp: null
      };
    case "exitSubagent":
      return {
        ...state,
        activeThread: withPinned(state, action.thread),
        parentAgentThread: null,
        threads: cacheThread(state.threads, action.thread),
        loadingThreadId: null,
        runningTurnId: action.thread.turns?.find((turn) => turn.status === "inProgress")?.id ?? null,
        section: "chat",
        selectedItem: null,
        selectedSkill: null,
        selectedMcp: null
      };
    case "reconciledThread": {
      if (!state.activeThread || state.activeThread.id !== action.thread.id) return state;
      const running = action.thread.turns?.find((turn) => turn.status === "inProgress")?.id ?? null;
      return { ...state, activeThread: mergeReconciledThread(state.activeThread, action.thread), runningTurnId: running };
    }
    case "skills":
      return { ...state, skills: action.skills, skillErrors: action.errors };
    case "mcp":
      return {
        ...state,
        mcpServers: action.servers,
        selectedMcp: state.selectedMcp
          ? action.servers.find((server) => server.name === state.selectedMcp?.name) ?? state.selectedMcp
          : null
      };
    case "models":
      return { ...state, models: action.models };
    case "preferences":
      return { ...state, preferences: action.preferences };
    case "section":
      return { ...state, section: action.section };
    case "selectItem":
      return { ...state, selectedItem: action.item };
    case "selectSkill":
      return { ...state, selectedSkill: action.skill };
    case "selectMcp":
      return { ...state, selectedMcp: action.server };
    case "busy":
      return { ...state, busy: action.busy };
    case "error":
      return { ...state, error: action.error };
    case "rpc":
      return reduceRpc(state, action.message);
    case "resolveRequest":
      return { ...state, pendingRequests: state.pendingRequests.filter((request) => request.id !== action.id) };
  }
}

export function flattenItems(thread: ThreadRecord | null): ItemRecord[] {
  return thread?.turns?.flatMap((turn) => turn.items ?? []) ?? [];
}

export function sortThreads(threads: ThreadRecord[]): ThreadRecord[] {
  return [...threads].sort((left, right) =>
    Number(Boolean(right.pinned)) - Number(Boolean(left.pinned)) || (right.updatedAt ?? 0) - (left.updatedAt ?? 0)
  );
}
