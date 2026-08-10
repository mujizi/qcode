import { expect, test, _electron as electron, type ElectronApplication, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, resolve } from "node:path";
import type { CodexEvent } from "@shared/types";

const workspace = resolve(import.meta.dirname, "../..");
const fixtureSource = resolve(workspace, "acceptance/fixtures/project");
const evidenceRoot = resolve(process.env.CODEX_ACCEPTANCE_EVIDENCE_DIR || resolve(workspace, "acceptance/evidence"));
const useNativeAuth = process.env.CODEX_ACCEPTANCE_USE_CHATGPT === "1";
const hasLiveAuth = Boolean(process.env.OPENROUTER_API_KEY) || useNativeAuth;
const expectedModel = useNativeAuth ? (process.env.CODEX_MODEL || "gpt-5.6-sol") : "openai/gpt-5.6-luna";

type RunningApp = { application: ElectronApplication; page: Page; project: string; root: string };

test.skip(!hasLiveAuth, "请设置 OPENROUTER_API_KEY，或显式设置 CODEX_ACCEPTANCE_USE_CHATGPT=1 复用本机 Codex 登录态。");
test.setTimeout(25 * 60_000);

async function primarySkill(name: "presentations" | "pdf"): Promise<string> {
  const cache = resolve(homedir(), ".codex/plugins/cache/openai-primary-runtime", name);
  const versions = (await readdir(cache, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort().reverse();
  for (const version of versions) {
    const path = resolve(cache, version, "skills", name);
    if (await stat(resolve(path, "SKILL.md")).then(() => true).catch(() => false)) return path;
  }
  throw new Error(`Installed primary-runtime ${name} skill not found under ${cache}`);
}

async function launchApp(label: string): Promise<RunningApp> {
  const root = await mkdtemp(resolve(tmpdir(), `codex-files-${label}-`));
  const userData = resolve(root, "user-data");
  const codexHome = resolve(root, "codex-home");
  const project = resolve(root, "project");
  await Promise.all([mkdir(userData, { recursive: true }), mkdir(codexHome, { recursive: true }), cp(fixtureSource, project, { recursive: true })]);
  const skillRoot = resolve(project, ".agents/skills");
  await mkdir(skillRoot, { recursive: true });
  await Promise.all([
    symlink(await primarySkill("presentations"), resolve(skillRoot, "presentations-runtime")),
    symlink(await primarySkill("pdf"), resolve(skillRoot, "pdf-runtime"))
  ]);
  await writeFile(resolve(codexHome, "config.toml"), "", "utf8");
  if (useNativeAuth) await symlink(resolve(homedir(), ".codex/auth.json"), resolve(codexHome, "auth.json"));
  const application = await electron.launch({
    args: [resolve(workspace, "desktop-app/out/main/index.js")],
    env: {
      ...process.env,
      CODEX_USER_DATA_DIR: userData,
      CODEX_E2E_PROJECT: project,
      CODEX_HOME: codexHome,
      ...(useNativeAuth ? { CODEX_USE_NATIVE_AUTH: "1", CODEX_MODEL: expectedModel } : {})
    }
  });
  const page = await application.firstWindow();
  page.on("pageerror", (error) => console.log(`[renderer:error] ${error.message}`));
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.getByTestId("composer")).toBeEnabled({ timeout: 30_000 });
  return { application, page, project, root };
}

async function closeApp(app: RunningApp): Promise<void> {
  await app.application.close().catch(() => undefined);
  await rm(app.root, { recursive: true, force: true });
}

async function addFiles(page: Page, paths: string[]): Promise<void> {
  await page.getByTestId("attachment-input").setInputFiles(paths);
  await expect(page.locator(".attachment-chip")).toHaveCount(paths.length, { timeout: 30_000 });
}

async function send(page: Page, prompt: string): Promise<void> {
  const previous = await page.locator(".user-message").count();
  await page.getByTestId("composer").fill(prompt);
  await page.getByTestId("composer").press("Enter");
  await expect.poll(() => page.locator(".user-message").count(), { timeout: 60_000 }).toBeGreaterThan(previous);
  await expect(page.locator(".thinking-row")).toBeVisible({ timeout: 60_000 });
}

async function waitForCompletion(page: Page): Promise<void> {
  const deadline = Date.now() + 12 * 60_000;
  while (Date.now() < deadline) {
    const request = page.locator(".request-card").last();
    if (await request.isVisible().catch(() => false)) await request.locator(".primary-button").click({ timeout: 1_000 }).catch(() => undefined);
    if (!(await page.locator(".thinking-row").isVisible().catch(() => false))) return;
    await page.waitForTimeout(750);
  }
  throw new Error("File editing turn did not complete within 12 minutes");
}

async function capture(app: RunningApp, name: string): Promise<void> {
  const screenshots = resolve(evidenceRoot, "screenshots");
  const events = resolve(evidenceRoot, "events");
  await Promise.all([mkdir(screenshots, { recursive: true }), mkdir(events, { recursive: true })]);
  await app.page.screenshot({ path: resolve(screenshots, `${name}.png`), fullPage: true });
  const log = await app.page.evaluate(() => window.desktop.evidence());
  await writeFile(resolve(events, `${name}.json`), `${JSON.stringify(log, null, 2)}\n`, "utf8");
}

test("真实图片与普通文件输入使用 localImage/mention 协议", async () => {
  const app = await launchApp("input");
  try {
    const image = resolve(app.project, "inputs/source-image.png");
    const notes = resolve(app.project, "inputs/source-notes.txt");
    await addFiles(app.page, [image, notes]);
    await expect(app.page.locator('.attachment-chip[data-kind="image"] img')).toBeVisible();
    await capture(app, "attachments-image-file-ready");
    await send(app.page, "请检查图片并读取文本文件。最终回复必须原样包含 IMAGE INPUT ACCEPTED 和 GENERAL_FILE_ACCEPTED。");
    await waitForCompletion(app.page);
    await expect(app.page.locator(".agent-message").last()).toContainText("IMAGE INPUT ACCEPTED");
    await expect(app.page.locator(".agent-message").last()).toContainText("GENERAL_FILE_ACCEPTED");
    const evidence = await app.page.evaluate(() => window.desktop.evidence());
    const request = evidence.findLast((event) => event.direction === "client" && "method" in event.message && event.message.method === "turn/start");
    const input = ((request?.message as { params?: { input?: Array<{ type?: string; path?: string }> } }).params?.input ?? []);
    expect(input.some((entry) => entry.type === "localImage" && entry.path === image)).toBe(true);
    expect(input.some((entry) => entry.type === "mention" && entry.path === notes)).toBe(true);
    await capture(app, "attachments-image-file-complete");
  } finally {
    await closeApp(app);
  }
});

test("真实 PPTX 附件通过官方 Presentations 技能编辑并渲染验收", async () => {
  const app = await launchApp("pptx");
  try {
    const source = resolve(app.project, "inputs/source-deck.pptx");
    const output = resolve(app.project, "output/edited-acceptance.pptx");
    await addFiles(app.page, [source]);
    await expect(app.page.getByLabel("选择 Skill").locator("option:checked")).toContainText("Presentations");
    await capture(app, "attachment-pptx-ready");
    await send(app.page, `请编辑已附加的现有 PPTX，并把新副本精确保存到 ${output}。将 ORIGINAL DECK TITLE 替换为 EDITED DECK ACCEPTED，保留另一行文字和原始布局。完整遵循已选择的 Presentations Skill，包括编辑前后检查与渲染。`);
    await waitForCompletion(app.page);
    await expect.poll(() => stat(output).then((info) => info.size).catch(() => 0), { timeout: 30_000 }).toBeGreaterThan(1000);
    const slideXml = execFileSync("unzip", ["-p", output, "ppt/slides/slide1.xml"], { encoding: "utf8" });
    expect(slideXml).toContain("EDITED DECK ACCEPTED");
    expect(slideXml).toContain("PRESERVE THIS LINE AND THE ORIGINAL LAYOUT");
    expect(slideXml).not.toContain("ORIGINAL DECK TITLE");
    const skill = await primarySkill("presentations");
    const python = resolve(homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3");
    execFileSync(python, [resolve(skill, "container_tools/render_slides.py"), output], { stdio: "pipe" });
    execFileSync(python, [resolve(skill, "container_tools/slides_test.py"), output], { stdio: "pipe" });
    const rendered = resolve(app.project, "output/edited-acceptance/slide-1.png");
    await cp(rendered, resolve(evidenceRoot, "screenshots/pptx-output-render.png"));
    const artifact = app.page.getByTestId("artifact-card").filter({ hasText: basename(output) });
    await expect(artifact).toBeVisible();
    await artifact.scrollIntoViewIfNeeded();
    await capture(app, "attachment-pptx-complete");
    const evidence = await app.page.evaluate(() => window.desktop.evidence());
    const durationMs = completedTurnDuration(evidence);
    await writeFile(resolve(evidenceRoot, "pptx-structure.json"), `${JSON.stringify({ output, bytes: (await stat(output)).size, requiredText: ["EDITED DECK ACCEPTED", "PRESERVE THIS LINE AND THE ORIGINAL LAYOUT"], overflowCheck: "passed", rendered, durationMs }, null, 2)}\n`, "utf8");
  } finally {
    await closeApp(app);
  }
});

test("真实 PDF 附件通过官方 PDF 技能编辑并用 Poppler 验收", async () => {
  const app = await launchApp("pdf");
  try {
    const source = resolve(app.project, "inputs/source-document.pdf");
    const output = resolve(app.project, "output/edited-acceptance.pdf");
    await addFiles(app.page, [source]);
    await expect(app.page.getByLabel("选择 Skill").locator("option:checked")).toContainText("pdf");
    await capture(app, "attachment-pdf-ready");
    await send(app.page, `请编辑已附加的 PDF，并把新副本精确保存到 ${output}。将 ORIGINAL PDF TITLE 替换为 EDITED PDF ACCEPTED，保留另一行文字、A4 页面尺寸和单页结构。完整遵循已选择的 PDF Skill，并渲染最终 PDF 进行视觉验证。`);
    await waitForCompletion(app.page);
    await expect.poll(() => stat(output).then((info) => info.size).catch(() => 0), { timeout: 30_000 }).toBeGreaterThan(1000);
    const text = execFileSync("/opt/homebrew/bin/pdftotext", [output, "-"], { encoding: "utf8" });
    const info = execFileSync("/opt/homebrew/bin/pdfinfo", [output], { encoding: "utf8" });
    expect(text).toContain("EDITED PDF ACCEPTED");
    expect(text).toContain("PRESERVE THIS PDF LINE AND PAGE GEOMETRY");
    expect(text).not.toContain("ORIGINAL PDF TITLE");
    expect(info).toMatch(/Pages:\s+1/);
    expect(info).toMatch(/Page size:\s+595(?:\.\d+)? x 841(?:\.\d+)? pts \(A4\)/);
    const prefix = resolve(app.project, "output/edited-acceptance-render");
    execFileSync("/opt/homebrew/bin/pdftoppm", ["-png", "-r", "120", output, prefix], { stdio: "pipe" });
    const rendered = `${prefix}-1.png`;
    await cp(rendered, resolve(evidenceRoot, "screenshots/pdf-output-render.png"));
    const artifact = app.page.getByTestId("artifact-card").filter({ hasText: basename(output) });
    await expect(artifact).toBeVisible();
    await artifact.scrollIntoViewIfNeeded();
    await capture(app, "attachment-pdf-complete");
    const evidence = await app.page.evaluate(() => window.desktop.evidence());
    const commands = evidence.flatMap((event) => {
      if (!("params" in event.message)) return [];
      const item = event.message.params?.item as { type?: string; command?: string } | undefined;
      return item?.type === "commandExecution" && typeof item.command === "string" ? [item.command] : [];
    }).join("\n");
    expect(commands).not.toMatch(/pip install|uv venv/);
    const durationMs = completedTurnDuration(evidence);
    await writeFile(resolve(evidenceRoot, "pdf-structure.json"), `${JSON.stringify({ output, bytes: (await stat(output)).size, pages: 1, pageSize: "A4", requiredText: ["EDITED PDF ACCEPTED", "PRESERVE THIS PDF LINE AND PAGE GEOMETRY"], rendered, bundledDependencies: "used-without-install", durationMs }, null, 2)}\n`, "utf8");
  } finally {
    await closeApp(app);
  }
});

function completedTurnDuration(evidence: CodexEvent[]): number | null {
  const events = evidence as unknown as Array<{ message: { method?: string; params?: { turn?: { durationMs?: number | null } } } }>;
  return events.findLast((event) => event.message.method === "turn/completed")?.message.params?.turn?.durationMs ?? null;
}
