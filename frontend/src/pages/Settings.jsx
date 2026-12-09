import React, { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Trash2, Sparkles, Camera, User, AlertTriangle, Search, X, Smartphone, Download, RefreshCw, Wifi, HardDrive, Info, CheckCircle2, Shield, Hammer, ChevronRight, Bell, Palette, Lock, HelpCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/api/client";
import { fetchHealth } from "@/api/store";
import { getAppConfig, fetchStoreApp } from "@/lib/appDownload";
import {
  platform, isStandalone, promptInstall, checkDownloadedAppUpdates, recordDownloaded,
  recordSelfInstalled, compareVersions, isWifiOnlyBlocked, connectionLabel, applySwUpdate,
} from "@/lib/install";
import pkgJson from "../../package.json";
import { getSetting, setSetting } from "@/lib/settings";
import { isAdminUser } from "@/lib/adminEmails";
import SettingsNav, { SETTINGS_NAV } from "@/components/xgpt/SettingsNav";

// The store owner's account: Settings shows the Admin entry only for this
// email (or any account the backend marks role=admin / VITE_ADMIN_EMAILS).
const OWNER_EMAIL = "eze464761@gmail.com";

const FONT_SIZES = [
  { key: "sm", label: "Small" },
  { key: "md", label: "Medium" },
  { key: "lg", label: "Large" },
];

const PERSONA_OPTIONS = [
  { key: "concise", label: "Concise" },
  { key: "detailed", label: "Detailed" },
  { key: "creative", label: "Creative" },
  { key: "professional", label: "Professional" },
];

function Toggle({ checked, onChange }) {
  return (
    <button
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 rounded-full transition-colors ${checked ? "bg-blue-500" : "bg-neutral-700"}`}
    >
      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-transform ${checked ? "translate-x-5" : "translate-x-0.5"}`} />
    </button>
  );
}

function GlassCard({ children, className = "" }) {
  return (
    <div className={`rounded-2xl border border-white/10 bg-white/[0.03] p-5 backdrop-blur-xl ${className}`}>
      {children}
    </div>
  );
}

function PlaceholderContent({ icon: Icon, title, desc }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <div className="mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-white/5">
        <Icon className="h-6 w-6 text-neutral-500" />
      </div>
      <p className="text-sm font-medium text-neutral-300">{title}</p>
      <p className="mt-1 max-w-xs text-xs text-neutral-600">{desc}</p>
    </div>
  );
}

function initials(name) {
  return (name || "G").trim().charAt(0).toUpperCase();
}

function ProfileHeader({ user, onPickPhoto, uploadingPic }) {
  return (
    <GlassCard className="overflow-hidden p-0">
      <div className="bg-gradient-to-r from-emerald-500/15 via-teal-500/10 to-cyan-500/10 p-5">
        <div className="flex items-center gap-4">
          <div className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-2xl border border-white/10 bg-white/10">
            {user?.profile_pic_url ? (
              <img src={user.profile_pic_url} alt="" className="h-full w-full object-cover" />
            ) : (
              <span className="text-xl font-semibold text-white/80">{initials(user?.full_name)}</span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold tracking-[0.2em] text-emerald-300/80">SOFT STORE PROFILE</p>
            <p className="truncate text-lg font-semibold text-white">{user?.full_name || "Guest"}</p>
            <p className="truncate text-xs text-neutral-400">{user?.email || "Not signed in"}</p>
          </div>
          {user ? (
            <label className="cursor-pointer rounded-xl border border-white/10 px-3 py-2 text-[11px] text-neutral-300 transition-colors hover:bg-white/5">
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onPickPhoto(file);
                  e.target.value = "";
                }}
              />
              {uploadingPic ? "Uploading…" : "Photo"}
            </label>
          ) : (
            <Link to="/login" className="rounded-xl border border-white/10 px-3 py-2 text-[11px] text-neutral-300 transition-colors hover:bg-white/5">
              Sign in
            </Link>
          )}
        </div>
      </div>
    </GlassCard>
  );
}

function SettingRow({ icon: Icon, title, desc, to, onClick, right }) {
  const content = (
    <>
      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[0.04]">
        <Icon className="h-4 w-4 text-white/70" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-medium text-white">{title}</p>
        {desc && <p className="mt-0.5 text-[11px] leading-relaxed text-white/40">{desc}</p>}
      </div>
      {right || <ChevronRight className="h-4 w-4 shrink-0 text-white/25" />}
    </>
  );
  const cls = "flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-white/[0.03]";
  return to ? (
    <Link to={to} className={cls}>
      {content}
    </Link>
  ) : (
    <button onClick={onClick} className={cls}>
      {content}
    </button>
  );
}

function SettingsSection({ title, children }) {
  return (
    <section>
      <h2 className="mb-2 px-1 text-[10px] font-semibold tracking-[0.18em] text-white/35">{title}</h2>
      <div className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.02]">{children}</div>
    </section>
  );
}

