import { existsSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { loadConfig } from "./config.ts";
import { Jira } from "./jira.ts";
import { Settings } from "./settings.ts";
import { Drafts } from "./drafts.ts";
import { createApp } from "./app.ts";

if (existsSync(".env")) process.loadEnvFile(); // in Docker the env comes from compose
const config = loadConfig();
const db = drizzle(config.databaseUrl);
await migrate(db, { migrationsFolder: "drizzle" });

const jira = new Jira(config.jiraHost, config.jiraEmail, config.jiraApiToken);

/** Checks the Jira token at startup; retries network blips (5 tries, 5 s apart), then fails loudly. */
async function jiraUser(): Promise<{ displayName: string }> {
  const MAX_TRIES = 5;
  for (let attempt = 1; attempt < MAX_TRIES; attempt++) {
    try {
      return await jira.myself();
    } catch (err) {
      console.warn(`[jira] not reachable (try ${attempt}/${MAX_TRIES}): ${err instanceof Error ? err.message : err}`);
      await sleep(5000);
    }
  }
  return jira.myself();
}
const me = await jiraUser();
const app = createApp({ config, jira, settings: new Settings(db), drafts: new Drafts(db) });
await app.start();
console.log(`⚡️ BS Ticket Buddy is running (Socket Mode), Jira ${config.jiraHost} as ${me.displayName}`);
