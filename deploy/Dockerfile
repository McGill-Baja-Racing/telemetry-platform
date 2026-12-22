FROM node:26-slim AS source
RUN npm install --global pnpm@12
WORKDIR /app
COPY . .

FROM source AS web
RUN pnpm install --frozen-lockfile && pnpm build

FROM source
RUN pnpm install --frozen-lockfile --prod --filter server
COPY --from=web /app/web/dist web/dist
WORKDIR /app/server
USER node
CMD ["sh", "-c", "node src/db/migrate.ts && exec node src/index.ts"]
