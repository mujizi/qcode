import { expect, test, _electron as electron, type ElectronApplication, type Page } from "@playwright/test";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const workspace = resolve(import.meta.dirname, "../..");
const fixtureSource = resolve(workspace, "acceptance/fixtures/project");
const mcpServer = resolve(workspace, "acceptance/fixtures/mcp-server.mjs");
const evidenceRoot = resolve(process.env.CODEX_ACCEPTANCE_EVIDENCE_DIR || resolve(workspace, "acceptance/evidence"));

type RunningApp = {
  application: ElectronApplication;
  page: Page;
  root: string;
  userData: string;
  codexHome: string;
  project: string;
};

async function launchApp(label: string, existing?: Pick<RunningApp, "root" | "userData" | "codexHome" | "project">): Promise<RunningApp> {
  const root = existing?.root ?? await mkdtemp(resolve(tmpdir(), `codex-interactions-${label}-`));
  const userData = existing?.userData ?? resolve(root, "user-data");
  const codexHome = existing?.codexHome ?? resolve(root, "codex-home");
  const project = existing?.project ?? resolve(root, "project");
  if (!existing) {
    await Promise.all([mkdir(userData, { recursive: true }), mkdir(codexHome, { recursive: true }), cp(fixtureSource, project, { recursive: true })]);
    await writeFile(resolve(codexHome, "config.toml"), `[mcp_servers.acceptance]\ncommand = "node"\nargs = [${JSON.stringify(mcpServer)}]\nstartup_timeout_sec = 10\n`, "utf8");
  }
  const shellEnvironment = { ...process.env };
  delete shellEnvironment.OPENROUTER_API_KEY;
  delete shellEnvironment.CODEX_USE_NATIVE_AUTH;
  const application = await electron.launch({
    args: [resolve(workspace, "desktop-app/out/main/index.js")],
    env: { ...shellEnvironment, CODEX_USER_DATA_DIR: userData, CODEX_E2E_PROJECT: project, CODEX_HOME: codexHome }
  });
  const page = await application.firstWindow();
  page.on("pageerror", (error) => console.log(`[renderer:error] ${error.message}`));
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.getByTestId("composer")).toBeEnabled({ timeout: 25_000 });
  return { application, page, root, userData, codexHome, project };
}

async function closeApp(app: RunningApp, removeRoot = true): Promise<void> {
  await app.application.close().catch(() => undefined);
  if (removeRoot) await rm(app.root, { recursive: true, force: true });
}

async function screenshot(page: Page, name: string): Promise<void> {
  await mkdir(resolve(evidenceRoot, "screenshots"), { recursive: true });
  await page.screenshot({ path: resolve(evidenceRoot, "screenshots", `${name}.png`), fullPage: true });
}

