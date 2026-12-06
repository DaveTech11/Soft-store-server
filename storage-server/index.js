// Soft Store storage server — standalone Telegram file storage.
//
// The main Soft Store backend calls this over HTTP (STORAGE_SERVICE_URL)
// instead of talking to Telegram itself. Bots and channels are managed
// from the admin page (/admin) and saved in Postgres — adding a bot or
// channel never needs a redeploy.
//
// Required env vars:
//   DATABASE_URL        its own Postgres DB (can be a second database)
//   SERVICE_KEY         shared secret the main backend sends (x-service-key)
//   STORAGE_ADMIN_KEY   secret for the admin page/API (x-admin-key)
//
// Optional seed (only used when the DB config row is still empty):
//   TELEGRAM_BOT_TOKENS, TELEGRAM_CHAT_IDS
//
// Endpoints:
//   POST   /files                  upload (service key)
//   GET    /files /files/:id       list / metadata (service or admin key)
//   GET    /files/:id/download     stream, Range supported (service key)
//   DELETE /files/:id              delete (service key)
//   GET    /admin/config           bots(channels, masked) (admin key)
//   PUT/POST/DELETE /admin/config/*  manage bots/channels live (admin key)
//   GET    /health                 readiness JSON (DB + telegram state)
//   GET    /admin                  admin web page
const path = require("path");
const express = require("express");
const cors = require("cors");
const { Pool } = require("pg");
const { ensureSchema } = require("./lib/schema");
const config = require("./lib/config");
const { createFilesRouter } = require("./lib/files");
const { createAdminRouter } = require("./lib/adminConfig");
const { requestContext, securityHeaders } = require("./lib/http");

const app = express();
app.set("trust proxy", 1);
app.use(requestContext);
app.use(securityHeaders);
app.use(cors());
app.use(express.json({ limit: "1mb" }));

const db = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes("render.com") ? { rejectUnauthorized: false } : undefined,
  max: Number(process.env.DB_POOL_MAX || 10),
  idleTimeoutMillis: Number(process.env.DB_IDLE_TIMEOUT_MS || 30000),
  connectionTimeoutMillis: Number(process.env.DB_CONN_TIMEOUT_MS || 10000),
});
db.on("error", (err) => console.error(JSON.stringify({ level: "error", msg: "idle pg client error", err: err.message })));

app.get("/admin", (_req, res) => res.sendFile(path.join(__dirname, "public", "admin.html")));
app.use("/files", createFilesRouter(db));
app.use("/admin", createAdminRouter(db));

app.get("/health/live", (_req, res) => res.send("ok"));
app.get("/health", async (_req, res) => {
  const started = Date.now();
  try {
    await Promise.race([
      db.query("SELECT 1"),
      new Promise((_, reject) => setTimeout(() => reject(new Error("db timeout")), 3000)),
    ]);
    const cfg = config.publicConfig();
    res.json({
      status: "ok",
      db: "ok",
      telegram: cfg.telegramReady ? "configured" : "not-configured",
      bots: cfg.botCount,
      channels: cfg.channelCount,
      serviceKeySet: !!process.env.SERVICE_KEY,
      adminKeySet: !!process.env.STORAGE_ADMIN_KEY,
      uptimeSec: Math.round(process.uptime()),
      dbMs: Date.now() - started,
    });
  } catch (err) {
    res.status(503).json({ status: "degraded", db: "down", err: err.message, uptimeSec: Math.round(process.uptime()) });
  }
});

app.use("/api", (_req, res) => res.status(404).json({ message: "Not found" }));

// JSON errors (multer limits, bad JSON...)
app.use((err, req, res, _next) => {
  if (err.code === "LIMIT_FILE_SIZE") return res.status(413).json({ message: "File is too large", requestId: req.id });
  if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE") return res.status(400).json({ message: "Too many files or wrong field name", requestId: req.id });
  if (err.status && err.status < 500) return res.status(err.status).json({ message: err.message, requestId: req.id });
  if (err.type === "entity.parse.failed") return res.status(400).json({ message: "Invalid JSON body", requestId: req.id });
  console.error(JSON.stringify({ level: "error", requestId: req.id, method: req.method, path: req.path, err: err.message }));
  res.status(500).json({ message: "Something went wrong", requestId: req.id });
});

const PORT = process.env.PORT || 4100;
let server = null;

async function shutdown(signal) {
  console.log(JSON.stringify({ level: "info", msg: "shutting down", signal }));
  const force = setTimeout(() => process.exit(1), 10000);
  force.unref();
  try {
    if (server) await new Promise((resolve) => server.close(resolve));
    await db.end();
    process.exit(0);
  } catch (err) {
    console.error(JSON.stringify({ level: "error", msg: "shutdown error", err: err.message }));
    process.exit(1);
  }
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is required for the storage server");
  process.exit(1);
}

ensureSchema(db)
  .then(() => config.init(db))
  .then(() => {
    server = app.listen(PORT, () => console.log(`Soft Store storage listening on ${PORT}`));
  })
  .catch((err) => {
    console.error("Failed to set up storage database:", err);
    process.exit(1);
  });
