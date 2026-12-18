import { test } from "node:test";
import assert from "node:assert/strict";
import { loadSeed } from "./seed.ts";

test("seed templates fit Slack's 3000-char field and use Jira wiki markup, not Markdown", () => {
  const { instructions, templates } = loadSeed("seed");
  assert.ok(instructions.length > 0 && instructions.length <= 3000);
  assert.deepEqual(templates.map((t) => t.issueType).sort(), ["Bug", "Epic", "Story", "Sub-task", "Task"]);
  for (const t of templates) {
    assert.ok(t.template.length <= 3000, `${t.issueType} too long`);
    assert.match(t.template, /^h2\. /m, `${t.issueType} has no h2. sections`);
    assert.doesNotMatch(t.template, /^#{2,} /m, `${t.issueType} uses Markdown headings`);
    assert.match(t.template, /h2\. Open questions/, `${t.issueType} has no Open questions`);
  }
});

test("seed reference files are the PDF guides, small enough to send to the AI", () => {
  const { files } = loadSeed("seed");
  assert.ok(files.length >= 3);
  for (const f of files) {
    assert.equal(f.mimetype, "application/pdf");
    assert.match(f.name, /\.pdf$/);
    assert.ok(Buffer.from(f.dataBase64, "base64").subarray(0, 4).toString() === "%PDF", `${f.name} is not a PDF`);
    assert.ok(f.dataBase64.length < 1_000_000, `${f.name} too big`);
  }
});
