// Small shared HTTP helpers.
const crypto = require("crypto");
const fs = require("fs");

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Express 4 doesn't catch rejected promises, so wrap every async handler.
const wrap = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch((err) => {
    if (err instanceof HttpError) return res.status(err.status).json({ message: err.message, requestId: req.id });
    if (err.code === "22P02") return res.status(404).json({ message: "Not found", requestId: req.id }); // bad uuid
    console.error(JSON.stringify({ level: "error", requestId: req.id, method: req.method, path: req.path, err: err.message }));
    res.status(500).json({ message: "Something went wrong", requestId: req.id });
  });

function isAdmin(req) {
  const key = process.env.ADMIN_KEY;
  const given = req.header("x-admin-key");
  if (!key || !given) return false;
  const a = Buffer.from(key);
  const b = Buffer.from(given);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function requireAdmin(req, res, next) {
  if (!isAdmin(req)) return res.status(401).json({ message: "Missing or invalid x-admin-key header" });
  next();
}

// Public base URL used to build absolute links (icons, downloads...).
const baseUrl = (req) => (process.env.PUBLIC_URL || `${req.protocol}://${req.get("host")}`).replace(/\/$/, "");

// Remove multer temp files.
function cleanupUploads(req) {
  const list = [];
  if (req.file) list.push(req.file);
  if (Array.isArray(req.files)) list.push(...req.files);
  else if (req.files) Object.values(req.files).forEach((a) => list.push(...a));
  list.forEach((f) => fs.promises.unlink(f.path).catch(() => {}));
}

async function tx(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// --- request id, logging, security headers, CORS ---------------------------
// One id per request, echoed in the X-Request-Id header and in error bodies
// so a log line can be matched to a user report. Bodies/headers are never
// logged (they can contain the admin key or credentials).
function requestContext(req, res, next) {
  req.id = req.header("x-request-id") || crypto.randomUUID();
  res.setHeader("X-Request-Id", req.id);
  const started = Date.now();
  res.on("finish", () => {
    console.log(JSON.stringify({
      level: res.statusCode >= 500 ? "error" : "info",
      requestId: req.id,
      method: req.method,
      path: req.originalUrl ? req.originalUrl.split("?")[0] : req.path,
      status: res.statusCode,
      ms: Date.now() - started,
    }));
  });
  next();
}

function securityHeaders(_req, res, next) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Cache-Control", "no-store"); // APIs: never cache-auth responses (downloads set their own)
  next();
}

// CORS_ORIGINS="https://a.com,https://b.com" restricts cross-origin API
// access to that list. Unset reflects any origin WITH credentials — required
// because the APK (origin https://localhost) sends session cookies, and a
// wildcard ACAO kills credentialed fetches ("Failed to fetch").
function corsOptions() {
  const allowed = (process.env.CORS_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!allowed.length) return { origin: true, credentials: true };
  return {
    credentials: true,
    origin(origin, cb) {
      if (!origin || allowed.includes(origin)) return cb(null, true);
      cb(new Error("Origin not allowed by CORS"));
    },
  };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v) => UUID_RE.test(String(v || ""));

// Keyset cursors look like "<iso-timestamp>_<uuid>". Validate before they
// reach Postgres so a bad cursor is a clean 400, not a 500/404 from pg.
function parseCursor(raw) {
  if (raw === undefined || raw === null || raw === "") return null;
  const parts = String(raw).split("_");
  if (parts.length !== 2) return null;
  const [ts, id] = parts;
  if (Number.isNaN(Date.parse(ts)) || !isUuid(id)) return null;
  return { ts, id };
}

// Escape LIKE/ILIKE wildcards so user search text matches literally
// (Postgres LIKE's default escape character is the backslash).
function escapeLike(s) {
  return String(s).replace(/[\\%_]/g, "\\$&");
}

// Tiny in-memory rate limiter (per keyFn result, default: client IP).
// Counts every hit (success or failure) — enough to slow brute force
// of passwords/admin keys and OTP guessing to uselessness.
function rateLimit({ max = 60, windowMs = 60000, keyFn } = {}) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    let key;
    try {
      key = keyFn ? keyFn(req) : req.ip;
    } catch {
      key = req.ip;
    }
    key = String(key || req.ip || "unknown");
    const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (arr.length >= max) {
      res.setHeader("Retry-After", String(Math.max(1, Math.ceil((arr[0] + windowMs - now) / 1000))));
      return res.status(429).json({ message: "Too many requests, slow down", requestId: req.id });
    }
    arr.push(now);
    hits.set(key, arr);
    if (hits.size > 10000) hits.clear();
    next();
  };
}

module.exports = { HttpError, wrap, isAdmin, requireAdmin, baseUrl, cleanupUploads, tx, requestContext, securityHeaders, corsOptions, isUuid, parseCursor, rateLimit, escapeLike };
