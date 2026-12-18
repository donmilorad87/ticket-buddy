// Jira create-meta fields <-> Slack modal input blocks.
// The block_id carries everything needed to convert the answer back: "f|<fieldId>|<kind>".

export type JiraField = {
  fieldId: string;
  name: string;
  required: boolean;
  schema: { type: string; items?: string; custom?: string; system?: string };
  allowedValues?: { id: string; name?: string; value?: string }[];
};

type FieldKind = "option" | "options" | "string" | "text" | "number" | "date" | "labels";
const KINDS = new Set<FieldKind>(["option", "options", "string", "text", "number", "date", "labels"]);

// The form fills these itself (project/type/parent pickers, AI summary + description, files).
const HANDLED_BY_FORM = new Set(["project", "issuetype", "summary", "description", "reporter", "parent", "attachment", "issuelinks"]);
const MAX_OPTIONS = 100; // Slack limit per select
const MAX_OPTION_TEXT = 75; // Slack limit per option label

// Slack Block Kit JSON is loosely typed on purpose: it is plain data sent to the API.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Block = Record<string, any>;

function fieldKind(field: JiraField): FieldKind | null {
  const { type, items, custom } = field.schema;
  if (field.allowedValues?.length) return type === "array" ? "options" : "option";
  if (type === "string") return custom?.endsWith(":textarea") ? "text" : "string";
  if (type === "number") return "number";
  if (type === "date") return "date";
  if (type === "array" && items === "string") return "labels";
  return null;
}

function options(field: JiraField) {
  return (field.allowedValues ?? []).slice(0, MAX_OPTIONS).map((v) => ({
    text: { type: "plain_text", text: String(v.name ?? v.value ?? v.id).slice(0, MAX_OPTION_TEXT) },
    value: v.id,
  }));
}

function element(kind: FieldKind, field: JiraField): Block {
  switch (kind) {
    case "option":
      return { type: "static_select", action_id: "v", options: options(field) };
    case "options":
      return { type: "multi_static_select", action_id: "v", options: options(field) };
    case "string":
      return { type: "plain_text_input", action_id: "v" };
    case "text":
      return { type: "plain_text_input", action_id: "v", multiline: true };
    case "number":
      return { type: "number_input", action_id: "v", is_decimal_allowed: true };
    case "date":
      return { type: "datepicker", action_id: "v" };
    case "labels":
      return { type: "plain_text_input", action_id: "v", placeholder: { type: "plain_text", text: "comma or space separated" } };
  }
}

/** Input blocks for the required fields (plus Priority); `unsupported` lists required fields we cannot render. */
export function fieldBlocks(fields: JiraField[]): { blocks: Block[]; unsupported: string[] } {
  const blocks: Block[] = [];
  const unsupported: string[] = [];
  for (const field of fields) {
    if (HANDLED_BY_FORM.has(field.fieldId)) continue;
    if (!field.required && field.fieldId !== "priority") continue;
    const kind = fieldKind(field);
    if (!kind) {
      if (field.required) unsupported.push(field.name);
      continue;
    }
    blocks.push({
      type: "input",
      block_id: `f|${field.fieldId}|${kind}`,
      optional: !field.required,
      label: { type: "plain_text", text: field.name.slice(0, 2000) },
      element: element(kind, field),
    });
  }
  return { blocks, unsupported };
}

function convert(kind: FieldKind, el: Block): unknown {
  switch (kind) {
    case "option":
      return el.selected_option ? { id: el.selected_option.value } : undefined;
    case "options":
      return el.selected_options?.length ? el.selected_options.map((o: Block) => ({ id: o.value })) : undefined;
    case "string":
    case "text":
      return el.value?.trim() || undefined;
    case "number":
      return el.value ? Number(el.value) : undefined;
    case "date":
      return el.selected_date ?? undefined;
    case "labels": {
      const labels = String(el.value ?? "").split(/[\s,]+/).filter(Boolean);
      return labels.length ? labels : undefined;
    }
  }
}

/** Modal `state.values` -> Jira `fields` for every "f|…" block; empty answers are left out. */
export function toJiraFields(values: Record<string, Record<string, Block>>): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  for (const [blockId, actions] of Object.entries(values)) {
    if (!blockId.startsWith("f|")) continue;
    const [, fieldId, kind] = blockId.split("|");
    if (!KINDS.has(kind as FieldKind)) throw new Error(`unknown field kind in block ${blockId}`);
    const value = convert(kind as FieldKind, actions.v ?? {});
    if (value !== undefined) fields[fieldId] = value;
  }
  return fields;
}
