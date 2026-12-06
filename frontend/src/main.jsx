import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";

// Restore the user's saved Soft Store appearance before the first render.
const savedTheme = localStorage.getItem("xgpt_setting_darkMode") || "dark";
const savedAccent = localStorage.getItem("xgpt_setting_accent") || "#22c55e";
document.documentElement.dataset.theme = savedTheme === "dark" ? "dark" : "light";
document.documentElement.style.setProperty("--store-accent", savedAccent);
createRoot(document.getElementById("root")).render(<React.StrictMode><App /></React.StrictMode>);

// PWA: capture the install prompt, and announce when a newer service worker
// is waiting so Settings can offer a Play-style "Reload to update".
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  window.__softstoreInstallPrompt = e;
  window.dispatchEvent(new CustomEvent("softstore:install-prompt"));
});
window.addEventListener("appinstalled", () => {
  window.__softstoreInstallPrompt = null;
  window.dispatchEvent(new CustomEvent("softstore:installed"));
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", async () => {
    try {
      const reg = await navigator.serviceWorker.register("/sw.js");
      const announce = () => window.dispatchEvent(new CustomEvent("softstore:update-ready"));
      if (reg.waiting && navigator.serviceWorker.controller) announce();
      reg.addEventListener("updatefound", () => {
        const worker = reg.installing;
        worker?.addEventListener("statechange", () => {
          if (worker.state === "installed" && navigator.serviceWorker.controller) announce();
        });
      });
      await reg.update().catch(() => {});
    } catch {
      /* SW is progressive enhancement — the site works without it */
    }
  });
}