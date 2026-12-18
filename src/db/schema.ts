import { index, integer, jsonb, pgTable, primaryKey, text, timestamp, varchar } from "drizzle-orm/pg-core";

// Per-project AI instructions, edited from the Slack App Home (replaces the OpenAI Assistants).
export const projectSettings = pgTable("project_settings", {
  projectKey: varchar("project_key", { length: 32 }).primaryKey(),
  instructions: text().notNull().default(""),
  updatedBy: varchar("updated_by", { length: 32 }),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Reference files the AI reads for every ticket of the project.
// shortcut: file bytes stored as base64 text in Postgres (max 10 MB each); move to object storage if files grow.
export const projectFiles = pgTable(
  "project_files",
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    projectKey: varchar("project_key", { length: 32 }).notNull(),
    name: varchar({ length: 255 }).notNull(),
    mimetype: varchar({ length: 127 }).notNull(),
    dataBase64: text("data_base64").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("project_files_project_key_idx").on(t.projectKey)],
);

// AI proposals waiting for review (step 2 of /ticket). Slack's private_metadata is too small to hold them.
export const ticketDrafts = pgTable("ticket_drafts", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  userId: varchar("user_id", { length: 32 }).notNull(),
  data: jsonb().notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Per project + issue type: the description structure the AI must follow (replaces the built-in guide).
export const issueTypeTemplates = pgTable(
  "issue_type_templates",
  {
    projectKey: varchar("project_key", { length: 32 }).notNull(),
    issueType: varchar("issue_type", { length: 64 }).notNull(),
    template: text().notNull(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.projectKey, t.issueType] })],
);
