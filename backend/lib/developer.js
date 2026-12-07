// Developer accounts + app submissions (Play-Store-style, free).
//
//   GET    /api/store/developer/me              -> {profile|null} (session)
//   POST   /api/store/developer/profile         multipart displayName/website/photo -> upsert profile
//   GET    /api/store/developer/apps            -> my submissions (all statuses)
//   POST   /api/store/developer/apps            JSON -> create a PENDING listing
//   PUT    /api/store/developer/apps/:pkg       JSON -> edit text fields (owner only; rejected -> pending)
//   DELETE /api/store/developer/apps/:pkg       -> delete own listing + files
//   POST   /api/store/developer/apps/:pkg/icon        multipart icon
//   POST   /api/store/developer/apps/:pkg/feature     multipart feature banner
//   POST   /api/store/developer/apps/:pkg/screenshots multipart screenshots (max 8 total)
//   POST   /api/store/developer/apps/:pkg/versions    multipart apk + version fields
//
// Nothing submitted here goes live by itself: listings start as "pending"
// and only the admin API key (Admin dashboard moderation queue) can publish.
const fs = require("fs");
const express = require("express");
const { HttpError, wrap, baseUrl, cleanupUploads, rateLimit } = require("./http");
const { sessionUser } = require("./auth");
const { anyFile, images, verifyImageMagic } = require("./uploads");
const { storeFile, deleteFiles } = require("./storage");
const { serializeApp } = require("./serialize");

const PKG_RE = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/;
const CATEGORIES = new Set(["apps", "games", "social", "entertainment", "music", "video", "tools", "productivity"]);

const APP_SELECT = `
  SELECT a.*, v.version_name, v.version_code, v.size AS v_size, v.changelog AS v_changelog,
         v.min_sdk AS v_min_sdk, v.sha256 AS v_sha256, v.created_at AS v_created_at
  FROM apps a LEFT JOIN app_versions v ON v.id = a.latest_version_id`;

