import { randomUUID } from "node:crypto";
import { mkdir, readFile, realpath, stat, writeFile } from "node:fs/promises";
import { basename, extname, isAbsolute, join, relative, resolve } from "node:path";
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, shell } from "electron";
import { AppServerClient } from "./app-server-client";
import { ProjectStore } from "./projects";
import { ThreadUiStore } from "./thread-ui";
import { PreferencesStore } from "./preferences";
import { CredentialsStore } from "./credentials";
import { listProviderModels, testProviderConnection } from "./provider-models";
import { modelProviderIds, type ModelProviderId, type ProviderConnectionUpdate } from "../shared/providers";
import type { AppPreferences, AttachmentKind, AttachmentRecord, JsonObject, RequestId, TextFileRecord } from "../shared/types";

let mainWindow: BrowserWindow | null = null;
const appServer = new AppServerClient();
const appName = "qcode";

process.title = appName;
app.setName(appName);

const MIME_TYPES: Record<string, string> = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp",
  ".pdf": "application/pdf", ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".ppt": "application/vnd.ms-powerpoint", ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".doc": "application/msword", ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".xls": "application/vnd.ms-excel", ".csv": "text/csv", ".md": "text/markdown", ".txt": "text/plain"
};

function attachmentKind(extension: string): AttachmentKind {
  if ([".png", ".jpg", ".jpeg", ".gif", ".webp"].includes(extension)) return "image";
  if (extension === ".pdf") return "pdf";
  if ([".pptx", ".ppt"].includes(extension)) return "presentation";
  if ([".docx", ".doc", ".rtf"].includes(extension)) return "document";
  if ([".xlsx", ".xls", ".csv", ".tsv"].includes(extension)) return "spreadsheet";
  return "file";
}

async function inspectAttachment(filePath: string): Promise<AttachmentRecord> {
  if (!isAbsolute(filePath)) throw new Error("附件路径必须是绝对路径");
  const normalized = resolve(filePath);
  const info = await stat(normalized);
  if (!info.isFile()) throw new Error(`${basename(normalized)} 不是文件`);
  if (info.size > 200 * 1024 * 1024) throw new Error(`${basename(normalized)} 超过 200 MB 上限`);
  const extension = extname(normalized).toLowerCase();
  const kind = attachmentKind(extension);
  const record: AttachmentRecord = {
    id: randomUUID(),
    name: basename(normalized),
    path: normalized,
    extension,
    mimeType: MIME_TYPES[extension] ?? "application/octet-stream",
    size: info.size,
    kind
  };
  if (kind === "image") {
    const image = nativeImage.createFromPath(normalized);
    if (!image.isEmpty()) record.previewDataUrl = image.resize({ width: 96, height: 96, quality: "good" }).toDataURL();
  }
  return record;
}

if (process.env.CODEX_USER_DATA_DIR) app.setPath("userData", process.env.CODEX_USER_DATA_DIR);

function broadcast(channel: string, payload: unknown): void {
  for (const window of BrowserWindow.getAllWindows()) window.webContents.send(channel, payload);
}

function appIconPath(): string {
  return app.isPackaged
    ? join(import.meta.dirname, "../renderer/qcode-dock-icon.png")
    : join(app.getAppPath(), "src/renderer/public/qcode-dock-icon.png");
}

function environmentApiKey(provider: ModelProviderId): string | null {
  const keyNames: Record<ModelProviderId, string> = {
    qwen: "DASHSCOPE_API_KEY",
    kimi: "MOONSHOT_API_KEY",
    deepseek: "DEEPSEEK_API_KEY",
    openrouter: "OPENROUTER_API_KEY",
    "azure-openai": "AZURE_OPENAI_API_KEY",
    openai: "OPENAI_API_KEY",
    gemini: "GEMINI_API_KEY"
  };
  return process.env[keyNames[provider]]?.trim() || null;
}

