// Soft Store backend — stores the app-download config (MediaFire link,
// version, changelog, iOS availability, download count) in Postgres so
// every visitor's browser sees the same thing, instead of each browser
// keeping its own local copy.
//
// Required env vars:
//   DATABASE_URL  - Postgres connection string (Render provides this)
//   ADMIN_KEY     - secret required in the `x-admin-key` header to save
//                   changes (reading is public, writing is not)
//
// Endpoints:
//   GET  /api/app-config/:id   -> returns the config (creates a default
//                                 row the first time a given :id is read)
//   PUT  /api/app-config/:id   -> merges the request body into the config
//                                 (requires x-admin-key header)
//   GET  /health               -> readiness JSON (DB check), for Render
//   GET  /health/live          -> "ok", process liveness only
//
// Telegram file storage + Play-Store-style catalog (needs TELEGRAM_BOT_TOKENS
// + TELEGRAM_CHAT_IDS):
//   /api/files   raw file storage      (lib/files.js)
//   /api/store   public store API      (lib/store.js)
//   /api/admin   developer-console API (lib/admin.js)

const path = require("path");
const fs = require("fs");
const express = require("express");
const cors = require("cors");
const { Pool } = require("pg");
const { fromEnv } = require("./lib/telegram");
const { fromEnv: remoteFromEnv } = require("./lib/remoteStorage");
const { createFilesRouter } = require("./lib/files");
const { createStoreRouter } = require("./lib/store");
const { createAdminRouter } = require("./lib/admin");
const { createAuthRouter } = require("./lib/auth");
const { createPublicAdsRouter, createAdminAdsRouter } = require("./lib/ads");
const { createDeveloperRouter } = require("./lib/developer");
const { ensureSchema } = require("./lib/schema");
const { isAdmin, requestContext, securityHeaders, corsOptions, rateLimit } = require("./lib/http");

const app = express();
app.set("trust proxy", 1); // correct client IP + https URLs behind Render/Heroku/etc.
app.use(requestContext);
app.use(securityHeaders);
app.use(cors(corsOptions()));
app.use(express.json({ limit: "1mb", verify: (req, _res, buf) => { req.rawBody = buf; } }));

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes("render.com") ? { rejectUnauthorized: false } : undefined,
  max: Number(process.env.DB_POOL_MAX || 10),
  idleTimeoutMillis: Number(process.env.DB_IDLE_TIMEOUT_MS || 30000),
  connectionTimeoutMillis: Number(process.env.DB_CONN_TIMEOUT_MS || 10000),
});
pool.on("error", (err) => console.error(JSON.stringify({ level: "error", msg: "idle pg client error", err: err.message })));

const DEFAULT_CONFIG = {
  apkUrl: "https://www.mediafire.com/file/REPLACE_ME/SoftStore.apk/file",
  version: "v1.0.0",
  sizeLabel: "— MB",
  changelog: [
    { version: "v1.0.0", date: "2026", notes: ["First public release of the Soft Store Android app."] },
  ],
  iosAvailable: false,
  iosUrl: "",
  downloadCount: 0,
  updatedAt: null,
};

