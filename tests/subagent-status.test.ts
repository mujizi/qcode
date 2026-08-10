import { describe, expect, it } from "vitest";
import { subagentActivityIconStatus, subagentActivityText } from "../src/renderer/src/subagent-status";

describe("Subagent activity display", () => {
  it("renders recorded activities as lifecycle facts instead of running state", () => {
    expect([
      subagentActivityText("started"),
      subagentActivityText("interacted"),
      subagentActivityText("interrupted")
    ]).toEqual(["已启动", "已继续", "已中断"]);
    expect(subagentActivityIconStatus("started")).toBe("completed");
    expect(subagentActivityIconStatus("interrupted")).toBe("failed");
  });
});
