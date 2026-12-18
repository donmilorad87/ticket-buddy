// Project settings model: the SQL for project_settings / project_files lives here.
import { and, count, eq, inArray } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { issueTypeTemplates, projectFiles, projectSettings } from "./db/schema.ts";
import type { RefFile } from "./ai.ts";

export class Settings {
  constructor(private db: NodePgDatabase) {}

  async instructions(projectKey: string): Promise<string> {
    const [row] = await this.db.select({ v: projectSettings.instructions }).from(projectSettings).where(eq(projectSettings.projectKey, projectKey));
    return row?.v ?? "";
  }

  async saveInstructions(projectKey: string, instructions: string, userId: string): Promise<void> {
    const values = { instructions, updatedBy: userId, updatedAt: new Date() };
    await this.db.insert(projectSettings).values({ projectKey, ...values }).onConflictDoUpdate({ target: projectSettings.projectKey, set: values });
  }

  async templates(projectKey: string): Promise<Map<string, string>> {
    const rows = await this.db.select().from(issueTypeTemplates).where(eq(issueTypeTemplates.projectKey, projectKey));
    return new Map(rows.map((r) => [r.issueType, r.template]));
  }

  async template(projectKey: string, issueType: string): Promise<string> {
    return (await this.templates(projectKey)).get(issueType) ?? "";
  }

  /** Saves non-empty templates; an empty one is deleted so the built-in default applies again. */
  async saveTemplates(projectKey: string, templates: { issueType: string; template: string }[]): Promise<void> {
    for (const { issueType, template } of templates) {
      const key = and(eq(issueTypeTemplates.projectKey, projectKey), eq(issueTypeTemplates.issueType, issueType));
      if (!template) {
        await this.db.delete(issueTypeTemplates).where(key);
        continue;
      }
      const set = { template, updatedAt: new Date() };
      await this.db
        .insert(issueTypeTemplates)
        .values({ projectKey, issueType, ...set })
        .onConflictDoUpdate({ target: [issueTypeTemplates.projectKey, issueTypeTemplates.issueType], set });
    }
  }

  async files(projectKey: string): Promise<RefFile[]> {
    return this.db
      .select({ name: projectFiles.name, mimetype: projectFiles.mimetype, dataBase64: projectFiles.dataBase64 })
      .from(projectFiles)
      .where(eq(projectFiles.projectKey, projectKey));
  }

  async fileNames(projectKey: string): Promise<{ id: number; name: string }[]> {
    return this.db.select({ id: projectFiles.id, name: projectFiles.name }).from(projectFiles).where(eq(projectFiles.projectKey, projectKey));
  }

  async addFiles(projectKey: string, files: RefFile[]): Promise<void> {
    if (files.length) await this.db.insert(projectFiles).values(files.map((f) => ({ projectKey, ...f })));
  }

  /** Adds files, replacing the project's files with the same name (used by the seed, so reruns do not duplicate). */
  async replaceFiles(projectKey: string, files: RefFile[]): Promise<void> {
    if (!files.length) return;
    await this.db.transaction(async (tx) => {
      await tx.delete(projectFiles).where(and(eq(projectFiles.projectKey, projectKey), inArray(projectFiles.name, files.map((f) => f.name))));
      await tx.insert(projectFiles).values(files.map((f) => ({ projectKey, ...f })));
    });
  }

  /** Scoped to the project so a forged id cannot delete another project's file. */
  async removeFiles(projectKey: string, ids: number[]): Promise<void> {
    if (ids.length) await this.db.delete(projectFiles).where(and(eq(projectFiles.projectKey, projectKey), inArray(projectFiles.id, ids)));
  }

  async summaries(): Promise<Map<string, { instructions: string; fileCount: number }>> {
    const settings = await this.db.select().from(projectSettings);
    const counts = await this.db.select({ key: projectFiles.projectKey, n: count() }).from(projectFiles).groupBy(projectFiles.projectKey);
    const out = new Map(settings.map((s) => [s.projectKey, { instructions: s.instructions, fileCount: 0 }]));
    for (const c of counts) out.set(c.key, { instructions: out.get(c.key)?.instructions ?? "", fileCount: c.n });
    return out;
  }
}
