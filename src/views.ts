// Slack modal/home views as plain data, so they can be tested without Slack.
import type { Block } from "./fields.ts";

export type IssueType = { id: string; name: string; subtask: boolean; hierarchyLevel: number };
export type Project = { key: string; name: string };
export type Parent = { key: string; summary: string };
type View = Block & { blocks: Block[]; private_metadata: string };
export type TicketMeta = { request: string; projectKey?: string; issueTypeId?: string; issueTypeName?: string };
export type ProjectSettingsSummary = Project & { instructions: string; fileCount: number };

const MAX_META_REQUEST = 2500; // private_metadata is capped at 3000 chars
const MAX_OPTIONS = 100;
const plain = (text: string) => ({ type: "plain_text" as const, text, emoji: true });
const option = (text: string, value: string) => ({ text: plain(text.slice(0, 75)), value });

/** Issue types that may be the parent: sub-task -> standard issues, standard -> epics, epic -> none. */
export function parentTypeIds(types: IssueType[], type: IssueType): string[] {
  return types.filter((t) => t.hierarchyLevel === type.hierarchyLevel + 1).map((t) => t.id);
}

type TicketState = {
  projects: Project[];
  request: string;
  projectKey?: string;
  issueTypes?: IssueType[];
  issueType?: IssueType;
  parents?: Parent[];
  fieldBlocks?: Block[];
  unsupported?: string[];
};

function picker(blockId: string, label: string, actionId: string, opts: { text: string; value: string }[], selected?: string): Block {
  const options = opts.slice(0, MAX_OPTIONS).map((o) => option(o.text, o.value));
  const initial = options.find((o) => o.value === selected);
  return {
    type: "input",
    block_id: blockId,
    dispatch_action: true,
    label: plain(label),
    element: { type: "static_select", action_id: actionId, options, ...(initial ? { initial_option: initial } : {}) },
  };
}

function parentBlock(state: TicketState): Block[] {
  const type = state.issueType!;
  if (type.hierarchyLevel > 0) return [];
  const parents = state.parents ?? [];
  if (!parents.length) {
    if (!type.subtask) return [];
    return [{ type: "context", block_id: "parent", elements: [{ type: "mrkdwn", text: ":warning: A sub-task needs a parent. Create a Story/Task/Bug first." }] }];
  }
  return [
    {
      type: "input",
      block_id: "parent",
      optional: !type.subtask,
      label: plain(type.subtask ? "Parent issue" : "Epic"),
      element: {
        type: "static_select",
        action_id: "v",
        options: parents.slice(0, MAX_OPTIONS).map((p) => option(`${p.key} ${p.summary}`, p.key)),
      },
    },
  ];
}

/** The /ticket modal; it grows step by step: project -> issue type -> full form. */
export function ticketModal(state: TicketState): View {
  const meta: TicketMeta = {
    request: state.request.slice(0, MAX_META_REQUEST),
    projectKey: state.projectKey,
    issueTypeId: state.issueType?.id,
    issueTypeName: state.issueType?.name,
  };
  const blocks: Block[] = [
    picker("project", "Project", "pick_project", state.projects.map((p) => ({ text: `${p.name} (${p.key})`, value: p.key })), state.projectKey),
  ];
  if (state.issueTypes) {
    blocks.push(picker("issuetype", "Issue type", "pick_issuetype", state.issueTypes.map((t) => ({ text: t.name, value: t.id })), state.issueType?.id));
  }
  const ready = Boolean(state.issueType);
  const blocked = ready && state.issueType!.subtask && !(state.parents ?? []).length;
  if (ready) {
    blocks.push(...parentBlock(state));
    blocks.push({
      type: "input",
      block_id: "request",
      label: plain("What do you need?"),
      element: { type: "plain_text_input", action_id: "v", multiline: true, ...(state.request ? { initial_value: state.request } : {}) },
      hint: plain("BS Ticket Buddy writes the summary and description from this, using the project's instructions."),
    });
    blocks.push(...(state.fieldBlocks ?? []));
    blocks.push({
      type: "input",
      block_id: "files",
      optional: true,
      label: plain("Files (screenshots, specs…)"),
      element: { type: "file_input", action_id: "v", max_files: 5 },
    });
    if (state.unsupported?.length) {
      blocks.push({ type: "context", elements: [{ type: "mrkdwn", text: `:warning: Required fields BS Ticket Buddy cannot fill yet: ${state.unsupported.join(", ")}` }] });
    }
  }
  return {
    type: "modal",
    callback_id: "ticket",
    title: plain("BS Ticket Buddy"),
    close: plain("Cancel"),
    ...(ready && !blocked ? { submit: plain("Start") } : {}),
    private_metadata: JSON.stringify(meta),
    blocks,
  };
}

const MAX_INPUT = 3000; // Slack plain_text_input limit

