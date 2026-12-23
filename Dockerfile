# syntax=docker/dockerfile:1
# Build stage: install all workspaces (incl. dev deps: tsx runs the server, vite builds the web) and build the SPA.
FROM node:26-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci --no-audit --no-fund
COPY tsconfig*.json ./
COPY shared shared
COPY server server
COPY web web
RUN npm run build -w web

# Runtime stage: source + node_modules + built web + bundled dataset. The DB lives in a volume at /app/var.
FROM node:26-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production PORT=8080 DB_PATH=/app/var/gofind.db
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/shared shared
COPY --from=build /app/server server
COPY --from=build /app/web/dist web/dist
COPY --from=build /app/web/package.json web/package.json
COPY data/sample.json data/sample.json
RUN mkdir -p /app/var && chown -R node:node /app/var
USER node
EXPOSE 8080
CMD ["node", "--import", "tsx", "server/src/main.ts"]
