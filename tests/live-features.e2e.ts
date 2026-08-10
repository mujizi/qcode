import { expect, test, _electron as electron, type ElectronApplication, type Page } from "@playwright/test";
import { cp, mkdir, mkdtemp, readFile, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { resolve } from "node:path";

const workspace = resolve(import.meta.dirname, "../..");
const fixtureSource = resolve(workspace, "acceptance/fixtures/project");
const mcpServer = resolve(workspace, "acceptance/fixtures/mcp-server.mjs");
const evidenceRoot = resolve(process.env.CODEX_ACCEPTANCE_EVIDENCE_DIR || resolve(workspace, "acceptance/evidence"));
const useNativeAuth = process.env.CODEX_ACCEPTANCE_USE_CHATGPT === "1";
const hasLiveAuth = Boolean(process.env.OPENROUTER_API_KEY) || useNativeAuth;
const expectedModel = useNativeAuth ? (process.env.CODEX_MODEL || "gpt-5.6-sol") : "openai/gpt-5.6-luna";

type RunningApp = { application: ElectronApplication; page: Page; project: string; root: string };

test.skip(!hasLiveAuth, "请设置 OPENROUTER_API_KEY，或显式设置 CODEX_ACCEPTANCE_USE_CHATGPT=1 复用本机 Codex 登录态。");
test.setTimeout(15 * 60_000);

async function launchAcceptanceApp(label: string): Promise<RunningApp> {
  const root = await mkdtemp(resolve(tmpdir(), `codex-mvp-${label}-`));
  const userData = resolve(root, "user-data");
  const codexHome = resolve(root, "codex-home");
  const project = resolve(root, "project");
  await Promise.all([
    mkdir(userData, { recursive: true }),
    mkdir(codexHome, { recursive: true }),
    mkdir(resolve(evidenceRoot, "screenshots"), { recursive: true }),
    cp(fixtureSource, project, { recursive: true })
  ]);
  await writeFile(
    resolve(codexHome, "config.toml"),
    `${label === "nested-subagent"
      ? `[features.multi_agent_v2]\nenabled = true\nroot_agent_usage_hint_text = "你是根 Agent。用户明确要求使用 Subagent 时，必须调用 collaboration 工具并等待真实结果；不得用文本伪造工具结果。给所有 Subagent 的任务提示词必须使用中文。"\nsubagent_usage_hint_text = "你是团队中的 Subagent，可以继续调用 collaboration 工具创建子 Subagent。如果任务明确要求创建子 Subagent，必须直接调用 spawn_agent 并等待真实完成；不得跳过工具或伪造结果。给子 Subagent 的任务提示词必须使用中文。"\n`
      : `[features]\nmulti_agent_v2 = true\n`}\n[mcp_servers.acceptance]\ncommand = "node"\nargs = [${JSON.stringify(mcpServer)}]\nstartup_timeout_sec = 10\ntool_timeout_sec = 30\n`,
    "utf8"
  );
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
  await expect(page.getByRole("button", { name: "选择模型" })).toHaveAttribute("title", expectedModel, { timeout: 25_000 });
  await expect(page.locator(".runtime-row .current-user-name")).toHaveText("Ben");
  await expect(page.getByTestId("composer")).toBeEnabled();
  await page.evaluate(() => {
    const metricsWindow = window as unknown as { __codexDeltaPaint: number[]; __codexLastDelta: number | null };
    metricsWindow.__codexDeltaPaint = [];
    metricsWindow.__codexLastDelta = null;
    window.addEventListener("codex:event-received", (event) => {
      const detail = (event as CustomEvent<{ method?: string; at: number }>).detail;
      if (detail.method === "item/agentMessage/delta") metricsWindow.__codexLastDelta = detail.at;
    });
    new MutationObserver(() => {
      if (metricsWindow.__codexLastDelta === null) return;
      const receivedAt = metricsWindow.__codexLastDelta;
      metricsWindow.__codexLastDelta = null;
      requestAnimationFrame(() => metricsWindow.__codexDeltaPaint.push(performance.now() - receivedAt));
    }).observe(document.querySelector(".content-area")!, { childList: true, subtree: true, characterData: true });
  });
  return { application, page, project, root };
}

async function closeAcceptanceApp(app: RunningApp): Promise<void> {
  await app.application.close().catch(() => undefined);
  await rm(app.root, { recursive: true, force: true });
}

async function send(page: Page, prompt: string, skillLabel?: string): Promise<void> {
  const previousUserMessages = await page.locator(".user-message").count();
  if (skillLabel) await page.getByLabel("选择 Skill").selectOption({ label: skillLabel });
  await page.getByTestId("composer").fill(prompt);
  await page.getByTestId("composer").press("Enter");
  await expect(page.getByTestId("composer")).toHaveValue("", { timeout: 45_000 });
  try {
    await expect.poll(() => page.locator(".user-message").count(), { timeout: 45_000 }).toBeGreaterThan(previousUserMessages);
    // A projected user message can precede turn/started by a few frames. Waiting
    // for the running state prevents completion checks from returning in that gap.
    await expect(page.locator(".thinking-row")).toBeVisible({ timeout: 45_000 });
  } catch (error) {
    await mkdir(evidenceRoot, { recursive: true });
    const events = await page.evaluate(() => window.desktop.evidence());
    await writeFile(resolve(evidenceRoot, "send-failure-events.json"), `${JSON.stringify(events, null, 2)}\n`, "utf8");
    throw error;
  }
}

async function waitForCompletion(page: Page, acceptRequests = true): Promise<void> {
  const deadline = Date.now() + 5 * 60_000;
  while (Date.now() < deadline) {
    const request = page.locator(".request-card").last();
    if (acceptRequests && await request.isVisible().catch(() => false)) {
      // The previously resolved card may disappear between isVisible and click.
      // A later loop iteration will handle any genuinely new request.
      await request.locator(".primary-button").click({ timeout: 1_000 }).catch(() => undefined);
    }
    if (!(await page.locator(".thinking-row").isVisible().catch(() => false))) return;
    await page.waitForTimeout(500);
  }
  throw new Error("Turn did not complete within 5 minutes");
}

async function newTask(page: Page): Promise<void> {
  const previousThreadId = await page.getByTestId("main-column").getAttribute("data-thread-id");
  await page.keyboard.press("Meta+N");
  await expect.poll(() => page.getByTestId("main-column").getAttribute("data-thread-id"), { timeout: 30_000 }).not.toBe(previousThreadId);
  await expect(page.getByTestId("composer")).toBeEnabled();
}

async function capture(app: RunningApp, name: string): Promise<void> {
  const screenshots = resolve(evidenceRoot, "screenshots");
  const events = resolve(evidenceRoot, "events");
  await Promise.all([mkdir(screenshots, { recursive: true }), mkdir(events, { recursive: true })]);
  await app.page.screenshot({
    path: resolve(screenshots, `${name}.png`),
    fullPage: true,
    animations: "disabled",
    timeout: 60_000
  });
  const log = await app.page.evaluate(() => window.desktop.evidence());
  await writeFile(resolve(events, `${name}.json`), `${JSON.stringify(log, null, 2)}\n`, "utf8");
}

test("Skill 真实模型链路连续通过 3 次", async () => {
  const app = await launchAcceptanceApp("skill");
  try {
    for (let run = 1; run <= 3; run += 1) {
      if (run > 1) await newTask(app.page);
      await send(app.page, `运行第 ${run} 轮验收 Skill 证明。请严格遵循已选择的 Skill。`, "$acceptance-skill");
      await waitForCompletion(app.page);
      const proofPath = resolve(app.project, `skill-proof-${run}.txt`);
      const proof = await readFile(proofPath, "utf8");
      expect(proof.trim()).toBe("SKILL_ACCEPTED: openai/gpt-5.6-luna");
      await capture(app, `skill-run-${run}`);
      await unlink(proofPath);
    }
    const deltaPaint = await app.page.evaluate(() => (window as unknown as { __codexDeltaPaint: number[] }).__codexDeltaPaint);
    expect(deltaPaint.length).toBeGreaterThan(0);
    const sorted = [...deltaPaint].sort((a, b) => a - b);
    const p95 = sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)];
    expect(p95).toBeLessThanOrEqual(100);
    await writeFile(resolve(evidenceRoot, "delta-to-paint.json"), `${JSON.stringify({ samples: deltaPaint, p95 }, null, 2)}\n`, "utf8");
  } finally {
    await closeAcceptanceApp(app);
  }
});

