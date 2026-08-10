import { constants } from "node:fs";
import { access, chmod, copyFile, mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const executableName = process.platform === "win32" ? "codex.exe" : "codex";
const output = resolve("build/runtime", executableName);

async function executable(path) {
  try {
    await access(path, process.platform === "win32" ? constants.F_OK : constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function locateWithShell(command) {
  if (process.platform === "win32") {
    const result = spawnSync("where.exe", [command], { encoding: "utf8", timeout: 5_000 });
    return result.status === 0 ? result.stdout.split(/\r?\n/).find(Boolean)?.trim() ?? null : null;
  }
  const shell = process.env.SHELL?.trim();
  if (!shell) return null;
  const result = spawnSync(shell, ["-lic", `command -v ${JSON.stringify(command)}`], { encoding: "utf8", timeout: 5_000 });
  if (result.status !== 0) return null;
  return result.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).at(-1) ?? null;
}

const configured = process.env.CODEX_BINARY?.trim();
const candidates = [
  ...(configured && isAbsolute(configured) ? [configured] : []),
  ...(process.platform === "darwin"
    ? [
        "/Applications/ChatGPT.app/Contents/Resources/codex",
        "/Applications/Codex.app/Contents/Resources/codex",
        "/opt/homebrew/bin/codex",
        "/usr/local/bin/codex",
        resolve(homedir(), ".local/bin/codex")
      ]
    : [])
];

let source = null;
for (const candidate of candidates) {
  if (await executable(candidate)) {
    source = candidate;
    break;
  }
}
source ??= locateWithShell(configured || "codex");
if (!source || !(await executable(source))) throw new Error("找不到可打包的 Codex 可执行文件；请设置 CODEX_BINARY 后重试");

const version = spawnSync(source, ["--version"], { encoding: "utf8", timeout: 10_000 });
if (version.status !== 0) throw new Error(`Codex 可执行文件校验失败：${version.stderr.trim() || source}`);

await mkdir(resolve("build/runtime"), { recursive: true });
await copyFile(source, output);
if (process.platform !== "win32") await chmod(output, 0o755);
console.log(`Staged ${version.stdout.trim()} from ${source}`);
