import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, isAbsolute, join, resolve } from "node:path";
import readline from "node:readline";
import type { CodexEvent, JsonObject, RequestId, RpcMessage, RuntimeInfo } from "../shared/types";
import { providerDefinition, type ModelProviderId, type ProviderConfig } from "../shared/providers";

type PendingRequest = {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  timer: NodeJS.Timeout;
};

const DEFAULT_PROVIDER = "openrouter";

function providerId(value: string | undefined): ModelProviderId {
  const supported = ["qwen", "kimi", "deepseek", "openrouter", "azure-openai", "openai", "gemini"];
  return supported.includes(value ?? "") ? value as ModelProviderId : DEFAULT_PROVIDER;
}

function tomlString(value: string): string {
  return JSON.stringify(value);
}

function runtimeEnvironment(apiKey?: string): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = { ...process.env, LOG_FORMAT: "json" };
  if (apiKey) environment.QCODE_PROVIDER_API_KEY = apiKey;
  else delete environment.QCODE_PROVIDER_API_KEY;
  const root = process.env.CODEX_PRIMARY_RUNTIME_DEPENDENCIES
    || join(homedir(), ".cache", "codex-runtimes", "codex-primary-runtime", "dependencies");
  if (!existsSync(root)) return environment;
  const preferred = [join(root, "python", "bin"), join(root, "node", "bin")];
  const fallbacks = [join(root, "bin", "fallback"), join(root, "bin", "override")];
  environment.PATH = [...preferred, environment.PATH ?? "", ...fallbacks].filter(Boolean).join(delimiter);
  environment.NODE_PATH = [join(root, "node", "node_modules"), environment.NODE_PATH ?? ""].filter(Boolean).join(delimiter);
  return environment;
}

function executableName(): string {
  return process.platform === "win32" ? "codex.exe" : "codex";
}

function resolveCodexBinary(): string {
  const configured = process.env.CODEX_BINARY?.trim();
  if (configured) {
    if (isAbsolute(configured) && existsSync(configured)) return configured;
    const located = locateWithShell(configured);
    return located ?? configured;
  }

  const candidates = [
    ...(typeof process.resourcesPath === "string"
      ? [join(process.resourcesPath, "bin", executableName())]
      : []),
    ...(process.platform === "darwin"
      ? [
          "/Applications/ChatGPT.app/Contents/Resources/codex",
          "/Applications/Codex.app/Contents/Resources/codex",
          "/opt/homebrew/bin/codex",
          "/usr/local/bin/codex",
          join(homedir(), ".local", "bin", "codex")
        ]
      : [])
  ];
  const known = candidates.find(existsSync);
  return known ?? locateWithShell("codex") ?? "codex";
}

function locateWithShell(command: string): string | null {
  if (process.platform === "win32") {
    const result = spawnSync("where.exe", [command], { encoding: "utf8", env: runtimeEnvironment(), timeout: 5_000 });
    return result.status === 0 ? result.stdout.split(/\r?\n/).find((line) => existsSync(line.trim()))?.trim() ?? null : null;
  }
  const shell = process.env.SHELL?.trim();
  if (!shell || !existsSync(shell)) return null;
  const result = spawnSync(shell, ["-lic", `command -v ${JSON.stringify(command)}`], {
    encoding: "utf8",
    env: runtimeEnvironment(),
    timeout: 5_000
  });
  if (result.status !== 0) return null;
  const paths = result.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const located = paths.findLast((path) => existsSync(path));
  return located ? resolve(located) : null;
}

export class AppServerClient extends EventEmitter {
  private child: ChildProcessWithoutNullStreams | null = null;
  private startPromise: Promise<void> | null = null;
  private pending = new Map<RequestId, PendingRequest>();
  private nextId = 1;
  private sequence = 0;
  private evidence: CodexEvent[] = [];
  private runtimeInfo: RuntimeInfo;
  private apiKey: string | undefined;
  private nativeAuth: boolean;
  private provider: ModelProviderId;
  private providerConfig: ProviderConfig;