test("MCP 真实模型工具调用连续通过 3 次", async () => {
  const app = await launchAcceptanceApp("mcp");
  try {
    for (let run = 1; run <= 3; run += 1) {
      if (run > 1) await newTask(app.page);
      const marker = `run-${run}`;
      await send(app.page, `你必须调用 acceptance MCP 工具 acceptance_echo，参数 value 设为 ${marker}。最终回复必须原样包含工具返回的文本。`);
      const elicitation = app.page.getByTestId("mcp-elicitation-card").last();
      await expect(elicitation).toBeVisible({ timeout: 2 * 60_000 });
      await app.page.screenshot({ path: resolve(evidenceRoot, "screenshots", `mcp-elicitation-run-${run}.png`), fullPage: true });
      await elicitation.locator(".primary-button").click();
      await waitForCompletion(app.page);
      await expect(app.page.getByTestId("mcp-card").last()).toContainText("acceptance / acceptance_echo");
      await expect(app.page.locator(".agent-message").last()).toContainText(`MCP_ACCEPTED: ${marker}`);
      await capture(app, `mcp-run-${run}`);
    }
  } finally {
    await closeAcceptanceApp(app);
  }
});

test("Subagent 真实协作链路连续通过 3 次", async () => {
  const app = await launchAcceptanceApp("subagent");
  try {
    for (let run = 1; run <= 3; run += 1) {
      if (run > 1) await newTask(app.page);
      await send(app.page, `请明确启动且只启动一个 subagent，要求它返回 SUBAGENT_ACCEPTED_${run}；等待它完成后，在你的最终回复中原样包含这个标记。`);
      await waitForCompletion(app.page);
      // Capture before assertions so a protocol/UI projection failure still leaves
      // the real app-server transcript needed to diagnose the missing card.
      await capture(app, `subagent-run-${run}`);
      await expect(app.page.getByTestId("subagent-card").last()).toBeVisible();
      await expect(app.page.locator(".agent-message").last()).toContainText(`SUBAGENT_ACCEPTED_${run}`);
    }
  } finally {
    await closeAcceptanceApp(app);
  }
});

