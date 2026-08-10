import {
  providerDefinition,
  type ModelProviderId,
  type ProviderConfig,
  type ProviderConnectionTestResponse,
  type ProviderModel,
  type ProviderModelListResponse
} from "../shared/providers";

interface RemoteModel {
  id?: unknown;
  name?: unknown;
  display_name?: unknown;
  displayName?: unknown;
  description?: unknown;
  owned_by?: unknown;
}

function defaultModel(provider: ModelProviderId): ProviderModel {
  const definition = providerDefinition(provider);
  return {
    id: definition.defaultModel,
    model: definition.defaultModel,
    displayName: definition.defaultModel,
    description: `${definition.shortName} 默认模型`,
    provider,
    supportedReasoningEfforts: [],
    defaultReasoningEffort: "medium"
  };
}

function fallbackModel(provider: ModelProviderId, warning: string | null): ProviderModelListResponse {
  return {
    data: [defaultModel(provider)],
    source: "fallback",
    warning
  };
}

function catalogUrl(config: ProviderConfig, provider: ModelProviderId): URL {
  const url = new URL(`${config.baseUrl.replace(/\/+$/, "")}/models`);
  if (provider === "azure-openai" && config.apiVersion) url.searchParams.set("api-version", config.apiVersion);
  return url;
}

async function fetchProviderModels(
  provider: ModelProviderId,
  config: ProviderConfig,
  apiKey: string | null
): Promise<ProviderModel[]> {
  if (!apiKey && provider !== "openrouter") throw new Error("请先配置 API Key");
  const headers = new Headers({ Accept: "application/json" });
  if (apiKey) {
    if (provider === "azure-openai") headers.set("api-key", apiKey);
    else headers.set("Authorization", `Bearer ${apiKey}`);
  }
  const response = await fetch(catalogUrl(config, provider), {
    headers,
    signal: AbortSignal.timeout(8_000)
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const payload = await response.json() as { data?: RemoteModel[]; models?: RemoteModel[] };
  const remoteModels = payload.data ?? payload.models ?? [];
  const remoteData = remoteModels.flatMap((remote): ProviderModel[] => {
    const rawId = typeof remote.id === "string" ? remote.id : typeof remote.name === "string" ? remote.name : "";
    const model = rawId.replace(/^models\//, "").trim();
    if (!model) return [];
    const displayName = typeof remote.display_name === "string"
      ? remote.display_name
      : typeof remote.displayName === "string" ? remote.displayName : model;
    const description = typeof remote.description === "string"
      ? remote.description
      : typeof remote.owned_by === "string" ? `由 ${remote.owned_by} 提供` : providerDefinition(provider).shortName;
    return [{
      id: model,
      model,
      displayName,
      description,
      provider,
      supportedReasoningEfforts: [],
      defaultReasoningEffort: "medium"
    }];
  }).sort((left, right) => left.model.localeCompare(right.model));
  if (remoteData.length === 0) throw new Error("供应商返回的模型列表为空");
  const providerDefault = defaultModel(provider);
  return remoteData.some((model) => model.model === providerDefault.model)
    ? remoteData.slice(0, 500)
    : [providerDefault, ...remoteData].slice(0, 500);
}

export async function listProviderModels(
  provider: ModelProviderId,
  config: ProviderConfig,
  apiKey: string | null
): Promise<ProviderModelListResponse> {
  if (!apiKey && provider !== "openrouter") return fallbackModel(provider, "配置 API Key 后可自动拉取完整模型列表。");
  try {
    const data = await fetchProviderModels(provider, config, apiKey);
    return { data, source: "remote", warning: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return fallbackModel(provider, `模型列表拉取失败：${message}`);
  }
}

export async function testProviderConnection(
  provider: ModelProviderId,
  config: ProviderConfig,
  apiKey: string | null
): Promise<ProviderConnectionTestResponse> {
  const startedAt = performance.now();
  try {
    const models = await fetchProviderModels(provider, config, apiKey);
    return {
      ok: true,
      latencyMs: Math.max(1, Math.round(performance.now() - startedAt)),
      modelCount: models.length,
      message: "连接成功"
    };
  } catch (error) {
    return {
      ok: false,
      latencyMs: Math.max(1, Math.round(performance.now() - startedAt)),
      modelCount: 0,
      message: error instanceof Error ? error.message : String(error)
    };
  }
}
