// Applies the reference instructions + per-type templates in seed/ to a Jira project: npm run seed -- TB
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

export function loadSeed(dir: string) {
  const templates = readdirSync(join(dir, "templates"))
    .filter((f) => f.endsWith(".txt"))
    .map((f) => ({ issueType: basename(f, ".txt"), template: readFileSync(join(dir, "templates", f), "utf8").trim() }));
  return { instructions: readFileSync(join(dir, "instructions.txt"), "utf8").trim(), templates };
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
  const { instructions, templates } = loadSeed("seed");
  const settings = new Settings(db);
  await settings.saveInstructions(projectKey, instructions, "seed");
  await settings.saveTemplates(projectKey, templates);
  console.log(`Seeded ${projectKey}: instructions + ${templates.map((t) => t.issueType).join(", ")}`);
  await db.$client.end();
}
