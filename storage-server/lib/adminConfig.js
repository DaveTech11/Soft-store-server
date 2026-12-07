// Storage admin API (x-admin-key: STORAGE_ADMIN_KEY).
// Everything here takes effect immediately — the Telegram pool is rebuilt
// inside config.js on every change, no restart needed.
//
//   GET    /admin/config                 masked bots + channels + counts
//   PUT    /admin/config                 replace {botTokens:[], chatIds:[]}
//   POST   /admin/config/bots            {token} — verified against Telegram getMe
//   DELETE /admin/config/bots/:botId
//   POST   /admin/config/channels        {chatId}
//   DELETE /admin/config/channels/:chatId
//   GET    /admin/stats                  file count / total bytes / downloads
const express = require("express");
const { HttpError, wrap, requireAdmin, rateLimit } = require("./http");
const config = require("./config");

function createAdminRouter(db) {
  const router = express.Router();
  router.use(rateLimit({ max: 120, windowMs: 60000 }));
  router.use(requireAdmin);

  router.get("/config", wrap(async (_req, res) => {
    res.json(config.publicConfig());
  }));

  router.put("/config", wrap(async (req, res) => {
    const out = await config.replaceConfig(req.body || {});
    res.json(out);
  }));

  router.post("/config/bots", wrap(async (req, res) => {
    const token = String(req.body?.token || "").trim();
    if (!config.validateBotToken(token)) throw new HttpError(400, "Bot token doesn't look like a BotFather token (digits:letters)");
    const info = await config.telegramBotInfo(token); // 400 if Telegram rejects it
    const cfg = await config.addBot(token);
    res.status(201).json({ ...cfg, addedBot: info });
  }));

  router.delete("/config/bots/:botId", wrap(async (req, res) => {
    res.json(await config.removeBot(req.params.botId));
  }));

  router.post("/config/channels", wrap(async (req, res) => {
    const chatId = String(req.body?.chatId || "").trim();
    const cfg = await config.addChannel(chatId);
    res.status(201).json(cfg);
  }));

  router.delete("/config/channels/:chatId", wrap(async (req, res) => {
    res.json(await config.removeChannel(req.params.chatId));
  }));

  router.get("/stats", wrap(async (_req, res) => {
    const { rows } = await db.query(
      `SELECT COUNT(*)::int AS files, COALESCE(SUM(size),0)::bigint AS bytes, COALESCE(SUM(downloads),0)::bigint AS downloads FROM files`
    );
    const [latest] = (await db.query("SELECT name, size, kind, created_at FROM files ORDER BY created_at DESC LIMIT 1")).rows;
    res.json({
      files: rows[0].files,
      bytes: Number(rows[0].bytes),
      downloads: Number(rows[0].downloads),
      telegram: config.publicConfig(),
      latestFile: latest || null,
    });
  }));

  return router;
}

module.exports = { createAdminRouter };
