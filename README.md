# BS Ticket Buddy

Blazing Sun Slack bot that writes Jira issues (Epic, Story, Task, Bug, Sub-task) with OpenAI.

- `/ticket [what you need]`: pick a project, then the issue type (and parent: an epic for stories/tasks/bugs, a standard issue for sub-tasks), add files, Create. The AI writes the summary and description (Jira wiki markup); files are also attached to the issue.
- **App Home → BS Ticket Buddy settings**: per project, the instructions, a template (structure/layout) per issue type, and reference files the AI uses (this replaces the old OpenAI Assistants).
- `/ticket` is two steps: **Start** writes an AI proposal; review it (edit by hand, or add a prompt and **Regenerate**), then **Create** makes the Jira issue.

## Dev

```bash
docker compose up -d      # Postgres 17 on 127.0.0.1:5442 (host network)
cp .env.example .env      # fill in the tokens
npm install
npm test                  # unit tests (node:test)
npm run dev               # Socket Mode (WebSocket): no public URL needed
```

Migrations in `drizzle/` run on startup; after changing `src/db/schema.ts` run `npm run db:generate`.

Slack app: "BS Ticket Buddy" (icon in `assets/slack-icon.png`), Socket Mode, scopes `commands`, `chat:write`, `files:read`, event `app_home_opened`.
Jira: any Jira Cloud site (set `JIRA_HOST`, `JIRA_EMAIL`, `JIRA_API_TOKEN` in `.env`).
