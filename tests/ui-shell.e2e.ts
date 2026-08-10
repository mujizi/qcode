import { expect, test, _electron as electron } from "@playwright/test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const workspace = resolve(import.meta.dirname, "../..");
const fixtureProject = resolve(workspace, "acceptance/fixtures/project");
const mcpServer = resolve(workspace, "acceptance/fixtures/mcp-server.mjs");
const evidenceRoot = resolve(process.env.CODEX_ACCEPTANCE_EVIDENCE_DIR || resolve(workspace, "acceptance/evidence"));
const screenshotPath = resolve(evidenceRoot, "screenshots/ui-shell.png");

test("真实 Electron + app-server 渲染三栏与扩展入口", async () => {
  const userData = await mkdtemp(resolve(tmpdir(), "codex-desktop-mvp-"));
  const codexHome = resolve(userData, "codex-home");
  await mkdir(codexHome, { recursive: true });
  await writeFile(resolve(codexHome, "config.toml"), `[mcp_servers.acceptance]\ncommand = "node"\nargs = [${JSON.stringify(mcpServer)}]\nstartup_timeout_sec = 10\n`, "utf8");
  await mkdir(resolve(evidenceRoot, "screenshots"), { recursive: true });
  const shellEnvironment = { ...process.env };
  delete shellEnvironment.OPENROUTER_API_KEY;
  const application = await electron.launch({
    args: [resolve(workspace, "desktop-app/out/main/index.js")],
    env: {
      ...shellEnvironment,
      CODEX_USER_DATA_DIR: userData,
      CODEX_E2E_PROJECT: fixtureProject,
      CODEX_HOME: codexHome
    }
  });
  try {
    const page = await application.firstWindow();
    const failedResources: string[] = [];
    page.on("requestfailed", (request) => failedResources.push(`${request.failure()?.errorText ?? "unknown"} ${request.url()}`));
    page.on("console", (message) => console.log(`[renderer:${message.type()}] ${message.text()}`));
    page.on("pageerror", (error) => console.log(`[renderer:error] ${error.message}`));
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page).toHaveTitle("qcode");
    await expect(page.getByText("qcode", { exact: true })).toBeVisible();
    await expect(page.locator(".brand-mark img")).toHaveJSProperty("naturalWidth", 1024);
    await expect(page.locator(".project-row").getByText("project", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Skills/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /^MCP/ })).toBeVisible();
    await expect(page.getByTestId("composer")).toBeVisible();
    await expect(page.getByRole("button", { name: "选择模型" })).toHaveAttribute("title", "openai/gpt-5.6-luna", { timeout: 20_000 });
    await expect(page.locator(".runtime-row .current-user-name")).toHaveText("Ben");
    await expect(page.locator(".runtime-row .provider-icon")).toHaveCount(0);
    await expect(page.locator(".model-picker-trigger .provider-icon img")).toHaveAttribute("src", "./provider-icons/openrouter.png");
    await expect(page.locator(".model-picker-trigger .provider-icon img")).toHaveJSProperty("naturalWidth", 512);
    await expect(page.getByTestId("composer")).toHaveAttribute("placeholder", /描述任务/);
    await expect(page.getByRole("heading", { name: "Let's build" })).toBeVisible();
    await expect(page.locator(".detail-panel")).toHaveCount(0);
    await page.getByRole("button", { name: "打开设置" }).click();
    await expect(page.getByRole("dialog", { name: "设置" })).toBeVisible();
    await expect(page.locator(".provider-grid button").filter({ hasText: "OpenRouter" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".settings-field input[list='model-options']")).toHaveCount(0);
    await expect(page.locator(".provider-grid button")).toHaveCount(7);
    await expect(page.locator(".provider-grid .provider-icon img")).toHaveCount(7);
    for (const icon of await page.locator(".provider-grid .provider-icon img").all()) {
      expect(await icon.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
    }
    await expect(page.getByRole("button", { name: "测试连接" })).toBeVisible();
    await expect(page.getByRole("button", { name: "拉取模型列表" })).toBeVisible();
    await expect(page.getByRole("button", { name: "保存", exact: true })).toBeVisible();
    await page.screenshot({ path: resolve(evidenceRoot, "screenshots/provider-settings-light.png"), fullPage: true });
    await page.locator(".secret-input input").fill("not-a-real-api-key");
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await expect(page.locator(".credential-field em")).toHaveText("已配置", { timeout: 20_000 });
    await page.getByRole("button", { name: "移除已保存的 Key" }).click();
    await expect(page.locator(".credential-field em")).toHaveText("保存后检测", { timeout: 20_000 });
    await page.getByRole("button", { name: "外观" }).click();
    await page.getByRole("button", { name: "深色" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.getByRole("button", { name: "供应商" }).click();
    await page.screenshot({ path: resolve(evidenceRoot, "screenshots/provider-settings-dark.png"), fullPage: true });
    await page.getByRole("button", { name: "外观" }).click();
    await page.getByRole("button", { name: "浅色" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.getByRole("button", { name: "快捷键" }).click();
    await expect(page.getByText("打开设置", { exact: true })).toBeVisible();
    await expect(page.getByText("聚焦输入框", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "完成" }).click();
    await expect(page.getByRole("dialog", { name: "设置" })).toHaveCount(0);
    await expect(page.getByLabel("访问权限")).toHaveValue("workspace-write");
    await page.getByRole("button", { name: "选择模型" }).click();
    await expect(page.getByRole("combobox", { name: "搜索模型" })).toBeVisible();
    await page.getByRole("combobox", { name: "搜索模型" }).fill("openai/");
    const modelOptions = page.locator(".model-options [role='option']");
    await expect(modelOptions.first()).toBeVisible();
    expect(await modelOptions.locator("small").allTextContents()).toEqual(
      expect.arrayContaining([expect.stringMatching(/^openai\//i)])
    );
    await page.screenshot({ path: resolve(evidenceRoot, "screenshots/model-picker-light.png"), fullPage: true });
    await page.getByRole("combobox", { name: "搜索模型" }).press("Escape");
    await expect(page.getByLabel(/音频|麦克风/)).toHaveCount(0);
    const sidebarBox = await page.locator(".sidebar").boundingBox();
    const composerBox = await page.locator(".composer-shell").boundingBox();
    expect(sidebarBox?.width).toBe(262);
    expect(composerBox?.width).toBeLessThanOrEqual(720);
    await page.getByRole("button", { name: "创建一个经典贪吃蛇游戏" }).click();
    await expect(page.getByTestId("composer")).toHaveValue("创建一个经典贪吃蛇游戏");
    await page.getByTestId("composer").fill("");
    await page.mouse.move(1300, 30);
    await page.getByTestId("composer").fill("/");
    await expect(page.getByRole("listbox", { name: "快速选择 Skill" })).toBeVisible();
    await expect(page.getByRole("option").first()).toHaveAttribute("aria-selected", "true");
    await page.screenshot({ path: resolve(evidenceRoot, "screenshots/skill-slash-menu.png"), fullPage: true });
    await expect(page).toHaveScreenshot("skill-slash-menu.png", { animations: "disabled", maxDiffPixelRatio: 0.01 });
    await page.locator("html").evaluate((element) => { element.dataset.theme = "dark"; });
    await page.screenshot({ path: resolve(evidenceRoot, "screenshots/skill-slash-menu-dark.png"), fullPage: true });
    await expect(page).toHaveScreenshot("skill-slash-menu-dark.png", { animations: "disabled", maxDiffPixelRatio: 0.01 });
    await page.locator("html").evaluate((element) => { element.dataset.theme = "light"; });
    await page.setViewportSize({ width: 760, height: 900 });
    await page.screenshot({ path: resolve(evidenceRoot, "screenshots/skill-slash-menu-narrow.png"), fullPage: true });
    await expect(page).toHaveScreenshot("skill-slash-menu-narrow.png", { animations: "disabled", maxDiffPixelRatio: 0.01 });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByTestId("composer").press("Enter");
    await expect(page.getByRole("listbox", { name: "快速选择 Skill" })).toHaveCount(0);
    await expect(page.locator(".composer-chip")).toBeVisible();
    await expect(page.getByTestId("composer")).toHaveValue("");
    await page.getByLabel("选择 Skill").selectOption("");
    await page.getByRole("button", { name: "切换详情面板" }).click();
    await expect(page.locator(".detail-panel")).toBeVisible();
    await page.getByRole("button", { name: "切换详情面板" }).click();
    await expect(page.locator(".detail-panel")).toHaveCount(0);
    await page.screenshot({ path: screenshotPath, fullPage: true });
    await page.screenshot({ path: resolve(evidenceRoot, "screenshots/ui-codex-parity.png"), fullPage: true });
    await expect(page).toHaveScreenshot("ui-shell-baseline.png", { animations: "disabled", maxDiffPixelRatio: 0.01 });
    await page.setViewportSize({ width: 760, height: 900 });
    await page.screenshot({ path: resolve(evidenceRoot, "screenshots/composer-narrow.png"), fullPage: true });
    await expect(page.locator(".composer-shell")).toBeVisible();
    await expect(page.getByRole("button", { name: "选择模型" })).toBeVisible();
    await expect(page.getByLabel("访问权限")).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.getByTestId("attachment-input").setInputFiles([
      resolve(fixtureProject, "inputs/source-image.png"),
      resolve(fixtureProject, "inputs/source-deck.pptx"),
      resolve(fixtureProject, "inputs/source-document.pdf"),
      resolve(fixtureProject, "inputs/source-notes.txt")
    ]);
    await expect(page.locator(".attachment-chip")).toHaveCount(4);
    await expect(page.locator('.attachment-chip[data-kind="image"] img')).toBeVisible();
    await expect(page.locator('.attachment-chip[data-kind="presentation"]')).toContainText("演示文稿");
    await expect(page.locator('.attachment-chip[data-kind="pdf"]')).toContainText("PDF");
    await page.screenshot({ path: resolve(evidenceRoot, "screenshots/attachments-ready.png"), fullPage: true });
    while (await page.locator(".attachment-chip button").count()) await page.locator(".attachment-chip button").first().click();
    await page.getByLabel("选择 Skill").selectOption("");

    await page.getByRole("button", { name: /^Skills/ }).click();
    await expect(page.locator(".extensions-page h1")).toHaveText("Skills");
    await page.screenshot({ path: resolve(evidenceRoot, "screenshots/skills.png"), fullPage: true });
    await expect(page).toHaveScreenshot("skills-baseline.png", { animations: "disabled", maxDiffPixelRatio: 0.01 });

    await page.getByRole("button", { name: /^MCP/ }).click();
    await expect(page.locator(".extensions-page h1")).toHaveText("MCP Servers");
    await expect(page.locator(".extension-row")).toContainText("acceptance");
    await expect(page.locator(".extension-row")).toContainText("2 tools");
    await page.screenshot({ path: resolve(evidenceRoot, "screenshots/mcp-ready.png"), fullPage: true });
    await expect(page).toHaveScreenshot("mcp-baseline.png", { animations: "disabled", maxDiffPixelRatio: 0.01 });
    await page.locator(".extensions-header .secondary-button").click();
    await expect(page.locator(".extension-row")).toContainText("acceptance");

    const projectRow = page.locator(".project-row");
    await projectRow.getByRole("button", { name: /项目菜单/ }).click();
    await page.getByRole("menuitem", { name: "重命名" }).click();
    await page.getByRole("dialog", { name: "重命名项目" }).getByLabel("新名称").fill("fixture-project");
    await page.getByRole("dialog", { name: "重命名项目" }).getByRole("button", { name: "保存" }).click();
    await expect(projectRow).toContainText("fixture-project");
    await projectRow.getByRole("button", { name: /项目菜单/ }).click();
    await page.getByRole("menuitem", { name: "置顶", exact: true }).click();
    await projectRow.getByRole("button", { name: /项目菜单/ }).click();
    await expect(page.getByRole("menuitem", { name: "取消置顶" })).toBeVisible();
    await page.getByRole("menuitem", { name: "从列表移除" }).click();
    await expect(page.locator(".project-row")).toHaveCount(0);
    expect(failedResources).toEqual([]);
  } finally {
    await application.close();
    await rm(userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

test("无项目时 Composer 可点击且新任务保持为未持久化草稿", async () => {
  const userData = await mkdtemp(resolve(tmpdir(), "codex-quick-chat-"));
  const codexHome = resolve(userData, "codex-home");
  await mkdir(codexHome, { recursive: true });
  await writeFile(resolve(codexHome, "config.toml"), "", "utf8");
  const shellEnvironment = { ...process.env };
  delete shellEnvironment.OPENROUTER_API_KEY;
  const application = await electron.launch({
    args: [resolve(workspace, "desktop-app/out/main/index.js")],
    env: {
      ...shellEnvironment,
      CODEX_USER_DATA_DIR: userData,
      CODEX_HOME: codexHome
    }
  });
  try {
    const page = await application.firstWindow();
    await page.setViewportSize({ width: 1440, height: 900 });
    const composer = page.getByTestId("composer");
    await expect(composer).toBeEnabled({ timeout: 20_000 });
    await expect(composer).toHaveAttribute("placeholder", /直接聊天/);
    await composer.click();
    await composer.fill("QUICK_CHAT_CLICKABLE");
    await expect(composer).toHaveValue("QUICK_CHAT_CLICKABLE");
    await page.locator(".topbar .secondary-button").click();
    await expect(page.getByTestId("main-column")).toHaveAttribute("data-thread-id", "");
    await expect(page.getByTestId("composer")).toHaveValue("QUICK_CHAT_CLICKABLE");
    await expect(page.locator(".thread-row")).toHaveCount(0);
    await mkdir(resolve(evidenceRoot, "screenshots"), { recursive: true });
    await page.screenshot({ path: resolve(evidenceRoot, "screenshots/quick-chat-clickable.png"), fullPage: true });
  } finally {
    await application.close();
    await rm(userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
