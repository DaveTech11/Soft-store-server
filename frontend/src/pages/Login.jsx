import React, { useState } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { api } from "@/api/client";
import { GlassBackdrop, BrandMark, GlassCard } from "@/components/xgpt/GlassAuthChrome";
import GoogleIcon from "@/components/GoogleIcon";

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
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
      setError("Google sign-in isn't set up on the server yet — sign in with email below, or create an account with email.");
      return;
    }
    api.auth.loginWithProvider("google", returnTo);
  };

  return (
    <GlassBackdrop>
      <div className="mx-auto flex min-h-screen max-w-md items-center px-5 py-12">
        <div className="w-full">
          <BrandMark />
          <GlassCard className="mt-8">
            <div className="mb-6 text-center">
              <h1 className="text-2xl font-bold text-white">Welcome back</h1>
              <p className="mt-2 text-sm text-white/45">Sign in to your Soft Store account</p>
            </div>
            {error && <div className="mb-4 rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-sm text-red-300">{error}</div>}
            <button
              onClick={handleGoogle}
              className="mb-4 flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.04] text-sm font-semibold text-white transition hover:bg-white/[0.08]"
            >
              <GoogleIcon className="h-4 w-4" /> Continue with Google
            </button>
            <div className="relative my-4">
              <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-white/10" /></div>
              <div className="relative flex justify-center"><span className="bg-black px-3 text-[10px] tracking-[0.2em] text-white/30">OR WITH EMAIL</span></div>
            </div>
            <form onSubmit={submit} className="space-y-4">
              <input required type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="Email address" autoComplete="email" className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-white outline-none placeholder:text-white/35 focus:border-white/30" />
              <input required type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Password" autoComplete="current-password" className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-white outline-none placeholder:text-white/35 focus:border-white/30" />
              <button disabled={loading} className="h-12 w-full rounded-xl bg-white font-semibold text-black transition hover:bg-white/90 disabled:opacity-50">
                {loading ? "Signing in..." : "Sign in"}
              </button>
            </form>
            <div className="mt-5 flex items-center justify-between text-sm">
              <Link to="/forgot-password" className="text-white/45 hover:text-white">Forgot password?</Link>
              <Link to={`/register${returnTo !== "/" ? `?returnTo=${encodeURIComponent(returnTo)}` : ""}`} className="font-medium text-white hover:underline">Create account</Link>
            </div>
          </GlassCard>
        </div>
      </div>
    </GlassBackdrop>
  );
}
