import { expect, test, _electron as electron, type ElectronApplication, type Page } from "@playwright/test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

type UiScenario = "empty" | "timeline" | "management" | "request-input";

const workspace = resolve(import.meta.dirname, "../..");
const evidenceRoot = resolve(process.env.CODEX_ACCEPTANCE_EVIDENCE_DIR || resolve(workspace, "acceptance/ui-comparison"));

interface ScenarioApp {
  application: ElectronApplication;
  page: Page;
  userData: string;
}

async function launchScenario(scenario: UiScenario): Promise<ScenarioApp> {
  const userData = await mkdtemp(resolve(tmpdir(), `codex-ui-${scenario}-`));
  const codexHome = resolve(userData, "codex-home");
  await mkdir(codexHome, { recursive: true });
  await writeFile(resolve(codexHome, "config.toml"), "", "utf8");
  const environment = { ...process.env };
  delete environment.OPENROUTER_API_KEY;
  const application = await electron.launch({
    args: [resolve(workspace, "desktop-app/out/main/index.js")],
    env: {
      ...environment,
      CODEX_USER_DATA_DIR: userData,
      CODEX_HOME: codexHome,
      CODEX_E2E_UI_SCENARIO: scenario
    }
  });
  const page = await application.firstWindow();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.locator(".app-shell")).toBeVisible();
  return { application, page, userData };
}