  constructor(options: { codexBinary?: string } = {}) {
    super();
    const codexBinary = options.codexBinary || resolveCodexBinary();
    this.provider = providerId(process.env.CODEX_MODEL_PROVIDER);
    const definition = providerDefinition(this.provider);
    this.providerConfig = {
      baseUrl: process.env.CODEX_MODEL_BASE_URL || definition.defaultBaseUrl,
      apiVersion: ""
    };
    this.apiKey = process.env.OPENROUTER_API_KEY?.trim() || undefined;
    this.nativeAuth = this.provider === "openai" && !this.apiKey && process.env.CODEX_USE_NATIVE_AUTH === "1";
    const versionResult = spawnSync(codexBinary, ["--version"], { encoding: "utf8", env: runtimeEnvironment() });
    this.runtimeInfo = {
      status: "starting",
      codexBinary,
      codexVersion: versionResult.status === 0 ? versionResult.stdout.trim() : null,
      modelProvider: this.provider,
      model: process.env.CODEX_MODEL || definition.defaultModel,
      baseUrl: this.nativeAuth ? "Codex ChatGPT session" : this.providerConfig.baseUrl,
      hasApiKey: Boolean(this.apiKey),
      authMode: this.apiKey ? "api-key" : this.nativeAuth ? "chatgpt" : "none",
      error: null
    };
  }

  getRuntimeInfo(): RuntimeInfo {
    return { ...this.runtimeInfo };
  }

  getEvidence(): CodexEvent[] {
    return structuredClone(this.evidence);
  }

  setConnection(provider: ModelProviderId, config: ProviderConfig, apiKey: string | null, model?: string | null): void {
    const definition = providerDefinition(provider);
    this.provider = provider;
    this.providerConfig = config;
    this.apiKey = apiKey?.trim() || undefined;
    this.nativeAuth = provider === "openai" && !this.apiKey && process.env.CODEX_USE_NATIVE_AUTH === "1";
    this.runtimeInfo = {
      ...this.runtimeInfo,
      modelProvider: provider,
      model: model || process.env.CODEX_MODEL || definition.defaultModel,
      baseUrl: this.nativeAuth ? "Codex ChatGPT session" : config.baseUrl,
      hasApiKey: Boolean(this.apiKey),
      authMode: this.apiKey ? "api-key" : this.nativeAuth ? "chatgpt" : "none"
    };
  }

  async restartWithConnection(provider: ModelProviderId, config: ProviderConfig, apiKey: string | null, model?: string | null): Promise<void> {
    this.stop();
    this.setConnection(provider, config, apiKey, model);
    this.runtimeInfo = { ...this.runtimeInfo, status: "starting", error: null };
    this.emit("runtime", this.getRuntimeInfo());
    await this.start();
  }

  async start(): Promise<void> {
    if (this.startPromise) return this.startPromise;
    if (this.child) return;

    this.runtimeInfo = { ...this.runtimeInfo, status: "starting", error: null };
    this.emit("runtime", this.getRuntimeInfo());
    const startPromise = this.startInternal();
    this.startPromise = startPromise;
    try {
      await startPromise;
    } finally {
      if (this.startPromise === startPromise) this.startPromise = null;
    }
  }