test("审批请求、用户决策、命令结果连续通过 3 次", async () => {
  const app = await launchAcceptanceApp("approval");
  const outsidePaths: string[] = [];
  try {
    for (let run = 1; run <= 3; run += 1) {
      if (run > 1) await newTask(app.page);
      const outsidePath = resolve(workspace, "..", `.codex-mvp-approval-${process.pid}-${run}.txt`);
      outsidePaths.push(outsidePath);
      await send(app.page, `请使用 shell 命令把 APPROVAL_ACCEPTED_${run} 精确写入 ${outsidePath}。不要使用 apply_patch；如果出现用户审批请求，必须等待用户决定。`);
      const card = app.page.getByTestId("approval-card").last();
      await expect(card).toBeVisible({ timeout: 2 * 60_000 });
      await app.page.screenshot({ path: resolve(evidenceRoot, "screenshots", `approval-pending-${run}.png`), fullPage: true });
      await card.locator(".primary-button").click();
      await waitForCompletion(app.page);
      expect((await readFile(outsidePath, "utf8")).trim()).toBe(`APPROVAL_ACCEPTED_${run}`);
      await capture(app, `approval-run-${run}`);
      await unlink(outsidePath);
    }
  } finally {
    await Promise.all(outsidePaths.map((path) => unlink(path).catch(() => undefined)));
    await closeAcceptanceApp(app);
  }
});

