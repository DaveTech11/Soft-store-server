import React, { useEffect, useState } from "react";

const LINE = "Welcome to Soft Store, your place to get any app of your choice";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Opening loading screen: Soft Store wordmark, then the welcome line types
// itself out, holds, deletes itself (~4 seconds total) and hands over to the app.
export default function SplashScreen({ onDone }) {
  const [typed, setTyped] = useState("");
  const [showSub, setShowSub] = useState(false);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      await sleep(350);
      for (let i = 1; i <= LINE.length; i++) {
        if (!alive) return;
        setTyped(LINE.slice(0, i));
        await sleep(42);
      }
      if (!alive) return;
      setShowSub(true);
      await sleep(900);
      for (let i = LINE.length; i >= 0; i--) {
        if (!alive) return;
        setTyped(LINE.slice(0, i));
        await sleep(16);
      }
      if (!alive) return;
      setLeaving(true);
      await sleep(320);
      if (alive) onDone();
    })();
    return () => {
      alive = false;
    };
  }, [onDone]);

  return (
    <div
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-black px-6 text-center transition-opacity duration-300 ${
        leaving ? "opacity-0" : "opacity-100"
      }`}
    >
      <img src="/icons/icon-192.png" alt="" className="h-24 w-24 rounded-[26px] shadow-2xl shadow-white/10" />
      <h1 className="mt-5 text-[32px] font-extrabold leading-none tracking-tight text-white">Soft Store</h1>
      <p className="mt-4 flex min-h-[1.5em] max-w-sm items-start justify-center text-[15px] leading-6 text-neutral-300">
        {typed}
        <span aria-hidden="true" className="ml-0.5 inline-block h-5 w-[2px] shrink-0 animate-pulse bg-white/80" />
      </p>
      <p
        className={`mt-1 text-xs text-neutral-500 transition-opacity duration-500 ${
          showSub ? "opacity-100" : "opacity-0"
        }`}
      >
        Create your account today and get started
      </p>
    </div>
  );
}
