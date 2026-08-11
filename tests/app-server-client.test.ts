import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { AppServerClient } from "../src/main/app-server-client";

const clients: AppServerClient[] = [];
const temporaryDirectories: string[] = [];

afterEach(async () => {
  for (const client of clients.splice(0)) client.stop();
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function fakeCodexBinary(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "qcode-app-server-test-"));
  temporaryDirectories.push(directory);
  const binary = join(directory, "codex");
  await writeFile(binary, `#!/usr/bin/env node
if (process.argv.includes("--version")) {
  console.log("codex-test 1.0.0");
  process.exit(0);
}
const readline = require("node:readline");
readline.createInterface({ input: process.stdin }).on("line", (line) => {
  const message = JSON.parse(line);
  if (message.id === undefined) return;
  process.stdout.write(JSON.stringify({ id: message.id, result: { method: message.method } }) + "\\n");
  if (message.method === "test/exit") setTimeout(() => process.exit(0), 10);
});
`, "utf8");
  await chmod(binary, 0o755);
  return binary;
}

async function waitForStatus(client: AppServerClient, status: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(`runtime did not reach ${status}`)), 2_000);
    const inspect = (): void => {
      if (client.getRuntimeInfo().status !== status) return;
      clearTimeout(timeout);
      client.off("runtime", inspect);
      resolve();
    };
    client.on("runtime", inspect);
    inspect();
  });
}

describe("AppServerClient", () => {
  test("restarts the app-server when the next request arrives after an exit", async () => {
    const client = new AppServerClient({ codexBinary: await fakeCodexBinary() });
    clients.push(client);

    await client.start();
    await expect(client.request("test/exit")).resolves.toEqual({ method: "test/exit" });
    await waitForStatus(client, "stopped");

    await expect(client.request("test/ping")).resolves.toEqual({ method: "test/ping" });
    expect(client.getRuntimeInfo().status).toBe("ready");
  });
});
