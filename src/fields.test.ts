import { test } from "node:test";
import assert from "node:assert/strict";
import { fieldBlocks, toJiraFields, type JiraField } from "./fields.ts";

const priority: JiraField = {
  fieldId: "priority",
  name: "Priority",
  required: false,
  schema: { type: "priority", system: "priority" },
  allowedValues: [
    { id: "1", name: "Highest" },
    { id: "3", name: "Medium" },
  ],
};

test("fieldBlocks renders required fields and priority, skips the ones the form handles itself", () => {
  const fields: JiraField[] = [
    { fieldId: "summary", name: "Summary", required: true, schema: { type: "string", system: "summary" } },
    { fieldId: "project", name: "Project", required: true, schema: { type: "project", system: "project" } },
    { fieldId: "labels", name: "Labels", required: false, schema: { type: "array", items: "string" } },
    priority,
    { fieldId: "customfield_1", name: "Team", required: true, schema: { type: "string", custom: "x:textfield" } },
  ];
  const { blocks, unsupported } = fieldBlocks(fields);
  assert.deepEqual(
    blocks.map((b) => b.block_id),
    ["f|priority|option", "f|customfield_1|string"],
  );
  assert.equal(blocks[0].optional, true);
  assert.equal(blocks[1].optional, false);
  assert.deepEqual(blocks[0].element.options[0], { text: { type: "plain_text", text: "Highest" }, value: "1" });
  assert.deepEqual(unsupported, []);
});

test("fieldBlocks maps each schema type to a Slack element", () => {
  const req = (fieldId: string, schema: JiraField["schema"], extra: Partial<JiraField> = {}): JiraField => ({
    fieldId,
    name: fieldId,
    required: true,
    schema,
    ...extra,
  });
  const { blocks, unsupported } = fieldBlocks([
    req("t", { type: "string", custom: "com.atlassian.jira.plugin.system.customfieldtypes:textarea" }),
    req("n", { type: "number" }),
    req("d", { type: "date" }),
    req("l", { type: "array", items: "string" }),
    req("m", { type: "array", items: "option" }, { allowedValues: [{ id: "9", value: "Nine" }] }),
    req("u", { type: "user" }),
  ]);
  assert.deepEqual(
    blocks.map((b) => [b.block_id, b.element.type]),
    [
      ["f|t|text", "plain_text_input"],
      ["f|n|number", "number_input"],
      ["f|d|date", "datepicker"],
      ["f|l|labels", "plain_text_input"],
      ["f|m|options", "multi_static_select"],
    ],
  );
  assert.equal(blocks[0].element.multiline, true);
  assert.deepEqual(unsupported, ["u"]);
});

test("fieldBlocks caps select options at Slack's 100 and 75-char labels", () => {
  const many = Array.from({ length: 150 }, (_, i) => ({ id: String(i), name: "x".repeat(100) }));
  const { blocks } = fieldBlocks([{ ...priority, allowedValues: many }]);
  assert.equal(blocks[0].element.options.length, 100);
  assert.equal(blocks[0].element.options[0].text.text.length, 75);
});

test("toJiraFields converts modal state into Jira field values and drops empty ones", () => {
  const values = {
    request: { v: { type: "plain_text_input", value: "ignored, not a field block" } },
    "f|priority|option": { v: { selected_option: { value: "3" } } },
    "f|components|options": { v: { selected_options: [{ value: "7" }, { value: "8" }] } },
    "f|customfield_1|string": { v: { value: "  Core  " } },
    "f|customfield_2|text": { v: { value: "" } },
    "f|customfield_3|number": { v: { value: "5" } },
    "f|duedate|date": { v: { selected_date: "2026-12-31" } },
    "f|labels|labels": { v: { value: "a, b  c" } },
    "f|customfield_4|option": { v: { selected_option: null } },
  };
  assert.deepEqual(toJiraFields(values), {
    priority: { id: "3" },
    components: [{ id: "7" }, { id: "8" }],
    customfield_1: "Core",
    customfield_3: 5,
    duedate: "2026-12-31",
    labels: ["a", "b", "c"],
  });
});

test("toJiraFields rejects a block id with an unknown kind", () => {
  assert.throws(() => toJiraFields({ "f|x|weird": { v: { value: "1" } } }), /unknown field kind/);
});
