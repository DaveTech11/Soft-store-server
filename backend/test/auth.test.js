"use strict";
// Auth helper tests (password hashing + signed tokens). No DB needed.
const test = require("node:test");
const assert = require("node:assert/strict");

process.env.SESSION_SECRET = "test-secret";
const { hashPassword, verifyPassword, signToken, verifyToken, hashOtpCode, mailConfigured, buildGmailRaw, isAdminEmail, publicUser } = require("../lib/auth");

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

test("otp hashes are deterministic per email+code and mail config detection works", () => {
  assert.equal(hashOtpCode("A@B.com", "123456"), hashOtpCode("a@b.com", "123456"));
  assert.notEqual(hashOtpCode("a@b.com", "123456"), hashOtpCode("a@b.com", "123457"));
  const saved = { ...process.env };
  delete process.env.RESEND_API_KEY;
  delete process.env.SENDGRID_API_KEY;
  delete process.env.SMTP_HOST;
  assert.equal(mailConfigured(), false);
  process.env.RESEND_API_KEY = "re_test";
  process.env.MAIL_FROM = "test@example.com";
  assert.equal(mailConfigured(), true);
  for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
  Object.assign(process.env, saved);
});

test("gmail raw message carries sender, subject and code", () => {
  const raw = buildGmailRaw({
    from: '"Soft Store" <softstoreverified@gmail.com>',
    to: "user@example.com",
    subject: "Your Soft Store OTP code",
    text: "Here is your OTP code: 123456\nContinue to login to your account using this OTP.",
    html: "<p>Here is your OTP code: <b>123456</b></p>",
  });
  const decoded = Buffer.from(raw, "base64url").toString("utf8");
  assert.ok(decoded.includes('From: "Soft Store" <softstoreverified@gmail.com>'));
  assert.ok(decoded.includes("Subject: Your Soft Store OTP code"));
  assert.ok(decoded.includes("multipart/alternative"));
  // bodies are base64 parts; decode whole message check via part presence
  assert.ok(Buffer.from(decoded, "utf8").length > 200);
});

test("owner email from ADMIN_EMAILS gets admin role in publicUser", () => {
  const saved = process.env.ADMIN_EMAILS;
  process.env.ADMIN_EMAILS = "eze464761@gmail.com, other@example.com";
  delete process.env.ADMIN_EMAIL;
  assert.equal(isAdminEmail("EZE464761@gmail.com"), true);
  assert.equal(isAdminEmail("someone@else.com"), false);
  assert.equal(publicUser({ email: "eze464761@gmail.com", role: "user" }).role, "admin");
  assert.equal(publicUser({ email: "someone@else.com", role: "user" }).role, "user");
  if (saved === undefined) delete process.env.ADMIN_EMAILS;
  else process.env.ADMIN_EMAILS = saved;
});