async function ensureTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS app_config (
      id TEXT PRIMARY KEY,
      data JSONB NOT NULL,
      updated_at TIMESTAMPTZ
    )
  `);
}

// File storage backend: the standalone storage server when
// STORAGE_SERVICE_URL is set (bots/channels then live there, managed at
// runtime), otherwise the local Telegram pool from env vars.
const remoteStorage = remoteFromEnv();
let telegram = remoteStorage || fromEnv();
if (remoteStorage) {
  // Keep the local pool as a fallback for files uploaded BEFORE the switch:
  // their rows hold Telegram chunk metadata, new rows hold a remoteId.
  const localPool = fromEnv();
  if (localPool) {
    telegram = Object.assign(remoteStorage, {
      downloadChunk: (chunk) => localPool.downloadChunk(chunk),
      deleteChunk: (chunk) => (chunk?.remoteId ? remoteStorage.deleteChunk(chunk) : localPool.deleteChunk(chunk)),
    });
    console.log("File storage: remote server + local pool kept for pre-switch files");
  }
}
if (telegram) {
  app.use("/api/files", createFilesRouter(pool, telegram));
  app.use("/api/store", createStoreRouter(pool, telegram));
  app.use("/api/admin", createAdminRouter(pool, telegram));
  console.log(remoteStorage ? `File storage: remote storage server at ${remoteStorage.base}` : "File storage: local Telegram pool");
} else {
  console.warn("No STORAGE_SERVICE_URL and no TELEGRAM_BOT_TOKENS/TELEGRAM_CHAT_IDS — /api/files is disabled");
}

// Accounts work regardless of file-storage mode.
app.use("/api/auth", createAuthRouter(pool));

// Developer accounts + submissions (pending review; needs storage for uploads).
app.use("/api/store/developer", createDeveloperRouter(pool, telegram));

// House ads: public reads/counters always on; admin CRUD needs storage for images.
app.use("/api/store/ads", createPublicAdsRouter(pool));
if (telegram) {
  app.use("/api/admin/ads", createAdminAdsRouter(pool, telegram));
}

// Liveness: the process is up. Readiness: the database answers.
// /health keeps Render happy (200 only when the DB checks out); /health/live
// is the plain "process alive" probe that never touches the database.
app.get("/health/live", (_req, res) => res.send("ok"));
app.get("/health", async (_req, res) => {
  const started = Date.now();
  try {
    await Promise.race([
      pool.query("SELECT 1"),
      new Promise((_, reject) => setTimeout(() => reject(new Error("db timeout")), 3000)),
    ]);
    res.json({
      status: "ok",
      db: "ok",
      telegram: telegram ? "configured" : "disabled",
      uptimeSec: Math.round(process.uptime()),
      dbMs: Date.now() - started,
    });
  } catch (err) {
    res.status(503).json({ status: "degraded", db: "down", err: err.message, uptimeSec: Math.round(process.uptime()) });
  }
});

app.get("/api/app-config/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await pool.query("SELECT data FROM app_config WHERE id = $1", [id]);
    if (existing.rows.length > 0) {
      return res.json(existing.rows[0].data);
    }
    // first time this id is requested — seed it with the defaults
    await pool.query(
      "INSERT INTO app_config (id, data, updated_at) VALUES ($1, $2, NULL) ON CONFLICT (id) DO NOTHING",
      [id, DEFAULT_CONFIG]
    );
    return res.json(DEFAULT_CONFIG);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Failed to load config" });
  }
});

app.put("/api/app-config/:id", rateLimit({ max: 30, windowMs: 60000 }), async (req, res) => {
  try {
    if (!isAdmin(req)) {
      return res.status(401).json({ message: "Missing or invalid x-admin-key header" });
    }
    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
      return res.status(400).json({ message: "Body must be a JSON object" });
    }
    const { id } = req.params;
    const existing = await pool.query("SELECT data FROM app_config WHERE id = $1", [id]);
    const current = existing.rows[0]?.data || DEFAULT_CONFIG;
    const next = { ...current, ...req.body, updatedAt: new Date().toISOString() };
    await pool.query(
      `INSERT INTO app_config (id, data, updated_at) VALUES ($1, $2, NOW())
       ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
      [id, next]
    );
    res.json(next);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Failed to save config" });
  }
});

// ---- Frontend (single-host setup) ------------------------------------
// The React app is built into ../frontend/dist and served from this same
// server, so one deploy hosts both the website and the API.
// Unknown /api/* paths return JSON 404s; every other path falls back to
// index.html so client-side routes (/app/xyz, /admin ...) work on refresh.
const DIST = process.env.FRONTEND_DIST || path.join(__dirname, "..", "frontend", "dist");
app.use("/api", (_req, res) => res.status(404).json({ message: "Not found" }));
if (fs.existsSync(path.join(DIST, "index.html"))) {
  app.use(
    express.static(DIST, {
      index: false,
      setHeaders: (res, file) => {
        // Vite fingerprints files in /assets, so they can be cached for a year
        if (file.includes(`${path.sep}assets${path.sep}`)) res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      },
    })
  );
  app.get("*", (_req, res) => {
    res.set("Cache-Control", "no-cache");
    res.sendFile(path.join(DIST, "index.html"));
  });
} else {
  console.warn(`Frontend build not found at ${DIST} — serving the API only (run "npm run build")`);
}

// JSON errors (multer limits, bad JSON, wrong image type...)
app.use((err, req, res, _next) => {
  if (err.code === "LIMIT_FILE_SIZE") return res.status(413).json({ message: "File is too large", requestId: req.id });
  if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE") return res.status(400).json({ message: "Too many files or wrong field name", requestId: req.id });
  if (err.status && err.status < 500) return res.status(err.status).json({ message: err.message, requestId: req.id });
  if (err.type === "entity.parse.failed") return res.status(400).json({ message: "Invalid JSON body", requestId: req.id });
  console.error(JSON.stringify({ level: "error", requestId: req.id, method: req.method, path: req.path, err: err.message }));
  res.status(500).json({ message: "Something went wrong", requestId: req.id });
});

const PORT = process.env.PORT || 3000;
let server = null;

async function shutdown(signal) {
  console.log(JSON.stringify({ level: "info", msg: "shutting down", signal }));
  const force = setTimeout(() => process.exit(1), 10000);
  force.unref();
  try {
    if (server) await new Promise((resolve) => server.close(resolve));
    await pool.end();
    process.exit(0);
  } catch (err) {
    console.error(JSON.stringify({ level: "error", msg: "shutdown error", err: err.message }));
    process.exit(1);
  }
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

ensureTable()
  .then(() => ensureSchema(pool)) // catalog + users tables; idempotent, also creates files tables used only in telegram mode
  .then(() => {
    server = app.listen(PORT, () => console.log(`Soft Store listening on ${PORT}`));
  })
  .catch((err) => {
    console.error("Failed to set up database table:", err);
    process.exit(1);
  });