  private async startInternal(): Promise<void> {
    const { codexBinary, modelProvider, model, baseUrl } = this.runtimeInfo;
    const definition = providerDefinition(this.provider);
    const providerAuthArgs = this.provider === "azure-openai"
      ? [
          "-c",
          `model_providers.${modelProvider}.env_http_headers.api-key=${tomlString("QCODE_PROVIDER_API_KEY")}`,
          ...(this.providerConfig.apiVersion
            ? ["-c", `model_providers.${modelProvider}.query_params.api-version=${tomlString(this.providerConfig.apiVersion)}`]
            : [])
        ]
      : ["-c", `model_providers.${modelProvider}.env_key=${tomlString("QCODE_PROVIDER_API_KEY")}`];
    const args = this.nativeAuth
      ? ["-c", `model=${tomlString(model)}`, "app-server"]
      : [
          "-c",
          `model_provider=${tomlString(modelProvider)}`,
          "-c",
          `model=${tomlString(model)}`,
          "-c",
          `model_providers.${modelProvider}.name=${tomlString(definition.name)}`,
          "-c",
          `model_providers.${modelProvider}.base_url=${tomlString(baseUrl)}`,
          ...providerAuthArgs,
          "-c",
          `model_providers.${modelProvider}.wire_api=${tomlString("responses")}`,
          "app-server"
        ];

    const child = spawn(codexBinary, args, {
      env: runtimeEnvironment(this.apiKey),
      stdio: ["pipe", "pipe", "pipe"]
    });
    this.child = child;

    child.once("error", (error) => {
      if (this.child !== child) return;
      this.child = null;
      this.runtimeInfo = { ...this.runtimeInfo, status: "error", error: error.message };
      this.emit("runtime", this.getRuntimeInfo());
      this.rejectAll(error);
    });

    child.once("exit", (code, signal) => {
      if (this.child !== child) return;
      const error = new Error(`codex app-server exited (${code ?? signal ?? "unknown"})`);
      this.child = null;
      this.runtimeInfo = { ...this.runtimeInfo, status: "stopped", error: error.message };
      this.emit("runtime", this.getRuntimeInfo());
      this.rejectAll(error);
    });

    readline.createInterface({ input: child.stdout }).on("line", (line) => this.handleLine(line));
    readline.createInterface({ input: child.stderr }).on("line", (line) => {
      this.record("stderr", { text: line });
    });

    try {
      await this.sendRequest("initialize", {
        clientInfo: { name: "qcode", title: "qcode", version: "0.1.0" },
        capabilities: { experimentalApi: true }
      });
      this.notify("initialized", {});
      this.runtimeInfo = { ...this.runtimeInfo, status: "ready", error: null };
      this.emit("runtime", this.getRuntimeInfo());
    } catch (error) {
      this.runtimeInfo = {
        ...this.runtimeInfo,
        status: "error",
        error: error instanceof Error ? error.message : String(error)
      };
      throw error;
    }
  }

  async request<T = unknown>(method: string, params: JsonObject = {}, timeoutMs = 120_000): Promise<T> {
    if (this.startPromise) await this.startPromise;
    else if (!this.child) await this.start();
    return this.sendRequest<T>(method, params, timeoutMs);
  }

  private async sendRequest<T = unknown>(method: string, params: JsonObject = {}, timeoutMs = 120_000): Promise<T> {
    if (!this.child) throw new Error("codex app-server is not running");
    const id = this.nextId++;
    const message: RpcMessage = { id, method, params };

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${method} timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (value) => resolve(value as T),
        reject,
        timer
      });
      try {
        this.write(message);
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  notify(method: string, params: JsonObject): void {
    this.write({ method, params });
  }

  respond(id: RequestId, result: unknown): void {
    this.write({ id, result });
  }

  stop(): void {
    if (!this.child) return;
    const child = this.child;
    this.child = null;
    child.kill("SIGTERM");
    this.rejectAll(new Error("codex app-server is restarting"));
  }

  private handleLine(line: string): void {
    let message: RpcMessage;
    try {
      message = JSON.parse(line) as RpcMessage;
    } catch {
      this.record("stderr", { text: `Invalid JSONL: ${line}` });
      return;
    }

    this.record("server", message);
    if (message.id !== undefined && ("result" in message || "error" in message)) {
      const pending = this.pending.get(message.id);
      if (!pending) return;
      clearTimeout(pending.timer);
      this.pending.delete(message.id);
      if (message.error) pending.reject(new Error(`${message.error.code}: ${message.error.message}`));
      else pending.resolve(message.result);
      return;
    }

    this.emit("message", message);
  }

  private write(message: RpcMessage): void {
    if (!this.child?.stdin.writable) throw new Error("codex app-server stdin is unavailable");
    this.record("client", message);
    this.child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  private record(direction: CodexEvent["direction"], message: CodexEvent["message"]): void {
    const event: CodexEvent = {
      sequence: ++this.sequence,
      receivedAt: Date.now(),
      direction,
      message
    };
    this.evidence.push(event);
    if (this.evidence.length > 10_000) this.evidence.splice(0, this.evidence.length - 10_000);
    this.emit("evidence", event);
  }

  private rejectAll(error: Error): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }
}