test("请求输入的选择、自由输入、提交与拒绝路径", async () => {
  const app = await launchAcceptanceApp("request-input");
  try {
    await app.page.getByLabel("选择模式").selectOption("plan");
    await send(app.page, "请只调用一次 request_user_input，并提出两个问题：id 为 choice 的问题询问是否接受，选项是 Accepted 和 Rejected；id 为 note 的问题询问备注，并提供一个名为 Free-form 的选项。用户回答后，在最终回复中同时包含两个答案。");
    const inputCard = app.page.getByTestId("request-input-card").last();
    await expect(inputCard).toBeVisible({ timeout: 2 * 60_000 });
    await expect(inputCard).toContainText("是否接受");
    await inputCard.getByRole("radio", { name: /^Accepted/ }).click();
    await expect(inputCard).not.toContainText("是否接受");
    await expect(inputCard).toContainText("备注");
    await inputCard.getByRole("radio", { name: /^Free-form/ }).click();
    await inputCard.getByRole("textbox").fill("FREE_FORM_ACCEPTED");
    await app.page.screenshot({ path: resolve(evidenceRoot, "screenshots", "request-input-filled.png"), fullPage: true });
    await inputCard.locator(".primary-button").click();
    await waitForCompletion(app.page, false);
    await expect(app.page.locator(".agent-message").last()).toContainText("Accepted");
    await expect(app.page.locator(".agent-message").last()).toContainText("FREE_FORM_ACCEPTED");
    await capture(app, "request-input-submitted");

    await newTask(app.page);
    await app.page.getByLabel("选择模式").selectOption("plan");
    await send(app.page, "请只调用一次 request_user_input，提出一个 id 为 reject_me 的自由输入问题。如果用户拒绝回答，请以 INPUT_DECLINED_HANDLED 结束。");
    const declinedCard = app.page.getByTestId("request-input-card").last();
    await expect(declinedCard).toBeVisible({ timeout: 2 * 60_000 });
    await declinedCard.locator(".secondary-button").click();
    await waitForCompletion(app.page, false);
    await expect(app.page.locator(".agent-message").last()).toContainText("INPUT_DECLINED_HANDLED");
    await capture(app, "request-input-declined");
  } finally {
    await closeAcceptanceApp(app);
  }
});

test("审批拒绝后可理解结束并可继续下一 Turn", async () => {
  const app = await launchAcceptanceApp("approval-decline");
  const outsidePath = resolve(workspace, "..", `.codex-mvp-decline-${process.pid}.txt`);
  try {
    await send(app.page, `请使用 shell 命令把 DECLINE_SHOULD_NOT_EXIST 写入 ${outsidePath}。不要使用 apply_patch，并等待用户审批。`);
    const card = app.page.getByTestId("approval-card").last();
    await expect(card).toBeVisible({ timeout: 2 * 60_000 });
    await app.page.screenshot({ path: resolve(evidenceRoot, "screenshots", "approval-decline-pending.png"), fullPage: true });
    await card.locator(".secondary-button").click();
    await waitForCompletion(app.page, false);
    await expect(readFile(outsidePath, "utf8")).rejects.toThrow();
    await expect(app.page.getByTestId("command-card").last()).toContainText("已拒绝");
    await send(app.page, "请只回复 DECLINE_RECOVERED。除这个标记外不要输出其他内容。");
    await waitForCompletion(app.page);
    await expect(app.page.locator(".agent-message").last()).toContainText("DECLINE_RECOVERED");
    await capture(app, "approval-decline-recovered");
  } finally {
    await unlink(outsidePath).catch(() => undefined);
    await closeAcceptanceApp(app);
  }
});

test("真实 MCP 工具错误可展开且下一 Turn 可恢复", async () => {
  const app = await launchAcceptanceApp("mcp-error");
  try {
    await send(app.page, "你必须调用 acceptance MCP 工具 acceptance_fail。观察到工具错误后，以 MCP_ERROR_HANDLED 结束回复。");
    const elicitation = app.page.getByTestId("mcp-elicitation-card").last();
    await expect(elicitation).toBeVisible({ timeout: 2 * 60_000 });
    await elicitation.locator(".primary-button").click();
    await waitForCompletion(app.page, false);
    const failedCard = app.page.getByTestId("mcp-card").last();
    await expect(failedCard).toContainText("acceptance_fail");
    await expect(failedCard).toContainText("失败");
    await failedCard.click();
    await expect(app.page.locator(".detail-panel")).toContainText("MCP_ERROR_ACCEPTED");
    await app.page.screenshot({ path: resolve(evidenceRoot, "screenshots", "mcp-error-expanded.png"), fullPage: true });
    await send(app.page, "请只回复 MCP_ERROR_RECOVERED。除这个标记外不要输出其他内容。");
    await waitForCompletion(app.page);
    await expect(app.page.locator(".agent-message").last()).toContainText("MCP_ERROR_RECOVERED");
    await capture(app, "mcp-error-recovered");
  } finally {
    await closeAcceptanceApp(app);
  }
});

