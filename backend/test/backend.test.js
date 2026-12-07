"use strict";
// Backend unit tests (no database or Telegram needed).
// Run: npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");

const { parseRange, uploadFromDisk } = require("../lib/storage");
const { isAdmin, parseCursor, isUuid, corsOptions, rateLimit, escapeLike } = require("../lib/http");
const { looksLikeImage } = require("../lib/uploads");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fakeTg({ failOn = -1 } = {}) {
  const deleted = [];
  let calls = 0;
  return {
    chunkSize: 4,
    deleted,
    async uploadChunk(buf, name) {
      const i = calls++;
      await sleep(Math.random() * 5);
      if (i === failOn) throw new Error("telegram boom");
      return { name, size: buf.length, data: Buffer.from(buf) };
    },
    async deleteChunk(c) { deleted.push(c); },
  };
}

async function tempFile(contents) {
  const p = path.join(os.tmpdir(), `soft-store-test-${crypto.randomUUID()}`);
  await fs.promises.writeFile(p, contents);
  return p;
}

test("parseRange handles normal, open-ended, suffix and invalid ranges", () => {
  assert.deepEqual(parseRange("bytes=0-99", 1000), { start: 0, end: 99 });
  assert.deepEqual(parseRange("bytes=500-", 1000), { start: 500, end: 999 });
  assert.deepEqual(parseRange("bytes=-100", 1000), { start: 900, end: 999 });
  assert.deepEqual(parseRange("bytes=0-", 1000), { start: 0, end: 999 });
  assert.equal(parseRange("bytes=1000-2000", 1000), "invalid");
  assert.equal(parseRange("bytes=50-10", 1000), "invalid");
  assert.equal(parseRange("garbage", 1000), null);
  assert.equal(parseRange(undefined, 1000), null);
  assert.equal(parseRange("bytes=-", 1000), null);
});

test("uploadFromDisk hashes in one pass and keeps chunk order", async () => {
  const content = Buffer.from("abcdefghij"); // 10 bytes, chunkSize 4 -> 4/4/2
  const file = await tempFile(content);
  try {
    const tg = fakeTg();
    const { chunks, sha256 } = await uploadFromDisk(tg, file, "app.apk", content.length);
    assert.equal(chunks.length, 3);
    assert.deepEqual(chunks.map((c) => c.size), [4, 4, 2]);
    assert.equal(Buffer.concat(chunks.map((c) => c.data)).toString(), "abcdefghij");
    assert.equal(sha256, crypto.createHash("sha256").update(content).digest("hex"));
    assert.equal(chunks[0].name, "app.apk.part0001");
    assert.equal(chunks[2].name, "app.apk.part0003");
  } finally {
    await fs.promises.unlink(file).catch(() => {});
  }
});

test("uploadFromDisk rolls back uploaded chunks on failure", async () => {
  const content = Buffer.from("abcdefghijkl"); // 12 bytes, 3 chunks
  const file = await tempFile(content);
  try {
    const tg = fakeTg({ failOn: 1 });
    await assert.rejects(uploadFromDisk(tg, file, "app.apk", content.length), /telegram boom/);
    // at least the chunks that finished uploading must have been deleted
    assert.ok(tg.deleted.length >= 1, `expected rollback deletes, got ${tg.deleted.length}`);
    assert.ok(tg.deleted.every((c) => c && c.size === 4));
  } finally {
    await fs.promises.unlink(file).catch(() => {});
  }
});

test("uploadFromDisk handles a single-chunk and an empty file", async () => {
  const small = await tempFile(Buffer.from("ab"));
  const empty = await tempFile(Buffer.alloc(0));
  try {
    const one = await uploadFromDisk(fakeTg(), small, "x.bin", 2);
    assert.equal(one.chunks.length, 1);
    assert.equal(one.chunks[0].name, "x.bin");
    const zero = await uploadFromDisk(fakeTg(), empty, "x.bin", 0);
    assert.equal(zero.chunks.length, 1);
    assert.equal(zero.chunks[0].size, 0);
    assert.equal(zero.sha256, crypto.createHash("sha256").digest("hex"));
  } finally {
    await fs.promises.unlink(small).catch(() => {});
    await fs.promises.unlink(empty).catch(() => {});
  }
});

test("parseCursor accepts only timestamp_uuid and rejects the rest", () => {
  const id = "550e8400-e29b-41d4-a716-446655440000";
  assert.equal(isUuid(id), true);
  assert.equal(isUuid("not-a-uuid"), false);
  assert.deepEqual(parseCursor(`2026-01-02T03:04:05.000Z_${id}`), { ts: "2026-01-02T03:04:05.000Z", id });
  assert.equal(parseCursor("garbage"), null);
  assert.equal(parseCursor(`2026-01-02T03:04:05.000Z_not-a-uuid`), null);
  assert.equal(parseCursor(`_`), null);
  assert.equal(parseCursor(""), null);
  assert.equal(parseCursor(undefined), null);
});

test("isAdmin is timing-safe and requires an exact match", () => {
  process.env.ADMIN_KEY = "s3cret-key";
  const req = (v) => ({ header: () => v });
  assert.equal(isAdmin(req("s3cret-key")), true);
  assert.equal(isAdmin(req("s3cret-keX")), false);
  assert.equal(isAdmin(req("s3cret")), false);
  assert.equal(isAdmin(req("")), false);
  assert.equal(isAdmin(req(undefined)), false);
});

test("looksLikeImage sniffs magic bytes, not extensions", async () => {
  const png = await tempFile(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(4)]));
  const jpg = await tempFile(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]));
  const webp = await tempFile(Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP")]));
  const evil = await tempFile(Buffer.from("<script>alert(1)</script>"));
  try {
    assert.equal(await looksLikeImage(png), true);
    assert.equal(await looksLikeImage(jpg), true);
    assert.equal(await looksLikeImage(webp), true);
    assert.equal(await looksLikeImage(evil), false);
  } finally {
    for (const f of [png, jpg, webp, evil]) await fs.promises.unlink(f).catch(() => {});
  }
});

test("corsOptions reflects origin with credentials by default (APK needs it)", () => {
  const saved = process.env.CORS_ORIGINS;
  delete process.env.CORS_ORIGINS;
  const open = corsOptions();
  assert.equal(open.origin, true);
  assert.equal(open.credentials, true);
  process.env.CORS_ORIGINS = "https://ok.example";
  const restricted = corsOptions();
  assert.equal(restricted.credentials, true);
  assert.equal(typeof restricted.origin, "function");
  if (saved === undefined) delete process.env.CORS_ORIGINS;
  else process.env.CORS_ORIGINS = saved;
});

test("rateLimit allows up to max then 429s; escapeLike neutralizes wildcards", () => {
  const mw = rateLimit({ max: 2, windowMs: 60000 });
  let status = null;
  const res = {
    setHeader() {},
    status(c) { status = c; return this; },
    json() { return this; },
  };
  const req = { ip: "1.2.3.4", body: {} };
  let nexts = 0;
  const next = () => { nexts += 1; };
  mw(req, res, next);
  mw(req, res, next);
  mw(req, res, next);
  assert.equal(nexts, 2);
  assert.equal(status, 429);
  assert.equal(escapeLike("100%_\\"), "100\\%\\_\\\\");
});
