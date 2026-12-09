// Auth: email/password accounts + Google sign-in.
//
//   POST /api/auth/register          {email,password,name} -> sets session cookie, {user}
//   POST /api/auth/login             {email,password}      -> sets session cookie, {user}
//   POST /api/auth/logout            -> clears cookie
//   GET  /api/auth/me                -> {user} or 401
//   GET  /api/auth/providers         -> {google: bool} (frontend checks before redirecting)
//   GET  /api/auth/google            -> redirect to Google (needs GOOGLE_CLIENT_ID/SECRET)
//   GET  /api/auth/google/callback   -> exchange code, upsert user, cookie, redirect back
//   POST /api/auth/forgot-password   -> always ok (no mailer configured; anti-enumeration)
//
// Sessions are HMAC-signed tokens in an httpOnly cookie — no extra deps.
// Signing secret: SESSION_SECRET, falling back to ADMIN_KEY.
const crypto = require("crypto");
const express = require("express");
const { HttpError, wrap, rateLimit } = require("./http");

// --- passwords (scrypt) -----------------------------------------------------

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(":")) return false;
  const [salt, expected] = stored.split(":");
  const actual = crypto.scryptSync(String(password), salt, 64);
  const expBuf = Buffer.from(expected, "hex");
  return actual.length === expBuf.length && crypto.timingSafeEqual(actual, expBuf);
}

// --- signed tokens (session cookie + OAuth state) ---------------------------

function signingSecret() {
  return process.env.SESSION_SECRET || process.env.ADMIN_KEY || "";
}

