import React, { useState } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { AtSign, Loader2 } from "lucide-react";
import { api } from "@/api/client";
import { AuthHero } from "@/components/xgpt/GlassAuthChrome";
import GoogleIcon from "@/components/GoogleIcon";

const pillBtn =
  "flex h-14 w-full items-center justify-center gap-2.5 rounded-full bg-[#1b1b1e] text-[15px] font-medium text-white transition-colors hover:bg-[#26262a]";

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showEmail, setShowEmail] = useState(false);
  const nav = useNavigate();
  const location = useLocation();
  const returnTo = new URLSearchParams(location.search).get("returnTo") || "/";

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await api.auth.loginViaEmailPassword(email.trim(), password);
      nav(returnTo);
    } catch (err) {
      setError(err.message || "Invalid email or password");
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = async () => {
    setError("");
    if (!(await api.auth.googleAvailable().catch(() => false))) {
      setError("Google sign-in isn't set up on the server yet — continue with email below, or create an account with email.");
      return;
    }
    api.auth.loginWithProvider("google", returnTo);
  };

  return (
    <div className="flex min-h-screen flex-col bg-black text-white">
      <AuthHero />

      <div className="mx-auto mt-auto w-full max-w-md px-6 pb-6 pt-8">
        {error && (
          <div className="mb-4 rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-sm text-red-300">
            {error}
          </div>
        )}

        {!showEmail ? (
          <div className="space-y-3">
            <button onClick={handleGoogle} className={pillBtn}>
              <GoogleIcon className="h-5 w-5" /> Continue with Google
            </button>
            <button onClick={() => setShowEmail(true)} className={pillBtn}>
              <AtSign className="h-5 w-5" /> Continue with Email
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email address"
              autoComplete="email"
              autoFocus
              className="h-14 w-full rounded-full border border-white/10 bg-white/[0.04] px-5 text-[15px] text-white outline-none placeholder:text-white/35 focus:border-white/30"
            />
            <input
              required
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              autoComplete="current-password"
              className="h-14 w-full rounded-full border border-white/10 bg-white/[0.04] px-5 text-[15px] text-white outline-none placeholder:text-white/35 focus:border-white/30"
            />
            <button
              disabled={loading}
              className="flex h-14 w-full items-center justify-center gap-2 rounded-full bg-white text-[15px] font-semibold text-black transition hover:bg-white/90 disabled:opacity-50"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Signing in…
                </>
              ) : (
                "Sign in"
              )}
            </button>
          </form>
        )}

        <div className="mt-5 flex items-center justify-between text-sm">
          <Link to="/forgot-password" className="text-white/45 hover:text-white">
            Forgot password?
          </Link>
          <Link
            to={`/register${returnTo !== "/" ? `?returnTo=${encodeURIComponent(returnTo)}` : ""}`}
            className="font-medium text-white hover:underline"
          >
            Create account
          </Link>
        </div>

        <p className="mt-8 text-center text-xs leading-5 text-white/35">
          By continuing, you agree to the{" "}
          <Link to="/terms" className="text-white/60 underline underline-offset-2 hover:text-white">
            Terms of Service
          </Link>{" "}
          and{" "}
          <Link to="/privacy" className="text-white/60 underline underline-offset-2 hover:text-white">
            Privacy Policy
          </Link>
        </p>
      </div>
    </div>
  );
}
