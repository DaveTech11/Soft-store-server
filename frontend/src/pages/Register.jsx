import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Loader2, ArrowRight, Lock, Mail, User } from "lucide-react";
import { api } from "@/api/client";
import { Checkbox } from "@/components/ui/checkbox";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { AuthHero } from "@/components/xgpt/GlassAuthChrome";
import GoogleIcon from "@/components/GoogleIcon";
import { toast } from "@/components/ui/use-toast";
import { safeReturnTo } from "@/lib/authReturnTo";

const EMOJIS = ["🙂", "😎", "🚀", "❤️", "🔥", "⭐", "🎮", "🎵", "🐱", "🦊", "⚽", "🎨"];
const AGES = Array.from({ length: 96 }, (_, i) => i + 5); // 5..100

const pillInput =
  "h-14 w-full rounded-full border border-white/10 bg-white/[0.04] px-5 text-[15px] text-white outline-none placeholder:text-white/35 focus:border-white/30";
const primaryBtn =
  "flex h-14 w-full items-center justify-center gap-2 rounded-full bg-white text-[15px] font-semibold text-black transition hover:bg-white/90 disabled:opacity-40";
const ghostBtn =
  "flex h-14 w-full items-center justify-center gap-2.5 rounded-full border border-white/15 bg-white/[0.04] text-[15px] font-medium text-white transition hover:bg-white/[0.08] disabled:opacity-40";

function StepTitle({ title, sub }) {
  return (
    <div className="mb-6 text-center">
      <h1 className="text-lg font-semibold text-white">{title}</h1>
      {sub && <p className="mt-1 text-sm text-white/45">{sub}</p>}
    </div>
  );
}

