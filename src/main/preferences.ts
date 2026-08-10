import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import {
  defaultAppPreferences,
  type AppPreferences,
  type FontFamilyPreference,
  type ThemePreference
} from "../shared/types";
import {
  defaultProviderConfigs,
  modelProviderIds,
  type ModelProviderId,
  type ProviderConfigs
} from "../shared/providers";

const themes = new Set<ThemePreference>(["system", "light", "dark"]);
const fontFamilies = new Set<FontFamilyPreference>(["system", "sans", "serif", "mono"]);
const reasoningEfforts = new Set(["none", "minimal", "low", "medium", "high", "xhigh"]);
const permissionModes = new Set<AppPreferences["permissionMode"]>(["read-only", "workspace-write", "full-access"]);
const providers = new Set<ModelProviderId>(modelProviderIds);

function normalizedProviderConfigs(value: unknown): ProviderConfigs {
  const defaults = defaultProviderConfigs();
  if (!value || typeof value !== "object") return defaults;
  const candidate = value as Partial<Record<ModelProviderId, Partial<ProviderConfigs[ModelProviderId]>>>;
  for (const provider of modelProviderIds) {
    const config = candidate[provider];
    if (!config || typeof config !== "object") continue;
    defaults[provider] = {
      baseUrl: typeof config.baseUrl === "string" && config.baseUrl.trim()
        ? config.baseUrl.trim().replace(/\/+$/, "")
        : defaults[provider].baseUrl,
      apiVersion: typeof config.apiVersion === "string" ? config.apiVersion.trim() : defaults[provider].apiVersion
    };
  }
  return defaults;
}

function normalizedPreferences(value: unknown): AppPreferences {
  const candidate = value && typeof value === "object" ? value as Partial<AppPreferences> : {};
  return {
    model: typeof candidate.model === "string" && candidate.model.trim() ? candidate.model.trim() : null,
    modelProvider: candidate.modelProvider && providers.has(candidate.modelProvider)
      ? candidate.modelProvider
      : defaultAppPreferences.modelProvider,
    providerConfigs: normalizedProviderConfigs(candidate.providerConfigs),
    reasoningEffort: typeof candidate.reasoningEffort === "string" && reasoningEfforts.has(candidate.reasoningEffort)
      ? candidate.reasoningEffort
      : defaultAppPreferences.reasoningEffort,
    permissionMode: candidate.permissionMode && permissionModes.has(candidate.permissionMode)
      ? candidate.permissionMode
      : defaultAppPreferences.permissionMode,
    theme: candidate.theme && themes.has(candidate.theme) ? candidate.theme : defaultAppPreferences.theme,
    fontFamily: candidate.fontFamily && fontFamilies.has(candidate.fontFamily)
      ? candidate.fontFamily
      : defaultAppPreferences.fontFamily,
    fontSize: typeof candidate.fontSize === "number" && Number.isFinite(candidate.fontSize)
      ? Math.min(16, Math.max(11, Math.round(candidate.fontSize)))
      : defaultAppPreferences.fontSize,
    reduceMotion: candidate.reduceMotion === true
  };
}

export class PreferencesStore {
  constructor(private readonly filePath: string) {}

  async get(): Promise<AppPreferences> {
    try {
      return normalizedPreferences(JSON.parse(await readFile(this.filePath, "utf8")));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT" || error instanceof SyntaxError) {
        return { ...defaultAppPreferences, providerConfigs: defaultProviderConfigs() };
      }
      throw error;
    }
  }

  async update(preferences: AppPreferences): Promise<AppPreferences> {
    const normalized = normalizedPreferences(preferences);
    await mkdir(dirname(this.filePath), { recursive: true });
    await writeFile(this.filePath, `${JSON.stringify(normalized, null, 2)}\n`, "utf8");
    return normalized;
  }
}
