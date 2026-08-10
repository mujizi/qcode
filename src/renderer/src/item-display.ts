import type { ItemRecord } from "./app-model";

const itemTitles: Record<string, string> = {
  reasoning: "推理过程",
  commandExecution: "命令执行",
  fileChange: "文件变更",
  mcpToolCall: "MCP 工具调用",
  dynamicToolCall: "工具调用",
  collabAgentToolCall: "Subagent 调用",
  subAgentActivity: "Subagent 活动",
  plan: "执行计划",
  webSearch: "网页搜索",
  imageView: "查看图片",
  imageGeneration: "图片生成",
  sleep: "等待",
  enteredReviewMode: "进入审查模式",
  exitedReviewMode: "审查结果",
  contextCompaction: "上下文整理",
  hookPrompt: "系统提示"
};

export function itemDisplayTitle(item: ItemRecord): string {
  if (item.type === "commandExecution" && item.command) return item.command;
  if (item.type === "mcpToolCall") return [item.server, item.tool].filter(Boolean).join(" / ") || itemTitles[item.type];
  if (item.type === "dynamicToolCall") return [item.namespace, item.tool].filter(Boolean).join(" / ") || itemTitles[item.type];
  if (item.type === "collabAgentToolCall" && item.tool) return `Subagent · ${item.tool}`;
  return itemTitles[item.type] ?? item.type;
}

export function hasReasoningOutput(item: ItemRecord): boolean {
  return [...(item.summary ?? []), ...reasoningContent(item)].some((part) => part.trim().length > 0);
}

export function reasoningContent(item: ItemRecord): string[] {
  return (item.content ?? []).filter((part): part is string => typeof part === "string");
}

export function reasoningPreview(item: ItemRecord): string {
  const parts = (item.summary?.length ? item.summary : reasoningContent(item))
    .map((part) => part.replace(/\s+/g, " ").replace(/[*_`#>]/g, "").trim())
    .filter(Boolean);
  return parts.join(" · ");
}

export function statusLabel(status?: string): string {
  if (!status) return "运行中";
  const labels: Record<string, string> = {
    completed: "完成",
    inProgress: "运行中",
    failed: "失败",
    declined: "已拒绝",
    applied: "已应用",
    success: "成功"
  };
  return labels[status] ?? status;
}
