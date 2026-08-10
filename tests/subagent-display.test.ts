import { describe, expect, it } from "vitest";
import { initialState, type ItemRecord } from "../src/renderer/src/app-model";
import { subagentCardTitle, subagentLabel, unrepresentedSubagentItems } from "../src/renderer/src/subagent-display";

describe("subagent labels", () => {
  it("uses the child nickname instead of the collab tool name", () => {
    const state = {
      ...initialState,
      subagentThreads: {
        child: { id: "child", parentThreadId: "root", agentNickname: "审核", turns: [] }
      }
    };
    const item: ItemRecord = { id: "spawn", type: "collabAgentToolCall", tool: "spawnAgent", receiverThreadIds: ["child"] };

    expect(subagentLabel(state, "child", item)).toBe("审核");
    expect(subagentCardTitle(state, item)).toBe("审核 subagent");
  });

  it("falls back to a readable role from the activity path", () => {
    const state = {
      ...initialState,
      activeThread: {
        id: "root",
        turns: [{ id: "turn", status: "completed", items: [{ id: "activity", type: "subAgentActivity", agentThreadId: "child", agentPath: "/root/reviewer" }] }]
      }
    };

    expect(subagentLabel(state, "child")).toBe("审核");
  });

  it("adds a named fallback card when thread metadata arrives without a timeline item", () => {
    const state = {
      ...initialState,
      activeThread: { id: "root", turns: [] },
      subagentThreads: {
        child: { id: "child", parentThreadId: "root", agentNickname: "审核", turns: [] }
      }
    };

    const [item] = unrepresentedSubagentItems(state, []);
    expect(item).toMatchObject({ type: "subAgentActivity", agentThreadId: "child", agentPath: "/root/审核" });
    expect(subagentCardTitle(state, item)).toBe("审核 subagent");
    expect(unrepresentedSubagentItems(state, [item])).toEqual([]);
  });
});
