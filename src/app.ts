// Slack wiring: /ticket modal flow and the App Home settings.
import { App, LogLevel, type BlockAction, type StaticSelectAction, type ButtonAction } from "@slack/bolt";
import type { WebClient } from "@slack/web-api";
import OpenAI from "openai";
import type { Config } from "./config.ts";
import type { Jira } from "./jira.ts";
import type { Settings } from "./settings.ts";
import { defaultGuide, draftTicket, type RefFile } from "./ai.ts";
import { fieldBlocks, toJiraFields } from "./fields.ts";
import { homeView, messageModal, parentTypeIds, reviewModal, settingsModal, templatesFromState, ticketModal, type TicketMeta } from "./views.ts";
import type { Drafts, DraftData } from "./drafts.ts";

const MAX_FILE_BYTES = 10 * 1024 * 1024;
type Deps = { config: Config; jira: Jira; settings: Settings; drafts: Drafts };

/** Downloads a file the user uploaded through a file_input; the URL comes from Slack's API, never from the user. */
async function downloadSlackFile(client: WebClient, token: string, fileId: string): Promise<RefFile> {
  const { file } = await client.files.info({ file: fileId });
  if (!file?.url_private_download || !file.name) throw new Error(`Slack file ${fileId} has no download URL`);
  if ((file.size ?? 0) > MAX_FILE_BYTES) throw new Error(`${file.name} is larger than 10 MB`);
  const url = new URL(file.url_private_download);
  if (url.protocol !== "https:" || !url.hostname.endsWith(".slack.com")) throw new Error(`unexpected Slack file host ${url.hostname}`);
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`download ${file.name} -> ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > MAX_FILE_BYTES) throw new Error(`${file.name} is larger than 10 MB`);
  return { name: file.name, mimetype: file.mimetype ?? "application/octet-stream", dataBase64: bytes.toString("base64") };
}

async function downloadAll(client: WebClient, token: string, files: { id: string }[] | undefined): Promise<RefFile[]> {
  return Promise.all((files ?? []).map((f) => downloadSlackFile(client, token, f.id)));
}

async function publishHome(client: WebClient, { jira, settings }: Deps, userId: string): Promise<void> {
  const [projects, summaries] = await Promise.all([jira.projects(), settings.summaries()]);
  const rows = projects.map((p) => ({ ...p, instructions: "", fileCount: 0, ...summaries.get(p.key) }));
  await client.views.publish({ user_id: userId, view: homeView(rows) as never });
}

export function createApp(deps: Deps): App {
  const { config, jira, settings, drafts } = deps;
  const openai = new OpenAI({ apiKey: config.openaiApiKey });
  const app = new App({ token: config.slackBotToken, appToken: config.slackAppToken, socketMode: true, logLevel: LogLevel.INFO });

  app.command("/ticket", async ({ ack, body, client }) => {
    await ack();
    const projects = await jira.projects();
    await client.views.open({ trigger_id: body.trigger_id, view: ticketModal({ projects, request: body.text ?? "" }) as never });
  });

  app.action<BlockAction<StaticSelectAction>>("pick_project", async ({ ack, body, action, client }) => {
    await ack();
    const meta = JSON.parse(body.view!.private_metadata) as TicketMeta;
    const projectKey = action.selected_option.value;
    const [projects, issueTypes] = await Promise.all([jira.projects(), jira.issueTypes(projectKey)]);
    await client.views.update({ view_id: body.view!.id, view: ticketModal({ projects, projectKey, issueTypes, request: meta.request }) as never });
  });

  app.action<BlockAction<StaticSelectAction>>("pick_issuetype", async ({ ack, body, action, client }) => {
    await ack();
    const view = body.view!;
    const meta = JSON.parse(view.private_metadata) as TicketMeta;
    const projectKey = meta.projectKey!;
    // Keep what the user already typed when they switch the issue type.
    const request = (view.state.values.request?.v?.value as string | undefined) ?? meta.request;
    const [projects, issueTypes] = await Promise.all([jira.projects(), jira.issueTypes(projectKey)]);
    const issueType = issueTypes.find((t) => t.id === action.selected_option.value);
    if (!issueType) throw new Error(`issue type ${action.selected_option.value} not in ${projectKey}`);
    const [fields, parents] = await Promise.all([
      jira.createFields(projectKey, issueType.id),
      jira.parents(projectKey, parentTypeIds(issueTypes, issueType)),
    ]);
    const { blocks, unsupported } = fieldBlocks(fields);
    const next = ticketModal({ projects, projectKey, issueTypes, issueType, parents, fieldBlocks: blocks, unsupported, request });
    await client.views.update({ view_id: view.id, view: next as never });
  });

  const fail = async (client: WebClient, viewId: string, what: string, err: unknown) => {
    console.error(`[ticket] ${what} failed`, err);
    const reason = err instanceof Error ? err.message : String(err);
    await client.views.update({ view_id: viewId, view: messageModal("Failed", `:x: ${reason}`) as never });
  };

  /** Project instructions + reference files + the user's uploads: what the AI reads for a draft. */
  const aiContext = async (client: WebClient, data: DraftData) => {
    const [instructions, template, refFiles, uploaded] = await Promise.all([
      settings.instructions(data.projectKey),
      settings.template(data.projectKey, data.issueTypeName),
      settings.files(data.projectKey),
      downloadAll(client, config.slackBotToken, data.fileIds.map((id) => ({ id }))),
    ]);
    return { instructions, template, files: [...refFiles, ...uploaded] };
  };

  // Step 1 "Start": the form -> AI proposal -> review modal.
  app.view("ticket", async ({ ack, body, view, client }) => {
    const meta = JSON.parse(view.private_metadata) as TicketMeta;
    const values = view.state.values;
    if (!meta.projectKey || !meta.issueTypeId || !meta.issueTypeName) {
      await ack({ response_action: "errors", errors: { project: "Pick a project and an issue type first." } });
      return;
    }
    await ack({ response_action: "update", view: messageModal("Thinking…", ":hourglass_flowing_sand: Writing a proposal…") as never });
    try {
      const parentKey = values.parent?.v?.selected_option?.value;
      const data: DraftData = {
        projectKey: meta.projectKey,
        issueTypeId: meta.issueTypeId,
        issueTypeName: meta.issueTypeName,
        request: String(values.request.v.value ?? ""),
        fields: { ...toJiraFields(values), ...(parentKey ? { parent: { key: parentKey } } : {}) },
        fileIds: ((values.files?.v?.files ?? []) as { id: string }[]).map((f) => f.id),
        draft: { summary: "", description: "" },
      };
      const ctx = await aiContext(client, data);
      data.draft = await draftTicket(openai, config.openaiModel, { issueType: data.issueTypeName, projectKey: data.projectKey, request: data.request, ...ctx });
      const draftId = await drafts.create(body.user.id, data);
      await client.views.update({ view_id: body.view.id, view: reviewModal(String(draftId), data.issueTypeName, data.projectKey, data.draft) as never });
    } catch (err) {
      await fail(client, body.view.id, `proposal for a ${meta.issueTypeName} in ${meta.projectKey}`, err);
    }
  });

  // Review step: Regenerate with the (edited) draft + additional prompt.
  app.action<BlockAction<ButtonAction>>("regenerate", async ({ ack, body, client }) => {
    await ack();
    const view = body.view!;
    const { draftId } = JSON.parse(view.private_metadata) as { draftId: string };
    const values = view.state.values;
    try {
      const data = await drafts.get(Number(draftId), body.user.id);
      const edited = { summary: String(values.summary?.v?.value ?? ""), description: String(values.description?.v?.value ?? "") };
      const prompt = String(values.prompt?.v?.value ?? "").trim();
      await client.views.update({ view_id: view.id, view: messageModal("Thinking…", ":hourglass_flowing_sand: Regenerating…") as never });
      const ctx = await aiContext(client, data);
      data.draft = await draftTicket(openai, config.openaiModel, {
        issueType: data.issueTypeName,
        projectKey: data.projectKey,
        request: data.request,
        instructions: ctx.instructions,
        template: ctx.template,
        files: ctx.files,
        revision: { draft: edited, prompt },
      });
      await drafts.update(Number(draftId), body.user.id, data);
      await client.views.update({ view_id: view.id, view: reviewModal(draftId, data.issueTypeName, data.projectKey, data.draft) as never });
    } catch (err) {
      await fail(client, view.id, `regenerating draft ${draftId}`, err);
    }
  });

  // Final "Create": the reviewed summary + description -> Jira issue (+ attachments).
  app.view("review", async ({ ack, body, view, client }) => {
    const { draftId } = JSON.parse(view.private_metadata) as { draftId: string };
    const values = view.state.values;
    const summary = String(values.summary.v.value ?? "").trim();
    const description = String(values.description.v.value ?? "").trim();
    if (!summary) {
      await ack({ response_action: "errors", errors: { summary: "Summary cannot be empty." } });
      return;
    }
    await ack({ response_action: "update", view: messageModal("Creating…", ":hourglass_flowing_sand: Creating the Jira issue…") as never });
    try {
      const data = await drafts.get(Number(draftId), body.user.id);
      const issue = await jira.createIssue({
        project: { key: data.projectKey },
        issuetype: { id: data.issueTypeId },
        summary,
        description,
        ...data.fields,
      });
      await drafts.remove(Number(draftId));
      let note = "";
      try {
        await jira.attach(issue.key, await downloadAll(client, config.slackBotToken, data.fileIds.map((id) => ({ id }))));
      } catch (err) {
        console.error(`[ticket] ${issue.key} created but attaching files failed`, err);
        note = "\n:warning: The files could not be attached.";
      }
      const text = `:white_check_mark: *<${jira.browseUrl(issue.key)}|${issue.key}>* ${summary}${note}`;
      await client.views.update({ view_id: body.view.id, view: messageModal("Ticket created", text) as never });
    } catch (err) {
      await fail(client, body.view.id, `creating draft ${draftId}`, err);
    }
  });

  app.event("app_home_opened", async ({ event, client }) => {
    if (event.tab === "home") await publishHome(client, deps, event.user);
  });

  // shortcut: any workspace member can edit project settings; add an allow-list before inviting others.
  app.action<BlockAction<ButtonAction>>("edit_settings", async ({ ack, body, action, client }) => {
    await ack();
    const projectKey = action.value!;
    const [instructions, files, templates, issueTypes] = await Promise.all([
      settings.instructions(projectKey),
      settings.fileNames(projectKey),
      settings.templates(projectKey),
      jira.issueTypes(projectKey),
    ]);
    const types = issueTypes.map((t) => ({ name: t.name, template: templates.get(t.name) ?? "", placeholder: defaultGuide(t.name) }));
    await client.views.open({ trigger_id: body.trigger_id, view: settingsModal(projectKey, instructions, files, types) as never });
  });

  app.view("settings", async ({ ack, body, view, client }) => {
    const { projectKey } = JSON.parse(view.private_metadata) as { projectKey: string };
    const values = view.state.values;
    await ack();
    try {
      const added = await downloadAll(client, config.slackBotToken, values.files?.v?.files as { id: string }[] | undefined);
      const removeIds = (values.remove?.v?.selected_options ?? []).map((o) => Number(o.value)).filter(Number.isInteger);
      await settings.saveInstructions(projectKey, String(values.instructions.v.value ?? ""), body.user.id);
      await settings.saveTemplates(projectKey, templatesFromState(values));
      await settings.removeFiles(projectKey, removeIds);
      await settings.addFiles(projectKey, added);
    } catch (err) {
      console.error(`[settings] saving ${projectKey} failed`, err);
      const reason = err instanceof Error ? err.message : String(err);
      await client.chat.postMessage({ channel: body.user.id, text: `:x: Saving settings for ${projectKey} failed: ${reason}` });
    }
    await publishHome(client, deps, body.user.id);
  });

  app.error(async (err) => {
    console.error("[slack] unhandled error", err);
  });

  return app;
}