export default function Register() {
  const [step, setStep] = useState("email"); // email | code | profile | creating | terms
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [name, setName] = useState("");
  const [age, setAge] = useState("18");
  const [avatar, setAvatar] = useState("🙂");
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [emailOtp, setEmailOtp] = useState(null); // null = checking, bool = server mode
  const [progress, setProgress] = useState(0);
  const returnTo = safeReturnTo();
  const loginHref = "/login" + (returnTo !== "/" ? "?returnTo=" + encodeURIComponent(returnTo) : "");

  useEffect(() => {
    api.auth.providers().then((p) => setEmailOtp(!!p.emailOtp)).catch(() => setEmailOtp(false));
  }, []);

  // Creating step: animate the black/red line while the account is actually created.
  useEffect(() => {
    if (step !== "creating") return undefined;
    let p = 0;
    let done = false;
    let apiErr = null;
    const apiPromise = (async () => {
      try {
        if (emailOtp) {
          await api.auth.verifyOtp({
            email: email.trim(),
            otpCode: otp,
            name: name.trim(),
            age: Number(age),
            avatarEmoji: avatar,
            password,
            confirmPassword,
          });
        } else {
          await api.auth.updateProfile({ name: name.trim(), age: Number(age), avatarEmoji: avatar });
        }
      } catch (err) {
        apiErr = err;
      }
      done = true;
    })();
    const t = setInterval(() => {
      p = Math.min(done ? 100 : p + 3, 100);
      if (!done && p > 90) p = 90;
      setProgress(p);
      if (p >= 100) {
        clearInterval(t);
        if (apiErr) {
          setError(apiErr.message || "Could not create your account. Try again.");
          setStep("profile");
        } else {
          setTimeout(() => setStep("terms"), 450);
        }
      }
    }, 40);
    return () => {
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  const sendCode = async (e) => {
    e.preventDefault();
    setError("");
    if (!email.trim()) {
      setError("Enter your email address");
      return;
    }
    setLoading(true);
    try {
      if (emailOtp) {
        const res = await api.auth.register({ email: email.trim() });
        if (res?.needsVerification) {
          toast({ title: "Code sent", description: `We emailed a 6-digit code to ${email.trim()}` });
          setStep("code");
          return;
        }
        throw new Error("Could not send the code. Try again.");
      }
      // No mailer on the server yet: instant signup with a password, profile next.
      if (password.length < 8) throw new Error("Password must be at least 8 characters");
      await api.auth.register({ email: email.trim(), password });
      setStep("profile");
    } catch (err) {
      setError(err.message || "Something went wrong");
    } finally {
      setLoading(false);
    }
  };

  const verifyCode = (e) => {
    e.preventDefault();
    setError("");
    if (otp.length < 6) {
      setError("Enter the 6-digit code from your email");
      return;
    }
    setStep("profile");
  };

  const resend = async () => {
    setError("");
    try {
      await api.auth.resendOtp(email.trim());
      toast({ title: "Code sent", description: "Check your email for a new code." });
    } catch (err) {
      setError(err.message || "Could not resend the code");
    }
  };

  const continueProfile = (e) => {
    e.preventDefault();
    setError("");
    if (!name.trim()) {
      setError("Tell us your name");
      return;
    }
    if (emailOtp) {
      if (password.length < 8) {
        setError("Password must be at least 8 characters");
        return;
      }
      if (password !== confirmPassword) {
        setError("Passwords do not match");
        return;
      }
    }
    setProgress(0);
    setStep("creating");
  };

  const handleGoogle = async () => {
    setError("");
    if (!(await api.auth.googleAvailable().catch(() => false))) {
      setError("Google sign-in isn't set up on the server yet — use email above.");
      return;
    }
    api.auth.loginWithProvider("google", returnTo);
  };

  return (
    <div className="flex min-h-screen flex-col bg-black text-white">
      <AuthHero compact />

      <div className="mx-auto w-full max-w-md flex-1 px-6 pb-10 pt-4">
        {error && (
          <div className="mb-4 rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-sm text-red-300">
            {error}
          </div>
        )}

        {step === "email" && (
          <>
            <StepTitle title="Create your account" sub="We'll email you a code to get started." />
            <form onSubmit={sendCode} className="space-y-3">
              <div className="relative">
                <Mail className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" />
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email address"
                  autoComplete="email"
                  className={`${pillInput} pl-11`}
                />
              </div>
              {emailOtp === false && (
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" />
                  <input
                    required
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Password (at least 8 characters)"
                    autoComplete="new-password"
                    className={`${pillInput} pl-11`}
                  />
                </div>
              )}
              <button type="submit" disabled={loading || emailOtp === null} className={primaryBtn}>
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Sending…
                  </>
                ) : emailOtp ? (
                  "Send code"
                ) : (
                  "Create account"
                )}
              </button>
            </form>

            <div className="relative my-5">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-white/10" />
              </div>
              <div className="relative flex justify-center">
                <span className="bg-black px-3 text-[10px] tracking-[0.2em] text-white/30">OR</span>
              </div>
            </div>
            <button onClick={handleGoogle} className={ghostBtn}>
              <GoogleIcon className="h-5 w-5" /> Continue with Google
            </button>

            <p className="mt-6 text-center text-[11px] tracking-wide text-white/40">
              ALREADY HAVE AN ACCOUNT?{" "}
              <Link to={loginHref} className="font-semibold text-white underline underline-offset-2">
                LOGIN
              </Link>
            </p>
          </>
        )}

        {step === "code" && (
          <>
            <StepTitle title="Enter your code" sub={`We sent a 6-digit code to ${email}`} />
            <form onSubmit={verifyCode}>
              <div className="mb-5 flex justify-center">
                <InputOTP maxLength={6} value={otp} onChange={setOtp} autoFocus autoComplete="one-time-code">
                  <InputOTPGroup>
                    {[0, 1, 2, 3, 4, 5].map((i) => (
                      <InputOTPSlot key={i} index={i} className="h-12 w-11 rounded-xl border-white/15 text-lg" />
                    ))}
                  </InputOTPGroup>
                </InputOTP>
              </div>
              <button type="submit" disabled={otp.length < 6} className={primaryBtn}>
                Verify code <ArrowRight className="h-4 w-4" />
              </button>
            </form>
            <p className="mt-4 text-center text-sm text-white/40">
              Didn't receive the code?{" "}
              <button onClick={resend} className="font-medium text-white hover:underline">
                Resend code
              </button>
            </p>
          </>
        )}

        {step === "profile" && (
          <>
            <StepTitle title="Make it yours" sub="Your name, age and a picture for your account." />
            <form onSubmit={continueProfile} className="space-y-4">
              <div className="relative">
                <User className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" />
                <input
                  required
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your name"
                  autoComplete="name"
                  autoFocus
                  className={`${pillInput} pl-11`}
                />
              </div>

              <div>
                <label htmlFor="age-select" className="mb-2 block text-sm text-white/60">
                  Age
                </label>
                <select
                  id="age-select"
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                  className={`${pillInput} appearance-none`}
                >
                  {AGES.map((a) => (
                    <option key={a} value={a} className="bg-[#141416]">
                      {a}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <p className="mb-2 text-sm text-white/60">Profile picture — tap one</p>
                <div className="grid grid-cols-6 gap-2">
                  {EMOJIS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => setAvatar(emoji)}
                      aria-pressed={avatar === emoji}
                      aria-label={`Use ${emoji} as profile picture`}
                      className={`grid h-12 place-items-center rounded-2xl border text-2xl transition ${
                        avatar === emoji
                          ? "scale-105 border-white bg-white/15"
                          : "border-white/10 bg-white/[0.03] hover:bg-white/[0.07]"
                      }`}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>

              {emailOtp && (
                <>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" />
                    <input
                      required
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Create password"
                      autoComplete="new-password"
                      className={`${pillInput} pl-11`}
                    />
                  </div>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" />
                    <input
                      required
                      type="password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Confirm password"
                      autoComplete="new-password"
                      className={`${pillInput} pl-11`}
                    />
                  </div>
                </>
              )}

              <button type="submit" className={primaryBtn}>
                Continue <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          </>
        )}

        {step === "creating" && (
          <div className="flex flex-col items-center pt-10 text-center">
            <div className="text-7xl">{avatar}</div>
            <p className="mt-3 text-lg font-medium text-white">{name.trim() || "Welcome"}</p>
            <div className="mt-10 w-full max-w-sm">
              <div className="h-2 w-full overflow-hidden rounded-full border border-white/15 bg-black">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-red-950 via-red-700 to-red-500 transition-[width] duration-75"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <div className="mt-3 flex items-center justify-between text-sm text-white/50">
                <span>Creating your account…</span>
                <span>{progress}%</span>
              </div>
            </div>
          </div>
        )}

        {step === "terms" && (
          <>
            <StepTitle title="Terms & conditions" sub="One last step before you open Soft Store." />
            <div className="rounded-3xl border border-white/10 bg-white/[0.03] p-5 text-sm leading-6 text-white/60">
              <p>
                By creating an account you agree to use Soft Store lawfully and respectfully, to keep
                your login details safe, and to follow the{" "}
                <Link to="/terms" className="text-white underline underline-offset-2">
                  Terms of Service
                </Link>{" "}
                and{" "}
                <Link to="/privacy" className="text-white underline underline-offset-2">
                  Privacy Policy
                </Link>
                . We may update these terms from time to time; continued use means you accept the updates.
              </p>
            </div>
            <label className="mt-5 flex cursor-pointer items-start gap-3 text-sm leading-6 text-white/70">
              <Checkbox
                checked={agreed}
                onCheckedChange={(v) => setAgreed(!!v)}
                className="mt-1 border-white/25 data-[state=checked]:bg-white data-[state=checked]:text-black"
              />
              <span>I agree to the Terms of Service and Privacy Policy</span>
            </label>
            <button
              disabled={!agreed}
              onClick={() => {
                window.location.href = returnTo;
              }}
              className={`${primaryBtn} mt-6 disabled:opacity-40`}
            >
              Done
            </button>
          </>
        )}
      </div>
    </div>
  );
}
