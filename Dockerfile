# One image for the whole of Project Retro's server side: the API, the play page, the creator website
# and the sockets, served by one process. See "Hosting" in README.md.
#
#   docker build -t project-retro .
#   docker run -p 4000:4000 -v retro-data:/data -e WEB_ORIGIN=https://your.address project-retro

# ---------------------------------------------------------------- build the play page and the website
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/engine/package.json packages/engine/
COPY packages/runtime/package.json packages/runtime/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN npm ci
COPY tsconfig.base.json ./
COPY packages packages
COPY apps/server apps/server
COPY apps/web apps/web
# Who runs this copy, shown on the privacy, terms and contact pages. The website reads these while it is
# built, so they are given to the build (--build-arg) and cannot be changed in the running container.
# Left out, those pages show placeholders and say they are a draft.
ARG VITE_OPERATOR_NAME
ARG VITE_SUPPORT_EMAIL
ARG VITE_LEGAL_REGION
RUN npm run build

# ---------------------------------------------------------------- the server and what it needs to run
FROM node:22-slim
ENV NODE_ENV=production \
    PORT=4000 \
    DB_FILE=/data/retro.db
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/engine/package.json packages/engine/
COPY packages/runtime/package.json packages/runtime/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
# Only what the server uses while running. The build tools and the website's own libraries stay behind.
RUN npm ci --omit=dev --workspace @retro/server && npm cache clean --force
COPY packages/engine packages/engine
COPY apps/server apps/server
COPY --from=build /app/packages/runtime/dist packages/runtime/dist
COPY --from=build /app/apps/web/dist apps/web/dist

# The database is the only thing that must outlive the container. Mount a volume here.
RUN mkdir /data && chown node:node /data
VOLUME /data
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 4000) + '/healthz').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
# Node runs the server directly, with no npm or shell in between, so the host's stop signal reaches it.
CMD ["node", "--import", "tsx", "apps/server/src/index.ts"]
