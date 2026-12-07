// File API used by the main Soft Store backend (x-service-key).
//
//   POST   /files             multipart: file, kind?, appId?, version?, notes?
//   GET    /files             list, newest first: ?appId=&limit=&cursor=
//   GET    /files/:id         metadata
//   GET    /files/:id/download  streams the file (Range / resume supported)
//   DELETE /files/:id         removes the file + Telegram messages
//
// The admin page can also list with its own key via X-Admin-List: 1 + x-admin-key
// (handled by allowing either key on the list route only).
const express = require("express");
const { HttpError, wrap, requireService, requireAdmin, cleanupUploads, rateLimit } = require("./http");
const { anyFile } = require("./uploads");
const { storeFile, deleteFiles, streamFile } = require("./storage");
const config = require("./config");

const publicRow = (r) => ({
  id: r.id,
  appId: r.app_id,
  name: r.name,
  mime: r.mime,
  kind: r.kind,
  size: Number(r.size),
  sha256: r.sha256,
  version: r.version,
  notes: r.notes,
  downloads: Number(r.downloads),
  createdAt: r.created_at,
});

function poolOr503() {
  const pool = config.getPool();
  if (!pool) throw new HttpError(503, "No Telegram bots/channels configured — add them in the storage admin page");
  return pool;
}

// Accept the service key, or (list only) the admin key.
function requireServiceOrAdminForList(req, res, next) {
  if (req.header("x-admin-key")) return requireAdmin(req, res, next);
  return requireService(req, res, next);
}

function createFilesRouter(db) {
  const router = express.Router();

  router.post(
    "/",
    rateLimit({ max: 60, windowMs: 60000 }),
    requireService,
    anyFile.single("file"),
    wrap(async (req, res) => {
      try {
        if (!req.file) throw new HttpError(400, 'Send the file in a multipart field named "file"');
        const tg = poolOr503();
        const { kind = "file", appId = "default", version = null, notes = null } = req.body;
        let row;
        try {
          row = await storeFile(db, tg, req.file, { kind, appId, version, notes });
        } catch (err) {
          throw new HttpError(502, `Telegram upload failed: ${err.message}`);
        }
        res.status(201).json(publicRow(row));
      } finally {
        cleanupUploads(req);
      }
    })
  );

  router.get(
    "/",
    requireServiceOrAdminForList,
    wrap(async (req, res) => {
      const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 200);
      const params = [];
      const where = [];
      if (req.query.appId) {
        params.push(req.query.appId);
        where.push(`app_id = $${params.length}`);
      }
      if (req.query.cursor) {
        const [ts, id] = String(req.query.cursor).split("_");
        if (Number.isNaN(Date.parse(ts)) || !/^[0-9a-f-]{36}$/i.test(id || "")) throw new HttpError(400, "Invalid cursor");
        params.push(ts, id);
        where.push(`(created_at, id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
      }
      params.push(limit + 1);
      const { rows } = await db.query(
        `SELECT * FROM files ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY created_at DESC, id DESC LIMIT $${params.length}`,
        params
      );
      const page = rows.slice(0, limit);
      const last = page[page.length - 1];
      res.json({
        items: page.map(publicRow),
        nextCursor: rows.length > limit ? `${last.created_at.toISOString()}_${last.id}` : null,
      });
    })
  );

  router.get(
    "/:id",
    requireService,
    wrap(async (req, res) => {
      const { rows } = await db.query("SELECT * FROM files WHERE id = $1", [req.params.id]);
      if (!rows[0]) throw new HttpError(404, "Not found");
      res.json(publicRow(rows[0]));
    })
  );

  router.get(
    "/:id/download",
    requireService,
    wrap(async (req, res) => {
      const { rows } = await db.query("SELECT * FROM files WHERE id = $1", [req.params.id]);
      if (!rows[0]) throw new HttpError(404, "Not found");
      const tg = poolOr503();
      await streamFile(tg, rows[0], req, res, {
        onFirstByte: () => db.query("UPDATE files SET downloads = downloads + 1 WHERE id = $1", [rows[0].id]),
      });
    })
  );

  router.delete(
    "/:id",
    rateLimit({ max: 60, windowMs: 60000 }),
    requireService,
    wrap(async (req, res) => {
      const tg = poolOr503();
      const { rowCount } = await db.query("SELECT 1 FROM files WHERE id = $1", [req.params.id]);
      if (!rowCount) throw new HttpError(404, "Not found");
      await deleteFiles(db, tg, [req.params.id]);
      res.json({ deleted: true, id: req.params.id });
    })
  );

  return router;
}

module.exports = { createFilesRouter, publicRow };
