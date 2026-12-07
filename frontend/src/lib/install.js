// Phone install / update helpers shared by Settings and app pages.
//
// Reality check baked in here: a website can download an APK to a phone, but
// Android always requires the person to tap "Install" (and allow installs
// from the browser once). What this module does is make that flow guided and
// tracked — which version each app is on, on this device — and, once Soft
// Store itself is installed as a PWA / APK, keep it updated the usual way.

import { getSetting, setSetting } from "./settings";
import { fetchUpdates } from "@/api/store";

// --- platform ---------------------------------------------------------------

export function platform() {
  const ua = navigator.userAgent || "";
  if (/Android/i.test(ua)) return "android";
  if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
  if (/Windows|Macintosh|Linux|X11|CrOS/i.test(ua) && !("ontouchstart" in window)) return "desktop";
  return /Mobi|Tablet/i.test(ua) ? "mobile" : "desktop";
}

// --- PWA install prompt -----------------------------------------------------

export function isStandalone() {
  try {
    // Inside the Capacitor APK the app is already installed — there is no
    // browser install prompt, and the Settings row should say so.
    if (window.Capacitor?.isNativePlatform?.() === true) return true;
    return (
      window.matchMedia?.("(display-mode: standalone)").matches ||
      window.matchMedia?.("(display-mode: fullscreen)").matches ||
      window.navigator.standalone === true
    );
  } catch {
    return false;
  }
}

export function getInstallPrompt() {
  return window.__softstoreInstallPrompt || null;
}

// Returns "installed" | "prompted" | "dismissed" | "unavailable".
export async function promptInstall() {
  if (isStandalone()) return "installed";
  const deferred = getInstallPrompt();
  if (!deferred) return "unavailable";
  try {
    await deferred.prompt();
    const choice = await deferred.userChoice;
    window.__softstoreInstallPrompt = null;
    return choice?.outcome === "accepted" ? "prompted" : "dismissed";
  } catch {
    return "unavailable";
  }
}

// --- downloaded-app tracking (this device) ----------------------------------
// A web page can't read another app's installed version, so we remember what
// this browser downloaded and ask the store API which of those have updates.

const DL_PREFIX = "softstore_downloaded_";

export function recordDownloaded(pkg, { versionCode, versionName } = {}) {
  const key = pkg ? `${DL_PREFIX}${pkg}` : null;
  if (!key) return;
  try {
    localStorage.setItem(
      key,
      JSON.stringify({
        versionCode: Number.isInteger(Number(versionCode)) ? Number(versionCode) : null,
        versionName: versionName || "",
        at: new Date().toISOString(),
      })
    );
  } catch {
    /* storage unavailable */
  }
}

export function getDownloaded(pkg) {
  try {
    const raw = localStorage.getItem(`${DL_PREFIX}${pkg}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function listDownloaded() {
  const out = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i) || "";
      if (!key.startsWith(DL_PREFIX)) continue;
      try {
        out.push({ pkg: key.slice(DL_PREFIX.length), ...JSON.parse(localStorage.getItem(key) || "{}") });
      } catch {
        /* ignore bad entry */
      }
    }
  } catch {
    /* storage unavailable */
  }
  return out;
}

// Ask the backend which downloaded apps now have a newer version.
export async function checkDownloadedAppUpdates() {
  const pairs = listDownloaded()
    .filter((d) => Number.isInteger(d.versionCode))
    .map((d) => `${d.pkg}:${d.versionCode}`)
    .join(",");
  if (!pairs) return [];
  const data = await fetchUpdates(pairs);
  return data?.updates || [];
}

// --- Soft Store itself -------------------------------------------------------

export function recordSelfInstalled(version) {
  if (version) setSetting("installedSelfVersion", String(version).replace(/^v/i, ""));
}

export function getSelfInstalled() {
  return getSetting("installedSelfVersion", "");
}

// "1.2.0" vs "1.10" -> -1/0/1, numeric per segment, missing segments = 0.
export function compareVersions(a, b) {
  const seg = (v) =>
    String(v || "")
      .replace(/^v/i, "")
      .split(".")
      .map((n) => parseInt(n, 10) || 0);
  const pa = seg(a);
  const pb = seg(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
}

// --- connection / Wi-Fi-only preference -------------------------------------

export function isWifiOnlyBlocked() {
  if (getSetting("wifiOnlyDownloads", "off") !== "on") return false;
  const conn = navigator.connection;
  // connection.type is Android-Chrome only; where it's absent we can't tell,
  // so don't block (manual checks always work either way).
  return !!conn?.type && conn.type !== "wifi";
}

export function connectionLabel() {
  const conn = navigator.connection;
  if (!conn) return "";
  if (conn.type) return conn.type === "wifi" ? "Wi-Fi" : "Mobile data";
  if (conn.effectiveType) return `Network: ${conn.effectiveType}`;
  return "";
}

// --- service-worker updates ---------------------------------------------------

export async function applySwUpdate() {
  if (!("serviceWorker" in navigator)) return;
  const reg = await navigator.serviceWorker.getRegistration();
  if (reg?.waiting) {
    const onController = () => window.location.reload();
    navigator.serviceWorker.addEventListener("controllerchange", onController, { once: true });
    reg.waiting.postMessage({ type: "SKIP_WAITING" });
    // Fallback if controllerchange doesn't fire within 3s.
    setTimeout(() => window.location.reload(), 3000);
  } else if (reg) {
    await reg.update().catch(() => {});
    window.location.reload();
  }
}

// --- in-app APK download (native) ---------------------------------------------
// Tapping a plain <a href> to an APK inside the Capacitor WebView navigates
// the WebView away (or hands off to the browser) instead of downloading.
// Fetching it as a blob with progress reports back into the app smoothly.

export function isNativePlatform() {
  try {
    return window.Capacitor?.isNativePlatform?.() === true;
  } catch {
    return false;
  }
}

export async function downloadApkFile(url, filename, onProgress) {
  // Native path: Android DownloadManager saves straight to the public
  // Downloads folder and the WebView never navigates away.
  const plugin = window.Capacitor?.Plugins?.ApkDownloader;
  if (isNativePlatform() && plugin?.download) {
    const started = await plugin.download({ url, filename });
    const id = started?.id;
    if (id == null) throw new Error("native download did not start");
    for (let i = 0; i < 900; i++) {
      const st = await plugin.status({ id });
      if (onProgress && typeof st?.progress === "number") onProgress(st.progress);
      if (st?.status === 8) return id; // STATUS_SUCCESSFUL
      if (st?.status === 16) throw new Error("download failed"); // STATUS_FAILED
      await new Promise((r) => setTimeout(r, 1000));
    }
    throw new Error("download timed out");
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  const total = Number(res.headers.get("content-length") || 0);
  const reader = res.body?.getReader();
  const trigger = (href) => {
    const a = document.createElement("a");
    a.href = href;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };
  if (!reader) {
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    trigger(objectUrl);
    setTimeout(() => URL.revokeObjectURL(objectUrl), 4000);
    if (onProgress) onProgress(100);
    return blob.size;
  }
  const chunks = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    if (onProgress && total) onProgress(Math.min(100, Math.round((received / total) * 100)));
  }
  const blob = new Blob(chunks, { type: "application/octet-stream" });
  const objectUrl = URL.createObjectURL(blob);
  trigger(objectUrl);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 4000);
  if (onProgress) onProgress(100);
  return blob.size;
}
