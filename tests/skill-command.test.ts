import { describe, expect, it } from "vitest";
import { findSkillCommand, removeSkillCommand } from "../src/renderer/src/skill-command";

describe("composer Skill slash command", () => {
  it("finds the slash token at the caret without matching paths", () => {
    expect(findSkillCommand("/pdf", 4)).toEqual({ query: "pdf", start: 0, end: 4 });
    expect(findSkillCommand("请处理 /present", 12)).toEqual({ query: "present", start: 4, end: 12 });
    expect(findSkillCommand("打开 /tmp/file", 12)).toBeNull();
  });

  it("removes only the selected slash token from the draft", () => {
    expect(removeSkillCommand("请处理 /pdf 后继续", { query: "pdf", start: 4, end: 8 })).toEqual({
      text: "请处理  后继续",
      cursor: 4
    });
  });
});
