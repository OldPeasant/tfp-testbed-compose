# API image. Build from the repo root (npm workspaces): docker build -f api/Dockerfile .
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY api/package.json api/
COPY web/package.json web/
RUN npm ci --workspace api --include-workspace-root --no-audit --no-fund
COPY api/ api/
RUN npm run -w api build

FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY api/package.json api/
COPY web/package.json web/
RUN npm ci --workspace api --include-workspace-root=false --omit=dev --no-audit --no-fund

FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app/node_modules node_modules
COPY --from=deps /app/package.json ./
COPY --from=deps /app/api/package.json api/
COPY --from=build /app/api/dist api/dist
COPY api/migrations api/migrations
RUN chmod +x api/dist/cli.js && ln -s /app/api/dist/cli.js /usr/local/bin/shortlinks
USER node
EXPOSE 8080
ENTRYPOINT ["shortlinks"]
CMD ["serve"]
