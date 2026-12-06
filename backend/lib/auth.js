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
const { HttpError, wrap } = require("./http");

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
}

function readCookie(req, name) {
  const raw = req.header("cookie") || "";
  for (const part of raw.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

function publicUser(r) {
  return {
    id: r.id,
    email: r.email,
    name: r.display_name || "",
    full_name: r.display_name || "",
    profile_pic_url: r.picture_url || null,
    picture: r.picture_url || null,
    role: r.role || "user",
    authProvider: r.google_sub ? "google" : "email",
    created_date: r.created_at,
  };
}

const safeReturnTo = (v) => (typeof v === "string" && v.startsWith("/") && !v.startsWith("//") ? v : "/");
const validEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || "").trim().toLowerCase());

function googleConfigured() {
  return !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

function createAuthRouter(pool) {
  const router = express.Router();

  const currentUser = async (req) => {
    const payload = verifyToken(readCookie(req, COOKIE));
    if (!payload?.uid) return null;
    const { rows } = await pool.query("SELECT * FROM users WHERE id = $1", [payload.uid]);
    return rows[0] || null;
  };

  router.get("/providers", (_req, res) => {
    res.json({ google: googleConfigured() });
  });

  router.post("/register", wrap(async (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    const name = String(req.body?.name || "").trim().slice(0, 100);
    if (!validEmail(email)) throw new HttpError(400, "Enter a valid email address");
    if (password.length < 8) throw new HttpError(400, "Password must be at least 8 characters");
    try {
      const { rows } = await pool.query(
        `INSERT INTO users (email, display_name, password_hash) VALUES ($1,$2,$3) RETURNING *`,
        [email, name, hashPassword(password)]
      );
      setSessionCookie(req, res, rows[0].id);
      res.status(201).json({ user: publicUser(rows[0]) });
    } catch (err) {
      if (err.code === "23505") throw new HttpError(409, "An account with this email already exists. Sign in instead.");
      throw err;
    }
  }));

  router.post("/login", wrap(async (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    const { rows } = await pool.query("SELECT * FROM users WHERE email = $1", [email]);
    const user = rows[0];
    if (!user || !verifyPassword(password, user.password_hash || "")) {
      throw new HttpError(401, user && !user.password_hash ? "This account uses Google sign-in. Use Continue with Google." : "Invalid email or password");
    }
    setSessionCookie(req, res, user.id);
    res.json({ user: publicUser(user) });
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

  router.post("/forgot-password", (_req, res) => {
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
    url.searchParams.set("scope", "openid email profile");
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

    setSessionCookie(req, res, rows[0].id);
    res.redirect(safeReturnTo(state.returnTo));
  }));

  return router;
}

module.exports = { createAuthRouter, hashPassword, verifyPassword, signToken, verifyToken };
