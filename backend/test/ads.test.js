"use strict";
// Ads helpers: active-window logic + field validation. No DB needed.
const test = require("node:test");
const assert = require("node:assert/strict");
const { isAdActive, parseAdFields } = require("../lib/ads");

test("isAdActive respects flag and schedule window", () => {
  const now = new Date("2026-12-06T12:00:00Z");
  assert.equal(isAdActive({ active: true }, now), true);
  assert.equal(isAdActive({ active: false }, now), false);
  assert.equal(isAdActive({ active: true, starts_at: "2026-12-07T00:00:00Z" }, now), false);
  assert.equal(isAdActive({ active: true, ends_at: "2026-12-05T00:00:00Z" }, now), false);
  assert.equal(isAdActive({ active: true, starts_at: "2026-12-01T00:00:00Z", ends_at: "2026-12-31T00:00:00Z" }, now), true);
});

test("parseAdFields validates link, position and dates", () => {
  assert.deepEqual(
    parseAdFields({ title: " Sale ", linkUrl: "https://example.com/x", position: "detail" }),
    { title: "Sale", linkUrl: "https://example.com/x", position: "detail" }
  );
  assert.throws(() => parseAdFields({ linkUrl: "https://example.com" }), (e) => e.status === 400);
  assert.throws(() => parseAdFields({ title: "x", linkUrl: "javascript:alert(1)" }), (e) => e.status === 400);
  assert.throws(() => parseAdFields({ title: "x", linkUrl: "https://e.com", position: "sidebar" }), (e) => e.status === 400);
  assert.throws(
    () => parseAdFields({ title: "x", linkUrl: "https://e.com", startsAt: "2026-12-07T00:00:00Z", endsAt: "2026-12-06T00:00:00Z" }),
    (e) => e.status === 400
  );
});
