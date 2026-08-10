export function subagentActivityText(kind?: string): string {
  const labels: Record<string, string> = {
    started: "已启动",
    interacted: "已继续",
    interrupted: "已中断"
  };
  return kind ? labels[kind] ?? kind : "活动已记录";
}

export function subagentActivityIconStatus(kind?: string): string {
  return kind === "interrupted" ? "failed" : "completed";
}
