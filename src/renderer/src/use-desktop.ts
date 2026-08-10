import { useCallback, useEffect, useReducer, useRef } from "react";
import type { AppPreferences, AttachmentRecord, JsonObject, ProjectRecord, RequestId, RpcMessage, TextFileRecord } from "@shared/types";
import {
  providerDefinition,
  type ProviderConnectionTestResponse,
  type ProviderConnectionUpdate,
  type ProviderModelListResponse
} from "@shared/providers";
import { initialState, type McpServerRecord, type SkillRecord, type ThreadRecord } from "./app-model";
import { appReducer } from "./reducer";
import { DesktopController } from "./ui-scenarios";

interface ThreadListResponse {
  data: ThreadRecord[];
  nextCursor?: string | null;
}

interface ThreadResponse {
  thread: ThreadRecord;
}

interface TurnStartResponse {
  turn: import("./app-model").TurnRecord;
}

interface SkillsResponse {
  data: Array<{ cwd: string; skills: SkillRecord[]; errors: JsonObject[] }>;
}

interface McpResponse {
  data: McpServerRecord[];
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function archivedSessionId(error: unknown): string | null {
  return errorMessage(error).match(/session ([0-9a-f-]+) is archived/i)?.[1] ?? null;
}

export function useDesktop() {
  const controllerRef = useRef<DesktopController | null | undefined>(undefined);
  if (controllerRef.current === undefined) {
    controllerRef.current = typeof window === "undefined" ? null : DesktopController.fromLocation(window.location.search);
  }
  const controller = controllerRef.current;
  const [state, dispatch] = useReducer(appReducer, controller?.initialState() ?? initialState);
  const loadedQuickCwd = useRef<string | null>(null);
  const loadedModels = useRef<string | null>(null);
  const modelsRequestVersion = useRef(0);
  const threadSelectionVersion = useRef(0);
  const sendInFlight = useRef(false);
  const preferencesWrite = useRef<Promise<void>>(Promise.resolve());
  const preferencesVersion = useRef(0);
  const requestedSubagentMetadata = useRef(new Set<string>());

  useEffect(() => {
    if (controller || !state.activeThread || state.parentAgentThread) return;
    const ids = new Set<string>();
    for (const turn of state.activeThread.turns ?? []) {
      for (const item of turn.items) {
        for (const id of item.receiverThreadIds ?? (item.agentThreadId ? [item.agentThreadId] : [])) {
          if (!state.subagentThreads[id] && !requestedSubagentMetadata.current.has(id)) ids.add(id);
        }
      }
    }
    for (const threadId of ids) {
      requestedSubagentMetadata.current.add(threadId);
      void window.desktop.request<ThreadResponse>("thread/read", { threadId, includeTurns: false })
        .then((response) => dispatch({ type: "cacheSubagent", thread: response.thread }))
        .catch(() => requestedSubagentMetadata.current.delete(threadId));
    }
  }, [controller, state.activeThread, state.parentAgentThread, state.subagentThreads]);

  useEffect(() => {
    if (controller) return;
    let cancelled = false;
    void Promise.all([window.desktop.runtime(), window.desktop.projects.list(), window.desktop.preferences.get(), window.desktop.threadUi.list()])
      .then(([runtime, projects, preferences, threadUi]) => {
        if (cancelled) return;
        dispatch({ type: "runtime", runtime });
        dispatch({ type: "projects", projects });
        dispatch({ type: "preferences", preferences });
        dispatch({ type: "threadUi", metadata: threadUi });
      })
      .catch((error) => dispatch({ type: "error", error: errorMessage(error) }));
    const interval = window.setInterval(() => {
      void window.desktop.runtime().then((runtime) => dispatch({ type: "runtime", runtime }));
    }, 1500);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [controller]);

  const refreshModels = useCallback(async () => {
    if (controller) return;
    const provider = state.preferences.modelProvider;
    const version = ++modelsRequestVersion.current;
    loadedModels.current = provider;
    const definition = providerDefinition(provider);
    dispatch({
      type: "models",
      models: [{
        id: definition.defaultModel,
        model: definition.defaultModel,
        displayName: definition.defaultModel,
        description: `${definition.shortName} 默认模型`,
        supportedReasoningEfforts: [],
        defaultReasoningEffort: "medium"
      }]
    });
    try {
      const response = await window.desktop.providers.listModels();
      if (version === modelsRequestVersion.current) dispatch({ type: "models", models: response.data ?? [] });
    } catch {
      if (version === modelsRequestVersion.current) loadedModels.current = null;
    }
  }, [controller, state.preferences.modelProvider]);

  useEffect(() => {
    if (state.runtime?.status !== "ready" || loadedModels.current === state.preferences.modelProvider) return;
    void refreshModels();
  }, [refreshModels, state.preferences.modelProvider, state.runtime?.status]);

  const guard = useCallback(async <T,>(operation: () => Promise<T>): Promise<T | null> => {
    dispatch({ type: "error", error: null });
    dispatch({ type: "busy", busy: true });
    try {
      return await operation();
    } catch (error) {
      const archivedThreadId = archivedSessionId(error);
      if (archivedThreadId) {
        dispatch({ type: "rpc", message: { method: "thread/archived", params: { threadId: archivedThreadId } } });
        dispatch({ type: "error", error: "该任务已经归档，已从当前项目中移除。" });
      } else {
        dispatch({ type: "error", error: errorMessage(error) });
      }
      return null;
    } finally {
      dispatch({ type: "busy", busy: false });
    }
  }, []);

  const refreshWorkspace = useCallback(
    async (cwd: string, threadId?: string) => {
      if (controller) return;
      await guard(async () => {
        const [threadsResponse, skillsResponse, mcpResponse] = await Promise.all([
          window.desktop.request<ThreadListResponse>("thread/list", {
            cwd,
            limit: 100,
            sortKey: "updated_at",
            sortDirection: "desc",
            sourceKinds: ["appServer", "cli", "vscode"]
          }),
          window.desktop.request<SkillsResponse>("skills/list", { cwds: [cwd], forceReload: false }),
          window.desktop.request<McpResponse>("mcpServerStatus/list", {
            limit: 100,
            detail: "toolsAndAuthOnly",
            ...(threadId ? { threadId } : {})
          })
        ]);
        dispatch({ type: "threads", threads: threadsResponse.data ?? [] });
        const skillEntry = skillsResponse.data?.find((entry) => entry.cwd === cwd) ?? skillsResponse.data?.[0];
        dispatch({ type: "skills", skills: skillEntry?.skills ?? [], errors: skillEntry?.errors ?? [] });
        dispatch({ type: "mcp", servers: mcpResponse.data ?? [] });
      });
    },
    [controller, guard]
  );

  const refreshProject = useCallback(
    (project: ProjectRecord, threadId?: string) => refreshWorkspace(project.path, threadId),
    [refreshWorkspace]
  );

  const activeCwd = state.projects.find((project) => project.id === state.selectedProjectId)?.path
    ?? state.runtime?.defaultCwd;
  const activeThreadId = state.activeThread?.id;

  useEffect(() => {
    if (controller) return;
    let cancelled = false;
    let skillsRefreshTimer: number | null = null;
    let mcpRefreshTimer: number | null = null;
    let skillsRefreshVersion = 0;
    let mcpRefreshVersion = 0;
    const unsubscribe = window.desktop.onCodexEvent((event) => {
      const message = event.message as RpcMessage;
      window.dispatchEvent(new CustomEvent("codex:event-received", { detail: { method: message.method, at: performance.now() } }));
      dispatch({ type: "rpc", message });
      if (message.method === "skills/changed" && activeCwd) {
        const version = ++skillsRefreshVersion;
        if (skillsRefreshTimer !== null) window.clearTimeout(skillsRefreshTimer);
        skillsRefreshTimer = window.setTimeout(() => {
          void window.desktop.request<SkillsResponse>("skills/list", { cwds: [activeCwd], forceReload: true })
            .then((response) => {
              if (cancelled || version !== skillsRefreshVersion) return;
              const entry = response.data?.find((candidate) => candidate.cwd === activeCwd) ?? response.data?.[0];
              dispatch({ type: "skills", skills: entry?.skills ?? [], errors: entry?.errors ?? [] });
            })
            .catch((error) => {
              if (!cancelled && version === skillsRefreshVersion) dispatch({ type: "error", error: errorMessage(error) });
            });
        }, 100);
      }
      if (message.method === "mcpServer/startupStatus/updated") {
        const eventThreadId = typeof message.params?.threadId === "string" ? message.params.threadId : undefined;
        if (eventThreadId && eventThreadId !== activeThreadId) return;
        const version = ++mcpRefreshVersion;
        if (mcpRefreshTimer !== null) window.clearTimeout(mcpRefreshTimer);
        mcpRefreshTimer = window.setTimeout(() => {
          const threadId = eventThreadId ?? activeThreadId;
          void window.desktop.request<McpResponse>("mcpServerStatus/list", {
            limit: 100,
            detail: "toolsAndAuthOnly",
            ...(threadId ? { threadId } : {})
          }).then((response) => {
            if (!cancelled && version === mcpRefreshVersion) dispatch({ type: "mcp", servers: response.data ?? [] });
          }).catch((error) => {
            if (!cancelled && version === mcpRefreshVersion) dispatch({ type: "error", error: errorMessage(error) });
          });
        }, 100);
      }
    });
    return () => {
      cancelled = true;
      skillsRefreshVersion += 1;
      mcpRefreshVersion += 1;
      unsubscribe();
      if (skillsRefreshTimer !== null) window.clearTimeout(skillsRefreshTimer);
      if (mcpRefreshTimer !== null) window.clearTimeout(mcpRefreshTimer);
    };
  }, [activeCwd, activeThreadId, controller]);

  useEffect(() => {
    const cwd = state.runtime?.defaultCwd;
    if (state.selectedProjectId || state.projects.length > 0) {
      loadedQuickCwd.current = null;
      return;
    }
    if (!cwd || state.runtime?.status !== "ready" || loadedQuickCwd.current === cwd) return;
    loadedQuickCwd.current = cwd;
    void refreshWorkspace(cwd);
  }, [refreshWorkspace, state.projects.length, state.runtime?.defaultCwd, state.runtime?.status, state.selectedProjectId]);

  const selectProject = useCallback(
    async (project: ProjectRecord) => {
      threadSelectionVersion.current += 1;
      dispatch({ type: "selectProject", id: project.id });
      if (controller) return;
      await refreshProject(project);
    },
    [controller, refreshProject]
  );

  const selectQuickChat = useCallback(async () => {
    const cwd = state.runtime?.defaultCwd;
    if (!cwd) return;
    threadSelectionVersion.current += 1;
    dispatch({ type: "selectProject", id: null });
    dispatch({ type: "beginNewThread" });
    if (controller) return;
    await refreshWorkspace(cwd);
  }, [controller, refreshWorkspace, state.runtime?.defaultCwd]);

  const addProject = useCallback(async () => {
    await guard(async () => {
      const project = await window.desktop.projects.add();
      if (!project) return;
      const projects = await window.desktop.projects.list();
      dispatch({ type: "projects", projects });
      dispatch({ type: "selectProject", id: project.id });
      await refreshProject(project);
    });
  }, [guard, refreshProject]);

  const renameProject = useCallback(async (project: ProjectRecord, name: string) => {
    const projects = await guard(() => window.desktop.projects.rename(project.id, name));
    if (projects) dispatch({ type: "projects", projects });
  }, [guard]);

  const pinProject = useCallback(async (project: ProjectRecord) => {
    const projects = await guard(() => window.desktop.projects.pin(project.id, !project.pinned));
    if (projects) dispatch({ type: "projects", projects });
  }, [guard]);

  const removeProject = useCallback(async (project: ProjectRecord) => {
    const projects = await guard(() => window.desktop.projects.remove(project.id));
    if (!projects) return;
    dispatch({ type: "projects", projects });
    if (state.selectedProjectId === project.id) {
      dispatch({ type: "selectProject", id: null });
      if (projects[0]) await selectProject(projects[0]);
    }
  }, [guard, selectProject, state.selectedProjectId]);

  const selectThread = useCallback(
    async (thread: ThreadRecord) => {
      if (state.activeThread?.id === thread.id) return;
      if (controller) {
        dispatch({ type: "activeThread", thread });
        return;
      }
      const version = ++threadSelectionVersion.current;
      dispatch({ type: "error", error: null });
      dispatch({ type: "threadSelectionStarted", thread });
      try {
        const access = permissionConfig(state.preferences.permissionMode);
        const response = await window.desktop.request<ThreadResponse>("thread/resume", {
          threadId: thread.id,
          model: state.preferences.model ?? state.runtime?.model,
          modelProvider: state.runtime?.modelProvider,
          approvalPolicy: access.approvalPolicy,
          sandbox: access.sandbox
        });
        if (version !== threadSelectionVersion.current) return;
        dispatch({ type: "threadSelectionCompleted", thread: response.thread });
        const project = state.projects.find((candidate) => candidate.id === state.selectedProjectId);
        const cwd = project?.path ?? state.runtime?.defaultCwd;
        if (cwd) {
          void window.desktop.request<McpResponse>("mcpServerStatus/list", {
            limit: 100,
            detail: "toolsAndAuthOnly",
            threadId: response.thread.id
          }).then((mcpResponse) => {
            if (version === threadSelectionVersion.current) dispatch({ type: "mcp", servers: mcpResponse.data ?? [] });
          }).catch((error) => {
            if (version === threadSelectionVersion.current) dispatch({ type: "error", error: errorMessage(error) });
          });
        }
      } catch (error) {
        if (version !== threadSelectionVersion.current) return;
        dispatch({ type: "threadSelectionFailed", threadId: thread.id });
        const archivedThreadId = archivedSessionId(error);
        if (archivedThreadId) {
          dispatch({ type: "rpc", message: { method: "thread/archived", params: { threadId: archivedThreadId } } });
          dispatch({ type: "error", error: "该任务已经归档，已从当前项目中移除。" });
        } else {
          dispatch({ type: "error", error: errorMessage(error) });
        }
      }
    },
    [controller, state.activeThread?.id, state.preferences, state.projects, state.runtime, state.selectedProjectId]
  );

  const selectSubagent = useCallback(async (threadId: string) => {
    const parentThread = state.parentAgentThread ?? state.activeThread;
    if (!parentThread || parentThread.id === threadId) return;
    const cached = state.subagentThreads[threadId] ?? {
      id: threadId,
      parentThreadId: parentThread.id,
      cwd: parentThread.cwd,
      turns: [],
      status: { type: "notLoaded" }
    };
    if (controller) {
      dispatch({ type: "enterSubagent", thread: cached, parentThread });
      return;
    }
    dispatch({ type: "error", error: null });
    try {
      const response = await window.desktop.request<ThreadResponse>("thread/read", { threadId, includeTurns: true });
      dispatch({ type: "enterSubagent", thread: response.thread, parentThread });
    } catch (error) {
      if (errorMessage(error).includes("ephemeral threads do not support includeTurns")) {
        try {
          const response = await window.desktop.request<ThreadResponse>("thread/read", { threadId, includeTurns: false });
          dispatch({ type: "enterSubagent", thread: { ...cached, ...response.thread, turns: cached.turns }, parentThread });
          return;
        } catch {
          // The cached thread/started metadata still provides a safe read-only view.
        }
      }
      dispatch({ type: "enterSubagent", thread: cached, parentThread });
    }
  }, [controller, state.activeThread, state.parentAgentThread, state.subagentThreads]);

  const returnToParentAgent = useCallback(async () => {
    const parentThread = state.parentAgentThread;
    if (!parentThread) return;
    if (controller) {
      dispatch({ type: "exitSubagent", thread: parentThread });
      return;
    }
    try {
      const response = await window.desktop.request<ThreadResponse>("thread/read", { threadId: parentThread.id, includeTurns: true });
      dispatch({ type: "exitSubagent", thread: response.thread });
    } catch {
      dispatch({ type: "exitSubagent", thread: parentThread });
    }
  }, [controller, state.parentAgentThread]);

  const renameThread = useCallback(async (thread: ThreadRecord, name: string) => {
    const renamed = name.trim();
    if (!renamed) return;
    await guard(async () => {
      await window.desktop.request("thread/name/set", { threadId: thread.id, name: renamed });
      const project = state.projects.find((candidate) => candidate.id === state.selectedProjectId);
      const cwd = project?.path ?? state.runtime?.defaultCwd;
      if (cwd) await refreshWorkspace(cwd, state.activeThread?.id);
      dispatch({ type: "threadRenamed", id: thread.id, name: renamed });
    });
  }, [guard, refreshWorkspace, state.activeThread?.id, state.projects, state.runtime?.defaultCwd, state.selectedProjectId]);

  const pinThread = useCallback(async (thread: ThreadRecord) => {
    const pinned = !thread.pinned;
    const metadata = await guard(() => window.desktop.threadUi.setPinned(thread.id, pinned));
    if (!metadata) return;
    dispatch({ type: "threadUi", metadata });
  }, [guard]);

  const archiveThread = useCallback(async (thread: ThreadRecord) => {
    if (thread.status?.type === "active") return;
    const wasActive = state.activeThread?.id === thread.id;
    const archived = await guard(() => window.desktop.request("thread/archive", { threadId: thread.id }));
    if (!archived) return;
    dispatch({ type: "rpc", message: { method: "thread/archived", params: { threadId: thread.id } } });
    dispatch({ type: "archiveUndo", undo: { thread, projectId: state.selectedProjectId, wasActive } });
    const project = state.projects.find((candidate) => candidate.id === state.selectedProjectId);
    const cwd = project?.path ?? state.runtime?.defaultCwd;
    if (cwd) await refreshWorkspace(cwd);
  }, [guard, refreshWorkspace, state.activeThread?.id, state.projects, state.runtime?.defaultCwd, state.selectedProjectId]);

  const undoArchive = useCallback(async () => {
    const undo = state.archivedUndo;
    if (!undo) return;
    const response = await guard<ThreadResponse>(() =>
      window.desktop.request<ThreadResponse>("thread/unarchive", { threadId: undo.thread.id })
    );
    if (!response) return;
    dispatch({ type: "rpc", message: { method: "thread/unarchived", params: { threadId: undo.thread.id } } });
    dispatch({ type: "archiveUndo", undo: null });
    const project = state.projects.find((candidate) => candidate.id === undo.projectId);
    const cwd = project?.path ?? undo.thread.cwd ?? state.runtime?.defaultCwd;
    if (project && state.selectedProjectId !== project.id) dispatch({ type: "selectProject", id: project.id });
    if (cwd) await refreshWorkspace(cwd);
    dispatch({ type: "rpc", message: { method: "thread/started", params: { thread: response.thread } } });
    if (undo.wasActive) {
      const access = permissionConfig(state.preferences.permissionMode);
      const resumed = await guard<ThreadResponse>(() => window.desktop.request<ThreadResponse>("thread/resume", {
        threadId: response.thread.id,
        model: state.preferences.model ?? state.runtime?.model,
        modelProvider: state.runtime?.modelProvider,
        approvalPolicy: access.approvalPolicy,
        sandbox: access.sandbox
      }));
      if (resumed) {
        dispatch({ type: "activeThread", thread: resumed.thread });
        if (cwd) await refreshWorkspace(cwd, resumed.thread.id);
      }
    }
  }, [guard, refreshWorkspace, state.archivedUndo, state.preferences.model, state.projects, state.runtime, state.selectedProjectId]);

  const newThread = useCallback(async (project?: ProjectRecord) => {
    if (project && project.id !== state.selectedProjectId) await selectProject(project);
    threadSelectionVersion.current += 1;
    dispatch({ type: "beginNewThread" });
    window.dispatchEvent(new Event("codex:focus-composer"));
  }, [selectProject, state.selectedProjectId]);

  const reconcileThread = useCallback(async (threadId: string, turnId: string) => {
    for (let attempt = 0; attempt < 300; attempt += 1) {
      await new Promise((resolveDelay) => window.setTimeout(resolveDelay, 1_000));
      try {
        const response = await window.desktop.request<ThreadResponse>("thread/read", { threadId, includeTurns: true });
        dispatch({ type: "reconciledThread", thread: response.thread });
        const turn = response.thread.turns?.find((candidate) => candidate.id === turnId);
        if (turn && turn.status !== "inProgress") return;
      } catch (error) {
        const archivedThreadId = archivedSessionId(error);
        if (archivedThreadId) {
          dispatch({ type: "rpc", message: { method: "thread/archived", params: { threadId: archivedThreadId } } });
        }
        return;
      }
    }
  }, []);

  const sendTurn = useCallback(
    async (text: string, skill: SkillRecord | null, mode: "default" | "plan", attachments: AttachmentRecord[]) => {
      if (sendInFlight.current) return false;
      if (controller) {
        controller.dispatchState(dispatch, controller.sendTurn(state, text, attachments));
        return true;
      }
      sendInFlight.current = true;
      try {
        const project = state.projects.find((candidate) => candidate.id === state.selectedProjectId);
        const cwd = project?.path ?? state.runtime?.defaultCwd;
        if (!cwd) return false;
        let thread = state.activeThread;
        let createdThread = false;
        if (!thread) {
          const access = permissionConfig(state.preferences.permissionMode);
          const response = await guard<ThreadResponse>(() =>
            window.desktop.request<ThreadResponse>("thread/start", {
              cwd,
              model: state.preferences.model ?? state.runtime?.model,
              modelProvider: state.runtime?.modelProvider,
              approvalPolicy: access.approvalPolicy,
              sandbox: access.sandbox,
              serviceName: "codex-desktop-mvp"
            })
          );
          if (!response) return false;
          thread = response.thread;
          createdThread = true;
          dispatch({ type: "activeThread", thread });
        }
        const input: JsonObject[] = [];
        if (skill) input.unshift({ type: "skill", name: skill.name, path: skill.path });
        if (text) input.push({ type: "text", text, text_elements: [] });
        for (const attachment of attachments) {
          input.push(attachment.kind === "image"
            ? { type: "localImage", path: attachment.path, detail: "auto" }
            : { type: "mention", name: attachment.name, path: attachment.path });
        }
        const threadId = thread.id;
        const access = permissionConfig(state.preferences.permissionMode);
        const result = await guard(() =>
          window.desktop.request<TurnStartResponse>("turn/start", {
            threadId,
            input,
            model: state.preferences.model ?? state.runtime?.model,
            effort: state.preferences.reasoningEffort,
            approvalPolicy: access.approvalPolicy,
            sandboxPolicy: access.sandboxPolicy,
            ...(mode === "plan" ? {
              collaborationMode: {
                mode: "plan",
                settings: {
                  model: state.preferences.model ?? state.runtime?.model ?? "",
                  reasoning_effort: state.preferences.reasoningEffort,
                  developer_instructions: null
                }
              }
            } : {})
          })
        );
        if (result) {
          dispatch({ type: "rpc", message: { method: "turn/started", params: { threadId, turn: result.turn } } });
          void reconcileThread(threadId, result.turn.id);
          return true;
        }

        if (createdThread) {
          try {
            const recovered = await window.desktop.request<ThreadResponse>("thread/read", { threadId, includeTurns: true });
            const recoveredTurn = recovered.thread.turns?.at(-1);
            if (recoveredTurn) {
              dispatch({ type: "activeThread", thread: recovered.thread });
              if (recoveredTurn.status === "inProgress") void reconcileThread(threadId, recoveredTurn.id);
              return true;
            }
            await window.desktop.request("thread/archive", { threadId });
            dispatch({ type: "rpc", message: { method: "thread/archived", params: { threadId } } });
            dispatch({ type: "beginNewThread" });
          } catch (error) {
            const archivedThreadId = archivedSessionId(error);
            if (archivedThreadId) {
              dispatch({ type: "rpc", message: { method: "thread/archived", params: { threadId: archivedThreadId } } });
              dispatch({ type: "beginNewThread" });
            }
          }
        }
        return false;
      } finally {
        sendInFlight.current = false;
      }
    },
    [controller, guard, reconcileThread, state, state.activeThread, state.preferences, state.projects, state.runtime, state.selectedProjectId]
  );

  const interrupt = useCallback(async () => {
    if (controller) {
      controller.dispatchState(dispatch, controller.interrupt(state));
      return;
    }
    if (!state.activeThread || !state.runningTurnId) return;
    await guard(() =>
      window.desktop.request("turn/interrupt", {
        threadId: state.activeThread?.id,
        turnId: state.runningTurnId
      })
    );
  }, [controller, guard, state, state.activeThread, state.runningTurnId]);

  const resolveRequest = useCallback(async (id: RequestId, result: unknown) => {
    if (controller) {
      controller.dispatchState(dispatch, controller.resolveRequest(state, id));
      return;
    }
    await window.desktop.respond(id, result);
    dispatch({ type: "resolveRequest", id });
  }, [controller, state]);

  const toggleSkill = useCallback(
    async (skill: SkillRecord) => {
      if (controller) {
        controller.dispatchState(dispatch, controller.toggleSkill(state, skill));
        return;
      }
      await guard(async () => {
        await window.desktop.request("skills/config/write", { path: skill.path, enabled: !skill.enabled });
        const project = state.projects.find((candidate) => candidate.id === state.selectedProjectId);
        const cwd = project?.path ?? state.runtime?.defaultCwd;
        if (cwd) await refreshWorkspace(cwd, state.activeThread?.id);
      });
    },
    [controller, guard, refreshWorkspace, state, state.activeThread, state.projects, state.runtime?.defaultCwd, state.selectedProjectId]
  );

  const reloadMcp = useCallback(async () => {
    if (controller) return;
    await guard(async () => {
      await window.desktop.request("config/mcpServer/reload", {});
      const project = state.projects.find((candidate) => candidate.id === state.selectedProjectId);
      const cwd = project?.path ?? state.runtime?.defaultCwd;
      if (cwd) await refreshWorkspace(cwd, state.activeThread?.id);
    });
  }, [controller, guard, refreshWorkspace, state.activeThread, state.projects, state.runtime?.defaultCwd, state.selectedProjectId]);

  const updatePreferences = useCallback(async (preferences: AppPreferences) => {
    if (controller) {
      dispatch({ type: "preferences", preferences });
      return;
    }
    const version = ++preferencesVersion.current;
    dispatch({ type: "preferences", preferences });
    preferencesWrite.current = preferencesWrite.current
      .catch(() => undefined)
      .then(async () => {
        try {
          const saved = await window.desktop.preferences.update(preferences);
          if (version === preferencesVersion.current) dispatch({ type: "preferences", preferences: saved });
        } catch (error) {
          if (version === preferencesVersion.current) dispatch({ type: "error", error: errorMessage(error) });
        }
      });
    await preferencesWrite.current;
  }, [controller]);

  const updateProvider = useCallback(async (connection: ProviderConnectionUpdate) => {
    if (controller) return true;
    const response = await guard(() => window.desktop.providers.update(connection));
    if (!response) return false;
    dispatch({ type: "preferences", preferences: response.preferences });
    dispatch({ type: "runtime", runtime: response.runtime });
    const nextProvider = response.preferences.modelProvider;
    const definition = providerDefinition(nextProvider);
    dispatch({
      type: "models",
      models: [{
        id: definition.defaultModel,
        model: definition.defaultModel,
        displayName: definition.defaultModel,
        description: `${definition.shortName} 默认模型`,
        supportedReasoningEfforts: [],
        defaultReasoningEffort: "medium"
      }]
    });
    loadedModels.current = nextProvider;
    const modelsVersion = ++modelsRequestVersion.current;
    void window.desktop.providers.listModels().then((catalog) => {
      if (modelsVersion === modelsRequestVersion.current) dispatch({ type: "models", models: catalog.data });
    }).catch(() => {
      if (modelsVersion === modelsRequestVersion.current) loadedModels.current = null;
    });
    if (state.activeThread) {
      const access = permissionConfig(response.preferences.permissionMode);
      const resumed = await guard(() => window.desktop.request<ThreadResponse>("thread/resume", {
        threadId: state.activeThread?.id,
        model: response.preferences.model ?? response.runtime.model,
        modelProvider: response.runtime.modelProvider,
        approvalPolicy: access.approvalPolicy,
        sandbox: access.sandbox
      }));
      if (resumed) dispatch({ type: "activeThread", thread: resumed.thread });
    }
    return true;
  }, [controller, guard, state.activeThread]);

  const testProvider = useCallback(async (connection: ProviderConnectionUpdate): Promise<ProviderConnectionTestResponse> => {
    if (controller) return { ok: true, latencyMs: 86, modelCount: state.models.length, message: "连接成功" };
    return window.desktop.providers.test(connection);
  }, [controller, state.models.length]);

  const pullProviderModels = useCallback(async (connection: ProviderConnectionUpdate): Promise<ProviderModelListResponse> => {
    if (controller) return { data: [], source: "fallback", warning: "预览场景不连接远程供应商。" };
    return window.desktop.providers.listModels(connection);
  }, [controller]);

  const readArtifact = useCallback(async (path: string): Promise<TextFileRecord> => {
    if (!controller) return window.desktop.files.readText(path);
    const text = "# UI 质量审核终稿\n\n审核 subagent 已完成结构、键盘访问和窄窗布局检查。\n\n- 左右栏保持可见\n- Markdown 可复制并继续编辑\n";
    return { path, text, size: text.length, modifiedAt: Date.now() };
  }, [controller]);

  const writeArtifact = useCallback(async (path: string, text: string): Promise<TextFileRecord> => {
    if (!controller) return window.desktop.files.writeText(path, text);
    return { path, text, size: text.length, modifiedAt: Date.now() };
  }, [controller]);

  return {
    state,
    dispatch,
    addProject,
    renameProject,
    pinProject,
    removeProject,
    selectProject,
    selectQuickChat,
    refreshProject,
    selectThread,
    selectSubagent,
    returnToParentAgent,
    renameThread,
    pinThread,
    archiveThread,
    undoArchive,
    newThread,
    sendTurn,
    interrupt,
    resolveRequest,
    toggleSkill,
    reloadMcp,
    refreshModels,
    updatePreferences,
    updateProvider,
    testProvider,
    pullProviderModels,
    readArtifact,
    writeArtifact
  };
}

function permissionConfig(permissionMode: AppPreferences["permissionMode"]): { approvalPolicy: string; sandbox: string; sandboxPolicy: JsonObject } {
  if (permissionMode === "read-only") {
    return { approvalPolicy: "on-request", sandbox: "read-only", sandboxPolicy: { type: "readOnly", networkAccess: false } };
  }
  if (permissionMode === "full-access") {
    return { approvalPolicy: "never", sandbox: "danger-full-access", sandboxPolicy: { type: "dangerFullAccess" } };
  }
  return {
    approvalPolicy: "on-request",
    sandbox: "workspace-write",
    sandboxPolicy: { type: "workspaceWrite", writableRoots: [], networkAccess: false, excludeTmpdirEnvVar: false, excludeSlashTmp: false }
  };
}
