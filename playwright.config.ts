import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

const evidenceRoot = resolve(process.env.CODEX_ACCEPTANCE_EVIDENCE_DIR || resolve(import.meta.dirname, "../acceptance/evidence"));
const requestedRepetitions = Number.parseInt(process.env.CODEX_ACCEPTANCE_REPETITIONS ?? "1", 10);
const repeatEach = Number.isFinite(requestedRepetitions) && requestedRepetitions > 0 ? requestedRepetitions : 1;

export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.e2e.ts",
  outputDir: resolve(evidenceRoot, "playwright-results"),
  timeout: 45_000,
  expect: { timeout: 10_000 },
  workers: 1,
  retries: 0,
  repeatEach,
  reporter: [["list"], ["json", { outputFile: resolve(evidenceRoot, "playwright-report.json") }]],
  use: { trace: "retain-on-failure", screenshot: "only-on-failure" }
});