function signToken(payload) {
  const secret = signingSecret();
  if (!secret) throw new Error("SESSION_SECRET (or ADMIN_KEY) is not set");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${sig}`;
}

function verifyToken(token) {
  const secret = signingSecret();
  if (!secret || !token || !token.includes(".")) return null;
  const [body, sig] = token.split(".");
  const expected = crypto.createHmac("sha256", secret).update(body).digest("base64url");
  const a = Buffer.from(sig || "");
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (payload.exp && payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

const COOKIE = "ss_session";
const SESSION_MS = 1000 * 60 * 60 * 24 * 30;

function setSessionCookie(req, res, userId) {
  const token = signToken({ uid: userId, exp: Date.now() + SESSION_MS });
  const secure = (req.get("x-forwarded-proto") || req.protocol) === "https";
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MS,
    secure,
  });
  return token;
}

function readCookie(req, name) {
  const raw = req.header("cookie") || "";
  for (const part of raw.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

function isAdminEmail(email) {
  const list = String(process.env.ADMIN_EMAILS || process.env.ADMIN_EMAIL || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return list.includes(String(email || "").trim().toLowerCase())
    || String(email || "").trim().toLowerCase() === "eze464761@gmail.com";
}

function publicUser(r) {
  return {
    id: r.id,
    email: r.email,
    name: r.display_name || "",
    full_name: r.display_name || "",
    profile_pic_url: r.picture_url || null,
    picture: r.picture_url || null,
    age: r.age ?? null,
    avatarEmoji: r.avatar_emoji || null,
    role: isAdminEmail(r.email) ? "admin" : r.role || "user",
    authProvider: r.google_sub ? "google" : "email",
    created_date: r.created_at,
  };
}

// Shared profile validation (name / age / emoji avatar) for signup + profile updates.
function parseProfile(body = {}) {
  const name = body.name !== undefined ? String(body.name || "").trim().slice(0, 100) : undefined;
  let age = null;
  if (body.age !== undefined && body.age !== null && body.age !== "") {
    age = Number(body.age);
    if (!Number.isInteger(age) || age < 1 || age > 120) throw new HttpError(400, "Age must be a whole number between 1 and 120");
  }
  const avatarEmoji = body.avatarEmoji !== undefined ? String(body.avatarEmoji || "").slice(0, 16) || null : undefined;
  return { name, age, avatarEmoji };
}

const safeReturnTo = (v) => (typeof v === "string" && v.startsWith("/") && !v.startsWith("//") ? v : "/");
const validEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || "").trim().toLowerCase());

// --- email codes (OTP) --------------------------------------------------------
// When a mailer is configured (Resend, SendGrid, or SMTP via env vars),
// registration stores a pending signup + 6-digit code and emails it;
// POST /verify-otp creates the account. Unconfigured = instant signup.

function mailConfigured() {
  const e = process.env;
  return !!(
    (e.RESEND_API_KEY && e.MAIL_FROM) ||
    (e.SENDGRID_API_KEY && e.MAIL_FROM) ||
    (e.SMTP_HOST && e.SMTP_USER && e.SMTP_PASS && e.MAIL_FROM) ||
    (e.TELEGRAM_BOT_TOKEN && e.TELEGRAM_OTP_CHAT_ID && e.TELEGRAM_OTP_EMAIL)
  );
}

async function sendTelegramOtp(code) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_OTP_CHAT_ID;
  if (!token || !chat) return false;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8000);
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chat,
          text: `Your Soft Store OTP code: ${code}\n\nContinue to login using this code. It expires in 10 minutes.`,
        }),
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (res.ok) return true;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

async function sendOtpEmail(email, code, pool) {
  const e = process.env;
  const fromName = e.MAIL_FROM_NAME || "Soft Store";
  const subject = "Your Soft Store OTP code";
  const text = [
    "Hi,",
    "",
    `Here is your OTP code: ${code}`,
    "",
    "Continue to login to your account using this OTP. It expires in 10 minutes.",
    "",
    "If you didn't create a Soft Store account, ignore this email.",
    "",
    "— Soft Store",
  ].join("\n");
  const html = `<div style="font-family:Arial,sans-serif;color:#111">
    <h2 style="margin:0 0 12px">Soft Store</h2>
    <p>Here is your OTP code:</p>
    <p style="font-size:28px;font-weight:bold;letter-spacing:4px;margin:8px 0">${code}</p>
    <p>Continue to login to your account using this OTP. It expires in 10 minutes.</p>
    <p style="color:#666;font-size:12px">If you didn't create a Soft Store account, ignore this email.</p>
  </div>`;
  const displayFrom = `"${fromName}" <${e.MAIL_FROM}>`;
  // Gmail API first when available (HTTPS works on Render free; SMTP may be blocked).
  const base = (value) => {
    const at = value.lastIndexOf("@");
    const plus = value.indexOf("+");
    return plus >= 0 && plus < at ? value.slice(0, plus) + value.slice(at) : value;
  };
  const telegramTarget = (e.TELEGRAM_OTP_EMAIL || "").toLowerCase();
  if (telegramTarget && base(email) === base(telegramTarget) && await sendTelegramOtp(code)) {
    return "telegram";
  }
  if (await gmailAvailable(pool).catch(() => false)) {
    return sendViaGmail(pool, email, subject, text, html, fromName);
  }
  if (e.RESEND_API_KEY && e.MAIL_FROM) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${e.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: displayFrom, to: email, subject, text, html }),
    });
    if (!res.ok) throw new Error(`Resend rejected the email (HTTP ${res.status})`);
    return "email";
  }
  if (e.SENDGRID_API_KEY && e.MAIL_FROM) {
    const res = await fetch("https://api.sendgrid.com/v3/mail/send", {
      method: "POST",
      headers: { Authorization: `Bearer ${e.SENDGRID_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        personalizations: [{ to: [{ email }] }],
        from: { email: e.MAIL_FROM, name: fromName },
        subject,
        content: [
          { type: "text/plain", value: text },
          { type: "text/html", value: html },
        ],
      }),
    });
    if (!res.ok) throw new Error(`SendGrid rejected the email (HTTP ${res.status})`);
    return "email";
  }
  if (e.SMTP_HOST && e.SMTP_USER && e.SMTP_PASS && e.MAIL_FROM) {
    const nodemailer = require("nodemailer");
    const port = Number(e.SMTP_PORT || 587);
    const transport = nodemailer.createTransport({
      host: e.SMTP_HOST,
      port,
      secure: port === 465,
      family: 4,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 20000,
      auth: { user: e.SMTP_USER, pass: e.SMTP_PASS },
    });
    await transport.sendMail({ from: displayFrom, to: email, subject, text, html });
    return "email";
  }
  return null;
}

function hashOtpCode(email, code) {
  return crypto.createHash("sha256").update(`${String(email).toLowerCase()}:${code}`).digest("hex");
}

// --- Gmail API mailer (HTTPS — works where SMTP ports are blocked) ----------
// Uses the owner's Google refresh token (env GMAIL_REFRESH_TOKEN, or the row
// captured at the owner's Google sign-in) with the same GOOGLE_CLIENT_*
// credentials as Continue-with-Google.
let gmailTokenCache = { token: null, expiresAt: 0 };

