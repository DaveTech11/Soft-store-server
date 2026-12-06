# Soft Store storage server

A standalone file-storage service for Soft Store. Files (APKs, icons,
screenshots) live in private Telegram channels — split into ≤19 MiB chunks,
spread round-robin over several bots and channels — while metadata rows stay
in Postgres. The main Soft Store backend calls this server over HTTP.

**Why separate:** bot tokens and channel IDs are managed at runtime
(DB-backed config + admin page), so you add storage capacity by pasting a
token/channel into the admin page — no env edits, no redeploys.

## Run it

```
npm install
DATABASE_URL=postgres://... SERVICE_KEY=... STORAGE_ADMIN_KEY=... npm start
```

Env vars:

| Var | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | yes | Its own Postgres database (a second DB next to the main store's works) |
| `SERVICE_KEY` | yes | Shared secret the main backend sends as `x-service-key` |
| `STORAGE_ADMIN_KEY` | yes | Secret for the admin page/API (`x-admin-key`) |
| `TELEGRAM_BOT_TOKENS` | seed only | Comma-separated; used once to seed the DB config on first boot when the DB row is empty |
| `TELEGRAM_CHAT_IDS` | seed only | Private channel ids (`-100…`), same seeding behaviour |
| `MAX_UPLOAD_MB` | no | Upload cap (default 500) |
| `UPLOAD_PARALLEL` | no | Parallel Telegram chunk uploads (default 3) |

## Add bots & channels (no redeploy)

Open `https://your-storage-server/admin` and paste the `STORAGE_ADMIN_KEY`.

1. Create 2–5 bots with @BotFather, one or more **private channels**.
2. Add every bot as an **admin** (post + delete messages) in every channel.
3. Get a channel id: forward a channel post to @RawDataBot (looks like `-100123…`).
4. In the admin page: **Add bot** (token is verified against Telegram
   immediately), **Add channel**. Both take effect instantly — the Telegram
   pool is rebuilt in-process.

Removing a bot means files it uploaded can no longer be downloaded (a
Telegram `file_id` only works with the bot that created it) — hosts show
which bot id each chunk needs; only remove bots whose files you don't need.

## API (service key: `x-service-key`)

| Endpoint | What it does |
|---|---|
| `POST /files` | multipart `file`, optional `kind`, `appId`, `version`, `notes` → `{id, size, sha256, …}` |
| `GET /files?appId=&limit=&cursor=` | list, newest first |
| `GET /files/:id` | metadata |
| `GET /files/:id/download` | stream (Range/resume supported) |
| `DELETE /files/:id` | delete row + Telegram messages |
| `GET /health` | readiness JSON (DB + telegram pool state) |
| `GET /health/live` | plain `ok` |

Admin API (`x-admin-key`): `GET/PUT /admin/config`,
`POST /admin/config/bots`, `DELETE /admin/config/bots/:id`,
`POST /admin/config/channels`, `DELETE /admin/config/channels/:chatId`,
`GET /admin/stats`.

## Link the main backend to it

In the main Soft Store backend's env:

```
STORAGE_SERVICE_URL=https://your-storage-server.example.com
STORAGE_SERVICE_KEY=<same SERVICE_KEY as above>
```

From then on, uploads (app APKs, icons, screenshots) go to this server and
downloads are proxied through the main backend with Range passthrough.
`STORAGE_SERVICE_URL` takes precedence over the main backend's own
`TELEGRAM_BOT_TOKENS`/`TELEGRAM_CHAT_IDS`; if those are also set, the main
backend keeps them as a fallback for files uploaded *before* the switch.

## Notes

- Telegram storage is convenient but unofficial for hosting — keep a backup
  of anything that matters.
- Chunking: the Bot API downloads cap at 20 MB per file, hence ≤19 MiB
  chunks, re-assembled while streaming.
- Tests: `npm test` (config validation; no DB/Telegram needed).
