import { test } from "node:test";
import assert from "node:assert/strict";
import { buildInput, defaultGuide, parseDraft, fileToContent } from "./ai.ts";

const b64 = (s: string) => Buffer.from(s).toString("base64");

test("buildInput puts base rules, type guide and project instructions in the system message", () => {
  const input = buildInput({
    issueType: "Bug",
    projectKey: "TB",
    instructions: "Always mention the affected module.",
    request: "Login button does nothing",
    files: [],
  });
  assert.equal(input[0].role, "system");
  const system = input[0].content as string;
  assert.match(system, /Jira wiki markup/);
  assert.match(system, /Steps to reproduce/);
  assert.match(system, /Always mention the affected module\./);
  assert.equal(input[1].role, "user");
  assert.deepEqual(input[1].content, [{ type: "input_text", text: "Login button does nothing" }]);
});

test("buildInput omits the project section when there are no instructions", () => {
  const input = buildInput({ issueType: "Task", projectKey: "TB", instructions: "", request: "x", files: [] });
  assert.doesNotMatch(input[0].content as string, /Project TB instructions/);
});

test("fileToContent turns text, PDF and images into input parts and skips the rest", () => {
  assert.deepEqual(fileToContent({ name: "notes.md", mimetype: "text/markdown", dataBase64: b64("# hi") }), {
    type: "input_text",
    text: "File notes.md:\n# hi",
  });
  assert.deepEqual(fileToContent({ name: "a.json", mimetype: "application/json", dataBase64: b64("{}") }), {
    type: "input_text",
    text: "File a.json:\n{}",
  });
  assert.deepEqual(fileToContent({ name: "spec.pdf", mimetype: "application/pdf", dataBase64: "QUJD" }), {
    type: "input_file",
    filename: "spec.pdf",
    file_data: "data:application/pdf;base64,QUJD",
  });
  assert.deepEqual(fileToContent({ name: "s.png", mimetype: "image/png", dataBase64: "QUJD" }), {
    type: "input_image",
    image_url: "data:image/png;base64,QUJD",
    detail: "auto",
  });
  assert.equal(fileToContent({ name: "x.zip", mimetype: "application/zip", dataBase64: "QUJD" }), null);
});

test("buildInput appends supported files after the request", () => {
  const input = buildInput({
    issueType: "Story",
    projectKey: "TB",
    instructions: "",
    request: "r",
    files: [
      { name: "a.txt", mimetype: "text/plain", dataBase64: b64("A") },
      { name: "b.zip", mimetype: "application/zip", dataBase64: "QUJD" },
    ],
  });
  assert.equal((input[1].content as unknown[]).length, 2);
});

test("parseDraft reads the structured answer and clamps the summary", () => {
  const draft = parseDraft(JSON.stringify({ summary: `  ${"s".repeat(300)}\n`, description: "h2. Goal" }));
  assert.equal(draft.summary.length, 255);
  assert.equal(draft.description, "h2. Goal");
});

test("parseDraft rejects an answer without a summary", () => {
  assert.throws(() => parseDraft(JSON.stringify({ summary: " ", description: "d" })), /empty summary/);
  assert.throws(() => parseDraft("not json"), SyntaxError);
});

test("buildInput with a revision sends the current (edited) draft and the extra prompt", () => {
  const input = buildInput({
    issueType: "Story",
    projectKey: "TB",
    instructions: "",
    request: "Google login",
    files: [],
    revision: { draft: { summary: "Edited title", description: "h2. Edited" }, prompt: "Add acceptance criteria for errors" },
  });
  const parts = input[1].content as { type: string; text?: string }[];
  const revision = parts.find((p) => p.text?.includes("Current draft"))!;
  assert.match(revision.text!, /Edited title/);
  assert.match(revision.text!, /h2\. Edited/);
  assert.match(revision.text!, /Add acceptance criteria for errors/);
});

test("the base rules keep the description within Slack's editable size", () => {
  const input = buildInput({ issueType: "Task", projectKey: "TB", instructions: "", request: "x", files: [] });
  assert.match(input[0].content as string, /2800 characters/);
});

test("buildInput uses the project's template for the issue type instead of the built-in guide", () => {
  const template = "h2. Problem\nh2. Proposal\nh2. Acceptance criteria";
  const input = buildInput({ issueType: "Story", projectKey: "TB", instructions: "", template, request: "x", files: [] });
  const system = input[0].content as string;
  assert.match(system, /Use exactly this structure/);
  assert.match(system, /h2\. Proposal/);
  assert.doesNotMatch(system, /As a <role>/);
});

test("defaultGuide exposes the built-in structure per type", () => {
  assert.match(defaultGuide("Bug"), /Steps to reproduce/);
  assert.match(defaultGuide("Whatever"), /Whatever/);
});

test("tickets are written in English by default, whatever the request's language", () => {
  const input = buildInput({ issueType: "Bug", projectKey: "TB", instructions: "", request: "login dugme ne radi", files: [] });
  const system = input[0].content as string;
  assert.match(system, /Write the ticket in English/);
  assert.doesNotMatch(system, /same language as the request/);
});
