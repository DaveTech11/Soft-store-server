import React, { useEffect, useState } from "react";

export function GlassBackdrop({ children }) {
  return <div className="min-h-screen bg-[#08080a] text-white">{children}</div>;
}

export function BrandMark() {
  return <div className="font-bold tracking-[.3em]">SOFT STORE</div>;
}

export function GlassCard({ children, className = "" }) {
  return (
    <div className={`rounded-2xl border border-white/10 bg-white/[.03] p-6 ${className}`}>
      {children}
    </div>
  );
}

// Grok-style hero: huge wordmark over a faint perspective grid, with a
// typewriter line underneath ("Welcome to Soft Store, your social platform.").
const PHRASES = [
  "Welcome to Soft Store, your social platform.",
  "Discover apps, chat and share — all in one place.",
  "Download fast. Play more.",
];

function useTypewriter(phrases) {
  const [text, setText] = useState("");
  useEffect(() => {
    let phrase = 0;
    let char = 0;
    let deleting = false;
    let timer;
    const tick = () => {
      const current = phrases[phrase];
      if (!deleting) {
        char += 1;
        setText(current.slice(0, char));
        if (char === current.length) {
          deleting = true;
          timer = setTimeout(tick, 2200);
          return;
        }
        timer = setTimeout(tick, 45);
      } else {
        char -= 1;
        setText(current.slice(0, char));
        if (char === 0) {
          deleting = false;
          phrase = (phrase + 1) % phrases.length;
          timer = setTimeout(tick, 350);
          return;
        }
        timer = setTimeout(tick, 18);
      }
    };
    timer = setTimeout(tick, 400);
    return () => clearTimeout(timer);
  }, []);
  return text;
}

export function AuthHero({ compact = false }) {
  const typed = useTypewriter(PHRASES);
  return (
    <div className={`relative overflow-hidden text-center ${compact ? "pt-10" : "pt-[16vh]"}`}>
      {/* horizon glow + perspective grid floor */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-full"
        style={{
          background:
            "radial-gradient(ellipse 90% 55% at 50% 38%, rgba(255,255,255,0.13), transparent 65%)",
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-[-40%] bottom-0 top-[58%] opacity-[0.16]"
        style={{
          backgroundImage:
            "linear-gradient(rgba(255,255,255,0.55) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.55) 1px, transparent 1px)",
          backgroundSize: "44px 44px",
          transform: "perspective(320px) rotateX(62deg)",
          transformOrigin: "top",
        }}
      />
      <h1
        className={`relative font-extrabold leading-none tracking-tight text-white ${
          compact ? "text-5xl" : "text-[64px] sm:text-[84px]"
        }`}
      >
        Soft Store
      </h1>
      <p className="relative mx-auto mt-6 flex min-h-[3.2em] max-w-sm items-start justify-center px-4 text-[15px] leading-6 text-white/85">
        {typed}
        <span aria-hidden="true" className="ml-0.5 inline-block h-5 w-[2px] shrink-0 animate-pulse bg-white/80" />
      </p>
    </div>
  );
}