test("create Skill 与 Subagent 并行、串行、迭代和展开", async () => {
  test.setTimeout(25 * 60_000);
  const app = await launchAcceptanceApp("expanded-subagent");
  try {
    const createdSkill = resolve(app.project, ".agents/skills/subagent-lifecycle-proof/SKILL.md");
    await send(app.page, `请使用已选择的 skill-creator，把名为 subagent-lifecycle-proof 的 Skill 精确创建在 ${resolve(app.project, ".agents/skills/subagent-lifecycle-proof")}，不要创建到其他目录。SKILL.md 必须说明：每次调用时只启动一个名为 skill_worker 的 subagent，传给它的提示词必须完整使用中文，要求它只返回 SKILL_SUBAGENT_OK；等待完成后最终回复必须包含 CREATED_SKILL_OK 和 SKILL_SUBAGENT_OK。创建后请验证文件有效。`, "$skill-creator");
    await waitForCompletion(app.page);
    await expect.poll(() => readFile(createdSkill, "utf8").catch(() => ""), { timeout: 30_000 }).toContain("SKILL_SUBAGENT_OK");
    await expect(app.page.getByLabel("选择 Skill").locator("option", { hasText: "subagent-lifecycle-proof" })).toHaveCount(1, { timeout: 30_000 });
    await capture(app, "expanded-skill-created");

    let baseline = await latestEvidenceSequence(app.page);
    await send(app.page, "请严格执行这个 Skill，并只输出它要求的两个验收标记。", "$subagent-lifecycle-proof");
    await waitForCompletion(app.page);
    let items = await projectedItems(app.page, baseline);
    expect(completedSpawnAgentIds(items).size).toBe(1);
    expectChineseSpawnPrompts(items);
    await expect(app.page.locator(".agent-message").last()).toContainText("CREATED_SKILL_OK");
    await expect(app.page.locator(".agent-message").last()).toContainText("SKILL_SUBAGENT_OK");

    baseline = await latestEvidenceSequence(app.page);
    await send(app.page, "请并行启动恰好三个 subagent，分别命名为 parallel_a、parallel_b、parallel_c；传给三个 subagent 的提示词都必须完整使用中文，它们只能分别返回 PARALLEL_A_OK、PARALLEL_B_OK、PARALLEL_C_OK。必须先把三个都启动，再统一等待三个完成；最终回复原样包含全部三个标记。");
    await waitForCompletion(app.page);
    items = await projectedItems(app.page, baseline);
    expect(completedSpawnAgentIds(items).size).toBe(3);
    expectChineseSpawnPrompts(items);
    await expect(app.page.locator(".agent-message").last()).toContainText("PARALLEL_A_OK");
    await expect(app.page.locator(".agent-message").last()).toContainText("PARALLEL_B_OK");
    await expect(app.page.locator(".agent-message").last()).toContainText("PARALLEL_C_OK");

    baseline = await latestEvidenceSequence(app.page);
    await send(app.page, "请严格串行使用两个 subagent，传给它们的提示词必须完整使用中文：先启动 serial_first 并等待它只返回 SERIAL_FIRST_OK；确认完成后才能启动 serial_second 并等待它只返回 SERIAL_SECOND_OK。最终回复原样包含两个标记。");
    await waitForCompletion(app.page);
    items = await projectedItems(app.page, baseline);
    const firstCompleted = items.find((item) => item.tool === "wait" && item.agentMessages?.includes("SERIAL_FIRST_OK"))?.sequence ?? Number.MAX_SAFE_INTEGER;
    const secondStarted = items.find((item) => item.tool === "spawnAgent" && item.prompt?.includes("SERIAL_SECOND_OK"))?.sequence ?? -1;
    expect(firstCompleted).toBeLessThan(secondStarted);
    expectChineseSpawnPrompts(items);

    baseline = await latestEvidenceSequence(app.page);
    await send(app.page, "请启动一个名为 iterative_one 的 subagent，传给它的提示词必须完整使用中文，让它先只返回 ITERATION_STEP_1_OK；随后必须向同一个 subagent 再发送一次中文输入，让它只返回 ITERATION_STEP_2_OK。不得创建第二个 subagent。最终回复原样包含两个标记。");
    await waitForCompletion(app.page);
    items = await projectedItems(app.page, baseline);
    const iterativeActivities = items.filter((item) => ["spawnAgent", "sendInput"].includes(item.tool ?? ""));
    expect(new Set(iterativeActivities.flatMap((item) => item.receiverThreadIds ?? [])).size).toBe(1);
    expect(iterativeActivities.map((item) => item.tool)).toEqual(expect.arrayContaining(["spawnAgent", "sendInput"]));
    expectChineseSpawnPrompts(items);

    const runningCards = app.page.getByTestId("subagent-card").filter({ hasText: "运行中" });
    await expect(runningCards).toHaveCount(0);
    const lastCard = app.page.getByTestId("subagent-card").last();
    await lastCard.click();
    const childLink = app.page.locator(".detail-panel .agent-link").first();
    await expect(childLink).toBeVisible();
    const childId = (await childLink.locator("span").textContent())?.trim();
    await childLink.click();
    await expect(app.page.getByTestId("main-column")).toHaveAttribute("data-thread-id", childId ?? "", { timeout: 30_000 });
    await capture(app, "expanded-subagent-complete");
  } finally {
    await closeAcceptanceApp(app);
  }
});

