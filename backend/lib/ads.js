// House ads: admin-managed promo slots (home + app detail) with
// impression/click counting. No third-party ad SDK — the store owner
// creates ads (image + link) in Admin and they render in the web/APK
// storefront from GET /api/store/ads.
//
// Public:
//   GET  /api/store/ads?position=home|detail   active, in-window ads
//   POST /api/store/ads/:id/impression         count an impression
//   POST /api/store/ads/:id/click              count a click
// Admin (x-admin-key):
//   GET/POST        /api/admin/ads             list (with counters) / create
//   PUT/DELETE      /api/admin/ads/:id         update / delete
// Create accepts multipart with an optional `image` file (stored like other
// images) or a JSON body with imageUrl for external images.
const express = require("express");
const { HttpError, wrap, requireAdmin, baseUrl, cleanupUploads, rateLimit } = require("./http");
const { storeFile, deleteFiles } = require("./storage");
const { anyFile } = require("./uploads");

const POSITIONS = new Set(["home", "detail"]);

function isAdActive(row, now = new Date()) {
  if (!row.active) return false;
  if (row.starts_at && new Date(row.starts_at) > now) return false;
  if (row.ends_at && new Date(row.ends_at) <= now) return false;
  return true;
}

function imageUrlOf(row, base) {
  if (row.image_file_id) return `${base}/api/files/${row.image_file_id}/download`;
  return row.image_url || null;
}

function serializeAd(row, base, { admin = false } = {}) {
  const out = {
    id: row.id,
    title: row.title,
    subtitle: row.subtitle || "",
    linkUrl: row.link_url,
    imageUrl: imageUrlOf(row, base),
    position: row.position,
  };
  if (admin) {
    out.active = row.active;
    out.startsAt = row.starts_at;
    out.endsAt = row.ends_at;
    out.impressions = Number(row.impressions || 0);
    out.clicks = Number(row.clicks || 0);
    out.createdAt = row.created_at;
  }
  return out;
}

function parseAdFields(body = {}, { partial = false } = {}) {
  const out = {};
  if (body.title !== undefined || !partial) {
    const title = String(body.title || "").trim().slice(0, 120);
    if (!title) throw new HttpError(400, "title is required");
    out.title = title;
  }
  if (body.subtitle !== undefined) out.subtitle = String(body.subtitle || "").slice(0, 200);
  if (body.linkUrl !== undefined || !partial) {
    const linkUrl = String(body.linkUrl || "").trim().slice(0, 500);
    let u;
    try {
      u = new URL(linkUrl);
    } catch {
      throw new HttpError(400, "linkUrl must be a valid http(s) URL");
    }
    if (u.protocol !== "http:" && u.protocol !== "https:") throw new HttpError(400, "linkUrl must be http(s)");
    out.linkUrl = linkUrl;
  }
  if (body.position !== undefined || !partial) {
    const position = String(body.position || "home").toLowerCase();
    if (!POSITIONS.has(position)) throw new HttpError(400, 'position must be "home" or "detail"');
    out.position = position;
  }
  if (body.active !== undefined) out.active = body.active === true || body.active === "true" || body.active === "1";
  for (const [src, dst] of [["startsAt", "starts_at"], ["endsAt", "ends_at"]]) {
    if (body[src] !== undefined) {
      if (body[src] === "" || body[src] === null) {
        out[dst] = null;
      } else {
        const d = new Date(body[src]);
        if (Number.isNaN(d.getTime())) throw new HttpError(400, `${src} must be a valid date`);
        out[dst] = d.toISOString();
      }
    }
  }
  if (out.starts_at && out.ends_at && out.ends_at <= out.starts_at) {
    throw new HttpError(400, "endsAt must be after startsAt");
  }
  return out;
}

function createPublicAdsRouter(pool) {
  const router = express.Router();

  router.get("/", wrap(async (req, res) => {
    const position = POSITIONS.has(String(req.query.position || "home")) ? String(req.query.position) : "home";
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 3, 1), 10);
    const { rows } = await pool.query(
      `SELECT * FROM ads
       WHERE position = $1 AND active = TRUE
         AND (starts_at IS NULL OR starts_at <= NOW())
         AND (ends_at IS NULL OR ends_at > NOW())
       ORDER BY created_at DESC LIMIT $2`,
      [position, limit]
    );
    const base = baseUrl(req);
    res.json({ ads: rows.map((r) => serializeAd(r, base)) });
  }));

  const counter = (column) => wrap(async (req, res) => {
    const { rowCount } = await pool.query(
      `UPDATE ads SET ${column} = ${column} + 1, updated_at = NOW()
       WHERE id = $1 AND active = TRUE
         AND (starts_at IS NULL OR starts_at <= NOW())
         AND (ends_at IS NULL OR ends_at > NOW())`,
      [req.params.id]
    );
    if (!rowCount) throw new HttpError(404, "Ad not found");
    res.json({ ok: true });
  });

  router.post("/:id/impression", rateLimit({ max: 120, windowMs: 60000 }), counter("impressions"));
  router.post("/:id/click", rateLimit({ max: 60, windowMs: 60000 }), counter("clicks"));

  return router;
}

