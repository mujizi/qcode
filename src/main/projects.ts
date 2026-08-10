import { randomUUID } from "node:crypto";
import { basename, dirname, resolve } from "node:path";
import { promises as fs } from "node:fs";
import type { ProjectRecord } from "../shared/types";

export class ProjectStore {
  constructor(private readonly filePath: string) {}

  async list(): Promise<ProjectRecord[]> {
    try {
      const content = await fs.readFile(this.filePath, "utf8");
      return JSON.parse(content) as ProjectRecord[];
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }

  async add(path: string): Promise<ProjectRecord> {
    const absolutePath = resolve(path);
    const stat = await fs.stat(absolutePath);
    if (!stat.isDirectory()) throw new Error("Project path must be a directory");
    const projects = await this.list();
    const existing = projects.find((project) => project.path === absolutePath);
    if (existing) return existing;
    const project: ProjectRecord = {
      id: randomUUID(),
      name: basename(absolutePath),
      path: absolutePath,
      createdAt: Date.now(),
      pinned: false
    };
    projects.push(project);
    await this.save(projects);
    return project;
  }

  async remove(id: string): Promise<ProjectRecord[]> {
    const projects = (await this.list()).filter((project) => project.id !== id);
    await this.save(projects);
    return projects;
  }

  async rename(id: string, name: string): Promise<ProjectRecord[]> {
    const projects = (await this.list()).map((project) =>
      project.id === id ? { ...project, name: name.trim() || project.name } : project
    );
    await this.save(projects);
    return projects;
  }

  async pin(id: string, pinned: boolean): Promise<ProjectRecord[]> {
    const projects = (await this.list()).map((project) =>
      project.id === id ? { ...project, pinned } : project
    );
    await this.save(projects);
    return projects;
  }

  private async save(projects: ProjectRecord[]): Promise<void> {
    await fs.mkdir(dirname(this.filePath), { recursive: true });
    await fs.writeFile(this.filePath, `${JSON.stringify(projects, null, 2)}\n`, "utf8");
  }
}