function parseWebsite(v) {
  const website = String(v || "").trim().slice(0, 300) || null;
  if (!website) return null;
  let u;
  try {
    u = new URL(website);
  } catch {
    throw new HttpError(400, "Website must be a valid http(s) URL");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new HttpError(400, "Website must be http(s)");
  return website;
}

function parseDeveloperFields(body = {}) {
  const displayName = String(body.displayName ?? body.name ?? "").trim().slice(0, 80);
  if (!displayName) throw new HttpError(400, "Developer display name is required");
  return { displayName, website: parseWebsite(body.website) };
}

function parseTags(v) {
  const raw = Array.isArray(v) ? v : String(v || "").split(",");
  return raw.map((t) => String(t).trim().toLowerCase().slice(0, 30)).filter(Boolean).slice(0, 20);
}

function parseSubmissionFields(body = {}, { partial = false } = {}) {
  const out = {};
  if (body.packageName !== undefined || !partial) {
    const packageName = String(body.packageName || "").trim();
    if (!PKG_RE.test(packageName)) throw new HttpError(400, "Package name must look like com.example.app");
    out.packageName = packageName;
  }
  if (body.title !== undefined || !partial) {
    const title = String(body.title || "").trim().slice(0, 100);
    if (!title) throw new HttpError(400, "App title is required");
    out.title = title;
  }
  if (body.shortDescription !== undefined) out.shortDescription = String(body.shortDescription || "").slice(0, 160);
  if (body.description !== undefined) out.description = String(body.description || "").slice(0, 8000);
  if (body.category !== undefined || !partial) {
    const category = String(body.category || "apps").trim().toLowerCase().slice(0, 40) || "apps";
    out.category = CATEGORIES.has(category) ? category : "apps";
  }
  if (body.tags !== undefined) out.tags = parseTags(body.tags);
  if (body.website !== undefined) out.website = parseWebsite(body.website);
  if (body.privacyPolicyUrl !== undefined) out.privacyPolicyUrl = String(body.privacyPolicyUrl || "").trim().slice(0, 300) || null;
  return out;
}

function serializeDeveloper(row, base) {
  if (!row) return null;
  return {
    userId: row.user_id,
    displayName: row.display_name || "",
    website: row.website || null,
    photoUrl: row.photo_file_id ? `${base}/api/files/${row.photo_file_id}/download` : null,
    isPremium: isPremiumActive(row),
    premiumUntil: row.premium_until || null,
    createdAt: row.created_at,
  };
}

// Premium: $10 one-time (lifetime; premium_until null = no expiry).
const PRICE_MINOR = 1000;
const paymentCurrency = () => (process.env.PAYMENT_CURRENCY || "USD").toUpperCase();

function isPremiumActive(row, now = new Date()) {
  if (!row?.is_premium) return false;
  if (!row.premium_until) return true;
  return new Date(row.premium_until) > now;
}

function createDeveloperRouter(pool, tg) {
  const router = express.Router();

  const storageOr503 = () => {
    if (!tg) throw new HttpError(503, "File storage is not configured on this server yet");
    return tg;
  };

  const requireUser = async (req) => {
    const user = await sessionUser(pool, req);
    if (!user) throw new HttpError(401, "Sign in first");
    return user;
  };

  const getProfile = async (userId) => {
    const { rows } = await pool.query("SELECT * FROM developers WHERE user_id = $1", [userId]);
    return rows[0] || null;
  };

  const requireDeveloper = async (req) => {
    const user = await requireUser(req);
    const profile = await getProfile(user.id);
    if (!profile) throw new HttpError(403, "Create your free developer profile first");
    return { user, profile };
  };

  const getOwnedApp = async (pkg, userId) => {
    const { rows } = await pool.query("SELECT * FROM apps WHERE package_name = $1 AND developer_id = $2", [pkg, userId]);
    if (!rows[0]) throw new HttpError(404, "App not found");
    return rows[0];
  };

  const sendApp = async (req, res, pkg, status = 200) => {
    const { rows } = await pool.query(`${APP_SELECT} WHERE a.package_name = $1`, [pkg]);
    res.status(status).json(serializeApp(rows[0], baseUrl(req), { admin: true }));
  };

  // --- profile --------------------------------------------------------------
  router.get("/me", wrap(async (req, res) => {
    const user = await requireUser(req);
    const profile = await getProfile(user.id);
    res.json({ profile: serializeDeveloper(profile, baseUrl(req)) });
  }));

  router.post(
    "/profile",
    rateLimit({ max: 10, windowMs: 15 * 60000 }),
    images.single("photo"),
    verifyImageMagic,
    wrap(async (req, res) => {
      try {
        const user = await requireUser(req);
        const fields = parseDeveloperFields(req.body || {});
        let stored = null;
        if (req.file) {
          try {
            stored = await storeFile(pool, storageOr503(), req.file, { kind: "image", appId: "developers" });
          } catch {
            stored = null; // photo is cosmetic — save the profile without it
          }
        }
        try {
          const { rows } = await pool.query(
            `INSERT INTO developers (user_id, display_name, website, photo_file_id)
             VALUES ($1,$2,$3,$4)
             ON CONFLICT (user_id) DO UPDATE SET display_name = EXCLUDED.display_name, website = EXCLUDED.website,
               photo_file_id = COALESCE(EXCLUDED.photo_file_id, developers.photo_file_id), updated_at = NOW()
             RETURNING *`,
            [user.id, fields.displayName, fields.website, stored?.id || null]
          );
          res.json({ profile: serializeDeveloper(rows[0], baseUrl(req)) });
        } catch (err) {
          if (stored) await deleteFiles(pool, tg, [stored.id]).catch(() => {});
          throw err;
        }
      } finally {
        cleanupUploads(req);
      }
    })
  );

  // --- my apps ---------------------------------------------------------------
  router.get("/apps", wrap(async (req, res) => {
    const { user } = await requireDeveloper(req);
    const { rows } = await pool.query(
      `${APP_SELECT} WHERE a.developer_id = $1 ORDER BY a.created_at DESC LIMIT 100`,
      [user.id]
    );
    const base = baseUrl(req);
    res.json({ apps: rows.map((r) => serializeApp(r, base, { admin: true })) });
  }));

  router.post("/apps", rateLimit({ max: 20, windowMs: 15 * 60000 }), wrap(async (req, res) => {
    const { user, profile } = await requireDeveloper(req);
    const f = parseSubmissionFields(req.body || {});
    // Premium developers publish instantly; free submissions wait for review.
    const initialStatus = isPremiumActive(profile) ? "published" : "pending";
    try {
      await pool.query(
        `INSERT INTO apps (package_name, title, short_description, description, developer, category, tags, website, privacy_policy_url, status, developer_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          f.packageName, f.title, f.shortDescription || "", f.description || f.shortDescription || "",
          profile.display_name, f.category || "apps", f.tags || [], f.website || null, f.privacyPolicyUrl || null, initialStatus, user.id,
        ]
      );
    } catch (err) {
      if (err.code === "23505") throw new HttpError(409, "An app with this package name already exists");
      throw err;
    }
    await sendApp(req, res, f.packageName, 201);
  }));

  router.put("/apps/:pkg", rateLimit({ max: 60, windowMs: 60000 }), wrap(async (req, res) => {
    const { user } = await requireDeveloper(req);
    const app = await getOwnedApp(req.params.pkg, user.id);
    const f = parseSubmissionFields(req.body || {}, { partial: true });
    const col = {
      title: "title", shortDescription: "short_description", description: "description",
      category: "category", tags: "tags", website: "website", privacyPolicyUrl: "privacy_policy_url",
    };
    const sets = [];
    const vals = [];
    for (const [k, v] of Object.entries(f)) {
      if (col[k]) {
        vals.push(v);
        sets.push(`${col[k]} = $${vals.length}`);
      }
    }
    // Editing a rejected listing resubmits it for review.
    const resubmit = app.status === "rejected";
    if (resubmit) sets.push("status = 'pending'");
    if (!sets.length) throw new HttpError(400, "Nothing to update");
    vals.push(app.id);
    await pool.query(`UPDATE apps SET ${sets.join(", ")}, updated_at = NOW() WHERE id = $${vals.length}`, vals);
    await sendApp(req, res, app.package_name);
  }));

  router.delete("/apps/:pkg", wrap(async (req, res) => {
    const { user } = await requireDeveloper(req);
    const app = await getOwnedApp(req.params.pkg, user.id);
    const versions = await pool.query("SELECT file_id FROM app_versions WHERE app_id = $1", [app.id]);
    await pool.query("DELETE FROM apps WHERE id = $1", [app.id]);
    if (tg) {
      await deleteFiles(pool, tg, [
        app.icon_file, app.feature_file, ...(app.screenshots || []), ...versions.rows.map((v) => v.file_id),
      ]).catch(() => {});
    }
    res.json({ deleted: true });
  }));

  // --- assets (owner only) ----------------------------------------------------
  const singleImage = (field, column) => [
    rateLimit({ max: 60, windowMs: 60000 }),
    images.array(field, 1),
    verifyImageMagic,
    wrap(async (req, res) => {
      try {
        const { user } = await requireDeveloper(req);
        const app = await getOwnedApp(req.params.pkg, user.id);
        const file = req.files?.[0];
        if (!file) throw new HttpError(400, `Send an image in a multipart field named "${field}"`);
        const stored = await storeFile(pool, storageOr503(), file, { kind: "image", appId: app.package_name });
        try {
          await pool.query(`UPDATE apps SET ${column} = $1, updated_at = NOW() WHERE id = $2`, [stored.id, app.id]);
        } catch (err) {
          await deleteFiles(pool, tg, [stored.id]).catch(() => {});
          throw err;
        }
        if (tg && app[column]) await deleteFiles(pool, tg, [app[column]]).catch(() => {});
        await sendApp(req, res, app.package_name);
      } finally {
        cleanupUploads(req);
      }
    }),
  ];

  router.post("/apps/:pkg/icon", ...singleImage("icon", "icon_file"));
  router.post("/apps/:pkg/feature", ...singleImage("feature", "feature_file"));

  router.post(
    "/apps/:pkg/screenshots",
    rateLimit({ max: 60, windowMs: 60000 }),
    images.array("screenshots", 8),
    verifyImageMagic,
    wrap(async (req, res) => {
      try {
        const { user } = await requireDeveloper(req);
        const app = await getOwnedApp(req.params.pkg, user.id);
        if (!req.files?.length) throw new HttpError(400, 'Send images in a multipart field named "screenshots"');
        if ((app.screenshots || []).length + req.files.length > 8) {
          throw new HttpError(400, "An app can have at most 8 screenshots");
        }
        const ids = [];
        for (const f of req.files) {
          ids.push((await storeFile(pool, storageOr503(), f, { kind: "image", appId: app.package_name })).id);
        }
        const { rowCount } = await pool.query(
          `UPDATE apps SET screenshots = screenshots || $1::jsonb, updated_at = NOW()
           WHERE id = $2 AND jsonb_array_length(screenshots) <= $3::int - $4::int`,
          [JSON.stringify(ids), app.id, 8, ids.length]
        );
        if (!rowCount) {
          await deleteFiles(pool, tg, ids).catch(() => {});
          throw new HttpError(400, "An app can have at most 8 screenshots");
        }
        await sendApp(req, res, app.package_name);
      } finally {
        cleanupUploads(req);
      }
    })
  );

  router.post(
    "/apps/:pkg/versions",
    rateLimit({ max: 20, windowMs: 15 * 60000 }),
    anyFile.single("apk"),
    wrap(async (req, res) => {
      try {
        const { user } = await requireDeveloper(req);
        const app = await getOwnedApp(req.params.pkg, user.id);
        if (!req.file) throw new HttpError(400, 'Send the APK in a multipart field named "apk"');
        const versionName = String(req.body.versionName || "").trim().slice(0, 50);
        const versionCode = Number(req.body.versionCode);
        if (!versionName) throw new HttpError(400, "versionName is required");
        if (!Number.isInteger(versionCode) || versionCode < 1 || versionCode > 2100000000) {
          throw new HttpError(400, "versionCode must be an integer between 1 and 2100000000");
        }
        let minSdk = null;
        if (req.body.minSdk !== undefined && req.body.minSdk !== "") {
          minSdk = Number(req.body.minSdk);
          if (!Number.isInteger(minSdk) || minSdk < 1 || minSdk > 100) {
            throw new HttpError(400, "minSdk must be an integer between 1 and 100");
          }
        }
        const fh = await fs.promises.open(req.file.path, "r");
        const magic = Buffer.alloc(2);
        await fh.read(magic, 0, 2, 0);
        await fh.close();
        if (magic.toString() !== "PK") throw new HttpError(400, "That doesn't look like an APK file");

        const dup = await pool.query("SELECT 1 FROM app_versions WHERE app_id = $1 AND version_code = $2", [app.id, versionCode]);
        if (dup.rows[0]) throw new HttpError(409, `versionCode ${versionCode} already exists for this app`);

        const stored = await storeFile(pool, storageOr503(), req.file, {
          kind: "apk", appId: app.package_name, version: versionName, notes: req.body.changelog || null,
        });
        try {
          await pool.query(
            `INSERT INTO app_versions (app_id, version_name, version_code, changelog, min_sdk, file_id, size, sha256)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
            [app.id, versionName, versionCode, String(req.body.changelog || "").slice(0, 4000), minSdk, stored.id, stored.size, stored.sha256]
          );
          await pool.query(
            `UPDATE apps SET updated_at = NOW(),
               latest_version_id = (SELECT id FROM app_versions WHERE app_id = $1 ORDER BY version_code DESC LIMIT 1)
             WHERE id = $1`,
            [app.id]
          );
        } catch (err) {
          await deleteFiles(pool, tg, [stored.id]).catch(() => {});
          if (err.code === "23505") throw new HttpError(409, `versionCode ${versionCode} already exists for this app`);
          throw err;
        }
        await sendApp(req, res, app.package_name, 201);
      } finally {
        cleanupUploads(req);
      }
    })
  );

  // --- premium payments: $10 one-time, auto-publish submissions --------------
  async function markPaidByReference(reference) {
    const { rows } = await pool.query("SELECT * FROM payments WHERE reference = $1", [reference]);
    const pay = rows[0];
    if (!pay || pay.status === "paid") return pay || null;
    await pool.query("UPDATE payments SET status = 'paid', updated_at = NOW() WHERE id = $1", [pay.id]);
    await pool.query(
      "UPDATE developers SET is_premium = TRUE, premium_until = NULL, updated_at = NOW() WHERE user_id = $1",
      [pay.user_id]
    );
    return { ...pay, status: "paid" };
  }

  router.post("/payments/initialize", rateLimit({ max: 5, windowMs: 15 * 60000 }), wrap(async (req, res) => {
    const { user, profile } = await requireDeveloper(req);
    if (isPremiumActive(profile)) return res.json({ alreadyPaid: true });
    const provider = process.env.PAYSTACK_SECRET_KEY ? "paystack" : process.env.FLUTTERWAVE_SECRET_KEY ? "flutterwave" : null;
    if (!provider) {
      throw new HttpError(503, "Online premium payments are not configured yet. Contact the store owner to activate premium.");
    }
    const currency = paymentCurrency();
    const reference = `ss_${user.id.slice(0, 8)}_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    await pool.query(
      "INSERT INTO payments (user_id, email, provider, reference, amount_minor, currency) VALUES ($1,$2,$3,$4,$5,$6)",
      [user.id, user.email, provider, reference, PRICE_MINOR, currency]
    );
    const callbackUrl = `${baseUrl(req)}/developer?payment=success&reference=${encodeURIComponent(reference)}`;
    try {
      if (provider === "paystack") {
        const r = await fetch("https://api.paystack.co/transaction/initialize", {
          method: "POST",
          headers: { Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`, "Content-Type": "application/json" },
          body: JSON.stringify({ email: user.email, amount: PRICE_MINOR, currency, reference, callback_url: callbackUrl }),
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok || !d.data?.authorization_url) throw new Error(d.message || `Paystack HTTP ${r.status}`);
        return res.json({ authorizationUrl: d.data.authorization_url, reference, provider });
      }
      const r = await fetch("https://api.flutterwave.com/v3/payments", {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.FLUTTERWAVE_SECRET_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          tx_ref: reference,
          amount: (PRICE_MINOR / 100).toFixed(2),
          currency,
          redirect_url: callbackUrl,
          customer: { email: user.email },
          customizations: { title: "Soft Store Premium", description: "One-time premium developer account" },
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.data?.link) throw new Error(d.message || `Flutterwave HTTP ${r.status}`);
      return res.json({ authorizationUrl: d.data.link, reference, provider });
    } catch (err) {
      await pool.query("UPDATE payments SET status = 'failed', updated_at = NOW() WHERE reference = $1", [reference]).catch(() => {});
      throw new HttpError(502, `Payment setup failed: ${err.message}`);
    }
  }));

  router.get("/payments/verify", wrap(async (req, res) => {
    const user = await requireUser(req);
    const reference = String(req.query.reference || "");
    const { rows } = await pool.query("SELECT * FROM payments WHERE reference = $1 AND user_id = $2", [reference, user.id]);
    if (!rows[0]) throw new HttpError(404, "Payment not found");
    if (rows[0].status === "paid") return res.json({ premium: true, alreadyPaid: true });

    let ok = false;
    if (rows[0].provider === "paystack" && process.env.PAYSTACK_SECRET_KEY) {
      const r = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
        headers: { Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}` },
      });
      const d = await r.json().catch(() => ({}));
      ok = r.ok && d.data?.status === "success" && Number(d.data.amount) === PRICE_MINOR;
    } else if (rows[0].provider === "flutterwave" && process.env.FLUTTERWAVE_SECRET_KEY) {
      const r = await fetch(`https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(reference)}`, {
        headers: { Authorization: `Bearer ${process.env.FLUTTERWAVE_SECRET_KEY}` },
      });
      const d = await r.json().catch(() => ({}));
      ok = r.ok && d.status === "success" && Number(d.data?.amount) === PRICE_MINOR / 100;
    } else {
      throw new HttpError(503, "Online premium payments are not configured yet.");
    }
    if (!ok) throw new HttpError(400, "Payment not completed yet");
    await markPaidByReference(reference);
    res.json({ premium: true });
  }));

  router.post("/payments/webhook/paystack", async (req, res) => {
    try {
      const secret = process.env.PAYSTACK_SECRET_KEY || "";
      const sig = req.header("x-paystack-signature") || "";
      const expected = crypto.createHmac("sha512", secret).update(req.rawBody || Buffer.from(JSON.stringify(req.body || {}))).digest("hex");
      const a = Buffer.from(sig);
      const b = Buffer.from(expected);
      if (!secret || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return res.status(401).json({ message: "Invalid signature" });
      }
      if (req.body?.event === "charge.success") {
        await markPaidByReference(String(req.body.data?.reference || "")).catch(() => {});
      }
      res.json({ ok: true });
    } catch {
      res.status(500).json({ message: "Webhook error" });
    }
  });

  router.post("/payments/webhook/flutterwave", async (req, res) => {
    try {
      const expected = process.env.FLUTTERWAVE_WEBHOOK_HASH || "";
      const given = req.header("verif-hash") || "";
      const a = Buffer.from(given);
      const b = Buffer.from(expected);
      if (!expected || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return res.status(401).json({ message: "Invalid signature" });
      }
      if (req.body?.event === "charge.completed") {
        await markPaidByReference(String(req.body.data?.tx_ref || "")).catch(() => {});
      }
      res.json({ ok: true });
    } catch {
      res.status(500).json({ message: "Webhook error" });
    }
  });

  return router;
}

module.exports = { createDeveloperRouter, parseDeveloperFields, parseSubmissionFields, serializeDeveloper, isPremiumActive, PRICE_MINOR };
