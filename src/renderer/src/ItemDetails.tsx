import { ExternalLink, Users } from "lucide-react";
import ReactMarkdown from "react-markdown";
import type { AppState, ItemRecord } from "./app-model";
import { reasoningContent, statusLabel } from "./item-display";
import { subagentActivityText } from "./subagent-status";
import { subagentLabel, subagentThreadIds } from "./subagent-display";

interface Props {
  item: ItemRecord;
  state: AppState;
  onOpenPath: (path: string) => void;
  onOpenThread: (id: string) => void;
}

export function ItemDetails({ item, state, onOpenPath, onOpenThread }: Props) {
  switch (item.type) {
    case "reasoning":
      return <ReasoningDetails item={item} />;
    case "plan":
      return <PlanDetails text={item.text ?? ""} />;
    case "commandExecution":
      return <CommandDetails item={item} />;
    case "fileChange":
      return <FileChangeDetails item={item} onOpenPath={onOpenPath} />;
    case "mcpToolCall":
      return <McpToolDetails item={item} />;
    case "dynamicToolCall":
      return <DynamicToolDetails item={item} />;
    case "collabAgentToolCall":
    case "subAgentActivity":
      return <AgentDetails item={item} state={state} onOpenThread={onOpenThread} />;
    case "webSearch":
      return <WebSearchDetails item={item} />;
    case "imageView":
      return <PathDetails path={item.path} label="图片文件" onOpenPath={onOpenPath} />;
    case "imageGeneration":
      return <ImageGenerationDetails item={item} onOpenPath={onOpenPath} />;
    case "sleep":
      return <><KeyValue label="等待时长" value={formatDuration(item.durationMs)} /><p className="detail-empty">模型在这段时间暂停执行，随后会继续当前任务。</p></>;
    case "enteredReviewMode":
      return <MarkdownSection title="审查说明" text={item.review ?? ""} empty="未返回审查说明。" />;
    case "exitedReviewMode":
      return <MarkdownSection title="审查结果" text={item.review ?? ""} empty="未返回审查结果。" />;
    case "contextCompaction":
      return <p className="detail-empty">为继续处理较长任务，系统已整理并压缩此前的上下文。</p>;
    case "hookPrompt":
      return <HookPromptDetails item={item} />;
    default:
      return <FallbackDetails item={item} />;
  }
}

function ReasoningDetails({ item }: { item: ItemRecord }) {
  const summary = (item.summary ?? []).filter((part) => part.trim());
  const content = reasoningContent(item).filter((part) => part.trim());
  if (!summary.length && !content.length) {
    return <p className="detail-empty" data-testid="reasoning-empty">此模型或供应商没有返回可展示的推理摘要。模型的最终回复仍显示在对话时间线中。</p>;
  }
  return <>
    {summary.map((text, index) => <MarkdownSection key={`summary-${index}`} title={index === 0 ? "推理摘要" : undefined} text={text} />)}
    {content.map((text, index) => <MarkdownSection key={`content-${index}`} title={index === 0 ? "详细过程" : undefined} text={text} />)}
  </>;
}

function PlanDetails({ text }: { text: string }) {
  const steps = parsePlanSteps(text);
  if (steps) {
    return <div className="detail-plan" aria-label="计划步骤">
      {steps.map((step, index) => <div className="detail-plan-step" key={`${index}-${step.step}`}>
        <span data-status={step.status}>{index + 1}</span><div><strong>{step.step}</strong>{step.status && <small>{statusLabel(step.status)}</small>}</div>
      </div>)}
    </div>;
  }
  return <MarkdownSection title="计划" text={text} empty="模型没有返回计划内容。" />;
}

function CommandDetails({ item }: { item: ItemRecord }) {
  return <>
    <KeyValue label="状态" value={statusLabel(item.status)} />
    {item.exitCode !== undefined && item.exitCode !== null && <KeyValue label="退出码" value={String(item.exitCode)} />}
    {item.durationMs !== undefined && item.durationMs !== null && <KeyValue label="耗时" value={formatDuration(item.durationMs)} />}
    <TextSection title="输出" text={item.aggregatedOutput ?? ""} empty={item.status === "inProgress" ? "命令正在运行，尚无输出。" : "命令没有产生文本输出。"} />
    <h3>命令</h3><pre>{item.command || "—"}</pre>
    {item.cwd && <><h3>工作目录</h3><div className="detail-inline-value">{item.cwd}</div></>}
  </>;
}

