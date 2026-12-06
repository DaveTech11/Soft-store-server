// Multer instances (uploads are written to a temp file, then pushed to Telegram).
const os = require("os");
const fs = require("fs");
const multer = require("multer");
const { HttpError, cleanupUploads } = require("./http");

const MAX_UPLOAD_MB = Number(process.env.MAX_UPLOAD_MB || 500);
const MAX_IMAGE_MB = Number(process.env.MAX_IMAGE_MB || 5);
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

const anyFile = multer({ dest: os.tmpdir(), limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024, files: 1 } });

const images = multer({
  dest: os.tmpdir(),
  limits: { fileSize: MAX_IMAGE_MB * 1024 * 1024, files: 8 },
  fileFilter: (_req, file, cb) =>
    IMAGE_TYPES.has(file.mimetype) ? cb(null, true) : cb(new HttpError(400, "Only PNG, JPEG or WebP images are allowed")),
});

// The mimetype above comes from the client and can lie, so verify the actual
// bytes before an "image" is stored and later served as one. Reads only the
// first 12 bytes of each temp file; anything that isn't PNG/JPEG/WebP is a 400.
async function looksLikeImage(filePath) {
  const fh = await fs.promises.open(filePath, "r");
  try {
    const buf = Buffer.alloc(12);
    const { bytesRead } = await fh.read(buf, 0, 12, 0);
    const b = buf.subarray(0, bytesRead);
    if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return true; // PNG
    if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return true; // JPEG
    if (b.length >= 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") return true; // WebP
    return false;
  } finally {
    await fh.close();
  }
}

function verifyImageMagic(req, _res, next) {
  const files = req.files ? (Array.isArray(req.files) ? req.files : Object.values(req.files).flat()) : (req.file ? [req.file] : []);
  Promise.all(files.map(async (f) => (await looksLikeImage(f.path).catch(() => false)) ? null : f))
    .then((bad) => {
      const firstBad = bad.find(Boolean);
      if (firstBad) {
        cleanupUploads(req);
        return next(new HttpError(400, `File "${firstBad.originalname || "image"}" is not a valid PNG, JPEG or WebP image`));
      }
      next();
    })
    .catch(next);
}

module.exports = { anyFile, images, verifyImageMagic, looksLikeImage, MAX_UPLOAD_MB, MAX_IMAGE_MB };