test("功能按钮、扩展页、详情面板和附件控件真实交互", async () => {
  const app = await launchApp("buttons");
  try {
    await test.step("UI-01 项目切换器可打开并选择项目", async () => {
      await app.page.locator(".project-switcher").click();
      const menu = app.page.locator(".project-switcher-menu");
      await expect(menu).toBeVisible();
      await expect(menu.getByRole("menuitem", { name: /project/ })).toBeVisible();
      await menu.getByRole("menuitem", { name: /project/ }).click();
      await expect(menu).toHaveCount(0);
    });

    await test.step("UI-02 三个任务建议按钮可写入 Composer", async () => {
      for (const label of ["创建一个经典贪吃蛇游戏", "查找并修复代码中的 4 个问题", "总结这个项目的结构和入口"]) {
        await app.page.getByRole("button", { name: label }).click();
        await expect(app.page.getByTestId("composer")).toHaveValue(label);
      }
      await app.page.getByTestId("composer").fill("");
    });

    await test.step("UI-03 顶栏和详情按钮可创建任务及开关面板", async () => {
      await app.page.getByTestId("composer").fill("仅用于验证新任务按钮的中文测试消息");
      await app.page.getByTestId("composer").press("Enter");
      await expect.poll(() => app.page.getByTestId("main-column").getAttribute("data-thread-id"), { timeout: 25_000 }).not.toBe("");
      await app.page.locator(".topbar").getByRole("button", { name: "新任务" }).click();
      await expect(app.page.getByTestId("main-column")).toHaveAttribute("data-thread-id", "");
      await app.page.getByRole("button", { name: "切换详情面板" }).click();
      await expect(app.page.locator(".detail-panel")).toBeVisible();
      await app.page.getByRole("button", { name: "切换详情面板" }).click();
      await expect(app.page.locator(".detail-panel")).toHaveCount(0);
    });

    await test.step("UI-04 Skills 导航、详情、关闭和启停按钮可用", async () => {
      await app.page.getByRole("button", { name: /^Skills/ }).click();
      const skillRow = app.page.locator(".extension-row").filter({ hasText: "acceptance-skill" });
      await expect(skillRow).toBeVisible();
      await skillRow.click();
      await expect(app.page.locator(".detail-panel")).toContainText("acceptance-skill");
      await app.page.getByRole("button", { name: "关闭详情" }).click();
      await expect(app.page.locator(".detail-panel")).toHaveCount(0);
      const toggle = skillRow.getByRole("switch", { name: /停用|启用/ });
      const initialLabel = await toggle.getAttribute("aria-label");
      await toggle.click();
      await expect(toggle).not.toHaveAttribute("aria-label", initialLabel ?? "");
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-label", initialLabel ?? "");
    });

    await test.step("UI-05 MCP 导航、详情和刷新按钮可用", async () => {
      await app.page.getByRole("button", { name: /^MCP/ }).click();
      const mcpRow = app.page.locator(".extension-row").filter({ hasText: "acceptance" });
      await expect(mcpRow).toContainText("2 tools");
      await mcpRow.click();
      await expect(app.page.locator(".detail-panel")).toContainText("acceptance_echo");
      await app.page.getByRole("button", { name: "关闭详情" }).click();
      await app.page.locator(".extensions-header").getByRole("button", { name: "刷新" }).click();
      await expect(mcpRow).toContainText("已连接");
    });

    await test.step("IO-01 附件选择、去重、预览和逐个移除", async () => {
      await app.page.keyboard.press("Meta+1");
      const image = resolve(app.project, "inputs/source-image.png");
      const notes = resolve(app.project, "inputs/source-notes.txt");
      await app.page.getByTestId("attachment-input").setInputFiles([image, notes]);
      await expect(app.page.locator(".attachment-chip")).toHaveCount(2);
      await expect(app.page.locator('.attachment-chip[data-kind="image"] img')).toBeVisible();
      await app.page.getByTestId("attachment-input").setInputFiles([image, notes]);
      await expect(app.page.locator(".attachment-chip")).toHaveCount(2);
      await app.page.getByTitle("移除 source-notes.txt").click();
      await expect(app.page.locator(".attachment-chip")).toHaveCount(1);
      await app.page.getByTitle("移除 source-image.png").click();
      await expect(app.page.locator(".attachment-chip")).toHaveCount(0);
    });

    await test.step("IO-02 粘贴图片与拖放覆盖层走真实 Renderer/IPC", async () => {
      await app.page.getByTestId("composer").evaluate((element) => {
        const transfer = new DataTransfer();
        transfer.items.add(new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], "clipboard.png", { type: "image/png" }));
        element.dispatchEvent(new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }));
      });
      await expect(app.page.locator('.attachment-chip[data-kind="image"]')).toHaveCount(1);
      await app.page.locator(".attachment-chip button").click();
      await app.page.locator(".composer-shell").evaluate((element) => {
        element.dispatchEvent(new DragEvent("dragenter", { dataTransfer: new DataTransfer(), bubbles: true }));
      });
      await expect(app.page.getByText("松开即可添加文件")).toBeVisible();
      await app.page.locator(".composer-shell").evaluate((element) => {
        element.dispatchEvent(new DragEvent("dragleave", { dataTransfer: new DataTransfer(), bubbles: true, relatedTarget: null }));
      });
      await expect(app.page.getByText("松开即可添加文件")).toHaveCount(0);
    });

    await test.step("IO-03 超过 20 个附件显示真实错误且不静默截断", async () => {
      const paths: string[] = [];
      for (let index = 0; index < 21; index += 1) {
        const path = resolve(app.project, `limit-${index}.txt`);
        await writeFile(path, `attachment ${index}\n`, "utf8");
        paths.push(path);
      }
      await app.page.getByTestId("attachment-input").setInputFiles(paths);
      await expect(app.page.getByRole("alert")).toContainText("一次最多添加 20 个附件");
      await expect(app.page.locator(".attachment-chip")).toHaveCount(0);
    });

    await test.step("UI-06 所有当前可见按钮都有可读名称", async () => {
      const unnamed = await app.page.locator("button:visible").evaluateAll((buttons) => buttons
        .filter((button) => !(button.getAttribute("aria-label") || button.getAttribute("title") || button.textContent?.trim()))
        .map((button) => button.outerHTML));
      expect(unnamed).toEqual([]);
    });
    await screenshot(app.page, "app-controls-complete");
  } finally {
    await closeApp(app);
  }
});