export default function Settings() {
  const [activeNav, setActiveNav] = useState("general");
  const [fontSize, setFontSize] = useState(getSetting("fontSize", "md"));
  const [persona, setPersona] = useState(getSetting("persona", "concise"));
  const [systemPrompt, setSystemPrompt] = useState(getSetting("systemPrompt", ""));
  const [darkMode, setDarkMode] = useState(getSetting("darkMode", "dark") === "dark");
  const [accent, setAccent] = useState(getSetting("accent", "#22c55e"));
  const [devName, setDevName] = useState(getSetting("developerName", ""));
  const [devWebsite, setDevWebsite] = useState(getSetting("developerWebsite", ""));
  const [devRegistered, setDevRegistered] = useState(getSetting("developerRegistered", "off") === "on");
  const [devMessage, setDevMessage] = useState("");
  const [clearing, setClearing] = useState(false);
  const [cleared, setCleared] = useState(false);
  const [user, setUser] = useState(null);
  const [uploadingPic, setUploadingPic] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const [search, setSearch] = useState("");
  const [notifEmail, setNotifEmail] = useState(getSetting("notifEmail", "on") === "on");
  const [notifPush, setNotifPush] = useState(getSetting("notifPush", "off") === "on");
  const [voiceSpeed, setVoiceSpeed] = useState(getSetting("voiceSpeed", "normal"));
  const [autoFix, setAutoFix] = useState(getSetting("autoFix", "on") === "on");
  const [trustedContact, setTrustedContact] = useState(getSetting("trustedContact", ""));
  // --- Play-style downloads / updates / storage ---
  const [notifUpdates, setNotifUpdates] = useState(getSetting("notifUpdates", "on") === "on");
  const [pushHint, setPushHint] = useState("");
  const [autoCheck, setAutoCheck] = useState(getSetting("autoCheckUpdates", "on") === "on");
  const [wifiOnly, setWifiOnly] = useState(getSetting("wifiOnlyDownloads", "off") === "on");
  const [checking, setChecking] = useState(false);
  const [checkMsg, setCheckMsg] = useState("");
  const [checkKind, setCheckKind] = useState("");
  const [appUpdates, setAppUpdates] = useState([]);
  const [selfInfo, setSelfInfo] = useState(null);
  const [swReady, setSwReady] = useState(false);
  const [pwaInstalled, setPwaInstalled] = useState(() => isStandalone());
  const [canPrompt, setCanPrompt] = useState(() => !!window.__softstoreInstallPrompt);
  const [connLabel, setConnLabel] = useState(() => connectionLabel());
  const [storageEst, setStorageEst] = useState(null);
  const [cacheCleared, setCacheCleared] = useState(false);
  const [serverOk, setServerOk] = useState(null);

  useEffect(() => {
    api.auth.isAuthenticated().then((authed) => {
      if (authed) api.auth.me().then(setUser).catch(() => {});
    });
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
    document.documentElement.dataset.theme = darkMode ? "dark" : "light";
    document.documentElement.style.setProperty("--store-accent", accent);
  }, [darkMode, accent]);

  // PWA install/update events (dispatched from main.jsx).
  useEffect(() => {
    const onPrompt = () => setCanPrompt(true);
    const onInstalled = () => { setPwaInstalled(true); setCanPrompt(false); };
    const onSwUpdate = () => setSwReady(true);
    window.addEventListener("softstore:install-prompt", onPrompt);
    window.addEventListener("softstore:installed", onInstalled);
    window.addEventListener("softstore:update-ready", onSwUpdate);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.getRegistration().then((reg) => {
        if (reg?.waiting && navigator.serviceWorker.controller) setSwReady(true);
      }).catch(() => {});
    }
    return () => {
      window.removeEventListener("softstore:install-prompt", onPrompt);
      window.removeEventListener("softstore:installed", onInstalled);
      window.removeEventListener("softstore:update-ready", onSwUpdate);
    };
  }, []);

  // Opening Downloads/About/Storage runs the same checks Play runs on entry.
  useEffect(() => {
    if (activeNav === "downloads" || activeNav === "about") refreshUpdateInfo(false);
    if (activeNav === "about") {
      fetchHealth().then((h) => setServerOk(h.ok)).catch(() => setServerOk(false));
    }
    if (activeNav === "storage") {
      setConnLabel(connectionLabel());
      if (navigator.storage?.estimate) {
        navigator.storage.estimate().then(setStorageEst).catch(() => setStorageEst(null));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeNav]);

  async function refreshUpdateInfo(manual = true) {
    if (!manual) {
      if (getSetting("autoCheckUpdates", "on") !== "on") return;
      if (isWifiOnlyBlocked()) {
        setCheckKind("warn");
        setCheckMsg("Auto-check paused — Wi-Fi only is on and this device isn't on Wi-Fi. Tap Check now to run it anyway.");
        return;
      }
    }
    setChecking(true);
    setCheckMsg("");
    try {
      const [updates, config, storeApp] = await Promise.all([
        checkDownloadedAppUpdates().catch(() => []),
        getAppConfig().catch(() => null),
        fetchStoreApp().catch(() => null),
      ]);
      setAppUpdates(updates);
      const selfInfoSource = storeApp?.latestVersion
        ? {
            version: `v${storeApp.latestVersion.versionName}`,
            apkUrl: storeApp.latestVersion.downloadUrl,
          }
        : config
          ? { version: config.version, apkUrl: config.apkUrl }
          : null;
      let selfHas = false;
      if (selfInfoSource) {
        const installedSelf = getSetting("installedSelfVersion", "");
        selfHas = compareVersions(selfInfoSource.version, installedSelf) > 0;
        setSelfInfo({
          ...selfInfoSource,
          iosAvailable: config?.iosAvailable || false,
          iosUrl: config?.iosUrl || "",
          hasUpdate: selfHas,
          installedSelf,
        });
      }
      if ("serviceWorker" in navigator) {
        const reg = await navigator.serviceWorker.getRegistration().catch(() => null);
        if (reg?.waiting && navigator.serviceWorker.controller) setSwReady(true);
        reg?.update().catch(() => {});
      }
      const parts = [];
      if (updates.length) parts.push(`${updates.length} app update${updates.length > 1 ? "s" : ""} available`);
      else parts.push("Apps you downloaded here are up to date");
      if (config) parts.push(selfHas ? `Soft Store ${config.version} is ready` : "Soft Store is up to date");
      if (isWifiOnlyBlocked()) parts.push("note: Wi-Fi only is on");
      setCheckMsg(parts.join(" · "));
      setCheckKind(updates.length || selfHas ? "warn" : "ok");
    } catch {
      setCheckKind("error");
      setCheckMsg("Couldn't check for updates right now. Check your connection and try again.");
    } finally {
      setChecking(false);
    }
  }

  const savePush = async (v) => {
    setNotifPush(v);
    setSetting("notifPush", v ? "on" : "off");
    if (v && "Notification" in window) {
      try {
        const perm = await Notification.requestPermission();
        setPushHint(
          perm === "granted"
            ? "Push notifications are allowed on this device."
            : perm === "denied"
              ? "Push is blocked for this site — allow notifications in your browser site settings."
              : "Notification permission wasn't granted, so pushes won't arrive — you can allow it later in site settings."
        );
      } catch {
        setPushHint("This browser can't ask for notification permission.");
      }
    } else if (v) {
      setPushHint("This browser doesn't support push notifications.");
    } else {
      setPushHint("");
    }
  };

  const clearWebsiteCache = async () => {
    try {
      if ("caches" in window) {
        const keys = await caches.keys();
        await Promise.all(keys.filter((k) => k.startsWith("softstore-")).map((k) => caches.delete(k)));
      }
      setCacheCleared(true);
    } catch {
      setCacheCleared(false);
    }
  };

  const fmtBytes = (n) => {
    if (!Number.isFinite(n) || n <= 0) return "0 B";
    const u = ["B", "KB", "MB", "GB"];
    const i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
    const v = n / Math.pow(1024, i);
    return `${v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)} ${u[i]}`;
  };

  const localStorageBytes = () => {
    try {
      let total = 0;
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) || "";
        total += k.length + (localStorage.getItem(k) || "").length;
      }
      return total * 2; // UTF-16 storage
    } catch {
      return 0;
    }
  };

  const saveFontSize = (val) => { setFontSize(val); setSetting("fontSize", val); };
  const savePersona = (val) => { setPersona(val); setSetting("persona", val); };
  const saveSystemPrompt = (val) => { setSystemPrompt(val); setSetting("systemPrompt", val); };
  const saveDarkMode = (val) => { setDarkMode(val); setSetting("darkMode", val ? "dark" : "light"); };
  const saveAccent = (val) => { setAccent(val); setSetting("accent", val); };
  const registerDeveloper = (e) => {
    e.preventDefault();
    if (!user) { setDevMessage("Please sign in before creating a developer profile."); return; }
    if (!devName.trim()) { setDevMessage("Enter your developer or studio name."); return; }
    setSetting("developerName", devName.trim());
    setSetting("developerWebsite", devWebsite.trim());
    setSetting("developerRegistered", "on");
    setDevRegistered(true);
    setDevMessage("Profile saved on this device. Secure server-side developer verification and APK publishing still need to be enabled by the store administrator.");
  };

  const uploadProfilePic = async (file) => {
    setUploadingPic(true);
    try {
      const { file_url } = await api.integrations.Core.UploadFile({ file });
      await api.auth.updateMe({ profile_pic_url: file_url });
      setUser((prev) => ({ ...prev, profile_pic_url: file_url }));
    } catch (e) { console.error(e); }
    setUploadingPic(false);
  };

  const clearAll = async () => {
    setClearing(true);
    try {
      const convos = await api.entities.Conversation.list("-created_date", 100);
      for (const c of convos) {
        await api.entities.Message.deleteMany({ conversation_id: c.id });
      }
      await api.entities.Conversation.deleteMany({});
      setCleared(true);
    } catch (e) { console.error(e); }
    setClearing(false);
  };

  const deleteAccount = async () => {
    setDeleting(true);
    try {
      await clearAll();
      await api.auth.logout("/");
      setDeleted(true);
    } catch (e) { console.error(e); }
    setDeleting(false);
  };

  const currentLabel = SETTINGS_NAV.find((n) => n.key === activeNav)?.label || "Settings";
  const isOwner = user?.email?.toLowerCase() === OWNER_EMAIL || isAdminUser(user);

  return (
    <div className="min-h-screen bg-[#08080a] text-neutral-100">
      <div className="mx-auto max-w-5xl px-4 py-6 md:px-6 md:py-10">
        <Link to="/" className="mb-6 inline-flex items-center gap-2 text-sm text-neutral-400 hover:text-white">
          <ArrowLeft className="h-4 w-4" /> Back to store
        </Link>

        <div className="flex flex-col gap-6 md:flex-row">
          {/* Glass sidebar nav */}
          <div className="w-full shrink-0 md:w-60">
            <div className="rounded-2xl border border-white/10 bg-black/30 p-3 backdrop-blur-xl">
              <div className="relative mb-3">
                <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-500" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search settings"
                  className="w-full rounded-xl border border-white/10 bg-white/5 py-2 pl-9 pr-3 text-xs text-neutral-200 outline-none placeholder:text-neutral-600"
                />
              </div>
              <div className="max-h-[60vh] space-y-0.5 overflow-y-auto sidebar-scroll md:max-h-[70vh]">
                <SettingsNav activeNav={activeNav} onSelect={setActiveNav} search={search} />
              </div>
            </div>
          </div>

          {/* Main content */}
          <div className="min-w-0 flex-1">
            <h1 className="mb-6 text-2xl font-bold tracking-tight">{currentLabel}</h1>

            {activeNav === "general" && (
              <div className="mb-6 space-y-6">
                <ProfileHeader user={user} onPickPhoto={uploadProfilePic} uploadingPic={uploadingPic} />
                <SettingsSection title="Apps & device">
                  <SettingRow icon={Smartphone} title="Get the Soft Store app" desc="Download the Android app to use Soft Store on the go" to="/download" />
                  {isOwner && <SettingRow icon={Shield} title="Admin dashboard" desc="Add apps, upload APKs and manage the store" to="/admin" />}
                  {user && <SettingRow icon={Hammer} title="Developer studio" desc="Publish your own apps for free" to="/developer" />}
                  <SettingRow
                    icon={Download}
                    title="Install Soft Store on this phone"
                    desc={pwaInstalled ? "Installed — opens from your home screen." : "Add Soft Store to your home screen. It opens fullscreen and works offline."}
                    onClick={!pwaInstalled && canPrompt ? async () => { const r = await promptInstall(); if (r === "prompted") setPwaInstalled(true); } : undefined}
                    right={pwaInstalled ? (
                      <span className="flex items-center gap-1.5 text-xs font-medium text-green-400">
                        <CheckCircle2 className="h-4 w-4" /> Installed
                      </span>
                    ) : canPrompt ? (
                      <button className="rounded-full bg-white px-4 py-2 text-xs font-semibold text-black">Install app</button>
                    ) : (
                      <span className="text-right text-xs text-neutral-500">Browser menu →<br />Add to Home screen</span>
                    )}
                  />
                  <SettingRow icon={RefreshCw} title="Downloads & updates" desc="Check for new app versions and auto-checks" onClick={() => setActiveNav("downloads")} />
                  <SettingRow icon={Bell} title="Notifications" desc="Email, push and update alerts" onClick={() => setActiveNav("notifications")} />
                  <SettingRow icon={Palette} title="Appearance & personalization" desc="Font size, accent color, dark mode" onClick={() => setActiveNav("personalization")} />
                  <SettingRow icon={HardDrive} title="Storage" desc="See what's using space on this device" onClick={() => setActiveNav("storage")} />
                  <SettingRow icon={Shield} title="Safety" desc="Play Protect, blocking and trusted contacts" onClick={() => setActiveNav("safety")} />
                  <SettingRow icon={Hammer} title="Developer account" desc="Publish apps and manage developer settings" onClick={() => setActiveNav("developer")} />
                  <SettingRow icon={Info} title="About" desc="Version, data and help" onClick={() => setActiveNav("about")} />
                  <SettingRow icon={Lock} title="Privacy" desc="Privacy policy and data controls" onClick={() => setActiveNav("privacy")} />
                </SettingsSection>
              </div>
            )}

            {activeNav === "general" && false && (
              <div className="space-y-4">
                {user ? (
                  <GlassCard>
                    <div className="flex items-center gap-4">
                      {user.profile_pic_url ? (
                        <img src={user.profile_pic_url} alt="" className="h-14 w-14 rounded-2xl object-cover" />
                      ) : (
                        <div className="grid h-14 w-14 place-items-center rounded-2xl bg-white/10">
                          <User className="h-6 w-6 text-neutral-400" />
                        </div>
                      )}
                      <div className="flex-1">
                        <p className="text-sm font-medium text-white">{user.full_name || "User"}</p>
                        <p className="text-xs text-neutral-500">{user.email}</p>
                      </div>
                      <label className="cursor-pointer">
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) uploadProfilePic(file);
                            e.target.value = "";
                          }}
                        />
                        <div className="flex items-center gap-1.5 rounded-xl border border-white/10 px-3 py-2 text-xs text-neutral-300 transition-colors hover:bg-white/5">
                          <Camera className="h-3.5 w-3.5" />
                          {uploadingPic ? "Uploading…" : "Change photo"}
                        </div>
                      </label>
                    </div>
                  </GlassCard>
                ) : (
                  <GlassCard>
                    <p className="text-sm text-neutral-400">You're browsing as a guest.</p>
                    <Link to="/login" className="mt-3 inline-block text-sm text-violet-300 hover:text-violet-200">
                      Sign in or create an account →
                    </Link>
                  </GlassCard>
                )}
                <Link to="/download">
                  <div className="flex items-center gap-4 rounded-2xl border border-white/10 bg-white/[0.03] p-5 transition-colors hover:bg-white/[0.06]">
                    <div className="grid h-10 w-10 place-items-center rounded-2xl bg-white/10">
                      <Smartphone className="h-5 w-5 text-white" />
                    </div>
                    <div className="flex-1">
                      <p className="text-sm font-medium text-white">Get the Soft Store app</p>
                      <p className="text-xs text-neutral-400">Download the Android app to use Soft Store on the go</p>
                    </div>
                  </div>
                </Link>
                {(user?.email?.toLowerCase() === OWNER_EMAIL || isAdminUser(user)) && (
                  <Link to="/admin" className="flex items-center gap-4 rounded-2xl border border-violet-500/20 bg-violet-500/[0.06] p-5 transition-colors hover:bg-violet-500/10">
                    <div className="grid h-10 w-10 place-items-center rounded-2xl bg-violet-500/20">
                      <Shield className="h-5 w-5 text-violet-300" />
                    </div>
                    <div className="flex-1">
                      <p className="text-sm font-medium text-white">Admin dashboard</p>
                      <p className="text-xs text-neutral-400">Add many apps, upload APKs and manage the store</p>
                    </div>
                  </Link>
                )}
                {user && (
                  <Link to="/developer" className="flex items-center gap-4 rounded-2xl border border-white/10 bg-white/[0.03] p-5 transition-colors hover:bg-white/[0.06]">
                    <div className="grid h-10 w-10 place-items-center rounded-2xl bg-white/10">
                      <Hammer className="h-5 w-5 text-white" />
                    </div>
                    <div className="flex-1">
                      <p className="text-sm font-medium text-white">Developer studio</p>
                      <p className="text-xs text-neutral-400">Publish your own apps for free</p>
                    </div>
                  </Link>
                )}
                <div className="flex items-center gap-4 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
                  <div className="grid h-10 w-10 place-items-center rounded-2xl bg-white/10">
                    <Download className="h-5 w-5 text-white" />
                  </div>
                  <div className="flex-1">
                    <p className="text-sm font-medium text-white">Install Soft Store on this phone</p>
                    <p className="text-xs text-neutral-400">
                      {pwaInstalled
                        ? "Installed — it opens from your home screen like a Play Store app."
                        : "Add Soft Store to your home screen. It opens fullscreen and works offline."}
                    </p>
                  </div>
                  {pwaInstalled ? (
                    <span className="flex items-center gap-1.5 text-xs font-medium text-green-400">
                      <CheckCircle2 className="h-4 w-4" /> Installed
                    </span>
                  ) : canPrompt ? (
                    <button
                      onClick={async () => { const r = await promptInstall(); if (r === "prompted") setPwaInstalled(true); }}
                      className="rounded-full bg-white px-4 py-2 text-xs font-semibold text-black transition-colors hover:bg-neutral-200"
                    >
                      Install app
                    </button>
                  ) : (
                    <span className="text-right text-xs text-neutral-500">Browser menu →<br />Add to Home screen</span>
                  )}
                </div>
                <Link to="/premium">
                  <div className="flex items-center gap-4 rounded-2xl border border-violet-500/20 bg-gradient-to-r from-violet-500/10 to-fuchsia-500/10 p-5 transition-colors hover:from-violet-500/15 hover:to-fuchsia-500/15">
                    <div className="grid h-10 w-10 place-items-center rounded-2xl bg-violet-500/20">
                      <Sparkles className="h-5 w-5 text-violet-300" />
                    </div>
                    <div className="flex-1">
                      <p className="text-sm font-medium text-white">Upgrade to Premium</p>
                      <p className="text-xs text-neutral-400">From $3.99/month — unlimited messages & image generation</p>
                    </div>
                  </div>
                </Link>
              </div>
            )}

            {activeNav === "notifications" && (
              <div className="space-y-4">
                <GlassCard>
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm text-neutral-200">Email notifications</p>
                      <p className="text-xs text-neutral-500">Receive updates about your account.</p>
                    </div>
                    <Toggle checked={notifEmail} onChange={(v) => { setNotifEmail(v); setSetting("notifEmail", v ? "on" : "off"); }} />
                  </div>
                </GlassCard>
                <GlassCard>
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm text-neutral-200">Push notifications</p>
                      <p className="text-xs text-neutral-500">Get notified on your device. Turning this on asks your browser for permission.</p>
                    </div>
                    <Toggle checked={notifPush} onChange={savePush} />
                  </div>
                  {pushHint && <p className="mt-3 text-xs leading-5 text-neutral-400">{pushHint}</p>}
                </GlassCard>
                <GlassCard>
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm text-neutral-200">Update notifications</p>
                      <p className="text-xs text-neutral-500">Tell me when apps I downloaded here — or Soft Store itself — have a newer version. Checked under Downloads &amp; updates.</p>
                    </div>
                    <Toggle checked={notifUpdates} onChange={(v) => { setNotifUpdates(v); setSetting("notifUpdates", v ? "on" : "off"); }} />
                  </div>
                </GlassCard>
              </div>
            )}

            {activeNav === "downloads" && (
              <div className="space-y-4">
                <GlassCard>
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm text-neutral-200">Auto-check for updates</p>
                      <p className="text-xs text-neutral-500">When this screen opens, check Soft Store and your downloaded apps for newer versions.</p>
                    </div>
                    <Toggle checked={autoCheck} onChange={(v) => { setAutoCheck(v); setSetting("autoCheckUpdates", v ? "on" : "off"); }} />
                  </div>
                  <div className="mt-4 flex items-center justify-between">
                    <div>
                      <p className="flex items-center gap-1.5 text-sm text-neutral-200"><Wifi className="h-4 w-4 text-neutral-400" /> Wi-Fi only</p>
                      <p className="text-xs text-neutral-500">Pause auto-checks on mobile data.{connLabel ? ` This device: ${connLabel}.` : ""}</p>
                    </div>
                    <Toggle checked={wifiOnly} onChange={(v) => { setWifiOnly(v); setSetting("wifiOnlyDownloads", v ? "on" : "off"); }} />
                  </div>
                </GlassCard>

                <GlassCard>
                  <div className="flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm text-neutral-200">Check for updates now</p>
                      <p className={`mt-1 text-xs leading-5 ${checkKind === "ok" ? "text-green-400" : checkKind === "warn" ? "text-amber-300" : checkKind === "error" ? "text-red-300" : "text-neutral-500"}`}>
                        {checking ? "Checking…" : checkMsg || "Compares this device's downloads with the store's latest versions."}
                      </p>
                    </div>
                    <button
                      onClick={() => refreshUpdateInfo(true)}
                      disabled={checking}
                      className="flex shrink-0 items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-semibold text-black transition-colors hover:bg-neutral-200 disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${checking ? "animate-spin" : ""}`} />
                      {checking ? "Checking…" : "Check now"}
                    </button>
                  </div>

                  {appUpdates.length > 0 && (
                    <div className="mt-4 space-y-2">
                      {appUpdates.map((u) => (
                        <div key={u.packageName} className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5">
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm text-neutral-100">{u.title}</p>
                            <p className="text-xs text-neutral-500">
                              v{u.latestVersion?.versionName} available · you have code {u.installedVersionCode}
                            </p>
                          </div>
                          <a
                            href={u.downloadUrl}
                            onClick={() => recordDownloaded(u.packageName, { versionCode: u.latestVersion?.versionCode, versionName: u.latestVersion?.versionName })}
                            className="shrink-0 rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-black hover:bg-neutral-200"
                          >
                            Update
                          </a>
                        </div>
                      ))}
                    </div>
                  )}
                </GlassCard>

                {selfInfo?.hasUpdate && (
                  <GlassCard className="border-white/25 bg-white/[0.05]">
                    <p className="text-sm font-medium text-white">Soft Store {selfInfo.version} is ready</p>
                    <p className="mt-1 text-xs leading-5 text-neutral-400">
                      {swReady
                        ? "A new version of the Soft Store website is downloaded and waiting. Reload to switch to it — same as a Play Store update, no re-download."
                        : `The Android app has a newer version${selfInfo.installedSelf ? ` (you downloaded ${selfInfo.installedSelf})` : ""}. Download it, then tap Install on the file.`}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {swReady && (
                        <button onClick={applySwUpdate} className="rounded-full bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-neutral-200">
                          Reload to update
                        </button>
                      )}
                      {selfInfo.apkUrl && (
                        <a
                          href={selfInfo.apkUrl}
                          onClick={() => recordSelfInstalled(selfInfo.version)}
                          className="flex items-center gap-1.5 rounded-full border border-white/20 px-4 py-2 text-xs font-semibold text-white hover:bg-white/5"
                        >
                          <Download className="h-3.5 w-3.5" /> Download APK update
                        </a>
                      )}
                    </div>
                  </GlassCard>
                )}

                <GlassCard>
                  <p className="text-sm font-semibold text-neutral-200">How installing works on this phone</p>
                  {platform() === "android" && (
                    <ol className="mt-3 list-decimal space-y-2 pl-5 text-xs leading-5 text-neutral-400">
                      <li>Tap <strong className="text-neutral-200">Install</strong> or <strong className="text-neutral-200">Update</strong> on any app — the APK downloads straight to this phone.</li>
                      <li>Open the downloaded file. If Android asks, allow installs from your browser (Settings → Apps → Special access → Install unknown apps → your browser).</li>
                      <li>Tap <strong className="text-neutral-200">Install</strong>. Android always needs this tap — no website can install silently.</li>
                      <li>Updates: this screen compares the version you downloaded with the store's latest and offers <strong className="text-neutral-200">Update</strong> when there's a newer one.</li>
                    </ol>
                  )}
                  {platform() === "ios" && (
                    <p className="mt-2 text-xs leading-5 text-neutral-400">
                      These apps are Android APKs, so they can't install on iPhone. Add Soft Store to your
                      Home Screen (Share → Add to Home Screen) and it behaves like an installed app.
                    </p>
                  )}
                  {platform() === "desktop" && (
                    <p className="mt-2 text-xs leading-5 text-neutral-400">
                      Downloads save to this computer. Move the APK to your Android phone (USB, Nearby
                      Share or cloud drive), open it there and tap Install.
                    </p>
                  )}
                </GlassCard>
              </div>
            )}

            {activeNav === "personalization" && (
              <div className="space-y-4">
                <GlassCard>
                  <p className="mb-3 text-sm text-neutral-400">Message text size</p>
                  <div className="flex gap-2">
                    {FONT_SIZES.map((s) => (
                      <button
                        key={s.key}
                        onClick={() => saveFontSize(s.key)}
                        className={`flex-1 rounded-xl border px-4 py-2.5 text-sm transition-colors ${
                          fontSize === s.key ? "border-white/25 bg-white/10 text-white" : "border-white/10 text-neutral-400 hover:bg-white/5"
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </GlassCard>
                <GlassCard>
                  <div className="flex items-center justify-between">
                    <div><p className="text-sm text-neutral-200">Dark appearance</p><p className="text-xs text-neutral-500">Black and white is the default Soft Store look.</p></div>
                    <Toggle checked={darkMode} onChange={saveDarkMode} />
                  </div>
                  <div className="mt-4 flex items-center justify-between">
                    <div><p className="text-sm text-neutral-200">Accent colour</p><p className="text-xs text-neutral-500">Choose the highlight colour used across the store.</p></div>
                    <input aria-label="Accent colour" type="color" value={accent} onChange={e => saveAccent(e.target.value)} className="h-10 w-14 cursor-pointer rounded-lg border-0 bg-transparent" />
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {["#22c55e", "#4285f4", "#a855f7", "#f97316", "#ec4899", "#14b8a6", "#eab308"].map(c =>
                      <button key={c} aria-label={c} onClick={() => saveAccent(c)} className="h-7 w-7 rounded-full border-2 border-white/20" style={{ backgroundColor: c, outline: accent === c ? "2px solid white" : "none", outlineOffset: "2px" }} />
                    )}
                  </div>
                </GlassCard>
                <GlassCard>
                  <p className="mb-3 text-sm text-neutral-400">Response style</p>
                  <div className="flex flex-wrap gap-2">
                    {PERSONA_OPTIONS.map((p) => (
                      <button
                        key={p.key}
                        onClick={() => savePersona(p.key)}
                        className={`rounded-xl border px-4 py-2.5 text-sm transition-colors ${
                          persona === p.key ? "border-white/25 bg-white/10 text-white" : "border-white/10 text-neutral-400 hover:bg-white/5"
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </GlassCard>
              </div>
            )}

            {activeNav === "developer" && (
              <div className="space-y-4">
                <GlassCard>
                  <div className="mb-3"><p className="text-sm font-semibold text-neutral-100">Soft Store Developer</p><p className="text-xs text-neutral-500">Create a publisher profile before submitting apps.</p></div>
                  {devRegistered ? (
                    <div className="rounded-xl border border-green-500/20 bg-green-500/5 p-4">
                      <p className="text-sm font-medium text-green-300">Developer profile saved</p>
                      <p className="mt-1 text-xs text-neutral-400">{devName} {devWebsite ? `· ${devWebsite}` : ""}</p>
                      <p className="mt-3 text-xs leading-5 text-neutral-500">This profile is stored on this device only. The current backend protects publishing with an administrator key, so secure developer verification and upload permissions must be added before APK uploads can safely be enabled.</p>
                    </div>
                  ) : (
                    <form onSubmit={registerDeveloper} className="space-y-3">
                      <div><label className="mb-1 block text-xs text-neutral-400">Developer / studio name</label><input required value={devName} onChange={e => setDevName(e.target.value)} placeholder="Your studio name" className="h-11 w-full rounded-xl border border-white/10 bg-white/5 px-3 text-sm text-neutral-100 outline-none focus:border-white/30" /></div>
                      <div><label className="mb-1 block text-xs text-neutral-400">Website (optional)</label><input type="url" value={devWebsite} onChange={e => setDevWebsite(e.target.value)} placeholder="https://example.com" className="h-11 w-full rounded-xl border border-white/10 bg-white/5 px-3 text-sm text-neutral-100 outline-none focus:border-white/30" /></div>
                      <button type="submit" className="rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-black hover:bg-neutral-200">Create developer profile</button>
                    </form>
                  )}
                  {devMessage && <p className="mt-3 text-xs leading-5 text-amber-300">{devMessage}</p>}
                  {!user && <p className="mt-3 text-xs text-amber-300">Sign in first to create a developer profile.</p>}
                </GlassCard>
                <GlassCard>
                  <p className="text-sm font-semibold text-neutral-200">Publishing requirements</p>
                  <ul className="mt-3 list-disc space-y-2 pl-5 text-xs leading-5 text-neutral-400">
                    <li>Register a developer profile before submitting an app.</li>
                    <li>Upload a valid Android APK package.</li>
                    <li>App cover must be a clear JPG image, exactly 1028 × 720 pixels.</li>
                    <li>Include an app title, description, version and screenshots.</li>
                  </ul>
                </GlassCard>
              </div>
            )}

            {activeNav === "plugins" && (
              <GlassCard>
                <PlaceholderContent icon={Sparkles} title="No plugins installed" desc="Plugins extend Soft Store with additional capabilities. Browse the marketplace to get started." />
              </GlassCard>
            )}

            {activeNav === "voice" && (
              <div className="space-y-4">
                <GlassCard>
                  <p className="mb-3 text-sm text-neutral-400">Voice speed</p>
                  <div className="flex gap-2">
                    {["slow", "normal", "fast"].map((s) => (
                      <button
                        key={s}
                        onClick={() => { setVoiceSpeed(s); setSetting("voiceSpeed", s); }}
                        className={`flex-1 rounded-xl border px-4 py-2.5 text-sm capitalize transition-colors ${
                          voiceSpeed === s ? "border-white/25 bg-white/10 text-white" : "border-white/10 text-neutral-400 hover:bg-white/5"
                        }`}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </GlassCard>
                <GlassCard>
                  <p className="text-xs text-neutral-600">Voice-to-text is available on premium subscriptions. Use the mic button in the chat composer to dictate messages.</p>
                </GlassCard>
              </div>
            )}

            {activeNav === "billing" && (
              <GlassCard>
                <div className="flex items-center gap-3">
                  <Sparkles className="h-5 w-5 text-violet-300" />
                  <div className="flex-1">
                    <p className="text-sm text-neutral-200">Manage your subscription</p>
                    <p className="text-xs text-neutral-500">View plans, update payment methods, and manage billing.</p>
                  </div>
                </div>
                <Link to="/premium" className="mt-4 block rounded-xl bg-white px-4 py-2.5 text-center text-sm font-medium text-neutral-900 hover:bg-neutral-200">
                  View plans
                </Link>
              </GlassCard>
            )}

            {activeNav === "usage" && (
              <div className="space-y-4">
                <GlassCard>
                  <p className="mb-2 text-sm text-neutral-200">Daily message usage</p>
                  <p className="text-xs text-neutral-500">Track your message and image generation limits.</p>
                  <Link to="/premium" className="mt-3 inline-block text-sm text-violet-300 hover:text-violet-200">Upgrade for unlimited →</Link>
                </GlassCard>
              </div>
            )}

            {activeNav === "analytics" && (
              <GlassCard>
                <PlaceholderContent icon={Sparkles} title="Analytics coming soon" desc="Detailed usage analytics and insights will be available here." />
              </GlassCard>
            )}

            {activeNav === "data" && (
              <div className="space-y-3">
                <GlassCard>
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm text-neutral-200">Clear all conversations</p>
                      <p className="text-xs text-neutral-500">Permanently delete every chat and message.</p>
                    </div>
                    <Button variant="destructive" onClick={clearAll} disabled={clearing} className="rounded-xl bg-red-500/90 hover:bg-red-500">
                      {clearing ? "Clearing…" : <Trash2 className="h-4 w-4" />}
                    </Button>
                  </div>
                  {cleared && <p className="mt-3 text-sm text-green-400">All conversations deleted.</p>}
                </GlassCard>
                <GlassCard>
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm text-neutral-200">Auto-fix errors</p>
                      <p className="text-xs text-neutral-500">Automatically fix common errors in your code projects.</p>
                    </div>
                    <Toggle checked={autoFix} onChange={(v) => { setAutoFix(v); setSetting("autoFix", v ? "on" : "off"); }} />
                  </div>
                </GlassCard>
              </div>
            )}

            {activeNav === "storage" && (
              <div className="space-y-4">
                <GlassCard>
                  <div className="flex items-center gap-3">
                    <div className="grid h-10 w-10 place-items-center rounded-2xl bg-white/10">
                      <HardDrive className="h-5 w-5 text-white" />
                    </div>
                    <div>
                      <p className="text-sm font-medium text-white">Storage on this device</p>
                      <p className="text-xs text-neutral-500">What this website/browser is keeping for Soft Store.</p>
                    </div>
                  </div>
                  <div className="mt-4 space-y-2 text-sm">
                    <div className="flex items-center justify-between">
                      <span className="text-neutral-400">Browser storage used</span>
                      <span className="text-neutral-100">
                        {storageEst ? `${fmtBytes(storageEst.usage)} of ${fmtBytes(storageEst.quota)}` : "Not reported by this browser"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-neutral-400">Saved settings &amp; data (this site)</span>
                      <span className="text-neutral-100">{fmtBytes(localStorageBytes())}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-neutral-400">Connection</span>
                      <span className="text-neutral-100">{connLabel || "Unknown"}</span>
                    </div>
                  </div>
                  <p className="mt-3 text-xs leading-5 text-neutral-500">
                    Downloaded APKs live in your phone's Downloads folder, not here. To free the most
                    space, delete old APKs from Downloads and use your phone's Storage settings for
                    per-app usage.
                  </p>
                </GlassCard>
                <GlassCard>
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm text-neutral-200">Clear website cache</p>
                      <p className="text-xs text-neutral-500">Removes Soft Store's cached pages. Your settings and downloads stay; the next visit re-downloads the site.</p>
                    </div>
                    <Button variant="destructive" onClick={clearWebsiteCache} className="shrink-0 rounded-xl bg-red-500/90 hover:bg-red-500">
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                  {cacheCleared && (
                    <p className="mt-3 flex items-center gap-2 text-sm text-green-400">
                      Cache cleared.{" "}
                      <button onClick={() => window.location.reload()} className="underline underline-offset-2 hover:text-green-300">Reload now</button>
                    </p>
                  )}
                </GlassCard>
              </div>
            )}

            {activeNav === "safety" && (
              <GlassCard>
                <PlaceholderContent icon={Sparkles} title="Safety settings" desc="Configure content filters and safety preferences for your conversations." />
              </GlassCard>
            )}

            {activeNav === "security" && (
              <div className="space-y-4">
                <GlassCard>
                  <p className="text-sm text-neutral-200">Account security</p>
                  <p className="mt-1 text-xs text-neutral-500">Manage your password and login methods.</p>
                  {user ? (
                    <Link to="/forgot-password" className="mt-3 inline-block text-sm text-violet-300 hover:text-violet-200">
                      Reset password →
                    </Link>
                  ) : (
                    <Link to="/login" className="mt-3 inline-block text-sm text-violet-300 hover:text-violet-200">
                      Sign in →
                    </Link>
                  )}
                </GlassCard>
              </div>
            )}

            {activeNav === "parental" && (
              <GlassCard>
                <PlaceholderContent icon={Sparkles} title="Parental controls" desc="Restrict content and set usage limits for younger users." />
              </GlassCard>
            )}

            {activeNav === "trusted" && (
              <GlassCard>
                <p className="mb-3 text-sm text-neutral-400">Trusted contact</p>
                <p className="mb-3 text-xs text-neutral-500">Add a trusted email that can help recover your account.</p>
                <input
                  value={trustedContact}
                  onChange={(e) => { setTrustedContact(e.target.value); setSetting("trustedContact", e.target.value); }}
                  placeholder="trusted@email.com"
                  className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-neutral-200 outline-none placeholder:text-neutral-600"
                />
              </GlassCard>
            )}

            {activeNav === "account" && (
              <div className="space-y-3">
                {user && (
                  <GlassCard className="border-red-500/20 bg-red-500/[0.03]">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="flex items-center gap-1.5 text-sm text-red-300">
                          <AlertTriangle className="h-4 w-4" /> Delete account
                        </p>
                        <p className="text-xs text-neutral-500">Removes all your data and logs you out.</p>
                      </div>
                      <Button variant="destructive" onClick={deleteAccount} disabled={deleting} className="rounded-xl bg-red-600 hover:bg-red-700">
                        {deleting ? "Deleting…" : "Delete"}
                      </Button>
                    </div>
                    {deleted && <p className="mt-3 text-sm text-green-400">Account data cleared. Redirecting…</p>}
                  </GlassCard>
                )}
                {!user && (
                  <GlassCard>
                    <p className="text-sm text-neutral-400">Sign in to manage your account.</p>
                    <Link to="/login" className="mt-3 inline-block text-sm text-violet-300 hover:text-violet-200">Sign in →</Link>
                  </GlassCard>
                )}
              </div>
            )}

            {activeNav === "about" && (
              <div className="space-y-4">
                <GlassCard>
                  <div className="flex items-center gap-3">
                    <img src="/icons/icon-192.png" alt="" className="h-12 w-12 rounded-2xl" />
                    <div>
                      <p className="text-sm font-medium text-white">Soft Store</p>
                      <p className="text-xs text-neutral-500">Version {pkgJson.version}</p>
                    </div>
                  </div>
                  <div className="mt-4 space-y-2 text-sm">
                    <div className="flex items-center justify-between">
                      <span className="text-neutral-400">Server</span>
                      <span className={serverOk === null ? "text-neutral-400" : serverOk ? "text-green-400" : "text-red-300"}>
                        {serverOk === null ? "Checking…" : serverOk ? "Connected" : "Offline — showing saved data"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-neutral-400">Installed on this device</span>
                      <span className="text-neutral-100">
                        {pwaInstalled ? "Yes (home screen app)" : "In browser"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-neutral-400">Latest Android app</span>
                      <span className="text-neutral-100">{selfInfo?.version || "—"}</span>
                    </div>
                  </div>
                </GlassCard>

                {swReady ? (
                  <GlassCard className="border-white/25 bg-white/[0.05]">
                    <p className="flex items-center gap-2 text-sm font-medium text-white"><Info className="h-4 w-4 shrink-0" /> A new version is ready</p>
                    <p className="mt-1 text-xs leading-5 text-neutral-400">The update is already downloaded. Reload and it switches over — your settings stay put.</p>
                    <button onClick={applySwUpdate} className="mt-3 rounded-full bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-neutral-200">
                      Reload to update
                    </button>
                  </GlassCard>
                ) : (
                  <GlassCard>
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <p className="text-sm text-neutral-200">Check for updates</p>
                        <p className="mt-1 text-xs leading-5 text-neutral-500">{checking ? "Checking…" : checkMsg || "Looks for newer versions of Soft Store and your downloaded apps."}</p>
                      </div>
                      <button
                        onClick={() => refreshUpdateInfo(true)}
                        disabled={checking}
                        className="flex shrink-0 items-center gap-2 rounded-full border border-white/20 px-4 py-2 text-xs font-semibold text-white hover:bg-white/5 disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${checking ? "animate-spin" : ""}`} /> Check now
                      </button>
                    </div>
                  </GlassCard>
                )}
              </div>
            )}

            {activeNav === "privacy" && (
              <div className="space-y-4">
                <GlassCard>
                  <p className="text-sm font-semibold text-neutral-200">What's stored on this device</p>
                  <ul className="mt-3 list-disc space-y-2 pl-5 text-xs leading-5 text-neutral-400">
                    <li>Your settings, artwork choices and this device's anonymous review id — kept in this browser only.</li>
                    <li>Which app versions you downloaded here, so the store can offer updates. This never leaves the phone except as a version check.</li>
                    <li>Download counts are tallied by the server to power charts; no personal account is needed to browse or download.</li>
                  </ul>
                </GlassCard>
                <GlassCard>
                  <p className="text-sm text-neutral-200">Clearing data</p>
                  <p className="mt-1 text-xs leading-5 text-neutral-500">
                    Storage → Clear website cache removes cached pages. Clearing conversations lives under
                    Data, and deleting old APKs from your Downloads folder frees the most space.
                  </p>
                </GlassCard>
              </div>
            )}

            {activeNav === "keyboard" && (
              <GlassCard>
                <PlaceholderContent icon={Sparkles} title="Keyboard shortcuts" desc="Customize keyboard shortcuts for faster navigation." />
              </GlassCard>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}