import { contextBridge, ipcRenderer, webUtils } from "electron";
import type { AttachmentRecord, CodexEvent, DesktopApi, JsonObject, ProjectRecord, RequestId, RuntimeInfo, TextFileRecord, ThreadUiMetadata } from "../shared/types";

const api: DesktopApi = {
  runtime: () => ipcRenderer.invoke("runtime:get") as Promise<RuntimeInfo>,
  request: <T>(method: string, params?: JsonObject) => ipcRenderer.invoke("codex:request", method, params) as Promise<T>,
  respond: (id: RequestId, result: unknown) => ipcRenderer.invoke("codex:respond", id, result) as Promise<void>,
  onCodexEvent: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, message: CodexEvent["message"]) => {
      listener({ sequence: 0, receivedAt: Date.now(), direction: "server", message });
    };
    ipcRenderer.on("codex:event", handler);
    return () => ipcRenderer.removeListener("codex:event", handler);
  },
  projects: {
    list: () => ipcRenderer.invoke("projects:list") as Promise<ProjectRecord[]>,
    add: () => ipcRenderer.invoke("projects:add") as Promise<ProjectRecord | null>,
    remove: (id) => ipcRenderer.invoke("projects:remove", id) as Promise<ProjectRecord[]>,
    rename: (id, name) => ipcRenderer.invoke("projects:rename", id, name) as Promise<ProjectRecord[]>,
    pin: (id, pinned) => ipcRenderer.invoke("projects:pin", id, pinned) as Promise<ProjectRecord[]>
  },
  threadUi: {
    list: () => ipcRenderer.invoke("thread-ui:list") as Promise<ThreadUiMetadata[]>,
    setPinned: (threadId, pinned) => ipcRenderer.invoke("thread-ui:setPinned", threadId, pinned) as Promise<ThreadUiMetadata[]>
  },
  clipboard: {
    writeText: (text) => ipcRenderer.invoke("clipboard:writeText", text) as Promise<void>
  },
  files: {
    readText: (path) => ipcRenderer.invoke("files:readText", path) as Promise<TextFileRecord>,
    writeText: (path, text) => ipcRenderer.invoke("files:writeText", path, text) as Promise<TextFileRecord>
  },
  preferences: {
    get: () => ipcRenderer.invoke("preferences:get"),
    update: (preferences) => ipcRenderer.invoke("preferences:update", preferences)
  },
  providers: {
    update: (connection) => ipcRenderer.invoke("providers:update", connection),
    test: (connection) => ipcRenderer.invoke("providers:test", connection),
    listModels: (connection) => ipcRenderer.invoke("providers:listModels", connection)
  },
  attachments: {
    pick: (defaultPath) => ipcRenderer.invoke("attachments:pick", defaultPath) as Promise<AttachmentRecord[]>,
    inspect: (paths) => ipcRenderer.invoke("attachments:inspect", paths) as Promise<AttachmentRecord[]>,
    saveClipboardImage: (bytes, extension) => ipcRenderer.invoke("attachments:saveClipboardImage", bytes, extension) as Promise<AttachmentRecord>,
    pathForFile: (file) => webUtils.getPathForFile(file)
  },
  evidence: () => ipcRenderer.invoke("evidence:get") as Promise<CodexEvent[]>,
  openPath: (path) => ipcRenderer.invoke("shell:openPath", path) as Promise<string>,
  openExternal: (url) => ipcRenderer.invoke("shell:openExternal", url) as Promise<void>
};

contextBridge.exposeInMainWorld("desktop", api);
