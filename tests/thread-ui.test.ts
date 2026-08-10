import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ThreadUiStore } from "../src/main/thread-ui";

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe("ThreadUiStore", () => {
  it("persists pin state across store instances", async () => {
    const directory = await mkdtemp(resolve(tmpdir(), "codex-thread-ui-"));
    directories.push(directory);
    const path = resolve(directory, "thread-ui.json");

    await new ThreadUiStore(path).setPinned("thread-1", true);

    expect(await new ThreadUiStore(path).list()).toEqual([{ threadId: "thread-1", pinned: true }]);
  });
});
