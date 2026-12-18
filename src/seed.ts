// Applies the reference instructions, per-type templates and PDF guides in seed/ to a Jira project: npm run seed -- TB
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

export function loadSeed(dir: string) {
  const templates = readdirSync(join(dir, "templates"))
    .filter((f) => f.endsWith(".txt"))
    .map((f) => ({ issueType: basename(f, ".txt"), template: readFileSync(join(dir, "templates", f), "utf8").trim() }));
  const files = readdirSync(join(dir, "files"))
    .filter((f) => f.endsWith(".pdf"))
    .map((f) => ({ name: f, mimetype: "application/pdf", dataBase64: readFileSync(join(dir, "files", f)).toString("base64") }));
  return { instructions: readFileSync(join(dir, "instructions.txt"), "utf8").trim(), templates, files };
}

if (import.meta.main) {
  const projectKey = process.argv[2] ?? "";
  if (!/^[A-Z][A-Z0-9_]{0,31}$/.test(projectKey)) throw new Error("usage: npm run seed -- <PROJECT_KEY>");
  if (existsSync(".env")) process.loadEnvFile();
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const { Settings } = await import("./settings.ts");
  const db = drizzle(process.env.DATABASE_URL ?? "");
  await migrate(db, { migrationsFolder: "drizzle" });
  const { instructions, templates, files } = loadSeed("seed");
  const settings = new Settings(db);
  await settings.saveInstructions(projectKey, instructions, "seed");
  await settings.saveTemplates(projectKey, templates);
  await settings.replaceFiles(projectKey, files);
  console.log(`Seeded ${projectKey}: instructions, templates (${templates.map((t) => t.issueType).join(", ")}), files (${files.map((f) => f.name).join(", ")})`);
  await db.$client.end();
}
