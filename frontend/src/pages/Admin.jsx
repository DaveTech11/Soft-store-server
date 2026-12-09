import React, { useState, useEffect } from "react";
import { api } from "@/api/client";
import { Menu, Users, MessageSquare, Code2, Star, Activity, Shield, AlertCircle, TrendingUp, Smartphone, ExternalLink, Save, Copy, Check, Plus, Trash2, Upload, Layers, Megaphone, Crown } from "lucide-react";
import { Link } from "react-router-dom";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, AreaChart, Area, CartesianGrid } from "recharts";
import Sidebar from "@/components/xgpt/Sidebar";
import { isAdminUser } from "@/lib/adminEmails";
import { toast } from "@/components/ui/use-toast";
import { getAppConfig, saveAppConfig, isValidDownloadUrl } from "@/lib/appDownload";

const CHART_COLORS = ["#8b5cf6", "#10b981", "#f59e0b", "#ec4899", "#3b82f6"];
const API_BASE = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "");

function GlassCard({ children, className = "" }) {
  return (
    <div className={`rounded-2xl border border-white/10 bg-white/[0.03] p-5 backdrop-blur-xl ${className}`}>
      {children}
    </div>
  );
}

function timeAgo(iso) {
  if (!iso) return "never";
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.round(diffMs / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return `${days}d ago`;
}

function AppDownloadCard() {
  const [config, setConfig] = useState(null);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [newNoteVersion, setNewNoteVersion] = useState("");
  const [newNoteText, setNewNoteText] = useState("");

  useEffect(() => {
    getAppConfig().then(setConfig);
  }, []);

  if (!config) {
    return (
      <GlassCard className="mb-6">
        <div className="h-24 animate-pulse rounded-xl bg-white/5" />
      </GlassCard>
    );
  }

  const update = (patch) => setConfig((c) => ({ ...c, ...patch }));

  const handleSave = async (e) => {
    e.preventDefault();
    if (!isValidDownloadUrl(config.apkUrl)) {
      toast({ title: "That doesn't look like a valid download link", description: "Use a MediaFire link or the Soft Store download endpoint." });
      return;
    }
    setSaving(true);
    try {
      const saved = await saveAppConfig({
        apkUrl: config.apkUrl,
        version: config.version,
        sizeLabel: config.sizeLabel,
        iosAvailable: config.iosAvailable,
        iosUrl: config.iosUrl,
      });
      setConfig(saved);
      toast({ title: "Download settings saved", description: "The /download page now reflects these changes." });
    } catch (err) {
      toast({ title: "Couldn't save", description: err.message });
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(config.apkUrl);
      setCopied(true);
      toast({ title: "Link copied", description: "Paste it into Telegram, WhatsApp, wherever." });
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast({ title: "Couldn't copy", description: "Select and copy the link manually." });
    }
  };

  const handleAddNote = async (e) => {
    e.preventDefault();
    if (!newNoteText.trim()) return;
    const entry = {
      version: newNoteVersion.trim() || config.version,
      date: new Date().toISOString().slice(0, 10),
      notes: newNoteText.split("\n").map((n) => n.trim()).filter(Boolean),
    };
    const changelog = [entry, ...(config.changelog || [])];
    try {
      const saved = await saveAppConfig({ changelog });
      setConfig(saved);
      setNewNoteVersion("");
      setNewNoteText("");
      toast({ title: "Release note added" });
    } catch (err) {
      toast({ title: "Couldn't save", description: err.message });
    }
  };

  const handleDeleteNote = async (idx) => {
    const changelog = (config.changelog || []).filter((_, i) => i !== idx);
    try {
      const saved = await saveAppConfig({ changelog });
      setConfig(saved);
    } catch (err) {
      toast({ title: "Couldn't save", description: err.message });
    }
  };

  return (
    <GlassCard className="mb-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Smartphone className="h-4 w-4 text-violet-400" />
          <h2 className="text-sm font-medium text-neutral-200">App Download</h2>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-neutral-500">
          <span>{config.downloadCount || 0} downloads</span>
          <span>&middot;</span>
          <span>updated {timeAgo(config.updatedAt)}</span>
        </div>
      </div>

      <form onSubmit={handleSave} className="space-y-4">
        {/* MediaFire link */}
        <div>
          <label className="mb-1 block text-[11px] text-neutral-500">MediaFire link (Android APK)</label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="url"
              required
              placeholder="https://www.mediafire.com/file/..."
              value={config.apkUrl}
              onChange={(e) => update({ apkUrl: e.target.value })}
              className="h-10 flex-1 rounded-xl border border-white/10 bg-white/5 px-3 text-xs text-neutral-200 outline-none placeholder:text-neutral-600 focus:border-white/25"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="flex h-10 items-center gap-1.5 rounded-xl border border-white/10 px-3 text-xs text-neutral-300 hover:bg-white/5 hover:text-white"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} {copied ? "Copied" : "Copy"}
              </button>
              <a
                href={config.apkUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex h-10 items-center gap-1.5 rounded-xl border border-white/10 px-3 text-xs text-neutral-300 hover:bg-white/5 hover:text-white"
              >
                <ExternalLink className="h-3.5 w-3.5" /> Preview
              </a>
            </div>
          </div>
        </div>

        {/* Version + size */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-[11px] text-neutral-500">Version</label>
            <input
              type="text"
              value={config.version}
              onChange={(e) => update({ version: e.target.value })}
              className="h-10 w-full rounded-xl border border-white/10 bg-white/5 px-3 text-xs text-neutral-200 outline-none focus:border-white/25"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-neutral-500">File size</label>
            <input
              type="text"
              placeholder="e.g. 42 MB"
              value={config.sizeLabel}
              onChange={(e) => update({ sizeLabel: e.target.value })}
              className="h-10 w-full rounded-xl border border-white/10 bg-white/5 px-3 text-xs text-neutral-200 outline-none placeholder:text-neutral-600 focus:border-white/25"
            />
          </div>
        </div>

        {/* iOS */}
        <div className="rounded-xl border border-white/10 p-3">
          <label className="flex items-center gap-2 text-xs text-neutral-300">
            <input
              type="checkbox"
              checked={!!config.iosAvailable}
              onChange={(e) => update({ iosAvailable: e.target.checked })}
              className="h-3.5 w-3.5 rounded border-white/20 bg-transparent"
            />
            iOS app is available
          </label>
          {config.iosAvailable && (
            <input
              type="url"
              placeholder="App Store or TestFlight link"
              value={config.iosUrl}
              onChange={(e) => update({ iosUrl: e.target.value })}
              className="mt-2 h-10 w-full rounded-xl border border-white/10 bg-white/5 px-3 text-xs text-neutral-200 outline-none placeholder:text-neutral-600 focus:border-white/25"
            />
          )}
          {!config.iosAvailable && (
            <p className="mt-1.5 text-[11px] text-neutral-600">Until this is checked, the download page shows an email waitlist instead.</p>
          )}
        </div>

        <button
          type="submit"
          disabled={saving}
          className="flex h-10 items-center gap-1.5 rounded-xl bg-white px-4 text-xs font-medium text-neutral-900 hover:bg-neutral-200 disabled:opacity-60"
        >
          <Save className="h-3.5 w-3.5" /> {saving ? "Saving..." : "Save changes"}
        </button>
      </form>

      {/* Changelog */}
      <div className="mt-6 border-t border-white/10 pt-4">
        <p className="mb-2 text-[11px] font-medium text-neutral-400">What's new (release notes)</p>
        <form onSubmit={handleAddNote} className="mb-3 flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            placeholder="Version (optional)"
            value={newNoteVersion}
            onChange={(e) => setNewNoteVersion(e.target.value)}
            className="h-9 w-full rounded-lg border border-white/10 bg-white/5 px-3 text-xs text-neutral-200 outline-none placeholder:text-neutral-600 focus:border-white/25 sm:w-32"
          />
          <input
            type="text"
            placeholder="One line per note"
            value={newNoteText}
            onChange={(e) => setNewNoteText(e.target.value)}
            className="h-9 flex-1 rounded-lg border border-white/10 bg-white/5 px-3 text-xs text-neutral-200 outline-none placeholder:text-neutral-600 focus:border-white/25"
          />
          <button type="submit" className="flex h-9 items-center gap-1 rounded-lg border border-white/10 px-3 text-xs text-neutral-300 hover:bg-white/5 hover:text-white">
            <Plus className="h-3.5 w-3.5" /> Add
          </button>
        </form>
        <div className="space-y-2">
          {(config.changelog || []).map((entry, idx) => (
            <div key={idx} className="flex items-start justify-between gap-2 rounded-lg bg-white/5 px-3 py-2">
              <div>
                <p className="text-[11px] font-semibold text-neutral-300">{entry.version} &middot; {entry.date}</p>
                <ul className="mt-0.5">
                  {(entry.notes || []).map((n, i) => (
                    <li key={i} className="text-[11px] text-neutral-500">&bull; {n}</li>
                  ))}
                </ul>
              </div>
              <button onClick={() => handleDeleteNote(idx)} className="text-neutral-600 hover:text-red-400" title="Remove">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          {(!config.changelog || config.changelog.length === 0) && (
            <p className="text-[11px] text-neutral-600">No release notes yet.</p>
          )}
        </div>
      </div>
    </GlassCard>
  );
}

function BulkAppsCard({ adminKey, onKeyChange }) {
  const [keyDraft, setKeyDraft] = useState(adminKey || "");
  const [jsonText, setJsonText] = useState("");
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState([]);
  const [pkg, setPkg] = useState("");
  const [versionName, setVersionName] = useState("");
  const [versionCode, setVersionCode] = useState("");
  const [minSdk, setMinSdk] = useState("");
  const [changelog, setChangelog] = useState("");
  const [iconFile, setIconFile] = useState(null);
  const [featureFile, setFeatureFile] = useState(null);
  const [shotFiles, setShotFiles] = useState([]);
  const [apkFile, setApkFile] = useState(null);
  const [uploadLog, setUploadLog] = useState([]);

  const inputCls =
    "h-10 w-full rounded-xl border border-white/10 bg-white/5 px-3 text-xs text-neutral-200 outline-none focus:border-white/25";
  const fileCls =
    "block w-full text-xs text-neutral-400 file:mr-2 file:rounded-lg file:border-0 file:bg-white/10 file:px-3 file:py-1.5 file:text-xs file:text-white";

  const apiAdmin = async (path, opts = {}) => {
    const res = await fetch(`${API_BASE}/api/admin${path}`, {
      ...opts,
      headers: { "x-admin-key": adminKey, ...(opts.headers || {}) },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || `Request failed (${res.status})`);
    return data;
  };

  const bulkCreate = async () => {
    let items;
    try {
      items = JSON.parse(jsonText);
    } catch {
      setResults([{ packageName: "-", ok: false, message: "That is not valid JSON. Paste an array like the example." }]);
      return;
    }
    if (!Array.isArray(items) || !items.length) {
      setResults([{ packageName: "-", ok: false, message: "Paste a JSON array with at least one app." }]);
      return;
    }
    if (items.length > 50) {
      setResults([{ packageName: "-", ok: false, message: "Max 50 apps at a time — split the list." }]);
      return;
    }
    setBusy(true);
    setResults([]);
    const out = [];
    for (const it of items) {
      const label = it.packageName || it.title || "?";
      try {
        await apiAdmin("/apps", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            packageName: it.packageName,
            title: it.title,
            shortDescription: it.shortDescription || "",
            description: it.description || it.shortDescription || "",
            developer: it.developer || "",
            category: it.category || "apps",
            tags: Array.isArray(it.tags) ? it.tags : [],
            status: it.status || "draft",
            featured: !!it.featured,
            website: it.website || null,
            privacyPolicyUrl: it.privacyPolicyUrl || null,
          }),
        });
        out.push({ packageName: label, ok: true, message: "Created" });
      } catch (e) {
        out.push({ packageName: label, ok: false, message: e.message });
      }
      setResults([...out]);
    }
    setBusy(false);
    toast({
      title: "Bulk add finished",
      description: `${out.filter((x) => x.ok).length} created, ${out.filter((x) => !x.ok).length} failed`,
    });
  };

  const addLog = (line) => setUploadLog((l) => [...l, line]);

  const uploadAssets = async () => {
    setUploadLog([]);
    if (!pkg.trim()) {
      addLog("Enter the package name first (e.g. com.example.app).");
      return;
    }
    const p = encodeURIComponent(pkg.trim());
    const step = async (label, fn) => {
      try {
        await fn();
        addLog(`✓ ${label}`);
      } catch (e) {
        addLog(`✗ ${label}: ${e.message}`);
        throw e;
      }
    };
    try {
      if (iconFile)
        await step("Icon uploaded", () => {
          const fd = new FormData();
          fd.append("icon", iconFile);
          return apiAdmin(`/apps/${p}/icon`, { method: "POST", body: fd });
        });
      if (featureFile)
        await step("Feature banner uploaded", () => {
          const fd = new FormData();
          fd.append("feature", featureFile);
          return apiAdmin(`/apps/${p}/feature`, { method: "POST", body: fd });
        });
      for (const f of shotFiles) {
        await step(`Screenshot ${f.name}`, () => {
          const fd = new FormData();
          fd.append("screenshots", f);
          return apiAdmin(`/apps/${p}/screenshots`, { method: "POST", body: fd });
        });
      }
      if (apkFile) {
        if (!versionName.trim() || !versionCode.trim()) {
          addLog("✗ APK skipped: version name + version code are required");
          return;
        }
        await step("APK version uploaded", () => {
          const fd = new FormData();
          fd.append("apk", apkFile);
          fd.append("versionName", versionName.trim());
          fd.append("versionCode", versionCode.trim());
          if (minSdk.trim()) fd.append("minSdk", minSdk.trim());
          if (changelog.trim()) fd.append("changelog", changelog.trim());
          return apiAdmin(`/apps/${p}/versions`, { method: "POST", body: fd });
        });
      }
      addLog("Done. Refresh the store to see the app.");
    } catch {
      /* step already logged */
    }
  };

  return (
    <GlassCard className="mb-6">
      <div className="mb-2 flex items-center gap-2">
        <Layers className="h-4 w-4 text-violet-400" />
        <h2 className="text-sm font-medium text-neutral-200">Add many apps</h2>
      </div>
      <p className="mb-4 text-[11px] leading-5 text-neutral-500">
        Paste a JSON array to create many listings at once, then use the upload panel below to add each
        app's icon, banner, screenshots and APK. New listings stay hidden until they have an APK and
        status &quot;published&quot;.
      </p>

      {!adminKey ? (
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="password"
            value={keyDraft}
            onChange={(e) => setKeyDraft(e.target.value)}
            placeholder="Admin key (ADMIN_KEY)"
            className={`${inputCls} flex-1`}
          />
          <button
            onClick={() => {
              if (keyDraft.trim()) onKeyChange(keyDraft.trim());
            }}
            className="flex h-10 items-center gap-1.5 rounded-xl bg-white px-4 text-xs font-medium text-neutral-900 hover:bg-neutral-200"
          >
            <Save className="h-3.5 w-3.5" /> Save key
          </button>
        </div>
      ) : (
        <>
          <textarea
            value={jsonText}
            onChange={(e) => setJsonText(e.target.value)}
            rows={7}
            spellCheck={false}
            placeholder={'[{"packageName":"com.example.app","title":"My App","shortDescription":"One line","developer":"Me","category":"apps","tags":["tools"]}]'}
            className="w-full rounded-xl border border-white/10 bg-white/5 p-3 font-mono text-[11px] leading-5 text-neutral-200 outline-none focus:border-white/25"
          />
          <button
            onClick={bulkCreate}
            disabled={busy}
            className="mt-2 flex h-10 items-center gap-1.5 rounded-xl bg-white px-4 text-xs font-medium text-neutral-900 hover:bg-neutral-200 disabled:opacity-60"
          >
            <Plus className="h-3.5 w-3.5" /> {busy ? "Adding…" : "Add all apps"}
          </button>
          {results.length > 0 && (
            <div className="mt-3 space-y-1">
              {results.map((r, i) => (
                <div key={i} className="flex items-center gap-2 rounded-lg bg-white/5 px-3 py-1.5 text-[11px]">
                  {r.ok ? <Check className="h-3.5 w-3.5 shrink-0 text-green-400" /> : <span className="shrink-0 font-bold text-red-400">✗</span>}
                  <span className="font-medium text-neutral-200">{r.packageName}</span>
                  <span className="truncate text-neutral-500">{r.message}</span>
                </div>
              ))}
            </div>
          )}

          <div className="mt-6 border-t border-white/10 pt-4">
            <p className="mb-3 text-[11px] font-medium text-neutral-400">Upload assets for one app</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <input value={pkg} onChange={(e) => setPkg(e.target.value)} placeholder="Package name (com.example.app)" className={inputCls} />
              <input value={versionName} onChange={(e) => setVersionName(e.target.value)} placeholder="Version name (for APK)" className={inputCls} />
              <input value={versionCode} onChange={(e) => setVersionCode(e.target.value)} placeholder="Version code (number)" className={inputCls} />
              <input value={minSdk} onChange={(e) => setMinSdk(e.target.value)} placeholder="Min SDK (optional)" className={inputCls} />
            </div>
            <input
              value={changelog}
              onChange={(e) => setChangelog(e.target.value)}
              placeholder="Changelog (optional)"
              className={`${inputCls} mt-2`}
            />
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-[11px] text-neutral-500">Icon (PNG/JPG/WebP)</span>
                <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setIconFile(e.target.files?.[0] || null)} className={fileCls} />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] text-neutral-500">Feature banner</span>
                <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setFeatureFile(e.target.files?.[0] || null)} className={fileCls} />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] text-neutral-500">Screenshots (multiple)</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  multiple
                  onChange={(e) => setShotFiles([...(e.target.files || [])])}
                  className={fileCls}
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] text-neutral-500">APK file</span>
                <input type="file" accept=".apk" onChange={(e) => setApkFile(e.target.files?.[0] || null)} className={fileCls} />
              </label>
            </div>
            <button
              onClick={uploadAssets}
              className="mt-3 flex h-10 items-center gap-1.5 rounded-xl bg-white px-4 text-xs font-medium text-neutral-900 hover:bg-neutral-200"
            >
              <Upload className="h-3.5 w-3.5" /> Upload app assets
            </button>
            {uploadLog.length > 0 && (
              <div className="mt-3 space-y-1 font-mono text-[11px] leading-5 text-neutral-400">
                {uploadLog.map((line, i) => (
                  <p key={i} className={line.startsWith("✗") ? "text-red-300" : line.startsWith("✓") ? "text-green-300" : ""}>
                    {line}
                  </p>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </GlassCard>
  );
}

function AdsPanel({ adminKey }) {
  const [ads, setAds] = useState([]);
  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [position, setPosition] = useState("home");
  const [active, setActive] = useState(true);
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [imageFile, setImageFile] = useState(null);
  const [busy, setBusy] = useState(false);

  const inputCls =
    "h-10 w-full rounded-xl border border-white/10 bg-white/5 px-3 text-xs text-neutral-200 outline-none focus:border-white/25 [color-scheme:dark]";

  const load = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/admin/ads`, { headers: { "x-admin-key": adminKey } });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.message || `Request failed (${res.status})`);
      setAds(d.ads || []);
    } catch (e) {
      toast({ title: "Could not load ads", description: e.message });
    }
  };

  useEffect(() => {
    if (adminKey) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adminKey]);

  const create = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("title", title);
      fd.append("subtitle", subtitle);
      fd.append("linkUrl", linkUrl);
      fd.append("position", position);
      fd.append("active", active ? "true" : "false");
      if (startsAt) fd.append("startsAt", new Date(startsAt).toISOString());
      if (endsAt) fd.append("endsAt", new Date(endsAt).toISOString());
      if (imageFile) fd.append("image", imageFile);
      const res = await fetch(`${API_BASE}/api/admin/ads`, {
        method: "POST",
        headers: { "x-admin-key": adminKey },
        body: fd,
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.message || `Request failed (${res.status})`);
      toast({ title: "Ad created" });
      setTitle("");
      setSubtitle("");
      setLinkUrl("");
      setStartsAt("");
      setEndsAt("");
      setImageFile(null);
      await load();
    } catch (err) {
      toast({ title: "Could not create ad", description: err.message });
    }
    setBusy(false);
  };

  const toggle = async (ad) => {
    try {
      const res = await fetch(`${API_BASE}/api/admin/ads/${ad.id}`, {
        method: "PUT",
        headers: { "x-admin-key": adminKey, "Content-Type": "application/json" },
        body: JSON.stringify({ active: !ad.active }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.message || `Request failed (${res.status})`);
      setAds((list) => list.map((a) => (a.id === ad.id ? d : a)));
    } catch (e) {
      toast({ title: "Could not update ad", description: e.message });
    }
  };

  const remove = async (ad) => {
    if (!window.confirm(`Delete ad "${ad.title}"?`)) return;
    try {
      const res = await fetch(`${API_BASE}/api/admin/ads/${ad.id}`, {
        method: "DELETE",
        headers: { "x-admin-key": adminKey },
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.message || `Request failed (${res.status})`);
      setAds((list) => list.filter((a) => a.id !== ad.id));
    } catch (e) {
      toast({ title: "Could not delete ad", description: e.message });
    }
  };

  if (!adminKey) return null;

  return (
    <GlassCard className="mb-6">
      <div className="mb-2 flex items-center gap-2">
        <Megaphone className="h-4 w-4 text-amber-400" />
        <h2 className="text-sm font-medium text-neutral-200">Advertisements</h2>
      </div>
      <p className="mb-4 text-[11px] leading-5 text-neutral-500">
        Your own house ads: create one with an image (optional) and a link, choose Home or App page,
        and watch impressions/clicks count here. Pause or delete any ad anytime.
      </p>

      <form onSubmit={create} className="grid gap-2 sm:grid-cols-2">
        <input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ad title" className={inputCls} />
        <input value={subtitle} onChange={(e) => setSubtitle(e.target.value)} placeholder="Subtitle (optional)" className={inputCls} />
        <input required value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} placeholder="Link URL (https://…)" className={`${inputCls} sm:col-span-2`} />
        <select value={position} onChange={(e) => setPosition(e.target.value)} className={inputCls} aria-label="Ad position">
          <option value="home" className="bg-[#141416]">Home page</option>
          <option value="detail" className="bg-[#141416]">App detail page</option>
        </select>
        <label className="flex h-10 items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 text-xs text-neutral-300">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-3.5 w-3.5 rounded border-white/20 bg-transparent" />
          Active now
        </label>
        <input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} className={inputCls} aria-label="Starts at (optional)" />
        <input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} className={inputCls} aria-label="Ends at (optional)" />
        <label className="block sm:col-span-2">
          <span className="mb-1 block text-[11px] text-neutral-500">Ad image (optional, PNG/JPG/WebP)</span>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => setImageFile(e.target.files?.[0] || null)}
            className="block w-full text-xs text-neutral-400 file:mr-2 file:rounded-lg file:border-0 file:bg-white/10 file:px-3 file:py-1.5 file:text-xs file:text-white"
          />
        </label>
        <button
          type="submit"
          disabled={busy}
          className="flex h-10 items-center gap-1.5 rounded-xl bg-white px-4 text-xs font-medium text-neutral-900 hover:bg-neutral-200 disabled:opacity-60 sm:col-span-2"
        >
          <Megaphone className="h-3.5 w-3.5" /> {busy ? "Creating…" : "Create ad"}
        </button>
      </form>

      <div className="mt-4 space-y-2">
        {ads.map((ad) => (
          <div key={ad.id} className="flex items-center gap-3 rounded-xl bg-white/5 px-3 py-2">
            {ad.imageUrl ? (
              <img src={ad.imageUrl} alt="" className="h-12 w-20 shrink-0 rounded-lg object-cover" loading="lazy" />
            ) : (
              <div className="grid h-12 w-20 shrink-0 place-items-center rounded-lg bg-white/10 text-sm font-bold text-neutral-300">
                {(ad.title || "A").charAt(0).toUpperCase()}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium text-neutral-200">{ad.title}</p>
              <p className="truncate text-[11px] text-neutral-500">
                {ad.position} · {ad.impressions} impressions · {ad.clicks} clicks{ad.active ? "" : " · paused"}
              </p>
            </div>
            <button
              onClick={() => toggle(ad)}
              className="shrink-0 rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] text-neutral-300 hover:bg-white/5"
            >
              {ad.active ? "Pause" : "Resume"}
            </button>
            <button onClick={() => remove(ad)} className="shrink-0 text-neutral-600 hover:text-red-400" title="Delete ad">
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
        {ads.length === 0 && <p className="py-4 text-center text-xs text-neutral-600">No ads yet — create your first one above.</p>}
      </div>
    </GlassCard>
  );
}

function ModerationPanel({ adminKey }) {
  const [pending, setPending] = useState([]);
  const [busyPkg, setBusyPkg] = useState("");

  const load = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/admin/apps?status=pending&limit=50`, {
        headers: { "x-admin-key": adminKey },
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.message || `Request failed (${res.status})`);
      setPending(d.items || []);
    } catch (e) {
      toast({ title: "Could not load review queue", description: e.message });
    }
  };

  useEffect(() => {
    if (adminKey) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adminKey]);

  const act = async (app, status) => {
    setBusyPkg(app.packageName);
    try {
      const res = await fetch(`${API_BASE}/api/admin/apps/${encodeURIComponent(app.packageName)}`, {
        method: "PUT",
        headers: { "x-admin-key": adminKey, "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.message || `Request failed (${res.status})`);
      setPending((list) => list.filter((a) => a.packageName !== app.packageName));
      toast({ title: status === "published" ? "App published" : "App rejected" });
    } catch (e) {
      toast({ title: "Could not update app", description: e.message });
    }
    setBusyPkg("");
  };

  if (!adminKey) return null;

  return (
    <GlassCard className="mb-6">
      <div className="mb-2 flex items-center gap-2">
        <Shield className="h-4 w-4 text-amber-400" />
        <h2 className="text-sm font-medium text-neutral-200">Review queue</h2>
        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">{pending.length} pending</span>
      </div>
      <p className="mb-4 text-[11px] leading-5 text-neutral-500">
        Apps submitted by developers appear here first. Approve to publish them in the store, or reject
        (the developer can edit and resubmit).
      </p>
      <div className="space-y-2">
        {pending.map((app) => (
          <div key={app.packageName} className="flex items-center gap-3 rounded-xl bg-white/5 px-3 py-2">
            {app.icon ? (
              <img src={app.icon} alt="" className="h-11 w-11 shrink-0 rounded-[10px] object-cover" loading="lazy" />
            ) : (
              <div className="grid h-11 w-11 shrink-0 place-items-center rounded-[10px] bg-white/10 text-xs font-black text-white">
                {(app.title || "A").slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium text-neutral-100">{app.title}</p>
              <p className="truncate font-mono text-[10px] text-neutral-500">{app.packageName}</p>
              <p className="truncate text-[11px] text-neutral-500">
                by {app.developer || "Unknown"} · {app.latestVersion ? `v${app.latestVersion.versionName}` : "no version yet"}
              </p>
            </div>
            <button
              disabled={busyPkg === app.packageName}
              onClick={() => act(app, "published")}
              className="shrink-0 rounded-lg bg-green-500/20 px-3 py-1.5 text-[11px] font-semibold text-green-300 hover:bg-green-500/30 disabled:opacity-50"
            >
              Approve
            </button>
            <button
              disabled={busyPkg === app.packageName}
              onClick={() => act(app, "rejected")}
              className="shrink-0 rounded-lg border border-red-500/30 px-3 py-1.5 text-[11px] font-medium text-red-300 hover:bg-red-500/10 disabled:opacity-50"
            >
              Reject
            </button>
          </div>
        ))}
        {pending.length === 0 && (
          <p className="py-4 text-center text-xs text-neutral-600">Nothing waiting for review. New developer submissions will appear here.</p>
        )}
      </div>
    </GlassCard>
  );
}

function PremiumGrantCard({ adminKey }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");

  const act = async (premium) => {
    setBusy(true);
    setResult("");
    try {
      const res = await fetch(`${API_BASE}/api/admin/developers/${encodeURIComponent(email.trim())}/premium`, {
        method: "PUT",
        headers: { "x-admin-key": adminKey, "Content-Type": "application/json" },
        body: JSON.stringify({ premium }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.message || `Request failed (${res.status})`);
      setResult(premium ? `${email.trim()} is now Premium ✓` : `${email.trim()} premium removed`);
      toast({ title: premium ? "Premium granted" : "Premium removed" });
    } catch (e) {
      setResult(e.message);
      toast({ title: "Could not update premium", description: e.message });
    }
    setBusy(false);
  };

  if (!adminKey) return null;

  return (
    <GlassCard className="mb-6">
      <div className="mb-2 flex items-center gap-2">
        <Crown className="h-4 w-4 text-amber-400" />
        <h2 className="text-sm font-medium text-neutral-200">Premium ($10)</h2>
      </div>
      <p className="mb-4 text-[11px] leading-5 text-neutral-500">
        Premium developers upload unlimited apps with instant publishing (no review wait). Activate
        someone here after they pay you $10, or revoke anytime. Online checkout (Paystack/Flutterwave)
        plugs in via env keys when configured.
      </p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Developer account email"
          className="h-10 flex-1 rounded-xl border border-white/10 bg-white/5 px-3 text-xs text-neutral-200 outline-none focus:border-white/25"
        />
        <button
          disabled={busy || !email.trim()}
          onClick={() => act(true)}
          className="flex h-10 items-center gap-1.5 rounded-xl bg-white px-4 text-xs font-medium text-neutral-900 hover:bg-neutral-200 disabled:opacity-50"
        >
          <Crown className="h-3.5 w-3.5" /> Grant Premium
        </button>
        <button
          disabled={busy || !email.trim()}
          onClick={() => act(false)}
          className="flex h-10 items-center rounded-xl border border-white/10 px-4 text-xs text-neutral-300 hover:bg-white/5 disabled:opacity-50"
        >
          Remove
        </button>
      </div>
      {result && <p className="mt-2 text-xs text-neutral-400">{result}</p>}
    </GlassCard>
  );
}

export default function Admin() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [user, setUser] = useState(null);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [catalogKey, setCatalogKey] = useState(
    () => import.meta.env.VITE_ADMIN_KEY || sessionStorage.getItem("ss_admin_key") || ""
  );

  useEffect(() => {
    const hasKey = !!catalogKey;
    api.auth.isAuthenticated().then((authed) => {
      if (authed) {
        api.auth.me().then((u) => {
          setUser(u);
          if (isAdminUser(u)) {
            loadStats(u.email);
          } else if (hasKey) {
            loadStats(u.email, true);
          } else {
            setError("You are not authorized to view this page.");
            setLoading(false);
          }
        }).catch(() => {
          if (hasKey) {
            setUser({ email: "admin-key", full_name: "Store Admin", role: "admin" });
            loadStats("admin-key", true);
          } else {
            setError("Please sign in to access the admin dashboard.");
            setLoading(false);
          }
        });
      } else if (hasKey) {
        setUser({ email: "admin-key", full_name: "Store Admin", role: "admin" });
        loadStats("admin-key", true);
      } else {
        setError("Please sign in to access the admin dashboard.");
        setLoading(false);
      }
    }).catch(() => {
      if (hasKey) {
        setUser({ email: "admin-key", full_name: "Store Admin", role: "admin" });
        loadStats("admin-key", true);
      } else {
        setError("Please sign in to access the admin dashboard.");
        setLoading(false);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadStats = async (email, quiet = false) => {
    try {
      const res = await fetch(`${API_BASE}/api/admin/stats`, {
        headers: catalogKey ? { "x-admin-key": catalogKey } : {},
        credentials: catalogKey ? "omit" : "include",
      });
      if (!res.ok) throw new Error(`Admin stats failed (${res.status})`);
      setData(await res.json());
    } catch (e) {
      if (!quiet) setError(e.message || "Failed to load admin data.");
    }
    setLoading(false);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#08080a] text-neutral-100">
        <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
        <div className="flex min-h-screen items-center justify-center md:pl-72">
          <div className="w-8 h-8 border-4 border-neutral-700 border-t-neutral-300 rounded-full animate-spin" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-[#08080a] text-neutral-100">
        <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
        <div className="flex min-h-screen flex-col items-center justify-center gap-4 md:pl-72">
          <div className="grid h-16 w-16 place-items-center rounded-2xl bg-red-500/10">
            <AlertCircle className="h-8 w-8 text-red-400" />
          </div>
          <p className="text-sm text-neutral-400">{error}</p>
          <Link to="/" className="rounded-xl bg-white px-4 py-2 text-sm font-medium text-neutral-900 hover:bg-neutral-200">
            Back to store
          </Link>
        </div>
      </div>
    );
  }

  const stats = data?.stats || {};
  const statCards = [
    { label: "Total Users", value: stats.totalUsers, icon: Users, color: "text-blue-400" },
    { label: "Conversations", value: stats.totalConversations, icon: MessageSquare, color: "text-emerald-400" },
    { label: "Messages", value: stats.totalMessages, icon: Activity, color: "text-violet-400" },
    { label: "Code Files", value: stats.totalCodeFiles, icon: Code2, color: "text-amber-400" },
    { label: "Feedback", value: stats.totalFeedback, icon: Star, color: "text-pink-400" },
  ];

  // Chart data
  const barData = [
    { name: "Users", value: stats.totalUsers || 0 },
    { name: "Convos", value: stats.totalConversations || 0 },
    { name: "Messages", value: stats.totalMessages || 0 },
    { name: "Code Files", value: stats.totalCodeFiles || 0 },
    { name: "Feedback", value: stats.totalFeedback || 0 },
  ];

  const pieData = [
    { name: "Conversations", value: stats.totalConversations || 0 },
    { name: "Messages", value: stats.totalMessages || 0 },
    { name: "Code Files", value: stats.totalCodeFiles || 0 },
    { name: "Feedback", value: stats.totalFeedback || 0 },
  ];

  const areaData = (data?.users || []).map((u, i) => ({
    name: `U${i + 1}`,
    users: i + 1,
  }));

  return (
    <div className="min-h-screen bg-[#08080a] text-neutral-100">
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />

      <div className="md:pl-72">
        <header className="flex items-center gap-3 border-b border-white/10 bg-white/[0.02] px-5 py-4 backdrop-blur-xl md:hidden">
          <button onClick={() => setSidebarOpen(true)}>
            <Menu className="h-5 w-5 text-neutral-400" />
          </button>
          <span className="flex items-center gap-2 font-display tracking-tight">
            <Shield className="h-4 w-4 text-violet-400" /> Admin
          </span>
        </header>

        <div className="mx-auto max-w-6xl px-4 py-6 md:px-6 md:py-8">
          <div className="pointer-events-none fixed inset-0 -z-10 bg-gradient-to-br from-violet-500/[0.04] via-transparent to-blue-500/[0.03]" />

          <div className="mb-6 flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-2xl bg-violet-500/20 backdrop-blur-xl">
              <Shield className="h-5 w-5 text-violet-300" />
            </div>
            <div>
              <h1 className="font-display text-xl tracking-tight md:text-2xl">Admin Dashboard</h1>
              <p className="text-xs text-neutral-500">System overview, charts, users & feedback</p>
            </div>
          </div>

          <AppDownloadCard />

          <BulkAppsCard
            adminKey={catalogKey}
            onKeyChange={(k) => {
              setCatalogKey(k);
              try { sessionStorage.setItem("ss_admin_key", k); } catch { /* ignore */ }
            }}
          />

          <AdsPanel adminKey={catalogKey} />

          <ModerationPanel adminKey={catalogKey} />

          <PremiumGrantCard adminKey={catalogKey} />

          {/* Stat cards */}
          <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {statCards.map((s) => (
              <GlassCard key={s.label} className="p-4">
                <div className="mb-2 flex items-center justify-between">
                  <s.icon className={`h-4 w-4 ${s.color}`} />
                </div>
                <p className="text-xl font-bold text-white md:text-2xl">{s.value}</p>
                <p className="text-xs text-neutral-500">{s.label}</p>
              </GlassCard>
            ))}
          </div>

          {/* Charts */}
          <div className="mb-6 grid gap-4 lg:grid-cols-2">
            <GlassCard>
              <div className="mb-4 flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-violet-400" />
                <h2 className="text-sm font-medium text-neutral-200">Overview</h2>
              </div>
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={barData}>
                  <XAxis dataKey="name" stroke="#525252" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis stroke="#525252" fontSize={11} tickLine={false} axisLine={false} />
                  <Tooltip
                    contentStyle={{ background: "#1a1a1c", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 12, fontSize: 12 }}
                    labelStyle={{ color: "#a3a3a3" }}
                  />
                  <Bar dataKey="value" fill="#8b5cf6" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </GlassCard>

            <GlassCard>
              <div className="mb-4 flex items-center gap-2">
                <Activity className="h-4 w-4 text-emerald-400" />
                <h2 className="text-sm font-medium text-neutral-200">Distribution</h2>
              </div>
              <ResponsiveContainer width="100%" height={220}>
                <PieChart>
                  <Pie data={pieData} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={70} innerRadius={40}>
                    {pieData.map((_, i) => (
                      <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{ background: "#1a1a1c", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 12, fontSize: 12 }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </GlassCard>
          </div>

          <div className="mb-6">
            <GlassCard>
              <div className="mb-4 flex items-center gap-2">
                <Users className="h-4 w-4 text-blue-400" />
                <h2 className="text-sm font-medium text-neutral-200">User Growth</h2>
              </div>
              <ResponsiveContainer width="100%" height={180}>
                <AreaChart data={areaData}>
                  <defs>
                    <linearGradient id="userGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#3b82f6" stopOpacity={0.4} />
                      <stop offset="100%" stopColor="#3b82f6" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
                  <XAxis dataKey="name" stroke="#525252" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis stroke="#525252" fontSize={11} tickLine={false} axisLine={false} />
                  <Tooltip
                    contentStyle={{ background: "#1a1a1c", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 12, fontSize: 12 }}
                  />
                  <Area type="monotone" dataKey="users" stroke="#3b82f6" strokeWidth={2} fill="url(#userGrad)" />
                </AreaChart>
              </ResponsiveContainer>
            </GlassCard>
          </div>

          {/* Users table */}
          <div className="mb-6">
            <GlassCard className="p-0">
              <div className="border-b border-white/10 px-5 py-3">
                <h2 className="text-sm font-medium text-neutral-200">All Users</h2>
              </div>
              <div className="divide-y divide-white/5">
                {data?.users?.map((u) => (
                  <div key={u.id} className="flex items-center gap-3 px-5 py-3">
                    <div className="grid h-8 w-8 place-items-center rounded-full bg-white/10 text-xs text-neutral-300">
                      {(u.email || "?")[0].toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-neutral-200">{u.full_name || "Unknown"}</p>
                      <p className="truncate text-xs text-neutral-500">{u.email}</p>
                    </div>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] ${u.role === "admin" ? "bg-violet-500/20 text-violet-300" : "bg-white/5 text-neutral-400"}`}>
                      {u.role || "user"}
                    </span>
                  </div>
                ))}
                {(!data?.users || data.users.length === 0) && (
                  <p className="px-5 py-8 text-center text-sm text-neutral-600">No users found.</p>
                )}
              </div>
            </GlassCard>
          </div>

          {/* Feedback */}
          <GlassCard className="p-0">
            <div className="border-b border-white/10 px-5 py-3">
              <h2 className="text-sm font-medium text-neutral-200">Feedback Reports</h2>
            </div>
            <div className="divide-y divide-white/5">
              {data?.feedback?.map((f) => (
                <div key={f.id} className="px-5 py-3">
                  <div className="flex items-center gap-2">
                    <span className={`text-xs ${f.vote === "up" ? "text-green-400" : "text-red-400"}`}>
                      {f.vote === "up" ? "👍" : "👎"}
                    </span>
                    <span className="text-xs text-neutral-400">Rating: {f.rating}/5</span>
                    <span className="ml-auto text-[10px] text-neutral-600">
                      {f.created_date ? new Date(f.created_date).toLocaleDateString() : "—"}
                    </span>
                  </div>
                  {f.improvement && (
                    <p className="mt-1 text-xs text-neutral-400">"{f.improvement}"</p>
                  )}
                </div>
              ))}
              {(!data?.feedback || data.feedback.length === 0) && (
                <p className="px-5 py-8 text-center text-sm text-neutral-600">No feedback yet.</p>
              )}
            </div>
          </GlassCard>
        </div>
      </div>
    </div>
  );
}