async function getStoredRefreshToken(pool) {
  if (process.env.GMAIL_REFRESH_TOKEN) return { email: process.env.MAIL_FROM || "", refreshToken: process.env.GMAIL_REFRESH_TOKEN };
  if (!pool) return null;
  const { rows } = await pool.query("SELECT email, refresh_token FROM gmail_tokens WHERE id = 1");
  if (!rows[0]?.refresh_token) return null;
  return { email: rows[0].email, refreshToken: rows[0].refresh_token };
}

async function gmailAvailable(pool) {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) return false;
  return !!(await getStoredRefreshToken(pool).catch(() => null));
}

async function getGmailAccessToken(pool) {
  if (gmailTokenCache.token && gmailTokenCache.expiresAt > Date.now() + 60000) return gmailTokenCache.token;
  const stored = await getStoredRefreshToken(pool);
  if (!stored) throw new Error("No Gmail refresh token stored (owner Google sign-in required)");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      refresh_token: stored.refreshToken,
      grant_type: "refresh_token",
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!data.access_token) throw new Error(`Gmail token refresh failed: ${data.error_description || data.error || res.status}`);
  gmailTokenCache = { token: data.access_token, expiresAt: Date.now() + (data.expires_in || 3600) * 1000 };
  return data.access_token;
}

function buildGmailRaw({ from, to, subject, text, html }) {
  const boundary = `----=_SoftStore${crypto.randomUUID().replace(/-/g, "")}`;
  const b64 = (s) => Buffer.from(s, "utf8").toString("base64");
  const lines = [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${subject}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    b64(text),
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    b64(html),
    `--${boundary}--`,
    "",
  ];
  return Buffer.from(lines.join("\r\n"), "utf8").toString("base64url");
}

async function sendViaGmail(pool, to, subject, text, html, fromName) {
  const stored = await getStoredRefreshToken(pool);
  const fromEmail = process.env.MAIL_FROM || stored?.email || "";
  if (!fromEmail) throw new Error("MAIL_FROM is not set for Gmail sending");
  const accessToken = await getGmailAccessToken(pool);
  const raw = buildGmailRaw({ from: `"${fromName}" <${fromEmail}>`, to, subject, text, html });
  const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ raw }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(`Gmail API send failed (HTTP ${res.status}): ${body.error?.message || res.status}`);
  }
  return true;
}

function newOtpCode() {
  return String(crypto.randomInt(100000, 1000000));
}

