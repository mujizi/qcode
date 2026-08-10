import { expect, test, _electron as electron } from "@playwright/test";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const workspace = resolve(import.meta.dirname, "../..");
const fixtureSource = resolve(workspace, "acceptance/fixtures/project");
const evidenceRoot = resolve(process.env.CODEX_ACCEPTANCE_EVIDENCE_DIR || resolve(workspace, "acceptance/evidence"));

test("附件等待 Skill 热加载、非法 Skill 报错和故障 MCP 状态均正确", async () => {
  const root = await mkdtemp(resolve(tmpdir(), "codex-regression-fixes-"));
  const project = resolve(root, "project");
  const codexHome = resolve(root, "codex-home");
  const userData = resolve(root, "user-data");
  await Promise.all([
    cp(fixtureSource, project, { recursive: true }),
    mkdir(codexHome, { recursive: true }),
    mkdir(userData, { recursive: true }),
    mkdir(resolve(evidenceRoot, "screenshots"), { recursive: true })
  ]);
  await writeFile(resolve(codexHome, "config.toml"), [
    "[mcp_servers.broken]",
    'command = "node"',
    'args = ["/definitely/missing/codex-mcp-server.mjs"]',
    "startup_timeout_sec = 2",
    ""
  ].join("\n"), "utf8");
  const shellEnvironment = { ...process.env };
  delete shellEnvironment.OPENROUTER_API_KEY;
  delete shellEnvironment.CODEX_USE_NATIVE_AUTH;
  const application = await electron.launch({
    args: [resolve(workspace, "desktop-app/out/main/index.js")],
    env: {
      ...shellEnvironment,
      CODEX_USER_DATA_DIR: userData,
      CODEX_E2E_PROJECT: project,
      CODEX_HOME: codexHome
    }
  });
  try {
    const page = await application.firstWindow();
    page.on("pageerror", (error) => console.log(`[renderer:error] ${error.message}`));
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.getByTestId("composer")).toBeEnabled({ timeout: 30_000 });
    await page.evaluate((cwd) => window.desktop.request("thread/start", {
      cwd,
      approvalPolicy: "never",
      sandbox: "workspace-write",
      serviceName: "regression-fixes"
    }), project);

    await test.step("附件先于 Skill 到达时会在热加载后自动选中", async () => {
      await page.getByTestId("attachment-input").setInputFiles(resolve(project, "inputs/source-deck.pptx"));
      await expect(page.getByLabel("选择 Skill").locator("option:checked")).toHaveText("＋ Skill");
      const skillDir = resolve(project, ".agents/skills/presentations-hot");
      await mkdir(skillDir, { recursive: true });
      await writeFile(resolve(skillDir, "SKILL.md"), "---\nname: presentations\ndescription: 用于验证附件等待 Skill 热加载。\n---\n\n# Presentations\n", "utf8");
      await expect(page.getByLabel("选择 Skill").locator("option:checked")).toContainText("presentations", { timeout: 20_000 });
      await page.screenshot({ path: resolve(evidenceRoot, "screenshots/attachment-hot-skill.png"), fullPage: true });
    });

    await test.step("用户主动清除自动 Skill 后不会被后续刷新覆盖", async () => {
      await page.getByLabel("选择 Skill").selectOption("");
      const addedDir = resolve(project, ".agents/skills/refresh-proof");
      await mkdir(addedDir, { recursive: true });
      await writeFile(resolve(addedDir, "SKILL.md"), "---\nname: refresh-proof\ndescription: 证明后续 Skill 刷新已经完成。\n---\n\n# Refresh proof\n", "utf8");
      await expect(page.getByLabel("选择 Skill").locator("option", { hasText: "refresh-proof" })).toHaveCount(1, { timeout: 20_000 });
      await expect(page.getByLabel("选择 Skill").locator("option:checked")).toHaveText("＋ Skill");
    });

    await test.step("真正非法的 Skill 会显示路径和解析错误", async () => {
      const invalidDir = resolve(project, ".agents/skills/missing-description");
      await mkdir(invalidDir, { recursive: true });
      await writeFile(resolve(invalidDir, "SKILL.md"), "---\nname: missing-description\n---\n\n# Invalid\n", "utf8");
      await page.keyboard.press("Meta+Shift+S");
      const alert = page.getByRole("alert", { name: "Skill 加载错误" });
      await expect(alert).toContainText("missing-description", { timeout: 20_000 });
      await expect(alert).toContainText("description");
      await page.screenshot({ path: resolve(evidenceRoot, "screenshots/invalid-skill-error.png"), fullPage: true });
    });

    await test.step("未返回 serverInfo 的 MCP 显示连接失败及诊断", async () => {
      await page.keyboard.press("Meta+Shift+M");
      const row = page.locator(".extension-row").filter({ hasText: "broken" });
      await expect(row).toContainText("连接失败", { timeout: 20_000 });
      await row.click();
      await expect(page.locator(".detail-panel")).toContainText("连接失败");
      await expect(page.locator(".detail-panel").getByRole("alert")).toContainText(/failed to start|未返回服务器信息/);
    });

    await page.screenshot({ path: resolve(evidenceRoot, "screenshots/regression-fixes.png"), fullPage: true });
  } finally {
    await application.close().catch(() => undefined);
    await rm(root, { recursive: true, force: true });
  }
});
