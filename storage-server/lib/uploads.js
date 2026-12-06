// Multer for the storage server (temp file on disk, then pushed to Telegram).
const os = require("os");
const multer = require("multer");

const MAX_UPLOAD_MB = Number(process.env.MAX_UPLOAD_MB || 500);

const anyFile = multer({ dest: os.tmpdir(), limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024, files: 1 } });

module.exports = { anyFile, MAX_UPLOAD_MB };
