import type { AppState, ItemRecord, ThreadRecord } from "./app-model";

const ROLE_LABELS: Record<string, string> = {
  reviewer: "审核",
  review: "审核",
  auditor: "审核",
  critic: "审核",
  explorer: "探索",
  researcher: "调研",
  worker: "执行"
};

export function subagentThreadIds(item: ItemRecord): string[] {
  return item.receiverThreadIds ?? (item.agentThreadId ? [item.agentThreadId] : []);
}

export function subagentLabel(state: AppState, threadId: string, item?: ItemRecord): string {
  const thread = state.subagentThreads[threadId];
  const raw = thread?.agentNickname
    ?? thread?.agentRole
    ?? activityPath(state, threadId)
    ?? (item?.agentThreadId === threadId ? item.agentPath : null);
  return normalizeLabel(raw) ?? shortThreadId(threadId);
}

export function subagentCardTitle(state: AppState, item: ItemRecord): string {
  const labels = [...new Set(subagentThreadIds(item).map((id) => subagentLabel(state, id, item)))];
  if (labels.length) return `${labels.slice(0, 2).join("、")}${labels.length > 2 ? ` 等 ${labels.length} 个` : ""} subagent`;
  return item.tool ? `Subagent · ${item.tool}` : "Subagent 活动";
}

export function subagentThreadTitle(thread: ThreadRecord): string {
  const label = normalizeLabel(thread.agentNickname ?? thread.agentRole) ?? "Subagent";
  return label.toLowerCase().endsWith("subagent") ? label : `${label} subagent`;
}

export function unrepresentedSubagentItems(state: AppState, items: ItemRecord[]): ItemRecord[] {
  const represented = new Set(items.flatMap(subagentThreadIds));
  return Object.values(state.subagentThreads)
    .filter((thread) => thread.parentThreadId === state.activeThread?.id && !represented.has(thread.id))
    .map((thread) => ({
      id: `subagent-thread-${thread.id}`,
      type: "subAgentActivity",
      kind: "started",
      agentThreadId: thread.id,
      agentPath: `/root/${thread.agentNickname ?? thread.agentRole ?? thread.id}`
    }));
}

function activityPath(state: AppState, threadId: string): string | null {
  for (const turn of state.activeThread?.turns ?? []) {
    const activity = turn.items.find((item) => item.type === "subAgentActivity" && item.agentThreadId === threadId);
    if (activity?.agentPath) return activity.agentPath;
  }
  return null;
}

function normalizeLabel(value: string | null | undefined): string | null {
  const segment = value?.trim().split("/").filter(Boolean).at(-1)?.replaceAll("_", " ").replaceAll("-", " ").trim();
  if (!segment) return null;
  return ROLE_LABELS[segment.toLowerCase()] ?? segment;
}

function shortThreadId(threadId: string): string {
  return threadId.length > 12 ? `${threadId.slice(0, 8)}…` : threadId;
}
