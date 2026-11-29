import { GRACE_MS, QUICK_PLAY_MS } from "./constants.js";
import { startGameServer } from "./server.js";

const port = Number(process.env["PORT"] ?? 8787);
const server = await startGameServer({ port, autoTick: true });
console.log(
  JSON.stringify({
    service: "@winter-quarters/server",
    url: server.url,
    quickPlayMs: QUICK_PLAY_MS,
    graceMs: GRACE_MS,
  }),
);