function FileChangeDetails({ item, onOpenPath }: { item: ItemRecord; onOpenPath: (path: string) => void }) {
  const changes = (item.changes ?? []).filter(isRecord);
  return <>
    <KeyValue label="状态" value={statusLabel(item.status)} />
    <KeyValue label="文件数" value={String(changes.length)} />
    <div className="detail-change-list">
      {changes.map((change, index) => {
        const path = typeof change.path === "string" ? change.path : "未知文件";
        const diff = typeof change.diff === "string" ? change.diff : "";
        return <section className="detail-change" key={`${path}-${index}`}>
          <button className="path-button" onClick={() => onOpenPath(path)}><ExternalLink size={14} /> {path}</button>
          <span className="detail-badge">{changeKind(change.kind)}</span>
          {diff ? <pre>{diff}</pre> : <p className="detail-empty">没有返回可展示的差异内容。</p>}
        </section>;
      })}
      {!changes.length && <p className="detail-empty">没有返回文件变更。</p>}
    </div>
  </>;
}

function McpToolDetails({ item }: { item: ItemRecord }) {
  const result = isRecord(item.result) ? item.result : null;
  const text = result ? extractContentText(result.content) : [];
  const structured = result?.structuredContent;
  const error = errorMessage(item.error);
  return <>
    <KeyValue label="Server" value={item.server ?? "—"} />
    <KeyValue label="Tool" value={item.tool ?? "—"} />
    <KeyValue label="状态" value={statusLabel(item.status)} />
    <h3>结果</h3>
    {error && <div className="detail-error" role="alert">{error}</div>}
    {text.map((part, index) => <MarkdownBlock text={part} key={index} />)}
    {structured !== undefined && structured !== null && <StructuredValue value={structured} />}
    {!error && !text.length && (structured === undefined || structured === null) && item.result !== undefined && item.result !== null && <StructuredValue value={item.result} />}
    {!error && !text.length && (structured === undefined || structured === null) && (item.result === undefined || item.result === null) && <p className="detail-empty">{item.status === "inProgress" ? "工具仍在运行，尚未返回结果。" : "工具没有返回可展示的结果。"}</p>}
    <InputDetails value={item.arguments} />
  </>;
}

function DynamicToolDetails({ item }: { item: ItemRecord }) {
  const content = item.contentItems ?? [];
  return <>
    <KeyValue label="工具" value={[item.namespace, item.tool].filter(Boolean).join(" / ") || "—"} />
    <KeyValue label="状态" value={statusLabel(item.status)} />
    <h3>结果</h3>
    {content.map((entry, index) => <DynamicContent value={entry} key={index} />)}
    {!content.length && <p className="detail-empty">{item.status === "inProgress" ? "工具仍在运行，尚未返回结果。" : "工具没有返回可展示的结果。"}</p>}
    <InputDetails value={item.arguments} />
  </>;
}

function DynamicContent({ value }: { value: unknown }) {
  if (!isRecord(value)) return <StructuredValue value={value} />;
  if (value.type === "inputText" && typeof value.text === "string") return <MarkdownBlock text={value.text} />;
  if ((value.type === "inputImage" || value.type === "inputAudio") && typeof value[`${value.type === "inputImage" ? "image" : "audio"}Url`] === "string") {
    const media = String(value[`${value.type === "inputImage" ? "image" : "audio"}Url`]);
    return <div className="detail-inline-value">{media.startsWith("data:") ? `${value.type === "inputImage" ? "图片" : "音频"}数据已返回` : media}</div>;
  }
  return <StructuredValue value={value} />;
}

