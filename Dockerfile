# BS Ticket Buddy: Slack bot (Socket Mode). Needs the env from .env.example and a Postgres (DATABASE_URL).
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
COPY drizzle ./drizzle
COPY seed ./seed
USER node
# tsx runs the TypeScript directly (parameter properties are not plain type-stripping).
CMD ["node", "--import", "tsx", "src/index.ts"]