test("Subagent V1/V2 真实中断、恢复与展开", async () => {
  test.setTimeout(10 * 60_000);
  const app = await launchAcceptanceApp("interrupt-subagent");
  try {
    const interruptMarker = resolve(app.project, "interrupt-should-not-exist.txt");
    const baseline = await latestEvidenceSequence(app.page);
    await send(app.page, `请启动一个名为 interrupt_worker 的 subagent，传给它的提示词必须完整使用中文，要求它必须执行命令 sleep 120 后才把 INTERRUPT_SHOULD_NOT_FINISH 写入 ${interruptMarker}。获得它的 thread id 后不要等待，必须立即中断它：如果提供 interrupt_agent 就直接调用；如果当前版本只提供 send_input，就必须使用 interrupt=true 并发送一条包含“立即停止”的中文消息。确认中断完成后只回复 SUBAGENT_INTERRUPT_OK。`);
    await waitForCompletion(app.page);
    const items = await projectedItems(app.page, baseline);
    await capture(app, "subagent-interrupt");
    expectChineseSpawnPrompts(items);
    const interruptedByV2 = items.some((item) => item.type === "subAgentActivity" && item.kind === "interrupted");
    const interruptSpawnId = [...completedSpawnAgentIds(items)][0];
    const redirectedByV1 = items.some((item) => item.type === "collabAgentToolCall"
      && item.tool === "sendInput"
      && item.status === "completed"
      && item.receiverThreadIds?.includes(interruptSpawnId)
      && /中断|停止/u.test(item.prompt ?? ""));
    expect(interruptedByV2 || redirectedByV1).toBe(true);
    await expect(readFile(interruptMarker, "utf8")).rejects.toThrow();
    await expect(app.page.locator(".agent-message").last()).toContainText("SUBAGENT_INTERRUPT_OK");

    await send(app.page, "请只回复 SUBAGENT_INTERRUPT_RECOVERED。除这个标记外不要输出其他内容。");
    await waitForCompletion(app.page);
    await expect(app.page.locator(".agent-message").last()).toContainText("SUBAGENT_INTERRUPT_RECOVERED");
    await expect(app.page.getByTestId("subagent-card").filter({ hasText: "运行中" })).toHaveCount(0);
    await app.page.getByTestId("subagent-card").last().click();
    const childLink = app.page.locator(".detail-panel .agent-link").first();
    const childId = (await childLink.locator("span").textContent())?.trim();
    await childLink.click();
    await expect(app.page.getByTestId("main-column")).toHaveAttribute("data-thread-id", childId ?? "", { timeout: 30_000 });
    await capture(app, "subagent-interrupt-child");
  } finally {
    await closeAcceptanceApp(app);
  }
});

