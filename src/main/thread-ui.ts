import { promises as fs } from "node:fs";
import { dirname } from "node:path";
import type { ThreadUiMetadata } from "../shared/types";

export class ThreadUiStore {
  constructor(private readonly filePath: string) {}

  async list(): Promise<ThreadUiMetadata[]> {
    try {
      const content = await fs.readFile(this.filePath, "utf8");
      return JSON.parse(content) as ThreadUiMetadata[];
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }

  async setPinned(threadId: string, pinned: boolean): Promise<ThreadUiMetadata[]> {
    const metadata = await this.list();
    const existing = metadata.findIndex((entry) => entry.threadId === threadId);
    if (existing >= 0) metadata[existing] = { threadId, pinned };
    else metadata.push({ threadId, pinned });
    await this.save(metadata);
    return metadata;
  }

  private async save(metadata: ThreadUiMetadata[]): Promise<void> {
    await fs.mkdir(dirname(this.filePath), { recursive: true });
    await fs.writeFile(this.filePath, `${JSON.stringify(metadata, null, 2)}\n`, "utf8");
  }
}
