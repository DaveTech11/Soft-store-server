// Remote storage client: talks to the standalone storage server
// (see ../storage-server) over HTTP instead of Telegram directly.
//
// Enabled by STORAGE_SERVICE_URL (+ STORAGE_SERVICE_KEY). When set, it takes
// precedence over the local TELEGRAM_BOT_TOKENS pool in backend/index.js.
// File rows in this backend's `files` table then store a single chunk
// marker {"remoteId": "<storage-server file id>"} instead of Telegram
// chunk metadata; downloads are proxied from the storage server with
// Range passthrough, so resume still works end to end.
const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const https = require("https");
const { Readable } = require("stream");
const { HttpError } = require("./http");

function sanitizeFilename(name) {
  return String(name || "file").replace(/[\r\n"]/g, "_");
}

function createRemoteStorage(baseUrl, serviceKey) {
  const base = String(baseUrl).replace(/\/$/, "");
  const headers = () => (serviceKey ? { "x-service-key": serviceKey } : {});

  // Streamed multipart upload (the temp file is never loaded whole in memory).
  function uploadFile(filePath, file, { kind = "file", appId = "default", version = null, notes = null } = {}) {
    const url = new URL(`${base}/files`);
    const boundary = `----SoftStore${crypto.randomUUID().replace(/-/g, "")}`;
    const filename = sanitizeFilename(file.originalname || "file");
    const fields = { kind, appId };
    if (version) fields.version = String(version);
    if (notes) fields.notes = String(notes);

    let head = "";
    for (const [k, v] of Object.entries(fields)) {
      head += `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`;
    }
    head += `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\n`;
    head += `Content-Type: ${file.mimetype || "application/octet-stream"}\r\n\r\n`;
    const tail = `\r\n--${boundary}--\r\n`;
    const size = Number(file.size || 0);

    return new Promise((resolve, reject) => {
      const transport = url.protocol === "https:" ? https : http;
      const req = transport.request(
        {
          method: "POST",
          hostname: url.hostname,
          port: url.port || (url.protocol === "https:" ? 443 : 80),
          path: url.pathname + url.search,
          headers: {
            ...headers(),
            "Content-Type": `multipart/form-data; boundary=${boundary}`,
            "Content-Length": Buffer.byteLength(head) + size + Buffer.byteLength(tail),
          },
        },
        (res) => {
          const chunks = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () => {
            const text = Buffer.concat(chunks).toString("utf8");
            let data = {};
            try { data = JSON.parse(text); } catch { /* keep raw in error below */ }
            if (res.statusCode >= 400) {
              const status = res.statusCode >= 500 && res.statusCode < 600 ? 502 : res.statusCode;
              return reject(new HttpError(status, `Storage server: ${data.message || text.slice(0, 200)}`));
            }
            resolve(data);
          });
        }
      );
      req.on("error", reject);
      req.write(head);
      const src = fs.createReadStream(filePath);
      src.on("error", (err) => { req.destroy(err); reject(err); });
      src.pipe(req, { end: false });
      src.on("end", () => req.end(tail));
    });
  }

  // Proxy a download from the storage server, preserving Range/headers.
  async function streamRemote(remoteId, req, res, opts = {}) {
    const range = req.header("range");
    const upstream = await fetch(`${base}/files/${encodeURIComponent(remoteId)}/download`, {
      headers: { ...headers(), ...(range ? { range } : {}) },
    });
    if (!upstream.ok && upstream.status !== 206) {
      const text = await upstream.text().catch(() => "");
      throw new Error(`Storage server download failed (${upstream.status}): ${text.slice(0, 200)}`);
    }
    res.status(upstream.status);
    for (const name of ["content-type", "content-length", "accept-ranges", "content-disposition", "cache-control", "content-range"]) {
      const v = upstream.headers.get(name);
      if (v) res.set(name, v);
    }
    const wantsFirstByte = !range || /^bytes=0-/.test(range) || /^bytes=-\d+$/.test(range) === false;
    if (opts.onFirstByte && wantsFirstByte) Promise.resolve(opts.onFirstByte()).catch(() => {});
    if (!upstream.body) return res.end();
    const src = Readable.fromWeb(upstream.body);
    await new Promise((resolve) => {
      src.on("error", (err) => { res.destroy(err); resolve(); });
      res.on("close", resolve);
      res.on("finish", resolve);
      src.pipe(res);
    });
  }

  async function deleteChunk(chunk) {
    if (!chunk?.remoteId) return false;
    try {
      const res = await fetch(`${base}/files/${encodeURIComponent(chunk.remoteId)}`, { method: "DELETE", headers: headers() });
      return res.ok || res.status === 404;
    } catch {
      return false;
    }
  }

  return { remote: true, base, uploadFile, streamRemote, deleteChunk };
}

function fromEnv() {
  const base = (process.env.STORAGE_SERVICE_URL || "").trim();
  if (!base) return null;
  return createRemoteStorage(base, (process.env.STORAGE_SERVICE_KEY || "").trim());
}

module.exports = { createRemoteStorage, fromEnv };
