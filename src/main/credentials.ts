import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { safeStorage } from "electron";
import type { ModelProviderId } from "../shared/providers";

interface StoredCredentials {
  providerApiKeys?: Partial<Record<ModelProviderId, string>>;
  openRouterApiKey?: string;
}

export class CredentialsStore {
  constructor(private readonly filePath: string) {}

  async getProviderApiKey(provider: ModelProviderId): Promise<string | null> {
    let stored: StoredCredentials;
    try {
      stored = JSON.parse(await readFile(this.filePath, "utf8")) as StoredCredentials;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT" || error instanceof SyntaxError) return null;
      throw error;
    }
    const encrypted = stored.providerApiKeys?.[provider]
      ?? (provider === "openrouter" ? stored.openRouterApiKey : undefined);
    if (!encrypted || !safeStorage.isEncryptionAvailable()) return null;
    try {
      return safeStorage.decryptString(Buffer.from(encrypted, "base64"));
    } catch {
      return null;
    }
  }

  async updateProviderApiKey(provider: ModelProviderId, apiKey: string | null): Promise<void> {
    const normalized = apiKey?.trim() || null;
    if (normalized && !safeStorage.isEncryptionAvailable()) {
      throw new Error("系统安全存储当前不可用，无法安全保存 API Key");
    }
    const stored = await this.read();
    const providerApiKeys = { ...stored.providerApiKeys };
    if (normalized) providerApiKeys[provider] = safeStorage.encryptString(normalized).toString("base64");
    else delete providerApiKeys[provider];
    await this.write({ providerApiKeys });
  }

  private async read(): Promise<StoredCredentials> {
    try {
      return JSON.parse(await readFile(this.filePath, "utf8")) as StoredCredentials;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT" || error instanceof SyntaxError) return {};
      throw error;
    }
  }

  private async write(credentials: StoredCredentials): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });
    await writeFile(this.filePath, `${JSON.stringify(credentials, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  }
}
