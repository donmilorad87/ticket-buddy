# Changelog

All notable changes to BS Ticket Buddy. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
versions: [SemVer](https://semver.org/). Newest first.

## [Unreleased]

## [1.1.1] - 2026-12-20
### Fixed
- Postgres and the bot container start again after Docker or the machine restarts, even if they were stopped before.

## [1.1.0] - 2026-12-18
### Added
- Three PDF guides as reference files for the AI: writing good Jira tickets, acceptance criteria and Definition of Done, bug reports (`npm run seed -- <PROJECT>` uploads them).
### Changed
- Tickets are written in English, also when the request is in another language (a project's instructions can choose another language).
### Fixed
- The bot no longer stops at startup when Jira is briefly unreachable: it retries 5 times before giving up.

## [1.0.0] - 2026-12-18
### Security
- Jira, Slack and OpenAI credentials live only in `.env`; the Jira host must be an Atlassian Cloud site.
- A ticket draft can only be read and created by the Slack user who started it.
### Added
- `/ticket` in Slack: pick a project and an issue type (Epic, Story, Task, Bug, Sub-task), describe the need, add files.
- Two-step flow: **Start** writes an AI proposal; edit it by hand or add a prompt and **Regenerate**; **Create** makes the Jira issue.
- Stories, tasks and bugs can be linked to an epic, sub-tasks to their parent issue; uploaded files are attached to the issue.
- App Home settings per project: AI instructions, a template (structure) per issue type, and reference files.
- Reference instructions and templates for every issue type (`npm run seed -- <PROJECT>`).
- Docker image on GHCR for running the bot with Postgres.
### Changed
- OpenAI Assistants replaced by the Responses API with structured output; descriptions are written in Jira wiki markup.
### Removed
- The old BonusFinder setup (company Jira host and account, assistant ids, unused dependencies).

[Unreleased]: https://github.com/donmilorad87/ticket-buddy/compare/v1.1.0...HEAD
[1.1.0]: https://github.com/donmilorad87/ticket-buddy/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/donmilorad87/ticket-buddy/releases/tag/v1.0.0
