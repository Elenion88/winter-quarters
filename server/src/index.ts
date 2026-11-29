import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { GRACE_MS, QUICK_PLAY_MS } from "./constants.js";
import { startGameServer } from "./server.js";

const parsedPort = Number(process.env["PORT"] ?? 8787);
const port = Number.isInteger(parsedPort) && parsedPort > 0 ? parsedPort : 8787;
const host = process.env["HOST"]?.trim() || "0.0.0.0";
const here = dirname(fileURLToPath(import.meta.url));
const clientDist = process.env["CLIENT_DIST"]?.trim() || resolve(here, "../../client/dist");

const server = await startGameServer({ port, host, autoTick: true, clientDist });
console.log(
  JSON.stringify({
    service: "@winter-quarters/server",
    host: server.host,
    port: server.port,
    url: server.url,
    clientDist: server.clientDist,
    quickPlayMs: QUICK_PLAY_MS,
    graceMs: GRACE_MS,
  }),
);
