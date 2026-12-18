import { existsSync } from "node:fs";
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
const me = await jira.myself(); // fail fast on a bad Jira token
const app = createApp({ config, jira, settings: new Settings(db), drafts: new Drafts(db) });
await app.start();
console.log(`⚡️ BS Ticket Buddy is running (Socket Mode), Jira ${config.jiraHost} as ${me.displayName}`);
