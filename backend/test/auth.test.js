"use strict";
// Auth helper tests (password hashing + signed tokens). No DB needed.
const test = require("node:test");
const assert = require("node:assert/strict");

process.env.SESSION_SECRET = "test-secret";
const { hashPassword, verifyPassword, signToken, verifyToken } = require("../lib/auth");

test("password hash verifies and rejects wrong passwords", () => {
  const stored = hashPassword("correct horse battery");
  assert.equal(verifyPassword("correct horse battery", stored), true);
  assert.equal(verifyPassword("wrong", stored), false);
  assert.equal(verifyPassword("correct horse battery", "garbage"), false);
  assert.equal(verifyPassword("x", null), false);
  // salted: two hashes of the same password differ
  assert.notEqual(hashPassword("same"), hashPassword("same"));
});

test("signed tokens round-trip and reject tampering/expiry", () => {
  const token = signToken({ uid: "user-1", exp: Date.now() + 60000 });
  assert.deepEqual(verifyToken(token).uid, "user-1");
  const [body, sig] = token.split(".");
  assert.equal(verifyToken(`${body}.${sig}x`), null);
  assert.equal(verifyToken("garbage"), null);
  const expired = signToken({ uid: "user-1", exp: Date.now() - 1000 });
  assert.equal(verifyToken(expired), null);
});