test("快捷键、Composer 键盘逻辑和设置关闭路径真实交互", async () => {
  const app = await launchApp("shortcuts");
  try {
    await test.step("KB-01 Cmd+逗号打开设置，Escape 关闭", async () => {
      await app.page.keyboard.press("Meta+,");
      await expect(app.page.getByRole("dialog", { name: "设置" })).toBeVisible();
      await app.page.keyboard.press("Escape");
      await expect(app.page.getByRole("dialog", { name: "设置" })).toHaveCount(0);
    });
    await test.step("KB-02 Cmd+Shift+S 打开 Skills", async () => {
      await app.page.keyboard.press("Meta+Shift+S");
      await expect(app.page.locator(".extensions-page h1")).toHaveText("Skills");
    });
    await test.step("KB-03 Cmd+Shift+M 打开 MCP", async () => {
      await app.page.keyboard.press("Meta+Shift+M");
      await expect(app.page.locator(".extensions-page h1")).toHaveText("MCP Servers");
    });
    await test.step("KB-04 Cmd+1 返回聊天", async () => {
      await app.page.keyboard.press("Meta+1");
      await expect(app.page.getByTestId("composer")).toBeVisible();
    });
    await test.step("KB-05 Cmd+K 聚焦 Composer", async () => {
      await app.page.locator(".topbar strong").click();
      await app.page.keyboard.press("Meta+K");
      await expect(app.page.getByTestId("composer")).toBeFocused();
    });
    await test.step("KB-06 Shift+Enter 换行但不发送", async () => {
      const composer = app.page.getByTestId("composer");
      await composer.fill("第一行");
      await composer.press("Shift+Enter");
      await composer.type("第二行");
      await expect(composer).toHaveValue("第一行\n第二行");
      await expect(app.page.locator(".user-message")).toHaveCount(0);
    });
    await test.step("KB-07 Cmd+N 创建新任务", async () => {
      await app.page.getByTestId("composer").fill("仅用于验证快捷键新任务的中文测试消息");
      await app.page.getByTestId("composer").press("Enter");
      await expect.poll(() => app.page.getByTestId("main-column").getAttribute("data-thread-id"), { timeout: 25_000 }).not.toBe("");
      await app.page.keyboard.press("Meta+N");
      await expect(app.page.getByTestId("main-column")).toHaveAttribute("data-thread-id", "");
    });
    await test.step("KB-08 设置页准确列出 8 个快捷键", async () => {
      await app.page.keyboard.press("Meta+,");
      await app.page.getByRole("button", { name: "快捷键" }).click();
      await expect(app.page.locator(".shortcut-row")).toHaveCount(8);
      await app.page.getByRole("button", { name: "关闭设置" }).click();
    });
  } finally {
    await closeApp(app);
  }
});

test("首次发送期间只创建一个任务", async () => {
  const app = await launchApp("single-flight");
  try {
    await app.page.getByTestId("composer").fill("单次提交只创建一个任务");
    await app.page.locator(".send-button").evaluate((button) => {
      (button as HTMLButtonElement).click();
      (button as HTMLButtonElement).click();
    });
    await expect(app.page.getByRole("button", { name: "正在创建任务" })).toBeVisible({ timeout: 10_000 });
    await expect.poll(async () => app.page.evaluate(async () => {
      const evidence = await window.desktop.evidence();
      return evidence.filter((event) => event.direction === "client" && "method" in event.message && event.message.method === "thread/start").length;
    }), { timeout: 25_000 }).toBe(1);
  } finally {
    await closeApp(app);
  }
});