function AgentDetails({ item, state, onOpenThread }: { item: ItemRecord; state: AppState; onOpenThread: (id: string) => void }) {
  const childIds = subagentThreadIds(item);
  const states = item.agentsStates ?? {};
  return <>
    {item.type === "subAgentActivity" && <KeyValue label="活动" value={subagentActivityText(item.kind)} />}
    {item.agentPath && <KeyValue label="Agent 路径" value={item.agentPath} />}
    <h3>Subagents</h3>
    {childIds.map((id) => <button className="agent-link" key={id} onClick={() => onOpenThread(id)}><Users size={14} /><span><strong>{subagentLabel(state, id, item)} subagent</strong><small>{id}</small></span><ExternalLink size={12} /></button>)}
    {!childIds.length && <p className="detail-empty">没有关联的 Subagent。</p>}
    {Object.keys(states).length > 0 && <><h3>运行结果</h3><div className="detail-agent-list">{Object.entries(states).map(([id, value]) => <AgentState key={id} id={id} value={value} />)}</div></>}
    {item.prompt && <details className="detail-input"><summary>发送给 Subagent 的任务</summary><MarkdownBlock text={item.prompt} /></details>}
  </>;
}

function AgentState({ id, value }: { id: string; value: unknown }) {
  if (!isRecord(value)) return <section><strong>{id}</strong><StructuredValue value={value} /></section>;
  const status = typeof value.status === "string" ? value.status : "";
  const output = [value.message, value.result].find((candidate) => typeof candidate === "string") as string | undefined;
  return <section><strong>{id}</strong>{status && <small>{statusLabel(status)}</small>}{output ? <MarkdownBlock text={output} /> : <StructuredValue value={withoutKeys(value, ["status"])} />}</section>;
}

function WebSearchDetails({ item }: { item: ItemRecord }) {
  const results = item.results ?? [];
  return <>
    <h3>搜索词</h3><div className="detail-inline-value">{item.query || "—"}</div>
    <h3>搜索结果</h3>
    <div className="detail-search-results">{results.map((result, index) => <SearchResult value={result} key={index} />)}</div>
    {!results.length && <p className="detail-empty">没有返回结构化搜索结果。</p>}
  </>;
}

function SearchResult({ value }: { value: unknown }) {
  if (!isRecord(value)) return <StructuredValue value={value} />;
  const title = stringField(value, ["title", "name"]) ?? "搜索结果";
  const url = stringField(value, ["url", "link"]);
  const snippet = stringField(value, ["snippet", "description", "text"]);
  return <article>{url ? <a href={url} target="_blank" rel="noreferrer">{title}<ExternalLink size={12} /></a> : <strong>{title}</strong>}{snippet && <p>{snippet}</p>}</article>;
}

function ImageGenerationDetails({ item, onOpenPath }: { item: ItemRecord; onOpenPath: (path: string) => void }) {
  const result = typeof item.result === "string" ? item.result : "";
  return <>
    <KeyValue label="状态" value={statusLabel(item.status)} />
    {item.savedPath && <PathDetails path={item.savedPath} label="生成的图片" onOpenPath={onOpenPath} />}
    {item.revisedPrompt && <MarkdownSection title="优化后的提示词" text={item.revisedPrompt} />}
    {result && !item.savedPath && <><h3>结果</h3><div className="detail-inline-value">{result.startsWith("data:") ? "图片数据已生成" : result}</div></>}
    {!result && !item.savedPath && <p className="detail-empty">尚未返回生成结果。</p>}
  </>;
}

function HookPromptDetails({ item }: { item: ItemRecord }) {
  const fragments = (item.fragments ?? []).filter(isRecord).flatMap((entry) => typeof entry.text === "string" ? [entry.text] : []);
  return <>{fragments.map((text, index) => <MarkdownSection key={index} title={index === 0 ? "提示内容" : undefined} text={text} />)}{!fragments.length && <p className="detail-empty">没有可展示的系统提示内容。</p>}</>;
}

function FallbackDetails({ item }: { item: ItemRecord }) {
  const details = withoutKeys(item, ["id", "type"]);
  return <><h3>详细信息</h3>{Object.keys(details).length ? <StructuredValue value={details} /> : <p className="detail-empty">此事件没有附加信息。</p>}</>;
}

function PathDetails({ path, label, onOpenPath }: { path?: string; label: string; onOpenPath: (path: string) => void }) {
  return <><h3>{label}</h3>{path ? <button className="path-button" onClick={() => onOpenPath(path)}><ExternalLink size={14} /> {path}</button> : <p className="detail-empty">没有返回文件路径。</p>}</>;
}

