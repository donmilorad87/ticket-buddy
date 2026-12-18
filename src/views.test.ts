import { test } from "node:test";
import assert from "node:assert/strict";
import { parentTypeIds, reviewModal, settingsModal, templatesFromState, ticketModal, type IssueType } from "./views.ts";

const types: IssueType[] = [
  { id: "10000", name: "Epic", subtask: false, hierarchyLevel: 1 },
  { id: "10001", name: "Task", subtask: false, hierarchyLevel: 0 },
  { id: "10002", name: "Sub-task", subtask: true, hierarchyLevel: -1 },
  { id: "10003", name: "Story", subtask: false, hierarchyLevel: 0 },
];

test("parentTypeIds: epic has no parent, story/task go under an epic, sub-task under a standard issue", () => {
  assert.deepEqual(parentTypeIds(types, types[0]), []);
  assert.deepEqual(parentTypeIds(types, types[1]), ["10000"]);
  assert.deepEqual(parentTypeIds(types, types[2]), ["10001", "10003"]);
});

test("ticketModal step 1 shows only the project picker", () => {
  const view = ticketModal({ projects: [{ key: "TB", name: "Ticket Buddy Test" }], request: "hi" });
  assert.deepEqual(view.blocks.map((b) => b.block_id), ["project"]);
  assert.equal(view.submit, undefined);
  assert.equal(JSON.parse(view.private_metadata).request, "hi");
});

test("ticketModal full form: parent is required only for sub-tasks, form is submittable", () => {
  const base = {
    projects: [{ key: "TB", name: "T" }],
    projectKey: "TB",
    issueTypes: types,
    parents: [{ key: "TB-1", summary: "Parent" }],
    fieldBlocks: [],
    unsupported: [],
    request: "do it",
  };
  const sub = ticketModal({ ...base, issueType: types[2] });
  const ids = sub.blocks.map((b) => b.block_id);
  assert.deepEqual(ids, ["project", "issuetype", "parent", "request", "files"]);
  assert.equal(sub.blocks[2].optional, false);
  assert.equal(sub.blocks[3].element.initial_value, "do it");
  assert.ok(sub.submit);

  const story = ticketModal({ ...base, issueType: types[3] });
  assert.equal(story.blocks[2].optional, true);

  const epic = ticketModal({ ...base, issueType: types[0], parents: [] });
  assert.ok(!epic.blocks.some((b) => b.block_id === "parent"));
});

test("ticketModal keeps the request short enough for Slack's 3000-char private_metadata", () => {
  const view = ticketModal({ projects: [], request: "x".repeat(5000) });
  assert.ok(view.private_metadata.length <= 3000);
});

test("ticketModal's first submit only starts the AI draft", () => {
  const view = ticketModal({
    projects: [{ key: "TB", name: "T" }],
    projectKey: "TB",
    issueTypes: types,
    issueType: types[1],
    parents: [],
    fieldBlocks: [],
    unsupported: [],
    request: "x",
  });
  assert.equal(view.submit.text, "Start");
});

test("reviewModal lets the user edit the draft, add a prompt, regenerate, then create", () => {
  const view = reviewModal("42", "Story", "TB", { summary: "Login with Google", description: "h2. Goal" });
  assert.equal(view.callback_id, "review");
  assert.equal(JSON.parse(view.private_metadata).draftId, "42");
  assert.equal(view.submit.text, "Create");
  const byId = Object.fromEntries(view.blocks.map((b) => [b.block_id, b]));
  assert.equal(byId.summary.element.initial_value, "Login with Google");
  assert.equal(byId.summary.element.max_length, 255);
  assert.equal(byId.description.element.initial_value, "h2. Goal");
  assert.equal(byId.description.element.multiline, true);
  assert.equal(byId.description.element.max_length, 3000);
  assert.equal(byId.prompt.optional, true);
  assert.equal(byId.regenerate.elements[0].action_id, "regenerate");
});

test("reviewModal clamps a description longer than Slack's 3000-char input", () => {
  const view = reviewModal("1", "Bug", "TB", { summary: "s", description: "d".repeat(5000) });
  const description = view.blocks.find((b) => b.block_id === "description")!;
  assert.equal(description.element.initial_value.length, 3000);
});

test("settingsModal has one optional template field per issue type, prefilled when saved", () => {
  const view = settingsModal("TB", "be brief", [], [
    { name: "Story", template: "h2. Problem", placeholder: "default story" },
    { name: "Sub-task", template: "", placeholder: "x".repeat(300) },
  ]);
  const story = view.blocks.find((b) => b.block_id === "tpl|Story")!;
  const sub = view.blocks.find((b) => b.block_id === "tpl|Sub-task")!;
  assert.equal(story.optional, true);
  assert.equal(story.element.multiline, true);
  assert.equal(story.element.initial_value, "h2. Problem");
  assert.equal(sub.element.initial_value, undefined);
  assert.equal(sub.element.placeholder.text.length, 150);
});

test("templatesFromState reads every tpl| block, empty ones included (empty = back to default)", () => {
  const values = {
    instructions: { v: { value: "x" } },
    "tpl|Story": { v: { value: "  h2. Problem  " } },
    "tpl|Bug": { v: { value: null } },
  };
  assert.deepEqual(templatesFromState(values), [
    { issueType: "Story", template: "h2. Problem" },
    { issueType: "Bug", template: "" },
  ]);
});
