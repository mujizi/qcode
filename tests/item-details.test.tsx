import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { initialState, type ItemRecord } from "../src/renderer/src/app-model";
import { ItemDetails } from "../src/renderer/src/ItemDetails";
import { hasReasoningOutput, itemDisplayTitle, reasoningPreview } from "../src/renderer/src/item-display";

const callbacks = {
  state: initialState,
  onOpenPath: () => undefined,
  onOpenThread: () => undefined
};

function render(item: ItemRecord): string {
  return renderToStaticMarkup(<ItemDetails item={item} {...callbacks} />);
}

describe("human-readable item details", () => {
  it("renders reasoning output as Markdown instead of the protocol object", () => {
    const item: ItemRecord = {
      id: "reasoning-1",
      type: "reasoning",
      summary: ["## 检查结果\n\n- 已定位数据流"],
      content: ["接下来验证 **输出渲染**。"]
    };

    const html = render(item);

    expect(html).toContain("<h2>检查结果</h2>");
    expect(html).toContain("推理摘要");
    expect(html).toContain("详细过程");
    expect(html).not.toContain("reasoning-1");
    expect(html).not.toContain("原始数据");
    expect(hasReasoningOutput(item)).toBe(true);
    expect(reasoningPreview(item)).toBe("检查结果 - 已定位数据流");
  });

  it("explains empty reasoning and lets the timeline suppress empty cards", () => {
    const item: ItemRecord = { id: "reasoning-empty", type: "reasoning", summary: [], content: [] };

    expect(render(item)).toContain("没有返回可展示的推理摘要");
    expect(hasReasoningOutput(item)).toBe(false);
  });

  it("prioritizes MCP output and presents its structured data without a JSON dump", () => {
    const html = render({
      id: "mcp-1",
      type: "mcpToolCall",
      server: "docs",
      tool: "lookup",
      status: "completed",
      arguments: { query: "input should be secondary" },
      result: {
        content: [{ type: "text", text: "### 工具返回\n\n找到 2 条结果" }],
        structuredContent: { count: 2 }
      }
    });

    expect(html).toContain("<h3>工具返回</h3>");
    expect(html).toContain("Count");
    expect(html.indexOf("工具返回")).toBeLessThan(html.indexOf("输入参数"));
    expect(html).not.toContain("&quot;query&quot;");
  });

  it("renders streamed plan arrays as readable numbered steps", () => {
    const html = render({
      id: "plan-1",
      type: "plan",
      text: JSON.stringify([
        { step: "定位问题", status: "completed" },
        { step: "验证修复", status: "inProgress" }
      ])
    });

    expect(html).toContain("定位问题");
    expect(html).toContain("验证修复");
    expect(html).toContain("运行中");
    expect(html).not.toContain("&quot;step&quot;");
  });

  it("has a dedicated readable view for every expandable app-server v2 item", () => {
    const items: ItemRecord[] = [
      { id: "command", type: "commandExecution", command: "pnpm test", aggregatedOutput: "ok", status: "completed" },
      { id: "files", type: "fileChange", changes: [{ path: "/tmp/a.ts", kind: { type: "update" }, diff: "+fixed" }], status: "completed" },
      { id: "dynamic", type: "dynamicToolCall", tool: "inspect", contentItems: [{ type: "inputText", text: "done" }], status: "completed" },
      { id: "agent", type: "collabAgentToolCall", tool: "wait", receiverThreadIds: ["child"], agentsStates: { child: { status: "completed", message: "finished" } } },
      { id: "activity", type: "subAgentActivity", kind: "interrupted", agentThreadId: "child", agentPath: "root/child" },
      { id: "search", type: "webSearch", query: "Codex", results: [{ title: "Docs", url: "https://example.com", snippet: "Result" }] },
      { id: "view", type: "imageView", path: "/tmp/image.png" },
      { id: "sleep", type: "sleep", durationMs: 500 },
      { id: "image", type: "imageGeneration", status: "completed", savedPath: "/tmp/generated.png", revisedPrompt: "A clear diagram" },
      { id: "enter-review", type: "enteredReviewMode", review: "检查实现" },
      { id: "exit-review", type: "exitedReviewMode", review: "没有阻塞问题" },
      { id: "compact", type: "contextCompaction" },
      { id: "hook", type: "hookPrompt", fragments: [{ text: "运行项目检查" }] }
    ];

    for (const item of items) {
      const html = render(item);
      expect(html, item.type).not.toContain("原始数据");
      expect(html, item.type).not.toContain(`\"id\": \"${item.id}\"`);
      expect(itemDisplayTitle(item), item.type).not.toBe(item.type);
    }
    expect(render(items[4])).toContain("已中断");
  });
});
