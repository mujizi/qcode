import { describe, expect, it } from "vitest";
import { artifactPathFromHref, parseArtifactMessage } from "../src/renderer/src/artifact-links";

describe("Markdown artifact links", () => {
  it("turns a plain Markdown output filename into a workspace-backed link", () => {
    const parsed = parseArtifactMessage("上交版文件：\n\nai与小学教育作文-多Subagent终稿.md", "/workspace/project");
    const href = parsed.text.match(/\]\((#artifact-[^)]+)\)/)?.[1];

    expect(parsed.text).toContain("[ai与小学教育作文-多Subagent终稿.md]");
    expect(artifactPathFromHref(href)).toBe("/workspace/project/ai与小学教育作文-多Subagent终稿.md");
  });

  it("links Markdown paths wrapped in code while keeping explicit citations as cards", () => {
    const parsed = parseArtifactMessage("`README.md`\n:codex-file-citation{path=\"/workspace/result.md\" purpose=\"output\"}", "/workspace");
    const href = parsed.text.match(/\]\((#artifact-[^)]+)\)/)?.[1];

    expect(parsed.text).toContain("[README.md]");
    expect(artifactPathFromHref(href)).toBe("/workspace/README.md");
    expect(parsed.artifacts).toEqual([{ path: "/workspace/result.md", purpose: "output" }]);
  });
});
