# One image, one port: the game server and the built client.
FROM node:22-bookworm-slim AS build
WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY core-sim/package.json core-sim/package.json
COPY server/package.json server/package.json
COPY client/package.json client/package.json
RUN npm ci

COPY core-sim core-sim
COPY server server
COPY client client
RUN npm run build

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=8787
ENV CLIENT_DIST=/app/client/dist

COPY package.json package-lock.json ./
COPY core-sim/package.json core-sim/package.json
COPY server/package.json server/package.json
COPY client/package.json client/package.json
RUN npm ci --omit=dev

COPY --from=build /app/core-sim/dist core-sim/dist
COPY --from=build /app/server/dist server/dist
COPY --from=build /app/client/dist client/dist

USER node
EXPOSE 8787
CMD ["node", "server/dist/index.js"]
