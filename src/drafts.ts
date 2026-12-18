// Ticket drafts model: the AI proposal plus everything needed to create the Jira issue after review.
import { and, eq, lt } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { ticketDrafts } from "./db/schema.ts";
import type { TicketDraft } from "./ai.ts";

export type DraftData = {
  projectKey: string;
  issueTypeId: string;
  issueTypeName: string;
  request: string;
  fields: Record<string, unknown>; // extra Jira fields from the form (priority, labels, parent…)
  fileIds: string[]; // Slack file ids; downloaded again when needed
  draft: TicketDraft;
};

const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export class Drafts {
  constructor(private db: NodePgDatabase) {}

  async create(userId: string, data: DraftData): Promise<number> {
    await this.db.delete(ticketDrafts).where(lt(ticketDrafts.createdAt, new Date(Date.now() - MAX_AGE_MS)));
    const [row] = await this.db.insert(ticketDrafts).values({ userId, data }).returning({ id: ticketDrafts.id });
    return row.id;
  }

  /** Only the user who started the draft can read it. */
  async get(id: number, userId: string): Promise<DraftData> {
    const [row] = await this.db.select({ data: ticketDrafts.data }).from(ticketDrafts).where(and(eq(ticketDrafts.id, id), eq(ticketDrafts.userId, userId)));
    if (!row) throw new Error("This draft expired or does not exist. Start again with /ticket.");
    return row.data as DraftData;
  }

  async update(id: number, userId: string, data: DraftData): Promise<void> {
    await this.db.update(ticketDrafts).set({ data }).where(and(eq(ticketDrafts.id, id), eq(ticketDrafts.userId, userId)));
  }

  async remove(id: number): Promise<void> {
    await this.db.delete(ticketDrafts).where(eq(ticketDrafts.id, id));
  }
}
