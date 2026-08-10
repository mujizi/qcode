import { expect, test, _electron as electron, type ElectronApplication } from "@playwright/test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const workspace = resolve(import.meta.dirname, "../..");
const fixtureProject = resolve(workspace, "acceptance/fixtures/project");
const evidenceRoot = resolve(workspace, "acceptance/core-interactions");

async function launch(userData: string, codexHome: string): Promise<ElectronApplication> {
  const environment = { ...process.env };
  delete environment.OPENROUTER_API_KEY;
  return electron.launch({
    args: [resolve(workspace, "desktop-app/out/main/index.js")],
    env: {
      ...environment,
      CODEX_USER_DATA_DIR: userData,
      CODEX_E2E_PROJECT: fixtureProject,
      CODEX_HOME: codexHome
    }
  });
}

test("核心任务草稿、三类菜单、归档撤销与置顶持久化", async () => {
  const userData = await mkdtemp(resolve(tmpdir(), "codex-core-interactions-"));
  const codexHome = resolve(userData, "codex-home");
  await mkdir(codexHome, { recursive: true });
  await mkdir(evidenceRoot, { recursive: true });
  await writeFile(resolve(codexHome, "config.toml"), "", "utf8");

  let application = await launch(userData, codexHome);
  try {
    let page = await application.firstWindow();
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.getByRole("button", { name: "选择模型" })).toHaveAttribute("title", "openai/gpt-5.6-luna", { timeout: 20_000 });
    await expect(page.locator(".runtime-row .current-user-name")).toHaveText("Ben");
    await expect(page.locator(".project-row.selected")).toBeVisible();

    await page.evaluate(async (cwd) => {
      const first = await window.desktop.request<{ thread: { id: string } }>("thread/start", { cwd, serviceName: "core-interactions-e2e" });
      const second = await window.desktop.request<{ thread: { id: string } }>("thread/start", { cwd, serviceName: "core-interactions-e2e" });
      const materialize = async (threadId: string, text: string) => {
        const started = await window.desktop.request<{ turn: { id: string } }>("turn/start", {
          threadId,
          input: [{ type: "text", text, text_elements: [] }]
        });
        await new Promise((resolveDelay) => window.setTimeout(resolveDelay, 300));
        try {
          await window.desktop.request("turn/interrupt", { threadId, turnId: started.turn.id });
        } catch {
          // With no test credential, the turn may already have completed with
          // an error before the interrupt arrives. Either outcome persists a
          // valid rollout without a model response.
        }
        await new Promise((resolveDelay) => window.setTimeout(resolveDelay, 300));
      };
      await materialize(first.thread.id, "alpha seed");
      await materialize(second.thread.id, "beta seed");
      await window.desktop.request("thread/name/set", { threadId: first.thread.id, name: "Core task alpha" });
      await window.desktop.request("thread/name/set", { threadId: second.thread.id, name: "Core task beta" });
    }, fixtureProject);
    await expect(page.getByTestId("thread-row")).toHaveCount(2, { timeout: 20_000 });
    await expect(page.locator(".project-group.selected .project-thread-list").getByTestId("thread-row")).toHaveCount(2);
    await page.locator("html").evaluate((element) => { element.dataset.theme = "light"; });
    await page.screenshot({ path: resolve(evidenceRoot, "project-task-hierarchy-light.png"), fullPage: true, animations: "disabled" });
    await page.locator("html").evaluate((element) => { element.dataset.theme = "dark"; });
    await page.screenshot({ path: resolve(evidenceRoot, "project-task-hierarchy-dark.png"), fullPage: true, animations: "disabled" });
    await page.locator("html").evaluate((element) => { element.dataset.theme = "light"; });
    await page.setViewportSize({ width: 760, height: 900 });
    await page.screenshot({ path: resolve(evidenceRoot, "project-task-hierarchy-narrow.png"), fullPage: true, animations: "disabled" });
    await page.setViewportSize({ width: 1440, height: 900 });

    const projectRow = page.locator(".project-row");
    await expect(projectRow.getByRole("button", { name: /新建 task/ })).toBeVisible();
    await projectRow.click({ button: "right" });
    await expect(page.getByRole("menu", { name: "项目操作" })).toBeVisible();
    await expect(page.getByRole("menuitem").allTextContents()).resolves.toEqual([
      "在此项目中新建任务",
      "在 Finder 中显示",
      "重命名",
      "置顶",
      "从列表移除"
    ]);
    await page.screenshot({ path: resolve(evidenceRoot, "project-menu.png"), fullPage: true, animations: "disabled" });
    await page.getByRole("menuitem", { name: "在此项目中新建任务" }).click();
    await expect(page.getByTestId("main-column")).toHaveAttribute("data-thread-id", "");
    await expect(page.getByTestId("thread-row")).toHaveCount(2);
    await page.screenshot({ path: resolve(evidenceRoot, "new-task-draft.png"), fullPage: true, animations: "disabled" });

    const alphaRow = page.getByTestId("thread-row").filter({ hasText: "Core task alpha" });
    const betaRow = page.getByTestId("thread-row").filter({ hasText: "Core task beta" });
    const alphaThreadId = await alphaRow.getAttribute("data-thread-id");
    const betaThreadId = await betaRow.getAttribute("data-thread-id");
    await alphaRow.evaluate((button) => (button as HTMLButtonElement).click());
    await betaRow.evaluate((button) => (button as HTMLButtonElement).click());
    await page.evaluate(() => new Promise<void>((resolveFrame) => requestAnimationFrame(() => resolveFrame())));
    await expect(page.getByTestId("main-column")).toHaveAttribute("data-thread-id", betaThreadId!);
    await page.waitForTimeout(500);
    await expect(page.getByTestId("main-column")).toHaveAttribute("data-thread-id", betaThreadId!);
    await alphaRow.evaluate((button) => (button as HTMLButtonElement).click());
    await page.evaluate(() => new Promise<void>((resolveFrame) => requestAnimationFrame(() => resolveFrame())));
    await expect(page.getByTestId("main-column")).toHaveAttribute("data-thread-id", alphaThreadId!);
    await page.keyboard.press("Meta+n");
    await expect(page.getByTestId("main-column")).toHaveAttribute("data-thread-id", "");
    await page.getByTestId("composer").fill("draft survives repeated new-task actions");
    await page.locator(".primary-nav-item").first().click();
    await expect(page.getByTestId("composer")).toHaveValue("draft survives repeated new-task actions");
    await expect(page.getByTestId("composer")).toBeFocused();
    await page.getByTestId("composer").fill("");

    const alphaShell = page.locator(".thread-row-shell").filter({ hasText: "Core task alpha" });
    await alphaRow.click({ button: "right" });
    await expect(page.getByRole("menu", { name: "任务操作" })).toBeVisible();
    await expect(page.getByRole("menuitem").first()).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("menuitem", { name: "置顶", exact: true })).toBeFocused();
    await page.screenshot({ path: resolve(evidenceRoot, "task-menu.png"), fullPage: true, animations: "disabled" });
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu", { name: "任务操作" })).toHaveCount(0);
    await expect(alphaRow).toBeFocused();
    await expect(page.getByTestId("main-column")).toHaveAttribute("data-thread-id", "");

    const alphaMenuButton = alphaShell.getByRole("button", { name: /任务菜单/ });
    await alphaMenuButton.click();
    await expect(page.getByRole("menu", { name: "任务操作" })).toBeVisible();
    await page.locator(".content-area").click({ position: { x: 600, y: 300 } });
    await expect(page.getByRole("menu", { name: "任务操作" })).toHaveCount(0);
    await expect(alphaMenuButton).toBeFocused();

    await alphaRow.click();
    await expect.poll(() => page.getByTestId("main-column").getAttribute("data-thread-id"), { timeout: 20_000 }).not.toBe("");
    await alphaShell.getByRole("button", { name: /任务菜单/ }).click();
    await page.getByRole("menuitem", { name: "重命名" }).click();
    await page.getByRole("dialog", { name: "重命名任务" }).getByLabel("新名称").fill("Renamed core task");
    await page.getByRole("dialog", { name: "重命名任务" }).getByRole("button", { name: "保存" }).click();
    await expect(page.getByTestId("thread-row").filter({ hasText: "Renamed core task" })).toBeVisible();

    const renamedShell = page.locator(".thread-row-shell").filter({ hasText: "Renamed core task" });
    await renamedShell.getByRole("button", { name: /任务菜单/ }).click();
    await page.getByRole("menuitem", { name: "置顶", exact: true }).click();

    await page.getByRole("button", { name: "任务更多操作" }).click();
    await expect(page.getByRole("menu", { name: "当前任务操作" })).toBeVisible();
    await expect(page.getByRole("menuitem").allTextContents()).resolves.toEqual([
      "在 Finder 中显示",
      "重命名任务",
      "复制任务 ID",
      "归档任务"
    ]);
    await page.screenshot({ path: resolve(evidenceRoot, "header-menu.png"), fullPage: true, animations: "disabled" });
    await page.getByRole("menuitem", { name: "归档任务" }).click();
    await expect(page.getByTestId("archive-toast")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("thread-row")).toHaveCount(1);
    await page.screenshot({ path: resolve(evidenceRoot, "archive-undo.png"), fullPage: true, animations: "disabled" });
    await page.getByTestId("archive-toast").getByRole("button", { name: "撤销" }).click();
    await expect(page.getByTestId("archive-toast")).toHaveCount(0, { timeout: 20_000 });
    await expect(page.getByTestId("thread-row")).toHaveCount(2, { timeout: 20_000 });

    await application.close();
    application = await launch(userData, codexHome);
    page = await application.firstWindow();
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.getByRole("button", { name: "选择模型" })).toHaveAttribute("title", "openai/gpt-5.6-luna", { timeout: 20_000 });
    const metadata = await page.evaluate(() => window.desktop.threadUi.list());
    expect(metadata).toContainEqual(expect.objectContaining({ pinned: true }));
  } finally {
    await application.close();
    await rm(userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
