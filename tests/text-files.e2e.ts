import { expect, test, _electron as electron } from "@playwright/test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const workspace = resolve(import.meta.dirname, "../..");

test("Markdown 右栏文件 API 只读写已打开项目", async () => {
  const root = await mkdtemp(resolve(tmpdir(), "qcode-text-files-"));
  const project = resolve(root, "project");
  const userData = resolve(root, "user-data");
  const codexHome = resolve(root, "codex-home");
  const markdown = resolve(project, "交付稿.md");
  const outside = resolve(root, "outside.md");
  await Promise.all([mkdir(project), mkdir(userData), mkdir(codexHome)]);
  await Promise.all([
    writeFile(resolve(codexHome, "config.toml"), "", "utf8"),
    writeFile(markdown, "# 初稿\n", "utf8"),
    writeFile(outside, "# 不允许\n", "utf8")
  ]);
  const environment = { ...process.env };
  delete environment.OPENROUTER_API_KEY;
  const application = await electron.launch({
    args: [resolve(workspace, "desktop-app/out/main/index.js")],
    env: {
      ...environment,
      CODEX_USER_DATA_DIR: userData,
      CODEX_HOME: codexHome,
      CODEX_E2E_PROJECT: project
    }
  });
  try {
    const page = await application.firstWindow();
    await expect(page.locator(".app-shell")).toBeVisible();
    const loaded = await page.evaluate((path) => window.desktop.files.readText(path), markdown);
    expect(loaded.text).toBe("# 初稿\n");

    await page.evaluate(({ path, text }) => window.desktop.files.writeText(path, text), { path: markdown, text: "# 终稿\n\n已保存。\n" });
    expect(await readFile(markdown, "utf8")).toBe("# 终稿\n\n已保存。\n");

    await expect(page.evaluate((path) => window.desktop.files.readText(path), outside)).rejects.toThrow("只能预览和编辑已打开项目中的 Markdown 文件");
  } finally {
    await application.close().catch(() => undefined);
    await rm(root, { recursive: true, force: true });
  }
});