/** Step 2: the AI proposal, editable by hand, with an extra prompt + Regenerate; submit creates the Jira issue. */
export function reviewModal(draftId: string, issueTypeName: string, projectKey: string, draft: { summary: string; description: string }): View {
  return {
    type: "modal",
    callback_id: "review",
    title: plain(`Review ${issueTypeName}`.slice(0, 24)),
    submit: plain("Create"),
    close: plain("Cancel"),
    private_metadata: JSON.stringify({ draftId }),
    blocks: [
      { type: "context", elements: [{ type: "mrkdwn", text: `AI proposal for a *${issueTypeName}* in *${projectKey}*. Edit it, or add a prompt and regenerate.` }] },
      {
        type: "input",
        block_id: "summary",
        label: plain("Summary"),
        element: { type: "plain_text_input", action_id: "v", max_length: 255, initial_value: draft.summary.slice(0, 255) },
      },
      {
        type: "input",
        block_id: "description",
        label: plain("Description (Jira wiki markup)"),
        element: { type: "plain_text_input", action_id: "v", multiline: true, max_length: MAX_INPUT, initial_value: draft.description.slice(0, MAX_INPUT) },
      },
      { type: "divider" },
      {
        type: "input",
        block_id: "prompt",
        optional: true,
        label: plain("Additional prompt"),
        element: { type: "plain_text_input", action_id: "v", multiline: true, placeholder: plain("e.g. add acceptance criteria for errors, make it shorter…") },
        hint: plain("Click Regenerate to apply it. Create uses the summary and description above."),
      },
      {
        type: "actions",
        block_id: "regenerate",
        elements: [{ type: "button", action_id: "regenerate", text: plain("🔄 Regenerate") }],
      },
    ],
  };
}

export function messageModal(title: string, text: string): Block {
  return {
    type: "modal",
    title: plain(title.slice(0, 24)),
    close: plain("Close"),
    blocks: [{ type: "section", text: { type: "mrkdwn", text: text.slice(0, 3000) } }],
  };
}

export function homeView(projects: ProjectSettingsSummary[]): Block {
  const blocks: Block[] = [
    { type: "header", text: plain("BS Ticket Buddy settings") },
    { type: "context", elements: [{ type: "mrkdwn", text: "Per project: instructions and reference files the AI uses when it writes tickets. Use `/ticket` to create one." }] },
    { type: "divider" },
  ];
  for (const p of projects.slice(0, 30)) {
    const preview = p.instructions.trim() ? p.instructions.trim().slice(0, 200) : "_No instructions yet_";
    blocks.push({
      type: "section",
      text: { type: "mrkdwn", text: `*${p.name}* (${p.key}) · ${p.fileCount} file(s)\n${preview}` },
      accessory: { type: "button", action_id: "edit_settings", value: p.key, text: plain("Edit") },
    });
  }
  if (!projects.length) blocks.push({ type: "section", text: { type: "mrkdwn", text: "No Jira projects found." } });
  return { type: "home", blocks };
}

export type TypeTemplateField = { name: string; template: string; placeholder: string };

export function settingsModal(projectKey: string, instructions: string, files: { id: number; name: string }[], types: TypeTemplateField[] = []): View {
  const blocks: Block[] = [
    {
      type: "input",
      block_id: "instructions",
      optional: true,
      label: plain("Instructions for the AI"),
      element: { type: "plain_text_input", action_id: "v", multiline: true, max_length: MAX_INPUT, ...(instructions ? { initial_value: instructions } : {}) },
      hint: plain("Tone, language, definitions of done, glossary… used for every ticket in this project."),
    },
  ];
  if (types.length) {
    blocks.push(
      { type: "header", text: plain("Templates per issue type") },
      { type: "context", elements: [{ type: "mrkdwn", text: "The structure/layout the AI must follow for that type, in Jira wiki markup (e.g. `h2. Problem`, `# step`). Leave empty for the built-in default shown in grey." }] },
    );
    for (const t of types.slice(0, 20)) {
      blocks.push({
        type: "input",
        block_id: `tpl|${t.name}`,
        optional: true,
        label: plain(`${t.name} template`),
        element: {
          type: "plain_text_input",
          action_id: "v",
          multiline: true,
          max_length: MAX_INPUT,
          placeholder: plain(t.placeholder.slice(0, 150)),
          ...(t.template ? { initial_value: t.template } : {}),
        },
      });
    }
    blocks.push({ type: "divider" });
  }
  if (files.length) {
    blocks.push({
      type: "input",
      block_id: "remove",
      optional: true,
      label: plain("Remove reference files"),
      element: { type: "checkboxes", action_id: "v", options: files.slice(0, 10).map((f) => option(f.name, String(f.id))) },
    });
  }
  blocks.push({
    type: "input",
    block_id: "files",
    optional: true,
    label: plain("Add reference files (text, Markdown, PDF, images)"),
    element: { type: "file_input", action_id: "v", max_files: 10 },
  });
  return {
    type: "modal",
    callback_id: "settings",
    title: plain(`Settings · ${projectKey}`.slice(0, 24)),
    submit: plain("Save"),
    close: plain("Cancel"),
    private_metadata: JSON.stringify({ projectKey }),
    blocks,
  };
}

/** Settings modal state -> one entry per issue-type template block; "" means "use the default". */
export function templatesFromState(values: Record<string, Record<string, Block>>): { issueType: string; template: string }[] {
  return Object.entries(values)
    .filter(([blockId]) => blockId.startsWith("tpl|"))
    .map(([blockId, actions]) => ({ issueType: blockId.slice(4), template: String(actions.v?.value ?? "").trim() }));
}