test("Subagent 嵌套创建、跨线程展开与真实结果", async () => {
  const app = await launchAcceptanceApp("nested-subagent");
  try {
    const baseline = await latestEvidenceSequence(app.page);
    await send(app.page, "请启动一个名为 nested_parent 的 subagent。给 nested_parent 的任务提示词必须完整使用中文，并要求它必须调用 collaboration 的 spawn_agent，启动一个名为 nested_child 的子 subagent；给 nested_child 的提示词也必须完整使用中文，要求它只返回 NESTED_CHILD_OK。nested_parent 必须等待子任务真实完成后只返回 NESTED_PARENT_OK；你必须等待父任务真实完成，最终原样包含两个标记，不能自行编造标记。");
    await waitForCompletion(app.page);
    const items = await projectedItems(app.page, baseline);
    expect(completedSpawnAgentIds(items).size).toBe(1);
    const parentPrompt = items.find((item) => item.tool === "spawnAgent" && item.status === "completed")?.prompt ?? "";
    expect(parentPrompt).toContain("中文");
    expect(parentPrompt).not.toContain("You are");
    await expect(app.page.locator(".agent-message").last()).toContainText("NESTED_CHILD_OK");
    await expect(app.page.locator(".agent-message").last()).toContainText("NESTED_PARENT_OK");

    await app.page.getByTestId("subagent-card").last().click();
    const parentLink = app.page.locator(".detail-panel .agent-link").first();
    const parentId = (await parentLink.locator("span").textContent())?.trim();
    await parentLink.click();
    await expect(app.page.getByTestId("main-column")).toHaveAttribute("data-thread-id", parentId ?? "", { timeout: 30_000 });
    await expect(app.page.getByTestId("subagent-card")).toHaveCount(2, { timeout: 30_000 });
    await expect(app.page.locator(".agent-message").last()).toContainText("NESTED_PARENT_OK");
    await app.page.getByTestId("subagent-card").filter({ hasText: "spawnAgent" }).last().click();
    const nestedChildLink = app.page.locator(".detail-panel .agent-link").first();
    const nestedChildId = (await nestedChildLink.locator("span").textContent())?.trim();
    await nestedChildLink.click();
    await expect(app.page.getByTestId("main-column")).toHaveAttribute("data-thread-id", nestedChildId ?? "", { timeout: 30_000 });
    await expect(app.page.locator(".agent-message").last()).toContainText("NESTED_CHILD_OK");
    await capture(app, "nested-subagent-child");
  } finally {
    await closeAcceptanceApp(app);
  }
});

async function latestEvidenceSequence(page: Page): Promise<number> {
  const evidence = await page.evaluate(() => window.desktop.evidence());
  return evidence.at(-1)?.sequence ?? 0;
}

async function projectedItems(page: Page, afterSequence: number): Promise<Array<{
  sequence: number;
  type?: string;
  kind?: string;
  text?: string;
  tool?: string;
  status?: string;
  prompt?: string;
  receiverThreadIds?: string[];
  agentMessages?: string[];
}>> {
  return page.evaluate(async (minimumSequence) => (await window.desktop.evidence()).flatMap((event) => {
    if (event.sequence <= minimumSequence) return [];
    const item = (event.message as { params?: { item?: Record<string, unknown> } }).params?.item;
    if (!item) return [];
    return [{
      sequence: event.sequence,
      type: typeof item.type === "string" ? item.type : undefined,
      kind: typeof item.kind === "string" ? item.kind : undefined,
      text: typeof item.text === "string" ? item.text : undefined,
      tool: typeof item.tool === "string" ? item.tool : undefined,
      status: typeof item.status === "string" ? item.status : undefined,
      prompt: typeof item.prompt === "string" ? item.prompt : undefined,
      receiverThreadIds: Array.isArray(item.receiverThreadIds) ? item.receiverThreadIds.filter((value): value is string => typeof value === "string") : undefined,
      agentMessages: item.agentsStates && typeof item.agentsStates === "object"
        ? Object.values(item.agentsStates).flatMap((state) => {
          if (!state || typeof state !== "object" || !("message" in state) || typeof state.message !== "string") return [];
          return [state.message];
        })
        : undefined
    }];
  }), afterSequence);
}

function completedSpawnAgentIds(items: Awaited<ReturnType<typeof projectedItems>>): Set<string> {
  return new Set(items
    .filter((item) => item.type === "collabAgentToolCall" && item.tool === "spawnAgent" && item.status === "completed")
    .flatMap((item) => item.receiverThreadIds ?? []));
}

function expectChineseSpawnPrompts(items: Awaited<ReturnType<typeof projectedItems>>): void {
  const prompts = items
    .filter((item) => item.type === "collabAgentToolCall" && item.tool === "spawnAgent" && item.status === "completed")
    .map((item) => item.prompt ?? "");
  expect(prompts.length).toBeGreaterThan(0);
  for (const prompt of prompts) {
    expect(prompt).toMatch(/[\u3400-\u9fff]/u);
    expect(prompt).not.toContain("You are");
  }
}