function createAdminAdsRouter(pool, tg) {
  const router = express.Router();
  router.use(rateLimit({ max: 120, windowMs: 60000 }));
  router.use(requireAdmin);

  router.get("/", wrap(async (req, res) => {
    const { rows } = await pool.query("SELECT * FROM ads ORDER BY created_at DESC LIMIT 200");
    const base = baseUrl(req);
    res.json({ ads: rows.map((r) => serializeAd(r, base, { admin: true })) });
  }));

  router.post("/", anyFile.single("image"), wrap(async (req, res) => {
    let stored = null;
    try {
      const fields = parseAdFields(req.body || {});
      const imageUrl = req.body?.imageUrl ? String(req.body.imageUrl).trim().slice(0, 500) || null : null;
      if (imageUrl) {
        let u;
        try { u = new URL(imageUrl); } catch { throw new HttpError(400, "imageUrl must be a valid http(s) URL"); }
        if (u.protocol !== "http:" && u.protocol !== "https:") throw new HttpError(400, "imageUrl must be http(s)");
      }
      if (req.file) {
        stored = await storeFile(pool, tg, req.file, { kind: "image", appId: "ads" });
      }
      const { rows } = await pool.query(
        `INSERT INTO ads (title, subtitle, link_url, image_file_id, image_url, position, active, starts_at, ends_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
        [
          fields.title,
          fields.subtitle || "",
          fields.linkUrl,
          stored?.id || null,
          stored ? null : imageUrl,
          fields.position,
          fields.active !== undefined ? fields.active : true,
          fields.starts_at || null,
          fields.ends_at || null,
        ]
      );
      res.status(201).json(serializeAd(rows[0], baseUrl(req), { admin: true }));
    } catch (err) {
      if (stored) await deleteFiles(pool, tg, [stored.id]).catch(() => {});
      throw err;
    } finally {
      cleanupUploads(req);
    }
  }));

  router.put("/:id", wrap(async (req, res) => {
    const fields = parseAdFields(req.body || {}, { partial: true });
    const col = {
      title: "title", subtitle: "subtitle", linkUrl: "link_url", position: "position",
      active: "active", starts_at: "starts_at", ends_at: "ends_at",
    };
    const sets = [];
    const vals = [];
    for (const [k, v] of Object.entries(fields)) {
      vals.push(v);
      sets.push(`${col[k]} = $${vals.length}`);
    }
    if (req.body?.imageUrl !== undefined) {
      const imageUrl = String(req.body.imageUrl || "").trim().slice(0, 500) || null;
      if (imageUrl) {
        let u;
        try { u = new URL(imageUrl); } catch { throw new HttpError(400, "imageUrl must be a valid http(s) URL"); }
        if (u.protocol !== "http:" && u.protocol !== "https:") throw new HttpError(400, "imageUrl must be http(s)");
      }
      vals.push(imageUrl);
      sets.push(`image_url = $${vals.length}`);
      if (imageUrl) {
        vals.push(null);
        sets.push(`image_file_id = $${vals.length}`);
      }
    }
    if (!sets.length) throw new HttpError(400, "Nothing to update");
    vals.push(req.params.id);
    const { rows } = await pool.query(
      `UPDATE ads SET ${sets.join(", ")}, updated_at = NOW() WHERE id = $${vals.length} RETURNING *`,
      vals
    );
    if (!rows[0]) throw new HttpError(404, "Ad not found");
    res.json(serializeAd(rows[0], baseUrl(req), { admin: true }));
  }));

  router.delete("/:id", wrap(async (req, res) => {
    const { rows } = await pool.query("DELETE FROM ads WHERE id = $1 RETURNING image_file_id", [req.params.id]);
    if (!rows[0]) throw new HttpError(404, "Ad not found");
    if (rows[0].image_file_id) await deleteFiles(pool, tg, [rows[0].image_file_id]).catch(() => {});
    res.json({ deleted: true });
  }));

  return router;
}

module.exports = { createPublicAdsRouter, createAdminAdsRouter, serializeAd, parseAdFields, isAdActive };
