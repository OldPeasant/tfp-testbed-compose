# Frontend image: static files built by Vite, served by nginx.
# Build from the repo root (npm workspaces): docker build -f web/Dockerfile .
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY api/package.json api/
COPY web/package.json web/
RUN npm ci --workspace web --include-workspace-root --no-audit --no-fund
COPY web/ web/
RUN npm run -w web build

FROM nginxinc/nginx-unprivileged:1-alpine
COPY --from=build /app/web/dist /usr/share/nginx/html
EXPOSE 8080
