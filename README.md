# Winter Quarters

Deterministic winter campaign tactics. One Node process serves the WebSocket table API and the built client, so a single URL is the whole game.

There is no git remote yet. Add one when you are ready to deploy:

```bash
git remote add origin <your-repo-url>
git push -u origin master
```

Railway and Render can also deploy this folder straight from the CLI without a remote (`railway up`, or a Render blueprint pointed at the repo once it exists).

## Local play

```bash
npm install
npm test
npm run build
npm start
```

`npm start` listens on `0.0.0.0:$PORT` (default **8787**) and serves `client/dist` from the same port. Open `http://127.0.0.1:8787`.

For UI work against a reloadable client, run the API and Vite separately:

```bash
npm start
npm run dev:client
```

The dev client talks to `ws://127.0.0.1:8787`. The production bundle uses the page's own host, so Quick Play, room codes, and resume stay on the deploy URL.

## Production

| Variable | Default | Role |
|---|---|---|
| `PORT` | `8787` | HTTP and WebSocket port. Railway and Render set this. |
| `HOST` | `0.0.0.0` | Bind address inside the container. |
| `CLIENT_DIST` | `client/dist` next to the server build | Static client. Missing directory leaves the API up and the UI off. |

`GET /health` returns `{ "ok": true }`. `GET /` is the game. WebSocket upgrades share that port. `/rooms` stays the JSON API and is not cached by the service worker.

```bash
docker build -t winter-quarters .
docker run --rm -p 8787:8787 winter-quarters
```

Railway reads `railway.toml` and health-checks `/health`. Render reads `render.yaml` the same way. Both use the Dockerfile. HTTPS at the platform edge makes the client open `wss://` on that same host.