function validateConnection(connection: ProviderConnectionUpdate): ProviderConnectionUpdate {
  if (!modelProviderIds.includes(connection.provider)) throw new Error("不支持的模型供应商");
  const url = new URL(connection.baseUrl.trim());
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Base URL 必须使用 HTTP(S)");
  if (url.username || url.password) throw new Error("Base URL 不应包含用户名或密码");
  return {
    ...connection,
    baseUrl: url.toString().replace(/\/+$/, ""),
    apiVersion: connection.apiVersion.trim()
  };
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 640,
    titleBarStyle: "hiddenInset",
    backgroundColor: "#f7f7f6",
    icon: appIconPath(),
    webPreferences: {
      preload: join(import.meta.dirname, "../preload/index.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  const uiScenario = process.env.CODEX_E2E_UI_SCENARIO;
  if (process.env.ELECTRON_RENDERER_URL) {
    const rendererUrl = new URL(process.env.ELECTRON_RENDERER_URL);
    if (uiScenario) rendererUrl.searchParams.set("uiScenario", uiScenario);
    mainWindow.loadURL(rendererUrl.toString());
  } else {
    mainWindow.loadFile(join(import.meta.dirname, "../renderer/index.html"), uiScenario ? { query: { uiScenario } } : undefined);
  }

  mainWindow.webContents.on("context-menu", (_event, params) => {
    if (!params.isEditable && !params.selectionText) return;
    const template: Electron.MenuItemConstructorOptions[] = params.isEditable
      ? [
          { role: "undo", label: "撤销" },
          { role: "redo", label: "重做" },
          { type: "separator" },
          { role: "cut", label: "剪切" },
          { role: "copy", label: "复制" },
          { role: "paste", label: "粘贴" },
          { type: "separator" },
          { role: "selectAll", label: "全选" }
        ]
      : [{ role: "copy", label: "复制" }];
    Menu.buildFromTemplate(template).popup({ window: mainWindow ?? undefined });
  });
}

app.whenReady().then(async () => {
  const appIcon = nativeImage.createFromPath(appIconPath());
  if (process.platform === "darwin" && !appIcon.isEmpty()) app.dock?.setIcon(appIcon);

  const projectStore = new ProjectStore(join(app.getPath("userData"), "projects.json"));
  const threadUiStore = new ThreadUiStore(join(app.getPath("userData"), "thread-ui.json"));
  const preferencesStore = new PreferencesStore(join(app.getPath("userData"), "preferences.json"));
  const credentialsStore = new CredentialsStore(join(app.getPath("userData"), "credentials.json"));
  const quickChatCwd = join(app.getPath("userData"), "quick-chat");
  await mkdir(quickChatCwd, { recursive: true });

  let preferences = await preferencesStore.get();
  if (process.env.CODEX_USE_NATIVE_AUTH === "1" && preferences.modelProvider === "openrouter") {
    preferences = await preferencesStore.update({ ...preferences, modelProvider: "openai", model: null });
  }
  const initialProvider = preferences.modelProvider;
  const initialApiKey = await credentialsStore.getProviderApiKey(initialProvider) ?? environmentApiKey(initialProvider);
  appServer.setConnection(initialProvider, preferences.providerConfigs[initialProvider], initialApiKey, preferences.model);

  if (process.env.CODEX_E2E_PROJECT) await projectStore.add(process.env.CODEX_E2E_PROJECT);

  ipcMain.handle("runtime:get", () => ({ ...appServer.getRuntimeInfo(), defaultCwd: quickChatCwd }));
  ipcMain.handle("codex:request", (_event, method: string, params?: JsonObject) =>
    appServer.request(method, params ?? {})
  );
  ipcMain.handle("codex:respond", (_event, id: RequestId, result: unknown) => appServer.respond(id, result));
  ipcMain.handle("evidence:get", () => appServer.getEvidence());
  ipcMain.handle("projects:list", () => projectStore.list());
  ipcMain.handle("projects:add", async () => {
    const result = await dialog.showOpenDialog({ properties: ["openDirectory", "createDirectory"] });
    if (result.canceled || !result.filePaths[0]) return null;
    return projectStore.add(result.filePaths[0]);
  });
  ipcMain.handle("projects:remove", (_event, id: string) => projectStore.remove(id));
  ipcMain.handle("projects:rename", (_event, id: string, name: string) => projectStore.rename(id, name));
  ipcMain.handle("projects:pin", (_event, id: string, pinned: boolean) => projectStore.pin(id, pinned));
  ipcMain.handle("thread-ui:list", () => threadUiStore.list());
  ipcMain.handle("thread-ui:setPinned", (_event, threadId: string, pinned: boolean) => {
    if (!threadId.trim()) throw new Error("Thread id must not be empty");
    return threadUiStore.setPinned(threadId, pinned);
  });
  ipcMain.handle("clipboard:writeText", (_event, text: string) => {
    clipboard.writeText(String(text));
  });
  const resolveMarkdownFile = async (filePath: string): Promise<string> => {
    if (typeof filePath !== "string" || !isAbsolute(filePath)) throw new Error("Markdown 文件路径必须是绝对路径");
    const normalized = resolve(filePath);
    if (extname(normalized).toLowerCase() !== ".md") throw new Error("右栏编辑目前仅支持 Markdown 文件");
    const target = await realpath(normalized);
    const roots = [quickChatCwd, ...(await projectStore.list()).map((project) => project.path)];
    const allowed = await Promise.all(roots.map(async (root) => realpath(root).catch(() => resolve(root))));
    if (!allowed.some((root) => {
      const child = relative(root, target);
      return child === "" || (!child.startsWith("..") && !isAbsolute(child));
    })) throw new Error("只能预览和编辑已打开项目中的 Markdown 文件");
    const info = await stat(target);
    if (!info.isFile()) throw new Error(`${basename(target)} 不是文件`);
    if (info.size > 2 * 1024 * 1024) throw new Error(`${basename(target)} 超过 2 MB 预览上限`);
    return target;
  };
  const readMarkdownFile = async (filePath: string): Promise<TextFileRecord> => {
    const path = await resolveMarkdownFile(filePath);
    const [text, info] = await Promise.all([readFile(path, "utf8"), stat(path)]);
    return { path, text, size: info.size, modifiedAt: info.mtimeMs };
  };
  ipcMain.handle("files:readText", (_event, path: string) => readMarkdownFile(path));
  ipcMain.handle("files:writeText", async (_event, filePath: string, text: string) => {
    if (typeof text !== "string" || Buffer.byteLength(text, "utf8") > 2 * 1024 * 1024) throw new Error("Markdown 内容超过 2 MB 编辑上限");
    const path = await resolveMarkdownFile(filePath);
    await writeFile(path, text, "utf8");
    return readMarkdownFile(path);
  });
  ipcMain.handle("preferences:get", () => preferencesStore.get());
  ipcMain.handle("preferences:update", (_event, nextPreferences: AppPreferences) => preferencesStore.update(nextPreferences));
  ipcMain.handle("providers:update", async (_event, rawConnection: ProviderConnectionUpdate) => {
    const connection = validateConnection(rawConnection);
    const current = await preferencesStore.get();
    const next = await preferencesStore.update({
      ...current,
      model: current.modelProvider === connection.provider ? current.model : null,
      modelProvider: connection.provider,
      providerConfigs: {
        ...current.providerConfigs,
        [connection.provider]: { baseUrl: connection.baseUrl, apiVersion: connection.apiVersion }
      }
    });
    if (connection.apiKey !== undefined) await credentialsStore.updateProviderApiKey(connection.provider, connection.apiKey);
    const apiKey = await credentialsStore.getProviderApiKey(connection.provider) ?? environmentApiKey(connection.provider);
    await appServer.restartWithConnection(connection.provider, next.providerConfigs[connection.provider], apiKey, next.model);
    return { preferences: next, runtime: { ...appServer.getRuntimeInfo(), defaultCwd: quickChatCwd } };
  });
  ipcMain.handle("providers:test", async (_event, rawConnection: ProviderConnectionUpdate) => {
    const connection = validateConnection(rawConnection);
    const apiKey = connection.apiKey === undefined
      ? await credentialsStore.getProviderApiKey(connection.provider) ?? environmentApiKey(connection.provider)
      : connection.apiKey?.trim() || null;
    return testProviderConnection(
      connection.provider,
      { baseUrl: connection.baseUrl, apiVersion: connection.apiVersion },
      apiKey
    );
  });
  ipcMain.handle("providers:listModels", async (_event, rawConnection?: ProviderConnectionUpdate) => {
    const current = await preferencesStore.get();
    const connection = rawConnection === undefined
      ? { provider: current.modelProvider, ...current.providerConfigs[current.modelProvider] }
      : validateConnection(rawConnection);
    const apiKey = connection.apiKey === undefined
      ? await credentialsStore.getProviderApiKey(connection.provider) ?? environmentApiKey(connection.provider)
      : connection.apiKey?.trim() || null;
    return listProviderModels(
      connection.provider,
      { baseUrl: connection.baseUrl, apiVersion: connection.apiVersion },
      apiKey
    );
  });
  ipcMain.handle("attachments:pick", async (_event, defaultPath?: string) => {
    const result = await dialog.showOpenDialog({
      defaultPath: defaultPath && isAbsolute(defaultPath) ? defaultPath : undefined,
      properties: ["openFile", "multiSelections"],
      filters: [
        { name: "支持的文件", extensions: ["png", "jpg", "jpeg", "gif", "webp", "pdf", "pptx", "ppt", "docx", "doc", "xlsx", "xls", "csv", "txt", "md"] },
        { name: "所有文件", extensions: ["*"] }
      ]
    });
    if (result.canceled) return [];
    return Promise.all(result.filePaths.map(inspectAttachment));
  });
  ipcMain.handle("attachments:inspect", async (_event, paths: string[]) => {
    if (!Array.isArray(paths) || paths.length > 20) throw new Error("一次最多添加 20 个附件");
    return Promise.all(paths.map(inspectAttachment));
  });
  ipcMain.handle("attachments:saveClipboardImage", async (_event, bytes: Uint8Array, rawExtension: string) => {
    const extension = ["png", "jpg", "jpeg", "webp", "gif"].includes(rawExtension.toLowerCase()) ? rawExtension.toLowerCase() : "png";
    if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0 || bytes.byteLength > 25 * 1024 * 1024) throw new Error("粘贴图片无效或超过 25 MB");
    const directory = join(app.getPath("userData"), "attachments");
    await mkdir(directory, { recursive: true });
    const path = join(directory, `pasted-${Date.now()}-${randomUUID()}.${extension}`);
    await writeFile(path, bytes);
    return inspectAttachment(path);
  });
  ipcMain.handle("shell:openPath", (_event, path: string) => shell.openPath(path));
  ipcMain.handle("shell:openExternal", async (_event, value: string) => {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Only HTTP(S) URLs are allowed");
    await shell.openExternal(url.toString());
  });

  appServer.on("message", (message) => broadcast("codex:event", message));
  appServer.on("runtime", (runtime) => broadcast("runtime:changed", runtime));
  createWindow();

  try {
    await appServer.start();
  } catch (error) {
    broadcast("runtime:changed", appServer.getRuntimeInfo());
    console.error(error);
  }

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  appServer.stop();
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", () => appServer.stop());