function MarkdownSection({ title, text, empty }: { title?: string; text: string; empty?: string }) {
  return <>{title && <h3>{title}</h3>}{text.trim() ? <MarkdownBlock text={text} /> : empty ? <p className="detail-empty">{empty}</p> : null}</>;
}

function MarkdownBlock({ text }: { text: string }) {
  return <div className="detail-markdown"><ReactMarkdown>{text}</ReactMarkdown></div>;
}

function TextSection({ title, text, empty }: { title: string; text: string; empty: string }) {
  return <><h3>{title}</h3>{text ? <pre>{text}</pre> : <p className="detail-empty">{empty}</p>}</>;
}

function InputDetails({ value }: { value: unknown }) {
  return <details className="detail-input"><summary>输入参数</summary><StructuredValue value={value} /></details>;
}

function KeyValue({ label, value }: { label: string; value: string }) {
  return <div className="kv"><span>{label}</span><strong>{value}</strong></div>;
}

function StructuredValue({ value }: { value: unknown }) {
  if (value === null || value === undefined) return <span className="detail-scalar">—</span>;
  if (typeof value === "boolean") return <span className="detail-scalar">{value ? "是" : "否"}</span>;
  if (typeof value === "string" || typeof value === "number") return <span className="detail-scalar">{String(value)}</span>;
  if (Array.isArray(value)) return value.length ? <ul className="detail-structured-list">{value.map((entry, index) => <li key={index}><StructuredValue value={entry} /></li>)}</ul> : <span className="detail-scalar">无</span>;
  if (isRecord(value)) {
    const entries = Object.entries(value).filter(([, entry]) => entry !== undefined);
    return entries.length ? <dl className="detail-structured">{entries.map(([key, entry]) => <div key={key}><dt>{fieldLabel(key)}</dt><dd><StructuredValue value={entry} /></dd></div>)}</dl> : <span className="detail-scalar">无</span>;
  }
  return <span className="detail-scalar">{String(value)}</span>;
}

function extractContentText(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!isRecord(entry)) return [];
    if (typeof entry.text === "string") return [entry.text];
    if (isRecord(entry.resource) && typeof entry.resource.text === "string") return [entry.resource.text];
    return [];
  });
}

function parsePlanSteps(text: string): Array<{ step: string; status?: string }> | null {
  try {
    const value: unknown = JSON.parse(text);
    if (!Array.isArray(value)) return null;
    const steps = value.flatMap((entry) => isRecord(entry) && typeof entry.step === "string"
      ? [{ step: entry.step, status: typeof entry.status === "string" ? entry.status : undefined }]
      : []);
    return steps.length === value.length ? steps : null;
  } catch {
    return null;
  }
}

function formatDuration(durationMs?: number | null): string {
  if (durationMs === undefined || durationMs === null) return "—";
  return durationMs >= 1_000 ? `${(durationMs / 1_000).toFixed(durationMs % 1_000 === 0 ? 0 : 1)} 秒` : `${durationMs} 毫秒`;
}

function changeKind(value: unknown): string {
  const type = typeof value === "string" ? value : isRecord(value) && typeof value.type === "string" ? value.type : "update";
  return ({ add: "新增", delete: "删除", update: "修改" } as Record<string, string>)[type] ?? type;
}

function errorMessage(value: unknown): string {
  if (typeof value === "string") return value;
  return isRecord(value) && typeof value.message === "string" ? value.message : "";
}

function fieldLabel(key: string): string {
  const labels: Record<string, string> = { type: "类型", status: "状态", message: "消息", result: "结果", text: "文本", path: "路径", url: "链接", title: "标题", name: "名称", query: "搜索词" };
  return labels[key] ?? key.replace(/([A-Z])/g, " $1").replace(/^./, (letter) => letter.toUpperCase());
}

function stringField(value: Record<string, unknown>, keys: string[]): string | null {
  return keys.map((key) => value[key]).find((candidate): candidate is string => typeof candidate === "string") ?? null;
}

function withoutKeys(value: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
