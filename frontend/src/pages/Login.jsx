import React, { useEffect, useState } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { AtSign, Loader2 } from "lucide-react";
import { api } from "@/api/client";
import { AuthHero } from "@/components/xgpt/GlassAuthChrome";
import GoogleIcon from "@/components/GoogleIcon";

const pillBtn =
  "flex h-14 w-full items-center justify-center gap-2.5 rounded-full bg-[#1b1b1e] text-[15px] font-medium text-white transition-colors hover:bg-[#26262a]";
const pillInput =
  "h-14 w-full rounded-full border border-white/10 bg-white/[0.04] px-5 text-[15px] text-white outline-none placeholder:text-white/35 focus:border-white/30";
const primaryBtn =
  "flex h-14 w-full items-center justify-center gap-2 rounded-full bg-white text-[15px] font-semibold text-black transition hover:bg-white/90 disabled:opacity-40";

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showEmail, setShowEmail] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [emailOtp, setEmailOtp] = useState(null);
  const nav = useNavigate();
  const location = useLocation();
  const returnTo = new URLSearchParams(location.search).get("returnTo") || "/";
  const registerHref = "/register" + (returnTo !== "/" ? `?returnTo=${encodeURIComponent(returnTo)}` : "");

  useEffect(() => {
    api.auth.providers().then((p) => setEmailOtp(!!p.emailOtp)).catch(() => setEmailOtp(false));
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      if (emailOtp) {
        if (!otpSent) {
          await api.auth.loginWithOtp(email.trim());
          setOtpSent(true);
          return;
        }
        await api.auth.verifyOtp({ email: email.trim(), otpCode: code.trim() });
      } else {
        await api.auth.loginViaEmailPassword(email.trim(), password);
      }
      nav(returnTo);
    } catch (err) {
      setError(err.message || "Sign in failed");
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
            {emailOtp === false && (
              <p className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-[11px] leading-5 text-white/40">
                Email codes aren't enabled on this server. Use your password to sign in.
              </p>
            )}
            <input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email address"
              autoComplete="email"
              autoFocus
              disabled={otpSent}
              className={`${pillInput} disabled:opacity-50`}
            />
            {emailOtp && otpSent ? (
              <input
                required
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                placeholder="6-digit code from your email"
                autoComplete="one-time-code"
                autoFocus
                className={`${pillInput} text-center text-lg tracking-[0.3em]`}
              />
            ) : (
              !emailOtp && (
                <input
                  required
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  autoComplete="current-password"
                  className={pillInput}
                />
              )
            )}
            <button disabled={loading || emailOtp === null} className={primaryBtn}>
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Working…
                </>
              ) : emailOtp && !otpSent ? (
                "Send code"
              ) : emailOtp ? (
                "Sign in with code"
              ) : (
                "Sign in"
              )}
            </button>
            {otpSent && (
              <button
                type="button"
                onClick={() => {
                  setOtpSent(false);
                  setCode("");
                  setError("");
                }}
                className="w-full text-center text-sm text-white/45 hover:text-white"
              >
                Use a different email
              </button>
            )}
          </form>
        )}

        <div className="mt-5 flex items-center justify-between text-sm">
          <Link to="/forgot-password" className="text-white/45 hover:text-white">
            Forgot password?
          </Link>
          <Link to={registerHref} className="font-medium text-white hover:underline">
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
