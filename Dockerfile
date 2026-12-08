# One image, two processes: the API (also serves the built SPA) and the worker.
#   API:    docker run ... fabrikasi
#   Worker: docker run ... fabrikasi node --import tsx src/worker.ts
FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @fabrikasi/web build

FROM node:22-alpine AS runtime
ENV NODE_ENV=production \
    PORT=8787 \
    WEB_DIST=/app/apps/web/dist \
    FILE_DIR=/data/files
WORKDIR /app/apps/api
COPY --from=build --chown=node:node /app /app
# Uploads with STORAGE_DRIVER=local; mount a volume here.
RUN mkdir -p /data/files && chown -R node:node /data
USER node
EXPOSE 8787
CMD ["node", "--import", "tsx", "src/index.ts"]
