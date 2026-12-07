// Small shared HTTP helpers for the storage server.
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
    if (err.code === "22P02") return res.status(404).json({ message: "Not found", requestId: req.id });
    console.error(JSON.stringify({ level: "error", requestId: req.id, method: req.method, path: req.path, err: err.message }));
    res.status(500).json({ message: "Something went wrong", requestId: req.id });
  });

function timingSafeHeader(req, header, expected) {
  const given = req.header(header);
  if (!expected || !given) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// The main Soft Store backend calls the file API with SERVICE_KEY.
function requireService(req, res, next) {
  if (!process.env.SERVICE_KEY) return res.status(503).json({ message: "SERVICE_KEY is not configured on the storage server" });
  if (!timingSafeHeader(req, "x-service-key", process.env.SERVICE_KEY))
    return res.status(401).json({ message: "Missing or invalid x-service-key header" });
  next();
}

// The storage admin page / config API uses its own STORAGE_ADMIN_KEY,
// separate from the service key the main backend holds.
function requireAdmin(req, res, next) {
  if (!process.env.STORAGE_ADMIN_KEY) return res.status(503).json({ message: "STORAGE_ADMIN_KEY is not configured on the storage server" });
  if (!timingSafeHeader(req, "x-admin-key", process.env.STORAGE_ADMIN_KEY))
    return res.status(401).json({ message: "Missing or invalid x-admin-key header" });
  next();
}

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
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cache-Control", "no-store");
  next();
}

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

// Escape LIKE/ILIKE wildcards so user search text matches literally.
function escapeLike(s) {
  return String(s).replace(/[\\%_]/g, "\\$&");
}

// Tiny in-memory rate limiter (per keyFn result, default: client IP).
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

module.exports = { HttpError, wrap, requireService, requireAdmin, requestContext, securityHeaders, cleanupUploads, tx, rateLimit, escapeLike };
