export type ModelProviderId =
  | "qwen"
  | "kimi"
  | "deepseek"
  | "openrouter"
  | "azure-openai"
  | "openai"
  | "gemini";

export interface ProviderDefinition {
  id: ModelProviderId;
  name: string;
  shortName: string;
  iconPath: string;
  defaultBaseUrl: string;
  defaultModel: string;
  apiKeyPlaceholder: string;
  apiKeyUrl: string;
}

export interface ProviderConfig {
  baseUrl: string;
  apiVersion: string;
}

export type ProviderConfigs = Record<ModelProviderId, ProviderConfig>;

export interface ProviderConnectionUpdate {
  provider: ModelProviderId;
  baseUrl: string;
  apiVersion: string;
  apiKey?: string | null;
}

export interface ProviderUpdateResponse {
  preferences: import("./types").AppPreferences;
  runtime: import("./types").RuntimeInfo;
}

export interface ProviderConnectionTestResponse {
  ok: boolean;
  latencyMs: number;
  modelCount: number;
  message: string;
}

export interface ProviderModel {
  id: string;
  model: string;
  displayName: string;
  description: string;
  provider: ModelProviderId;
  supportedReasoningEfforts: Array<{ reasoningEffort: string; description: string }>;
  defaultReasoningEffort: string;
}

export interface ProviderModelListResponse {
  data: ProviderModel[];
  source: "remote" | "fallback";
  warning: string | null;
}

export const providerDefinitions: ProviderDefinition[] = [
  {
    id: "qwen",
    name: "Qwen / 通义千问",
    shortName: "Qwen",
    iconPath: "./provider-icons/qwen.webp",
    defaultBaseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    defaultModel: "qwen3-coder-plus",
    apiKeyPlaceholder: "sk-…",
    apiKeyUrl: "https://bailian.console.aliyun.com/"
  },
  {
    id: "kimi",
    name: "Kimi / Moonshot",
    shortName: "Kimi",
    iconPath: "./provider-icons/kimi.png",
    defaultBaseUrl: "https://api.moonshot.cn/v1",
    defaultModel: "kimi-k2.5",
    apiKeyPlaceholder: "sk-…",
    apiKeyUrl: "https://platform.moonshot.cn/console/api-keys"
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    shortName: "DeepSeek",
    iconPath: "./provider-icons/deepseek.svg",
    defaultBaseUrl: "https://api.deepseek.com/v1",
    defaultModel: "deepseek-chat",
    apiKeyPlaceholder: "sk-…",
    apiKeyUrl: "https://platform.deepseek.com/api_keys"
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    shortName: "OpenRouter",
    iconPath: "./provider-icons/openrouter.png",
    defaultBaseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "openai/gpt-5.6-luna",
    apiKeyPlaceholder: "sk-or-v1-…",
    apiKeyUrl: "https://openrouter.ai/settings/keys"
  },
  {
    id: "azure-openai",
    name: "Azure OpenAI",
    shortName: "Azure",
    iconPath: "./provider-icons/azure-openai.svg",
    defaultBaseUrl: "https://YOUR-RESOURCE.openai.azure.com/openai/v1",
    defaultModel: "gpt-5.6-sol",
    apiKeyPlaceholder: "Azure API Key",
    apiKeyUrl: "https://portal.azure.com/"
  },
  {
    id: "openai",
    name: "OpenAI",
    shortName: "OpenAI",
    iconPath: "./provider-icons/openai.png",
    defaultBaseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-5.6-sol",
    apiKeyPlaceholder: "sk-…",
    apiKeyUrl: "https://platform.openai.com/api-keys"
  },
  {
    id: "gemini",
    name: "Google Gemini",
    shortName: "Gemini",
    iconPath: "./provider-icons/gemini.png",
    defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    defaultModel: "gemini-3-pro-preview",
    apiKeyPlaceholder: "AIza…",
    apiKeyUrl: "https://aistudio.google.com/app/apikey"
  }
];

export const modelProviderIds = providerDefinitions.map((provider) => provider.id);

export function providerDefinition(provider: ModelProviderId): ProviderDefinition {
  return providerDefinitions.find((candidate) => candidate.id === provider) ?? providerDefinitions[3];
}

export function defaultProviderConfigs(): ProviderConfigs {
  return Object.fromEntries(providerDefinitions.map((provider) => [
    provider.id,
    { baseUrl: provider.defaultBaseUrl, apiVersion: provider.id === "azure-openai" ? "2025-04-01-preview" : "" }
  ])) as ProviderConfigs;
}
