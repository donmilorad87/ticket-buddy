export type Config = {
  slackBotToken: string;
  slackAppToken: string;
  openaiApiKey: string;
  openaiModel: string;
  jiraHost: string;
  jiraEmail: string;
  jiraApiToken: string;
  databaseUrl: string;
};

function required(env: NodeJS.ProcessEnv, name: string, pattern?: RegExp): string {
  const value = env[name]?.trim();
  if (!value) throw new Error(`Missing env ${name}`);
  if (pattern && !pattern.test(value)) throw new Error(`Invalid env ${name}`);
  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    slackBotToken: required(env, "SLACK_BOT_TOKEN", /^xoxb-/),
    slackAppToken: required(env, "SLACK_APP_TOKEN", /^xapp-/),
    openaiApiKey: required(env, "OPENAI_API_KEY"),
    openaiModel: env.OPENAI_MODEL?.trim() || "gpt-5.4-mini",
    // Only Atlassian Cloud hosts: the token is sent to this host, so never let it point elsewhere.
    jiraHost: required(env, "JIRA_HOST", /^[a-z0-9-]+\.atlassian\.net$/),
    jiraEmail: required(env, "JIRA_EMAIL"),
    jiraApiToken: required(env, "JIRA_API_TOKEN"),
    databaseUrl: required(env, "DATABASE_URL", /^postgres(ql)?:\/\//),
  };
}
