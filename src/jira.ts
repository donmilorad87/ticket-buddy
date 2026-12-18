// Minimal Jira Cloud REST client (replaces jira-client, which pulled in the deprecated `request`).
import type { JiraField } from "./fields.ts";
import type { IssueType, Parent, Project } from "./views.ts";
import type { RefFile } from "./ai.ts";

const PROJECT_KEY = /^[A-Z][A-Z0-9_]{0,31}$/;
const ISSUE_TYPE_ID = /^\d+$/;

export class Jira {
  private auth: string;

  constructor(readonly host: string, email: string, apiToken: string) {
    this.auth = "Basic " + Buffer.from(`${email}:${apiToken}`).toString("base64");
  }

  browseUrl(issueKey: string): string {
    return `https://${this.host}/browse/${issueKey}`;
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(`https://${this.host}${path}`, {
      method,
      headers: { Authorization: this.auth, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`Jira ${method} ${path} -> ${res.status}: ${text.slice(0, 500)}`);
    return (text ? JSON.parse(text) : undefined) as T;
  }

  async myself(): Promise<{ displayName: string }> {
    return this.request("GET", "/rest/api/2/myself");
  }

  async projects(): Promise<Project[]> {
    const page = await this.request<{ values: Project[] }>("GET", "/rest/api/2/project/search?maxResults=100&orderBy=name");
    return page.values.map(({ key, name }) => ({ key, name }));
  }

  async issueTypes(projectKey: string): Promise<IssueType[]> {
    if (!PROJECT_KEY.test(projectKey)) throw new Error(`invalid project key ${projectKey}`);
    const page = await this.request<{ issueTypes: IssueType[] }>("GET", `/rest/api/2/issue/createmeta/${projectKey}/issuetypes`);
    return page.issueTypes.map(({ id, name, subtask, hierarchyLevel }) => ({ id, name, subtask, hierarchyLevel }));
  }

  async createFields(projectKey: string, issueTypeId: string): Promise<JiraField[]> {
    if (!PROJECT_KEY.test(projectKey) || !ISSUE_TYPE_ID.test(issueTypeId)) throw new Error("invalid project key or issue type");
    const page = await this.request<{ fields: JiraField[] }>("GET", `/rest/api/2/issue/createmeta/${projectKey}/issuetypes/${issueTypeId}?maxResults=200`);
    return page.fields;
  }

  /** Latest issues of the given types, offered as parent candidates. */
  async parents(projectKey: string, issueTypeIds: string[]): Promise<Parent[]> {
    if (!issueTypeIds.length) return [];
    if (!PROJECT_KEY.test(projectKey) || !issueTypeIds.every((id) => ISSUE_TYPE_ID.test(id))) throw new Error("invalid parent query");
    const jql = `project = "${projectKey}" AND issuetype in (${issueTypeIds.join(",")}) AND statusCategory != Done ORDER BY created DESC`;
    const res = await this.request<{ issues: { key: string; fields: { summary: string } }[] }>("POST", "/rest/api/3/search/jql", {
      jql,
      fields: ["summary"],
      maxResults: 100,
    });
    return res.issues.map((i) => ({ key: i.key, summary: i.fields.summary }));
  }

  /** API v2 so description and text fields take plain strings (Jira wiki markup). */
  async createIssue(fields: Record<string, unknown>): Promise<{ key: string }> {
    return this.request("POST", "/rest/api/2/issue", { fields });
  }

  async attach(issueKey: string, files: RefFile[]): Promise<void> {
    if (!files.length) return;
    const form = new FormData();
    for (const f of files) form.append("file", new Blob([Buffer.from(f.dataBase64, "base64")], { type: f.mimetype }), f.name);
    const res = await fetch(`https://${this.host}/rest/api/2/issue/${encodeURIComponent(issueKey)}/attachments`, {
      method: "POST",
      headers: { Authorization: this.auth, "X-Atlassian-Token": "no-check" },
      body: form,
    });
    if (!res.ok) throw new Error(`Jira attach ${issueKey} -> ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
}