test("项目与任务右键菜单执行重命名、置顶、关闭和归档", async () => {
  const app = await launchApp("context-menu");
  try {
    const projectRow = app.page.locator(".project-row");
    await test.step("CTX-01 项目右键菜单可打开并由 Escape 关闭", async () => {
      await projectRow.click({ button: "right" });
      await expect(app.page.getByTestId("context-menu")).toBeVisible();
      await app.page.keyboard.press("Escape");
      await expect(app.page.getByTestId("context-menu")).toHaveCount(0);
    });
    await test.step("CTX-02 右键重命名项目", async () => {
      await projectRow.click({ button: "right" });
      await app.page.getByRole("menuitem", { name: "重命名" }).click();
      await app.page.getByRole("dialog", { name: "重命名项目" }).getByLabel("新名称").fill("右键项目");
      await app.page.getByRole("dialog", { name: "重命名项目" }).getByRole("button", { name: "保存" }).click();
      await expect(projectRow).toContainText("右键项目");
    });
    await test.step("CTX-03 右键置顶和取消置顶项目", async () => {
      await projectRow.click({ button: "right" });
      await app.page.getByRole("menuitem", { name: "置顶", exact: true }).click();
      await projectRow.click({ button: "right" });
      await expect(app.page.getByRole("menuitem", { name: "取消置顶" })).toBeVisible();
      await app.page.getByRole("menuitem", { name: "取消置顶" }).click();
    });
    await test.step("CTX-04 任务右键菜单可重命名", async () => {
      await app.page.getByTestId("composer").fill("仅用于验证任务右键菜单的中文测试消息");
      await app.page.getByTestId("composer").press("Enter");
      const thread = app.page.getByTestId("thread-row").first();
      await expect(thread).toBeVisible({ timeout: 25_000 });
      await thread.click({ button: "right" });
      await app.page.getByRole("menuitem", { name: "重命名" }).click();
      await app.page.getByRole("dialog", { name: "重命名任务" }).getByLabel("新名称").fill("右键任务");
      await app.page.getByRole("dialog", { name: "重命名任务" }).getByRole("button", { name: "保存" }).click();
      await expect(app.page.getByTestId("thread-row").first()).toContainText("右键任务");
      await expect(app.page.locator(".thinking-row")).toHaveCount(0, { timeout: 25_000 });
    });
    await test.step("CTX-05 任务右键归档后从活动列表消失", async () => {
      const thread = app.page.getByTestId("thread-row").filter({ hasText: "右键任务" });
      await thread.click({ button: "right" });
      await app.page.getByRole("menuitem", { name: "归档任务" }).click();
      await expect(thread).toHaveCount(0, { timeout: 25_000 });
    });
    await screenshot(app.page, "context-menu-complete");
  } finally {
    await closeApp(app);
  }
});

test("设置项自动保存并跨真实 Electron 重启持久化", async () => {
  let app = await launchApp("settings");
  try {
    await test.step("SET-01 Composer 模型、推理强度和权限自动保存", async () => {
      await app.page.getByRole("button", { name: "选择模型" }).click();
      await app.page.locator(".model-options [role='option']").first().click();
      await app.page.getByRole("button", { name: "选择模型" }).click();
      await app.page.locator(".reasoning-row select").selectOption("high");
      await app.page.getByRole("combobox", { name: "搜索模型" }).press("Escape");
      await app.page.getByLabel("访问权限").selectOption("full-access");
      await app.page.getByRole("button", { name: "打开设置" }).click();
    });
    await test.step("SET-02 主题、字体、字号和减少动态效果即时生效", async () => {
      await app.page.getByRole("button", { name: "外观" }).click();
      await app.page.getByRole("button", { name: "深色" }).click();
      await app.page.locator(".settings-field select").selectOption("mono");
      await app.page.locator('.range-field input[type="range"]').fill("16");
      await app.page.getByRole("switch", { name: "减少动态效果" }).click();
      await expect(app.page.locator("html")).toHaveAttribute("data-theme", "dark");
      await expect(app.page.locator("html")).toHaveAttribute("data-font", "mono");
      await expect(app.page.locator("html")).toHaveAttribute("data-motion", "reduced");
    });
    await test.step("SET-03 完成按钮关闭设置", async () => {
      await app.page.getByRole("button", { name: "完成" }).click();
      await expect(app.page.getByRole("dialog", { name: "设置" })).toHaveCount(0);
    });
    const persisted = { root: app.root, userData: app.userData, codexHome: app.codexHome, project: app.project };
    await closeApp(app, false);
    app = await launchApp("settings-restart", persisted);
    await test.step("SET-04 重启后偏好仍保留", async () => {
      await expect(app.page.locator("html")).toHaveAttribute("data-theme", "dark");
      await expect(app.page.locator("html")).toHaveAttribute("data-font", "mono");
      await expect(app.page.locator("html")).toHaveAttribute("data-motion", "reduced");
      await expect(app.page.getByLabel("访问权限")).toHaveValue("full-access");
      const saved = await app.page.evaluate(() => window.desktop.preferences.get());
      expect(saved.model).toBe("openai/gpt-5.6-luna");
      expect(saved.reasoningEffort).toBe("high");
      await app.page.getByRole("button", { name: "打开设置" }).click();
      await expect(app.page.locator(".provider-grid button")).toHaveCount(7);
      await app.page.getByRole("button", { name: "外观" }).click();
      await expect(app.page.locator('.range-field input[type="range"]')).toHaveValue("16");
      await expect(app.page.getByRole("switch", { name: "减少动态效果" })).toBeChecked();
    });
    await test.step("SET-05 点击遮罩关闭设置", async () => {
      await app.page.locator(".settings-backdrop").click({ position: { x: 5, y: 5 } });
      await expect(app.page.getByRole("dialog", { name: "设置" })).toHaveCount(0);
    });
    await screenshot(app.page, "settings-persisted");
  } finally {
    await closeApp(app);
  }
});
