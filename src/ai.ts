// Turns a request (plus project instructions and reference files) into a Jira summary + description.
// Replaces the old per-project OpenAI Assistants: instructions and files now live in the bot settings.
import type OpenAI from "openai";
import type { EasyInputMessage, ResponseInputContent } from "openai/resources/responses/responses";

export type RefFile = { name: string; mimetype: string; dataBase64: string };
export type TicketDraft = { summary: string; description: string };
// `revision`: the user's (possibly edited) draft plus an extra prompt, for the review step's Regenerate.
export type DraftArgs = {
  issueType: string;
  projectKey: string;
  instructions: string;
  request: string;
  files: RefFile[];
  revision?: { draft: TicketDraft; prompt: string };
  template?: string; // the project's structure for this issue type, replaces the built-in guide
};

const MAX_SUMMARY = 255; // Jira summary limit
const MAX_TEXT_FILE_CHARS = 100_000;
const TEXT_MIME = /^(text\/|application\/(json|xml|x-yaml|yaml|csv|javascript|typescript|sql))/;
const IMAGE_MIME = /^image\/(png|jpeg|gif|webp)$/;

const BASE_RULES = `You write Jira issues from a short request.
Return a concise summary (one line, max ${MAX_SUMMARY} chars) and a description in Jira wiki markup
(h2. headings, * bullets, # numbered lists, *bold*, {{code}}, {code}...{code} blocks). Never use Markdown.
Write the ticket in English, even when the request or files are in another language (project instructions may choose another language). Do not invent facts: put open questions under "h2. Open questions".
Keep the description under 2800 characters (it is edited in a Slack text box).`;

const TYPE_GUIDE: Record<string, string> = {
  Epic: "This is an Epic: sections Goal, Scope, Out of scope, Success criteria.",
  Story: "This is a Story: start with 'As a <role>, I want <goal>, so that <benefit>', then Acceptance criteria as a numbered list.",
  Task: "This is a Task: sections Context, What to do (checklist), Definition of done.",
  Bug: "This is a Bug: sections Steps to reproduce, Expected result, Actual result, Environment, Impact.",
  "Sub-task": "This is a Sub-task: one focused piece of work: sections What to do, Definition of done.",
};

const DRAFT_FORMAT = {
  type: "json_schema" as const,
  name: "jira_issue",
  strict: true,
  schema: {
    type: "object",
    properties: { summary: { type: "string" }, description: { type: "string" } },
    required: ["summary", "description"],
    additionalProperties: false,
  },
};

export function defaultGuide(issueType: string): string {
  return TYPE_GUIDE[issueType] ?? `This is a ${issueType}.`;
}

export function fileToContent(file: RefFile): ResponseInputContent | null {
  if (TEXT_MIME.test(file.mimetype) || /\.(md|txt|csv|json|ya?ml)$/i.test(file.name)) {
    const text = Buffer.from(file.dataBase64, "base64").toString("utf8").slice(0, MAX_TEXT_FILE_CHARS);
    return { type: "input_text", text: `File ${file.name}:\n${text}` };
  }
  if (file.mimetype === "application/pdf") {
    return { type: "input_file", filename: file.name, file_data: `data:application/pdf;base64,${file.dataBase64}` };
  }
  if (IMAGE_MIME.test(file.mimetype)) {
    return { type: "input_image", image_url: `data:${file.mimetype};base64,${file.dataBase64}`, detail: "auto" };
  }
  return null;
}

export function buildInput(args: DraftArgs): EasyInputMessage[] {
  const structure = args.template?.trim()
    ? `This is a ${args.issueType}. Use exactly this structure and layout for the description, filling every section:\n${args.template.trim()}`
    : defaultGuide(args.issueType);
  const parts = [BASE_RULES, structure];
  if (args.instructions.trim()) parts.push(`Project ${args.projectKey} instructions:\n${args.instructions.trim()}`);
  const content: ResponseInputContent[] = [{ type: "input_text", text: args.request }];
  for (const file of args.files) {
    const part = fileToContent(file);
    if (part) content.push(part);
    else console.warn(`[ai] skipping unsupported file type ${file.mimetype} (${file.name})`);
  }
  if (args.revision) {
    const { draft, prompt } = args.revision;
    content.push({
      type: "input_text",
      text: `Current draft (the user may have edited it; keep their edits unless asked otherwise):\nSummary: ${draft.summary}\nDescription:\n${draft.description}\n\nRevise the draft: ${prompt || "improve it"}`,
    });
  }
  return [
    { role: "system", content: parts.join("\n\n") },
    { role: "user", content },
  ];
}

export function parseDraft(text: string): TicketDraft {
  const data = JSON.parse(text) as Partial<TicketDraft>;
  const summary = String(data.summary ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_SUMMARY);
  if (!summary) throw new Error("AI returned an empty summary");
  return { summary, description: String(data.description ?? "").trim() };
}

export async function draftTicket(client: OpenAI, model: string, args: DraftArgs): Promise<TicketDraft> {
  const response = await client.responses.create({ model, input: buildInput(args), text: { format: DRAFT_FORMAT } });
  return parseDraft(response.output_text);
}