async function closeScenario(app: ScenarioApp): Promise<void> {
  await app.application.close();
  await rm(app.userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

async function setTheme(page: Page, theme: "light" | "dark"): Promise<void> {
  await page.locator("html").evaluate((element, nextTheme) => { element.dataset.theme = nextTheme; }, theme);
}

async function capture(page: Page, name: string): Promise<void> {
  const screenshotDirectory = resolve(evidenceRoot, "screenshots");
  await mkdir(screenshotDirectory, { recursive: true });
  await page.screenshot({ path: resolve(screenshotDirectory, `${name}.png`), fullPage: true, animations: "disabled" });
  await expect(page).toHaveScreenshot(`${name}.png`, { animations: "disabled", maxDiffPixelRatio: 0.01 });
}

test("固定 empty 场景：light、dark、narrow 与 ARIA", async () => {
  const app = await launchScenario("empty");
  try {
    await expect(app.page.getByTestId("composer")).toBeEnabled();
    await expect(app.page.locator(".main-column")).toMatchAriaSnapshot({ name: "compare-empty.aria.yml" });
    await capture(app.page, "compare-empty-light");
    await setTheme(app.page, "dark");
    await capture(app.page, "compare-empty-dark");
    await setTheme(app.page, "light");
    await app.page.setViewportSize({ width: 760, height: 900 });
    await capture(app.page, "compare-empty-narrow");
  } finally {
    await closeScenario(app);
  }
});

test("固定 timeline 场景：light、dark、narrow 与 ARIA", async () => {
  const app = await launchScenario("timeline");
  try {
    await expect(app.page.getByTestId("command-card")).toHaveCount(2);
    await expect(app.page.getByTestId("approval-card")).toBeVisible();
    await expect(app.page.locator(".main-column")).toMatchAriaSnapshot({ name: "compare-timeline.aria.yml" });
    await capture(app.page, "compare-timeline-light");
    await setTheme(app.page, "dark");
    await capture(app.page, "compare-timeline-dark");
    await setTheme(app.page, "light");
    await app.page.setViewportSize({ width: 760, height: 900 });
    await capture(app.page, "compare-timeline-narrow");
  } finally {
    await closeScenario(app);
  }
});

test("AskMe 选项卡单题展示并自动切换", async () => {
  const app = await launchScenario("request-input");
  try {
    const card = app.page.getByTestId("request-input-card");
    await expect(card).toBeVisible();
    await expect(card).toContainText("你想做哪一种漫剧？");
    await expect(card).not.toContainText("你更想做哪类题材？");
    await expect(card.getByTestId("request-input-option")).toHaveCount(2);
    await expect(card.getByRole("button", { name: /下一题|上一题/ })).toHaveCount(0);
    await capture(app.page, "compare-request-input-cards");

    await card.getByRole("radio", { name: /^竖屏短漫剧/ }).click();
    await expect(card).toContainText("你更想做哪类题材？");
    await expect(card).not.toContainText("你想做哪一种漫剧？");
    await card.getByRole("radio", { name: /^悬疑反转/ }).click();
    await expect(card).toContainText("你准备以什么规模启动？");
    await expect(card.getByRole("button", { name: "提交" })).toBeDisabled();
    await card.getByRole("radio", { name: /^3 集试播/ }).click();
    await expect(card.getByRole("button", { name: "提交" })).toBeEnabled();
  } finally {
    await closeScenario(app);
  }
});

test("长内容只滚动内容区，三栏和聊天框保持在视口内", async () => {
  const timeline = await launchScenario("timeline");
  try {
    await timeline.page.setViewportSize({ width: 1440, height: 720 });
    await timeline.page.getByTestId("reasoning-card").click();
    await expect(timeline.page.locator(".detail-panel")).toBeVisible();
    await timeline.page.locator(".timeline").evaluate((element) => {
      const originals = Array.from(element.children).filter((child) => !child.classList.contains("timeline-end"));
      for (let copy = 0; copy < 8; copy += 1) {
        for (const original of originals) element.append(original.cloneNode(true));
      }
      element.lastElementChild?.scrollIntoView({ block: "end" });
    });
    await timeline.page.locator(".detail-content").evaluate((element) => {
      const spacer = document.createElement("div");
      spacer.style.height = "1600px";
      element.append(spacer);
      spacer.scrollIntoView({ block: "end" });
    });

    const layout = await timeline.page.evaluate(() => {
      const bounds = (selector: string) => {
        const rect = document.querySelector(selector)!.getBoundingClientRect();
        return { top: Math.round(rect.top), bottom: Math.round(rect.bottom), height: Math.round(rect.height) };
      };
      return {
        viewportHeight: window.innerHeight,
        windowScrollY: window.scrollY,
        documentScrollTop: document.scrollingElement?.scrollTop ?? -1,
        appScrollTop: document.querySelector<HTMLElement>(".app-shell")!.scrollTop,
        mainScrollTop: document.querySelector<HTMLElement>(".main-column")!.scrollTop,
        sidebarScrollTop: document.querySelector<HTMLElement>(".sidebar")!.scrollTop,
        app: bounds(".app-shell"),
        sidebar: bounds(".sidebar"),
        brand: bounds(".brand-row"),
        runtime: bounds(".runtime-row"),
        main: bounds(".main-column"),
        topbar: bounds(".topbar"),
        composer: bounds(".composer-shell"),
        detail: bounds(".detail-panel"),
        brandAtPoint: document.elementFromPoint(50, 48)?.closest(".brand-row") !== null,
        runtimeAtPoint: document.elementFromPoint(50, 700)?.closest(".runtime-row") !== null,
        contentScrollTop: document.querySelector<HTMLElement>(".content-area")!.scrollTop,
        detailScrollTop: document.querySelector<HTMLElement>(".detail-content")!.scrollTop
      };
    });

    expect(layout).toMatchObject({
      viewportHeight: 720,
      windowScrollY: 0,
      documentScrollTop: 0,
      appScrollTop: 0,
      mainScrollTop: 0,
      sidebarScrollTop: 0,
      app: { top: 0, bottom: 720, height: 720 },
      sidebar: { top: 0, bottom: 720, height: 720 },
      brand: { top: 28, bottom: 68, height: 40 },
      runtime: { bottom: 720 },
      main: { top: 0, bottom: 720, height: 720 },
      topbar: { top: 0 },
      detail: { top: 0, bottom: 720, height: 720 },
      brandAtPoint: true,
      runtimeAtPoint: true
    });
    expect(layout.composer.top).toBeGreaterThan(0);
    expect(layout.composer.bottom).toBeLessThanOrEqual(layout.viewportHeight);
    expect(layout.runtime.height).toBeGreaterThanOrEqual(39);
    expect(layout.contentScrollTop).toBeGreaterThan(0);
    expect(layout.detailScrollTop).toBeGreaterThan(0);
    await capture(timeline.page, "compare-long-timeline-scroll");
  } finally {
    await closeScenario(timeline);
  }

  const management = await launchScenario("management");
  try {
    await management.page.setViewportSize({ width: 1440, height: 720 });
    await management.page.locator(".extension-list").evaluate((element) => {
      const originals = Array.from(element.children);
      for (let copy = 0; copy < 12; copy += 1) {
        for (const original of originals) element.append(original.cloneNode(true));
      }
      element.lastElementChild?.scrollIntoView({ block: "end" });
    });
    const layout = await management.page.evaluate(() => {
      const bounds = (selector: string) => {
        const rect = document.querySelector(selector)!.getBoundingClientRect();
        return { top: Math.round(rect.top), bottom: Math.round(rect.bottom), height: Math.round(rect.height) };
      };
      return {
        viewportHeight: window.innerHeight,
        windowScrollY: window.scrollY,
        documentScrollTop: document.scrollingElement?.scrollTop ?? -1,
        appScrollTop: document.querySelector<HTMLElement>(".app-shell")!.scrollTop,
        mainScrollTop: document.querySelector<HTMLElement>(".main-column")!.scrollTop,
        sidebarScrollTop: document.querySelector<HTMLElement>(".sidebar")!.scrollTop,
        app: bounds(".app-shell"),
        sidebar: bounds(".sidebar"),
        brand: bounds(".brand-row"),
        runtime: bounds(".runtime-row"),
        main: bounds(".main-column"),
        topbar: bounds(".topbar"),
        brandAtPoint: document.elementFromPoint(50, 48)?.closest(".brand-row") !== null,
        runtimeAtPoint: document.elementFromPoint(50, 700)?.closest(".runtime-row") !== null,
        contentScrollTop: document.querySelector<HTMLElement>(".content-area")!.scrollTop
      };
    });
    expect(layout).toMatchObject({
      viewportHeight: 720,
      windowScrollY: 0,
      documentScrollTop: 0,
      appScrollTop: 0,
      mainScrollTop: 0,
      sidebarScrollTop: 0,
      app: { top: 0, bottom: 720, height: 720 },
      sidebar: { top: 0, bottom: 720, height: 720 },
      brand: { top: 28, bottom: 68, height: 40 },
      runtime: { bottom: 720 },
      main: { top: 0, bottom: 720, height: 720 },
      topbar: { top: 0 },
      brandAtPoint: true,
      runtimeAtPoint: true
    });
    expect(layout.runtime.height).toBeGreaterThanOrEqual(39);
    expect(layout.contentScrollTop).toBeGreaterThan(0);
    await capture(management.page, "compare-long-skills-scroll");
  } finally {
    await closeScenario(management);
  }
});

test("固定 management 场景：Settings 三视图及 Skills、MCP", async () => {
  const app = await launchScenario("management");
  try {
    await expect(app.page.getByRole("heading", { name: "Skills" })).toBeVisible();
    await expect(app.page.locator(".main-column")).toMatchAriaSnapshot({ name: "compare-management.aria.yml" });
    await capture(app.page, "compare-skills-light");
    await app.page.getByRole("button", { name: /^MCP/ }).click();
    await capture(app.page, "compare-mcp-light");
    await app.page.getByRole("button", { name: "打开设置" }).click();
    await expect(app.page.getByRole("dialog", { name: "设置" })).toBeVisible();
    await capture(app.page, "compare-settings-light");
    await setTheme(app.page, "dark");
    await capture(app.page, "compare-settings-dark");
    await setTheme(app.page, "light");
    await app.page.setViewportSize({ width: 760, height: 900 });
    await capture(app.page, "compare-settings-narrow");
  } finally {
    await closeScenario(app);
  }
});

test("键盘、焦点、Composer、tool detail、approval 与扩展交互", async () => {
  const empty = await launchScenario("empty");
  try {
    const settingsTrigger = empty.page.getByRole("button", { name: "打开设置" });
    await settingsTrigger.click();
    const settingsDialog = empty.page.getByRole("dialog", { name: "设置" });
    await expect(settingsDialog.getByRole("button", { name: "关闭设置" })).toBeFocused();
    await empty.page.keyboard.press("Shift+Tab");
    await expect(settingsDialog.getByRole("button", { name: "完成" })).toBeFocused();
    await empty.page.keyboard.press("Escape");
    await expect(settingsDialog).toHaveCount(0);
    await expect(settingsTrigger).toBeFocused();

    const projectMenuButton = empty.page.getByRole("button", { name: /项目菜单/ });
    await projectMenuButton.click();
    await expect(empty.page.getByRole("menuitem").first()).toBeFocused();
    await empty.page.keyboard.press("ArrowDown");
    await expect(empty.page.getByRole("menuitem", { name: "在 Finder 中显示" })).toBeFocused();
    await empty.page.keyboard.press("Escape");
    await expect(projectMenuButton).toBeFocused();

    const composer = empty.page.getByTestId("composer");
    await composer.fill("验证确定性 Composer 发送");
    await empty.page.getByRole("button", { name: "发送" }).click();
    await expect(empty.page.locator(".user-message")).toContainText("验证确定性 Composer 发送");
  } finally {
    await closeScenario(empty);
  }

  const timeline = await launchScenario("timeline");
  try {
    await expect(timeline.page.getByTestId("reasoning-card")).toHaveCount(1);
    await timeline.page.getByTestId("reasoning-card").click();
    await expect(timeline.page.locator(".detail-panel")).toContainText("检查组件边界");
    await expect(timeline.page.locator(".detail-panel")).not.toContainText("原始数据");
    await timeline.page.getByTestId("command-card").first().click();
    await expect(timeline.page.locator(".detail-panel")).toContainText("pnpm typecheck");
    await timeline.page.getByTestId("subagent-card").click();
    await expect(timeline.page.locator(".detail-panel")).toContainText("无障碍审核 subagent");
    await timeline.page.locator(".agent-link").click();
    await expect(timeline.page.getByRole("button", { name: "返回主 Agent" })).toBeVisible();
    await expect(timeline.page.getByTestId("composer")).toHaveCount(0);
    await capture(timeline.page, "compare-subagent-navigation");
    await timeline.page.getByRole("button", { name: "返回主 Agent" }).click();
    await expect(timeline.page.getByTestId("composer")).toBeVisible();
    await timeline.page.getByTestId("artifact-inline-link").first().click();
    await expect(timeline.page.locator(".artifact-markdown")).toContainText("UI 质量审核终稿");
    await timeline.page.getByTestId("artifact-inline-link").nth(1).click();
    await expect(timeline.page.getByRole("tab", { name: "UI质量审核终稿.md" })).toBeVisible();
    await expect(timeline.page.getByRole("tab", { name: "UI复核记录.md" })).toHaveAttribute("aria-selected", "true");
    await timeline.page.getByRole("tab", { name: "UI质量审核终稿.md" }).click();
    await capture(timeline.page, "compare-artifact-preview");
    await timeline.page.getByRole("button", { name: "关闭 UI复核记录.md" }).click();
    await expect(timeline.page.getByRole("tab", { name: "UI复核记录.md" })).toHaveCount(0);
    await expect(timeline.page.getByRole("tab", { name: "UI质量审核终稿.md" })).toHaveAttribute("aria-selected", "true");
    await timeline.page.locator(".artifact-toolbar").getByRole("button", { name: "编辑" }).click();
    const editor = timeline.page.getByLabel("编辑 Markdown");
    await editor.fill("# 已编辑终稿\n\n保存成功");
    await timeline.page.locator(".artifact-toolbar").getByRole("button", { name: "保存" }).click();
    await expect(timeline.page.locator(".artifact-markdown")).toContainText("已编辑终稿");
    await timeline.page.getByRole("button", { name: "允许" }).click();
    await expect(timeline.page.getByTestId("approval-card")).toHaveCount(0);
    const stopButton = timeline.page.getByRole("button", { name: "停止" });
    await expect(stopButton).toHaveCSS("width", "30px");
    await expect(stopButton).toHaveCSS("height", "30px");
    const stopBounds = await stopButton.boundingBox();
    expect(stopBounds?.width).toBe(stopBounds?.height);
    await expect(stopButton).toHaveCSS("background-color", "rgb(28, 30, 34)");
    await expect(stopButton.locator("svg")).toHaveCSS("width", "12px");
    await expect(stopButton.locator("svg")).toHaveCSS("height", "12px");
    await expect(stopButton.locator("svg")).toHaveAttribute("fill", "none");
    await stopButton.click();
    await expect(timeline.page.getByRole("button", { name: "发送" })).toBeVisible();

    const copyButtons = timeline.page.getByTestId("message-copy");
    await expect(copyButtons).toHaveCount(3);
    await copyButtons.first().click();
    await expect(timeline.page.getByRole("button", { name: "已复制消息" })).toBeVisible();

    const headerTitle = timeline.page.locator(".topbar-title strong");
    await headerTitle.evaluate((element) => { element.textContent = "帮我写一篇以人工智能与小学教育为主题的学生作文500字并使用多个Skill检查优化最终稿"; });
    await expect(headerTitle).toHaveCSS("text-overflow", "ellipsis");
    const titleBounds = await timeline.page.locator(".topbar-title").boundingBox();
    const actionBounds = await timeline.page.locator(".topbar-actions").boundingBox();
    expect(titleBounds && actionBounds && titleBounds.x + titleBounds.width <= actionBounds.x).toBe(true);

    const sidebar = timeline.page.locator(".sidebar");
    const sidebarWidth = await sidebar.evaluate((element) => element.getBoundingClientRect().width);
    const leftHandle = timeline.page.getByTestId("left-panel-resizer");
    const leftBounds = await leftHandle.boundingBox();
    if (!leftBounds) throw new Error("left resizer is not visible");
    await timeline.page.mouse.move(leftBounds.x + leftBounds.width / 2, leftBounds.y + 100);
    await timeline.page.mouse.down();
    await timeline.page.mouse.move(leftBounds.x + leftBounds.width / 2 + 32, leftBounds.y + 100);
    await timeline.page.mouse.up();
    await expect.poll(() => sidebar.evaluate((element) => element.getBoundingClientRect().width)).toBeGreaterThan(sidebarWidth + 25);

    const detail = timeline.page.locator(".detail-panel");
    const detailWidth = await detail.evaluate((element) => element.getBoundingClientRect().width);
    const rightHandle = timeline.page.getByTestId("right-panel-resizer");
    const rightBounds = await rightHandle.boundingBox();
    if (!rightBounds) throw new Error("right resizer is not visible");
    await timeline.page.mouse.move(rightBounds.x + rightBounds.width / 2, rightBounds.y + 100);
    await timeline.page.mouse.down();
    await timeline.page.mouse.move(rightBounds.x + rightBounds.width / 2 - 32, rightBounds.y + 100);
    await timeline.page.mouse.up();
    await expect.poll(() => detail.evaluate((element) => element.getBoundingClientRect().width)).toBeGreaterThan(detailWidth + 25);
  } finally {
    await closeScenario(timeline);
  }

  const decline = await launchScenario("timeline");
  try {
    await decline.page.getByRole("button", { name: "拒绝" }).click();
    await expect(decline.page.getByTestId("approval-card")).toHaveCount(0);
  } finally {
    await closeScenario(decline);
  }

  const management = await launchScenario("management");
  try {
    const skillSwitch = management.page.getByRole("switch", { name: "停用 codex-desktop-ui" });
    await skillSwitch.focus();
    await skillSwitch.press("Space");
    await expect(management.page.getByRole("switch", { name: "启用 codex-desktop-ui" })).toBeFocused();
    await management.page.locator(".extension-select").filter({ hasText: "codex-desktop-ui" }).click();
    await expect(management.page.locator(".detail-panel")).toContainText("codex-desktop-ui");
    const longPath = management.page.locator(".extension-copy small").first();
    await expect(longPath).toHaveCSS("text-overflow", "ellipsis");
    await management.page.getByRole("button", { name: /^MCP/ }).click();
    await management.page.locator(".extension-select").filter({ hasText: "figma" }).click();
    await expect(management.page.locator(".detail-panel")).toContainText("get_design_context");
  } finally {
    await closeScenario(management);
  }
});

test("系统与应用 reduced-motion 均关闭非必要动画", async () => {
  const app = await launchScenario("timeline");
  try {
    await app.page.emulateMedia({ reducedMotion: "reduce" });
    await expect.poll(() => animationDurationSeconds(app.page.locator(".thinking-row span").first())).toBeLessThanOrEqual(0.000_001);
    await app.page.locator("html").evaluate((element) => { element.dataset.motion = "reduced"; });
    await expect.poll(() => animationDurationSeconds(app.page.locator(".thinking-row span").first())).toBeLessThanOrEqual(0.000_001);
  } finally {
    await closeScenario(app);
  }
});

async function animationDurationSeconds(locator: ReturnType<Page["locator"]>): Promise<number> {
  return locator.evaluate((element) => {
    const value = getComputedStyle(element).animationDuration;
    const amount = Number.parseFloat(value);
    return value.endsWith("ms") ? amount / 1_000 : amount;
  });
}