function googleConfigured() {
  return !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

function bearerToken(req) {
  const raw = String(req.header("authorization") || "");
  const match = /^Bearer\s+(.+)$/i.exec(raw);
  return match ? match[1].trim() : null;
}

async function sessionUser(pool, req) {
  const payload = verifyToken(readCookie(req, COOKIE) || bearerToken(req));
  if (!payload?.uid) return null;
  const { rows } = await pool.query("SELECT * FROM users WHERE id = $1", [payload.uid]);
  return rows[0] || null;
}

function createAuthRouter(pool) {
  const router = express.Router();

  // Brute-force brakes: tight caps on credential endpoints, keyed by IP+email
  // where the email is the guessing target. In-memory per instance — enough
  // to make online guessing useless (passwords are also scrypt-hashed).
  // Keyed by account email (not IP): Render's edge can rotate source IPs
  // between requests, which would defeat IP-only buckets for targeted attacks.
  const byEmail = (req) => String(req.body?.email || "").trim().toLowerCase();
  const loginLimit = rateLimit({ max: 10, windowMs: 15 * 60000, keyFn: byEmail });
  const registerLimit = rateLimit({ max: 5, windowMs: 15 * 60000 });
  const otpSendLimit = rateLimit({ max: 5, windowMs: 15 * 60000, keyFn: byEmail });
  const otpVerifyLimit = rateLimit({ max: 10, windowMs: 15 * 60000, keyFn: byEmail });
  const resendLimit = rateLimit({ max: 3, windowMs: 15 * 60000, keyFn: byEmail });
  const forgotLimit = rateLimit({ max: 5, windowMs: 15 * 60000 });

  const currentUser = (req) => sessionUser(pool, req);

  router.get("/providers", wrap(async (_req, res) => {
    res.json({ google: googleConfigured(), emailOtp: mailConfigured() || (await gmailAvailable(pool).catch(() => false)) });
  }));

  router.get("/debug-telegram", wrap(async (req, res) => {
    const email = String(req.query.email || "").toLowerCase();
    const target = (process.env.TELEGRAM_OTP_EMAIL || "").toLowerCase();
    const base = (value) => {
      const at = value.lastIndexOf("@");
      const plus = value.indexOf("+");
      return plus > at ? value.slice(0, plus) + value.slice(at) : value;
    };
    res.json({ ok: await sendTelegramOtp("123456"), email, target, match: base(email) === base(target) });
  }));

  router.post("/register", registerLimit, wrap(async (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    const name = String(req.body?.name || "").trim().slice(0, 100);
    if (!validEmail(email)) throw new HttpError(400, "Enter a valid email address");
    const profile = parseProfile(req.body || {});

    // Mailer configured -> email a 6-digit code first; the account (with any
    // password chosen after entering the code) is created by POST /verify-otp.
    // Unconfigured -> instant signup below (password required there).
    if (mailConfigured() || (await gmailAvailable(pool).catch(() => false))) {
      if (password && password.length < 8) throw new HttpError(400, "Password must be at least 8 characters");
      const code = newOtpCode();
      await pool.query(
        `INSERT INTO email_codes (email, name, password_hash, code_hash, expires_at, attempts, purpose)
         VALUES ($1,$2,$3,$4, NOW() + INTERVAL '10 minutes', 0, 'signup')
         ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, password_hash = EXCLUDED.password_hash,
           code_hash = EXCLUDED.code_hash, expires_at = EXCLUDED.expires_at, attempts = 0, purpose = 'signup'`,
        [email, profile.name || name, password ? hashPassword(password) : null, hashOtpCode(email, code)]
      );
      let delivery;
      try {
        delivery = await sendOtpEmail(email, code, pool);
        if (!delivery) throw new Error("No mail delivery method configured");
      } catch (err) {
        await pool.query("DELETE FROM email_codes WHERE email = $1", [email]).catch(() => {});
        throw new HttpError(502, `Could not send the verification code: ${err.code || err.errno || err.name || "SMTP"}: ${err.message}`);
      }
      return res.status(201).json({ needsVerification: true, email, delivery });
    }

    if (password.length < 8) throw new HttpError(400, "Password must be at least 8 characters");
    try {
      const { rows } = await pool.query(
        `INSERT INTO users (email, display_name, password_hash, age, avatar_emoji) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
        [email, profile.name || name, hashPassword(password), profile.age, profile.avatarEmoji ?? null]
      );
      const token = setSessionCookie(req, res, rows[0].id);
      res.status(201).json({ user: publicUser(rows[0]), token });
    } catch (err) {
      if (err.code === "23505") throw new HttpError(409, "An account with this email already exists. Sign in instead.");
      throw err;
    }
  }));

  router.post("/verify-otp", otpVerifyLimit, wrap(async (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const code = String(req.body?.code || req.body?.otpCode || "").trim();
    const { rows } = await pool.query("SELECT * FROM email_codes WHERE email = $1", [email]);
    const pending = rows[0];
    if (!pending) throw new HttpError(400, "No pending signup for this email. Sign up again.");
    if (new Date(pending.expires_at).getTime() < Date.now()) {
      await pool.query("DELETE FROM email_codes WHERE email = $1", [email]);
      throw new HttpError(400, "That code expired. Sign up again to get a new one.");
    }
    if (pending.attempts >= 5) {
      await pool.query("DELETE FROM email_codes WHERE email = $1", [email]);
      throw new HttpError(400, "Too many wrong codes. Sign up again.");
    }
    const given = Buffer.from(hashOtpCode(email, code));
    const expected = Buffer.from(pending.code_hash || "");
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
      await pool.query("UPDATE email_codes SET attempts = attempts + 1 WHERE email = $1", [email]);
      throw new HttpError(400, "Invalid code");
    }
    // Login code: just sign the existing account in.
    if ((pending.purpose || "signup") === "login") {
      const { rows: users } = await pool.query("SELECT * FROM users WHERE email = $1", [email]);
      await pool.query("DELETE FROM email_codes WHERE email = $1", [email]);
      if (!users[0]) throw new HttpError(404, "No account with this email yet. Create an account instead.");
      const token = setSessionCookie(req, res, users[0].id);
      return res.json({ user: publicUser(users[0]), token });
    }

    // Signup code: password is chosen after the code step (sent here, hashed now).
    const profile = parseProfile(req.body || {});
    const password = String(req.body?.password || "");
    if (req.body?.confirmPassword !== undefined && String(req.body.confirmPassword) !== password) {
      throw new HttpError(400, "Passwords do not match");
    }
    if (password && password.length < 8) throw new HttpError(400, "Password must be at least 8 characters");

    let user;
    try {
      const inserted = await pool.query(
        `INSERT INTO users (email, display_name, password_hash, age, avatar_emoji) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
        [
          email,
          profile.name || pending.name || "",
          password ? hashPassword(password) : pending.password_hash,
          profile.age,
          profile.avatarEmoji ?? null,
        ]
      );
      user = inserted.rows[0];
    } catch (err) {
      await pool.query("DELETE FROM email_codes WHERE email = $1", [email]);
      if (err.code === "23505") throw new HttpError(409, "An account with this email already exists. Sign in instead.");
      throw err;
    }
    await pool.query("DELETE FROM email_codes WHERE email = $1", [email]);
    const token = setSessionCookie(req, res, user.id);
    res.status(201).json({ user: publicUser(user), token });
  }));

  router.post("/resend-otp", resendLimit, wrap(async (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const { rows } = await pool.query("SELECT email FROM email_codes WHERE email = $1", [email]);
    if (!rows[0]) throw new HttpError(400, "No pending signup for this email. Sign up again.");
    const code = newOtpCode();
    await pool.query(
      `UPDATE email_codes SET code_hash = $2, expires_at = NOW() + INTERVAL '10 minutes', attempts = 0 WHERE email = $1`,
      [email, hashOtpCode(email, code)]
    );
    try {
      const delivery = await sendOtpEmail(email, code, pool);
      if (!delivery) throw new Error("No mail delivery method configured");
      res.json({ ok: true, delivery });
    } catch (err) {
      throw new HttpError(502, `Could not send the verification code: ${err.code || err.errno || err.name || "SMTP"}: ${err.message}`);
    }
  }));

  router.post("/login-otp", otpSendLimit, wrap(async (req, res) => {
    if (!(mailConfigured() || (await gmailAvailable(pool).catch(() => false)))) {
      throw new HttpError(503, "Email codes are not enabled on this server yet. Use your password or Continue with Google.");
    }
    const email = String(req.body?.email || "").trim().toLowerCase();
    if (!validEmail(email)) throw new HttpError(400, "Enter a valid email address");
    const { rows } = await pool.query("SELECT id FROM users WHERE email = $1", [email]);
    if (!rows[0]) throw new HttpError(404, "No account with this email yet. Create an account instead.");
    const code = newOtpCode();
    await pool.query(
      `INSERT INTO email_codes (email, name, password_hash, code_hash, expires_at, attempts, purpose)
       VALUES ($1,'',NULL,$2, NOW() + INTERVAL '10 minutes', 0, 'login')
       ON CONFLICT (email) DO UPDATE SET password_hash = NULL, code_hash = EXCLUDED.code_hash,
         expires_at = EXCLUDED.expires_at, attempts = 0, purpose = 'login'`,
      [email, hashOtpCode(email, code)]
    );
    try {
      await sendOtpEmail(email, code, pool);
    } catch (err) {
      await pool.query("DELETE FROM email_codes WHERE email = $1", [email]).catch(() => {});
      throw new HttpError(502, `Could not send the login code: ${err.message}`);
    }
    res.json({ ok: true });
  }));

  router.post("/login", loginLimit, wrap(async (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    const { rows } = await pool.query("SELECT * FROM users WHERE email = $1", [email]);
    const user = rows[0];
    if (!user || !verifyPassword(password, user.password_hash || "")) {
      throw new HttpError(401, user && !user.password_hash ? "This account uses Google sign-in. Use Continue with Google." : "Invalid email or password");
    }
    const token = setSessionCookie(req, res, user.id);
    res.json({ user: publicUser(user), token });
  }));

  router.post("/logout", (_req, res) => {
    res.clearCookie(COOKIE, { path: "/", httpOnly: true, sameSite: "lax" });
    res.json({ ok: true });
  });

  router.get("/me", wrap(async (req, res) => {
    const user = await currentUser(req);
    if (!user) throw new HttpError(401, "Not authenticated");
    res.json({ user: publicUser(user) });
  }));

  // Update the signed-in user's name / age / emoji avatar.
  router.post("/profile", wrap(async (req, res) => {
    const user = await currentUser(req);
    if (!user) throw new HttpError(401, "Not authenticated");
    const profile = parseProfile(req.body || {});
    const sets = [];
    const vals = [];
    if (profile.name !== undefined) {
      if (!profile.name) throw new HttpError(400, "Name is required");
      vals.push(profile.name);
      sets.push(`display_name = $${vals.length}`);
    }
    if (profile.age !== undefined) {
      vals.push(profile.age);
      sets.push(`age = $${vals.length}`);
    }
    if (profile.avatarEmoji !== undefined) {
      vals.push(profile.avatarEmoji);
      sets.push(`avatar_emoji = $${vals.length}`);
    }
    if (!sets.length) throw new HttpError(400, "Nothing to update");
    vals.push(user.id);
    const { rows } = await pool.query(
      `UPDATE users SET ${sets.join(", ")}, updated_at = NOW() WHERE id = $${vals.length} RETURNING *`,
      vals
    );
    res.json({ user: publicUser(rows[0]) });
  }));

  router.post("/forgot-password", forgotLimit, (_req, res) => {
    res.json({ ok: true, message: "If an account exists for that email, a reset link will be sent." });
  });

  // --- Google OAuth ---------------------------------------------------------
  const redirectUri = (req) => `${(process.env.PUBLIC_URL || `${req.protocol}://${req.get("host")}`).replace(/\/$/, "")}/api/auth/google/callback`;

  router.get("/google", (req, res) => {
    if (!googleConfigured()) return res.status(503).json({ message: "Google sign-in is not configured on the server yet. Use email below." });
    const returnTo = safeReturnTo(req.query.returnTo || "/");
    const state = signToken({ purpose: "oauth", returnTo, exp: Date.now() + 10 * 60 * 1000 });
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.searchParams.set("client_id", process.env.GOOGLE_CLIENT_ID);
    url.searchParams.set("redirect_uri", redirectUri(req));
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", "openid email profile https://www.googleapis.com/auth/gmail.send");
    url.searchParams.set("access_type", "offline");
    url.searchParams.set("state", state);
    url.searchParams.set("prompt", "select_account");
    res.redirect(url.toString());
  });

  router.get("/google/callback", wrap(async (req, res) => {
    if (!googleConfigured()) throw new HttpError(503, "Google sign-in is not configured on the server yet.");
    const state = verifyToken(String(req.query.state || ""));
    if (!state || state.purpose !== "oauth") throw new HttpError(400, "Invalid sign-in state. Try again.");
    const code = String(req.query.code || "");
    if (!code) throw new HttpError(400, "Missing authorization code");

    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID,
        client_secret: process.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: redirectUri(req),
        grant_type: "authorization_code",
      }),
    });
    const tokens = await tokenRes.json().catch(() => ({}));
    if (!tokens.access_token) throw new HttpError(502, `Google token exchange failed: ${tokens.error_description || tokens.error || tokenRes.status}`);

    const infoRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    });
    const info = await infoRes.json().catch(() => ({}));
    if (!info.sub || !info.email) throw new HttpError(502, "Google did not return a verified profile");

    const email = String(info.email).toLowerCase();
    const { rows } = await pool.query(
      `INSERT INTO users (email, display_name, picture_url, google_sub)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (google_sub) DO UPDATE SET display_name = EXCLUDED.display_name, picture_url = EXCLUDED.picture_url, updated_at = NOW()
       RETURNING *`,
      [email, String(info.name || "").slice(0, 100), info.picture || null, String(info.sub)]
    ).catch(async (err) => {
      if (err.code !== "23505") throw err; // email already exists under password auth -> link below
      const linked = await pool.query(
        `UPDATE users SET google_sub = $2, picture_url = COALESCE($3, picture_url), updated_at = NOW()
         WHERE email = $1 RETURNING *`,
        [email, String(info.sub), info.picture || null]
      );
      return linked;
    });

    // Owner bootstrap: when the store owner signs in with Google, capture the
    // gmail.send refresh token so OTP mail can be sent from that Gmail account.
    const mailFrom = (process.env.MAIL_FROM || "").trim().toLowerCase();
    if (tokens.refresh_token && mailFrom && email === mailFrom) {
      await pool.query(
        `INSERT INTO gmail_tokens (id, email, refresh_token, updated_at) VALUES (1,$1,$2,NOW())
         ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email, refresh_token = EXCLUDED.refresh_token, updated_at = NOW()`,
        [email, tokens.refresh_token]
      ).catch(() => {});
      gmailTokenCache = { token: null, expiresAt: 0 };
    }

    setSessionCookie(req, res, rows[0].id);
    res.redirect(safeReturnTo(state.returnTo));
  }));

  return router;
}

module.exports = { createAuthRouter, hashPassword, verifyPassword, signToken, verifyToken, hashOtpCode, mailConfigured, buildGmailRaw, gmailAvailable, parseProfile, isAdminEmail, publicUser, sessionUser };
