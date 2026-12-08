# Frontend image: static files built by Vite, served by nginx.
# Build from the repo root (npm workspaces): docker build -f web/Dockerfile .
# API_BASE_URL is read at container start and written to /config.js (docker/40-config-js.sh).
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY api/package.json api/
COPY web/package.json web/
RUN npm ci --workspace web --include-workspace-root --no-audit --no-fund
COPY web/ web/
RUN npm run -w web build

FROM nginxinc/nginx-unprivileged:1-alpine
COPY web/docker/default.conf /etc/nginx/conf.d/default.conf
COPY --chmod=0755 web/docker/40-config-js.sh /docker-entrypoint.d/40-config-js.sh
# config.js is rewritten at start by the unprivileged nginx user (uid 101).
COPY --from=build --chown=101:101 /app/web/dist /usr/share/nginx/html
EXPOSE 8080
