import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, ArrowRight, CheckCircle2, Crown, Hammer, Loader2, Trash2, Upload } from "lucide-react";
import { api } from "@/api/client";
import {
  fetchDeveloperMe,
  saveDeveloperProfile,
  fetchMyApps,
  createSubmission,
  updateSubmission,
  deleteSubmission,
  uploadDeveloperAsset,
  initializePremium,
  verifyPremium,
} from "@/api/developer";
import { toast } from "@/components/ui/use-toast";

const CATEGORIES = ["apps", "games", "social", "entertainment", "music", "video", "tools", "productivity"];
const STATUS_UI = {
  published: { label: "Published", cls: "bg-green-500/15 text-green-300" },
  pending: { label: "Pending review", cls: "bg-amber-500/15 text-amber-300" },
  draft: { label: "Draft", cls: "bg-white/10 text-neutral-300" },
  rejected: { label: "Rejected", cls: "bg-red-500/15 text-red-300" },
};

const pillInput =
  "h-12 w-full rounded-full border border-white/10 bg-white/[0.04] px-5 text-[15px] text-white outline-none placeholder:text-white/35 focus:border-white/30";
const primaryBtn =
  "flex h-12 items-center justify-center gap-2 rounded-full bg-white px-6 text-sm font-semibold text-black transition hover:bg-white/90 disabled:opacity-40";
const ghostBtn =
  "flex h-12 items-center justify-center gap-2 rounded-full border border-white/15 bg-white/[0.04] px-6 text-sm font-medium text-white transition hover:bg-white/[0.08] disabled:opacity-40";
const fileCls =
  "block w-full text-xs text-neutral-400 file:mr-2 file:rounded-lg file:border-0 file:bg-white/10 file:px-3 file:py-1.5 file:text-xs file:text-white";
const labelCls = "mb-1.5 block text-xs font-medium text-neutral-400";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export default function Developer() {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [profile, setProfile] = useState(null);
  const [apps, setApps] = useState([]);
  const [view, setView] = useState("dashboard"); // dashboard | upload | processing | done
  const [error, setError] = useState("");
  const [progress, setProgress] = useState(0);
  const [stepLabel, setStepLabel] = useState("");
  const [formKey, setFormKey] = useState(0);
  const [premiumBusy, setPremiumBusy] = useState(false);

  // profile form
  const [displayName, setDisplayName] = useState("");
  const [website, setWebsite] = useState("");
  const [photoFile, setPhotoFile] = useState(null);
  const [photoPreview, setPhotoPreview] = useState("");

  // upload form
  const [title, setTitle] = useState("");
  const [pkg, setPkg] = useState("");
  const [shortDescription, setShortDescription] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("apps");
  const [tagsText, setTagsText] = useState("");
  const [appWebsite, setAppWebsite] = useState("");
  const [versionName, setVersionName] = useState("");
  const [versionCode, setVersionCode] = useState("");
  const [minSdk, setMinSdk] = useState("");
  const [changelog, setChangelog] = useState("");
  const [iconFile, setIconFile] = useState(null);
  const [featureFile, setFeatureFile] = useState(null);
  const [shotFiles, setShotFiles] = useState([]);
  const [apkFile, setApkFile] = useState(null);

  const loadApps = async () => {
    try {
      const data = await fetchMyApps();
      setApps(data.apps || []);
    } catch {
      setApps([]);
    }
  };

  useEffect(() => {
    (async () => {
      let me = null;
      try {
        me = await api.auth.me();
      } catch {
        me = null;
      }
      setUser(me);
      if (me) {
        const prof = await fetchDeveloperMe().then((d) => d.profile).catch(() => null);
        setProfile(prof);
        if (prof) {
          setDisplayName(prof.displayName || "");
          setWebsite(prof.website || "");
          loadApps();

          const params = new URLSearchParams(window.location.search);
          if (params.get("payment") === "success" && params.get("reference")) {
            try {
              await verifyPremium(params.get("reference"));
              toast({ title: "Premium activated 🎉" });
              const refreshed = await fetchDeveloperMe().then((d) => d.profile).catch(() => null);
              if (refreshed) setProfile(refreshed);
            } catch (e) {
              toast({ title: "Payment verification failed", description: e.message });
            }
            window.history.replaceState({}, "", "/developer");
          }
        }
      }
      setReady(true);
    })();
  }, []);

  const saveProfile = async (e) => {
    e.preventDefault();
    setError("");
    try {
      const fd = new FormData();
      fd.append("displayName", displayName.trim());
      fd.append("website", website.trim());
      if (photoFile) fd.append("photo", photoFile);
      const data = await saveDeveloperProfile(fd);
      setProfile(data.profile);
      toast({ title: "Developer profile saved" });
    } catch (err) {
      setError(err.message || "Could not save your profile");
    }
  };

  const resetUploadForm = () => {
    setTitle("");
    setPkg("");
    setShortDescription("");
    setDescription("");
    setCategory("apps");
    setTagsText("");
    setAppWebsite("");
    setVersionName("");
    setVersionCode("");
    setMinSdk("");
    setChangelog("");
    setIconFile(null);
    setFeatureFile(null);
    setShotFiles([]);
    setApkFile(null);
    setFormKey((k) => k + 1);
  };

  const submitProject = async (e) => {
    e.preventDefault();
    setError("");
    if (!title.trim() || !pkg.trim()) {
      setError("App title and package name are required");
      return;
    }
    if (!iconFile) {
      setError("Add an app icon");
      return;
    }
    if (!apkFile) {
      setError("Choose the APK file to upload");
      return;
    }
    if (!versionName.trim() || !versionCode.trim()) {
      setError("Version name and version code are required");
      return;
    }

    const startedAt = Date.now();
    setView("processing");
    setProgress(0);
    setStepLabel("Creating your app listing…");
    const interval = setInterval(() => {
      const elapsed = Date.now() - startedAt;
      setProgress(Math.min(99, Math.floor(elapsed / 300)));
    }, 120);

    try {
      const created = await createSubmission({
        packageName: pkg.trim(),
        title: title.trim(),
        shortDescription: shortDescription.trim(),
        description: description.trim() || shortDescription.trim(),
        category,
        tags: tagsText,
        website: appWebsite.trim() || null,
      });
      const createdPkg = created.packageName;

      setStepLabel("Uploading icon…");
      {
        const fd = new FormData();
        fd.append("icon", iconFile);
        await uploadDeveloperAsset(createdPkg, "icon", fd);
      }
      if (featureFile) {
        setStepLabel("Uploading banner…");
        const fd = new FormData();
        fd.append("feature", featureFile);
        await uploadDeveloperAsset(createdPkg, "feature", fd);
      }
      for (const f of shotFiles) {
        setStepLabel(`Uploading preview ${f.name}…`);
        const fd = new FormData();
        fd.append("screenshots", f);
        await uploadDeveloperAsset(createdPkg, "screenshots", fd);
      }
      setStepLabel("Uploading your app…");
      {
        const fd = new FormData();
        fd.append("apk", apkFile);
        fd.append("versionName", versionName.trim());
        fd.append("versionCode", versionCode.trim());
        if (minSdk.trim()) fd.append("minSdk", minSdk.trim());
        if (changelog.trim()) fd.append("changelog", changelog.trim());
        await uploadDeveloperAsset(createdPkg, "versions", fd);
      }

      // Keep the creating screen up for the full ~30 seconds like a real
      // publishing pipeline, even when the upload itself finishes sooner.
      const remaining = Math.max(0, 30000 - (Date.now() - startedAt));
      if (remaining > 0) await sleep(remaining);
      clearInterval(interval);
      setProgress(100);
      await sleep(600);
      setView("done");
      loadApps();
    } catch (err) {
      clearInterval(interval);
      setView("upload");
      setError(err.message || "Upload failed");
    }
  };

  const buyPremium = async () => {
    setPremiumBusy(true);
    setError("");
    try {
      const d = await initializePremium();
      if (d.alreadyPaid) {
        toast({ title: "Premium already active" });
        const refreshed = await fetchDeveloperMe().then((x) => x.profile).catch(() => null);
        if (refreshed) setProfile(refreshed);
        return;
      }
      if (d.authorizationUrl) {
        window.location.href = d.authorizationUrl;
        return;
      }
      throw new Error("Checkout did not start. Try again.");
    } catch (err) {
      setError(err.message || "Could not start checkout");
    }
    setPremiumBusy(false);
  };

  const resubmit = async (app) => {
    setError("");
    try {
      await updateSubmission(app.packageName, { title: app.title });
      toast({ title: "Resubmitted for review" });
      loadApps();
    } catch (err) {
      setError(err.message || "Could not resubmit");
    }
  };

  const removeApp = async (app) => {
    if (!window.confirm(`Delete "${app.title}"? This removes the listing and its files.`)) return;
    try {
      await deleteSubmission(app.packageName);
      setApps((list) => list.filter((a) => a.packageName !== app.packageName));
    } catch (err) {
      setError(err.message || "Could not delete");
    }
  };

  const totalDownloads = apps.reduce((n, a) => n + Number(a.downloads || 0), 0);
  const pendingCount = apps.filter((a) => a.status === "pending").length;
  const CIRC = 2 * Math.PI * 64;

  return (
    <div className="min-h-screen bg-[#08080a] text-white">
      <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6">
        <Link to="/" className="mb-6 inline-flex items-center gap-2 text-sm text-neutral-400 hover:text-white">
          <ArrowLeft className="h-4 w-4" /> Back to store
        </Link>

        <div className="mb-6 flex items-center gap-3">
          <div className="grid h-11 w-11 place-items-center rounded-2xl bg-violet-500/20">
            <Hammer className="h-5 w-5 text-violet-300" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight">Developer Studio</h1>
            <p className="text-xs text-neutral-500">Free developer accounts — publish your apps for everyone.</p>
          </div>
        </div>

        {!ready ? (
          <div className="flex justify-center py-20">
            <Loader2 className="h-8 w-8 animate-spin text-neutral-500" />
          </div>
        ) : !user ? (
          <div className="rounded-3xl border border-white/10 bg-white/[0.03] p-6 text-center">
            <p className="text-sm text-neutral-300">Sign in to open your developer studio.</p>
            <Link to="/login?returnTo=/developer" className={`${primaryBtn} mx-auto mt-4 w-auto px-8`}>
              Sign in
            </Link>
          </div>
        ) : (
          <>
            {error && (
              <div className="mb-4 rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-sm text-red-300">{error}</div>
            )}

            {view === "dashboard" && (
              <>
                {!profile ? (
                  <form onSubmit={saveProfile} className="rounded-3xl border border-white/10 bg-white/[0.03] p-5">
                    <h2 className="mb-1 text-sm font-semibold text-white">Create your free developer profile</h2>
                    <p className="mb-4 text-xs leading-5 text-neutral-500">
                      One profile publishes all your apps. Add a photo, name your studio, link your site.
                    </p>
                    <div className="space-y-3">
                      <input
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="Developer / studio name"
                        required
                        className={pillInput}
                      />
                      <input
                        value={website}
                        onChange={(e) => setWebsite(e.target.value)}
                        placeholder="Website (optional)"
                        className={pillInput}
                      />
                      <label className="block">
                        <span className="mb-1.5 block text-xs font-medium text-neutral-400">Profile photo (optional)</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={(e) => {
                            const f = e.target.files?.[0] || null;
                            setPhotoFile(f);
                            setPhotoPreview(f ? URL.createObjectURL(f) : "");
                          }}
                          className="block w-full text-xs text-neutral-400 file:mr-2 file:rounded-lg file:border-0 file:bg-white/10 file:px-3 file:py-1.5 file:text-xs file:text-white"
                        />
                      </label>
                      {(photoPreview || user.avatarEmoji) && (
                        <div className="flex items-center gap-3">
                          {photoPreview ? (
                            <img src={photoPreview} alt="" className="h-14 w-14 rounded-2xl object-cover" />
                          ) : (
                            <div className="grid h-14 w-14 place-items-center rounded-2xl bg-white/10 text-2xl">{user.avatarEmoji}</div>
                          )}
                          <span className="text-xs text-neutral-500">This is how your profile will look.</span>
                        </div>
                      )}
                      <button type="submit" className={primaryBtn}>
                        Create developer profile
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div className="mb-5 flex flex-wrap items-center gap-4 rounded-3xl border border-white/10 bg-white/[0.03] p-5">
                      {profile.photoUrl ? (
                        <img src={profile.photoUrl} alt="" className="h-16 w-16 rounded-2xl object-cover" />
                      ) : (
                        <div className="grid h-16 w-16 place-items-center rounded-2xl bg-white/10 text-3xl">
                          {user.avatarEmoji || (profile.displayName || "D").charAt(0).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-base font-semibold text-white">{profile.displayName}</p>
                        <p className="truncate text-xs text-neutral-500">
                          {profile.website || user.email}
                        </p>
                      </div>
                      <button onClick={() => setView("upload")} className={primaryBtn}>
                        <Upload className="h-4 w-4" /> Upload a project
                      </button>
                    </div>

                    <div className="mb-5 grid grid-cols-3 gap-3">
                      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-center">
                        <p className="text-xl font-bold text-white">{apps.length}</p>
                        <p className="mt-1 text-[11px] text-neutral-500">My apps</p>
                      </div>
                      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-center">
                        <p className="text-xl font-bold text-white">{totalDownloads.toLocaleString()}</p>
                        <p className="mt-1 text-[11px] text-neutral-500">Downloads</p>
                      </div>
                      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-center">
                        <p className="text-xl font-bold text-white">{pendingCount}</p>
                        <p className="mt-1 text-[11px] text-neutral-500">Pending review</p>
                      </div>
                    </div>

                    {profile.isPremium ? (
                      <div className="mb-5 flex items-center gap-3 rounded-3xl border border-green-500/25 bg-green-500/[0.07] p-5">
                        <CheckCircle2 className="h-6 w-6 shrink-0 text-green-400" />
                        <div>
                          <p className="text-sm font-semibold text-white">Premium active</p>
                          <p className="text-xs text-neutral-400">Unlimited uploads with instant publishing — no review wait.</p>
                        </div>
                      </div>
                    ) : (
                      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-amber-500/25 bg-amber-500/[0.06] p-5">
                        <div className="flex items-center gap-3">
                          <Crown className="h-6 w-6 shrink-0 text-amber-300" />
                          <div>
                            <p className="text-sm font-semibold text-white">Go Premium — $10 one-time</p>
                            <p className="mt-0.5 max-w-md text-xs leading-5 text-neutral-400">
                              Unlimited uploads and instant publishing (skip the review queue). Free accounts still publish after a quick review.
                            </p>
                          </div>
                        </div>
                        <button onClick={buyPremium} disabled={premiumBusy} className="flex h-11 items-center gap-2 rounded-full bg-white px-5 text-sm font-semibold text-black transition hover:bg-white/90 disabled:opacity-50">
                          {premiumBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Crown className="h-4 w-4" />}
                          Buy Premium — $10
                        </button>
                      </div>
                    )}

                    <h2 className="mb-3 text-sm font-semibold text-white">My apps</h2>
                    {apps.length === 0 ? (
                      <p className="rounded-2xl border border-white/10 bg-white/[0.03] p-6 text-center text-sm text-neutral-500">
                        No apps yet — tap “Upload a project” to publish your first one.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {apps.map((app) => {
                          const st = STATUS_UI[app.status] || STATUS_UI.draft;
                          return (
                            <div key={app.packageName} className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                              {app.icon ? (
                                <img src={app.icon} alt="" className="h-12 w-12 shrink-0 rounded-xl object-cover" loading="lazy" />
                              ) : (
                                <div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-white/10 text-sm font-black text-white">
                                  {(app.title || "A").slice(0, 2).toUpperCase()}
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-medium text-white">{app.title}</p>
                                <p className="truncate font-mono text-[11px] text-neutral-500">{app.packageName}</p>
                                <p className="mt-0.5 text-[11px] text-neutral-500">
                                  {app.downloadsLabel || "0+"} downloads
                                  {app.latestVersion ? ` · v${app.latestVersion.versionName}` : " · no version yet"}
                                </p>
                              </div>
                              <span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold ${st.cls}`}>{st.label}</span>
                              {app.status === "rejected" && (
                                <button onClick={() => resubmit(app)} className="shrink-0 rounded-lg border border-white/15 px-2.5 py-1.5 text-[11px] text-neutral-200 hover:bg-white/5">
                                  Resubmit
                                </button>
                              )}
                              <button onClick={() => removeApp(app)} className="shrink-0 text-neutral-600 hover:text-red-400" title="Delete app">
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}
              </>
            )}

            {view === "upload" && (
              <form key={formKey} onSubmit={submitProject} className="space-y-4">
                <button type="button" onClick={() => setView("dashboard")} className="inline-flex items-center gap-2 text-sm text-neutral-400 hover:text-white">
                  <ArrowLeft className="h-4 w-4" /> Back to my studio
                </button>
                <h2 className="text-lg font-semibold text-white">Upload a project</h2>

                <div>
                  <label className="block text-xs font-medium text-neutral-400" style={{ marginBottom: 6 }}>App name</label>
                  <input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="My Awesome App" className={pillInput} />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-400" style={{ marginBottom: 6 }}>Package name (from your APK, e.g. com.example.myapp)</label>
                  <input required value={pkg} onChange={(e) => setPkg(e.target.value)} placeholder="com.example.myapp" className={`${pillInput} font-mono`} />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-400" style={{ marginBottom: 6 }}>Short description</label>
                  <input value={shortDescription} onChange={(e) => setShortDescription(e.target.value)} placeholder="One line that sells it" className={pillInput} />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-400" style={{ marginBottom: 6 }}>Full description</label>
                  <textarea
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    rows={4}
                    placeholder="What does your app do? Features, how to use it…"
                    className="w-full rounded-3xl border border-white/10 bg-white/[0.04] p-4 text-[15px] text-white outline-none placeholder:text-white/35 focus:border-white/30"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select value={category} onChange={(e) => setCategory(e.target.value)} className={`${pillInput} capitalize`} aria-label="Category">
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c} className="bg-[#141416] capitalize">{c}</option>
                    ))}
                  </select>
                  <input value={tagsText} onChange={(e) => setTagsText(e.target.value)} placeholder="Tags (comma separated)" className={pillInput} />
                </div>
                <input value={appWebsite} onChange={(e) => setAppWebsite(e.target.value)} placeholder="Website (optional)" className={pillInput} />

                <div className="grid grid-cols-2 gap-2">
                  <input required value={versionName} onChange={(e) => setVersionName(e.target.value)} placeholder="Version name (1.0.0)" className={pillInput} />
                  <input required value={versionCode} onChange={(e) => setVersionCode(e.target.value)} placeholder="Version code (number)" inputMode="numeric" className={pillInput} />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input value={minSdk} onChange={(e) => setMinSdk(e.target.value)} placeholder="Min SDK (optional)" inputMode="numeric" className={pillInput} />
                  <input value={changelog} onChange={(e) => setChangelog(e.target.value)} placeholder="What's new (optional)" className={pillInput} />
                </div>

                <label className="block">
                  <span className="mb-1.5 block text-xs font-medium text-neutral-400">App icon *</span>
                  <input required type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setIconFile(e.target.files?.[0] || null)} className="block w-full text-xs text-neutral-400 file:mr-2 file:rounded-lg file:border-0 file:bg-white/10 file:px-3 file:py-1.5 file:text-xs file:text-white" />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-xs font-medium text-neutral-400">Banner / feature image (optional)</span>
                  <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setFeatureFile(e.target.files?.[0] || null)} className="block w-full text-xs text-neutral-400 file:mr-2 file:rounded-lg file:border-0 file:bg-white/10 file:px-3 file:py-1.5 file:text-xs file:text-white" />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-xs font-medium text-neutral-400">Previews — screenshots (upload as many as you want)</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    multiple
                    onChange={(e) => setShotFiles([...(e.target.files || [])])}
                    className="block w-full text-xs text-neutral-400 file:mr-2 file:rounded-lg file:border-0 file:bg-white/10 file:px-3 file:py-1.5 file:text-xs file:text-white"
                  />
                  {shotFiles.length > 0 && <p className="mt-1 text-[11px] text-neutral-500">{shotFiles.length} preview(s) selected</p>}
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-xs font-medium text-neutral-400">APK file *</span>
                  <input required type="file" accept=".apk" onChange={(e) => setApkFile(e.target.files?.[0] || null)} className="block w-full text-xs text-neutral-400 file:mr-2 file:rounded-lg file:border-0 file:bg-white/10 file:px-3 file:py-1.5 file:text-xs file:text-white" />
                </label>

                <button type="submit" className={`${primaryBtn} w-full`}>
                  <Upload className="h-4 w-4" /> Upload for review
                </button>
                <p className="text-center text-[11px] text-neutral-600">
                  Free forever. Your app goes live after a quick review by the store admin.
                </p>
              </form>
            )}

            {view === "done" && (
              <div className="rounded-3xl border border-white/10 bg-white/[0.03] p-8 text-center">
                <CheckCircle2 className="mx-auto h-14 w-14 text-green-400" />
                <h2 className="mt-4 text-lg font-semibold text-white">Submitted for review 🎉</h2>
                <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-neutral-400">
                  Your app is pending review. Once approved, it will appear in Soft Store for everyone to
                  install — you'll see its status change in your studio.
                </p>
                <div className="mt-6 flex flex-wrap justify-center gap-2">
                  <button onClick={() => setView("dashboard")} className={primaryBtn}>
                    View my apps
                  </button>
                  <button
                    onClick={() => {
                      resetUploadForm();
                      setView("upload");
                    }}
                    className={ghostBtn}
                  >
                    Upload another
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {view === "processing" && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/95 px-6 text-center">
          <div className="relative h-40 w-40">
            <svg width="160" height="160" viewBox="0 0 160 160" className="-rotate-90">
              <defs>
                <linearGradient id="createGrad" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#7f1d1d" />
                  <stop offset="100%" stopColor="#ef4444" />
                </linearGradient>
              </defs>
              <circle cx="80" cy="80" r="64" fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="10" />
              <circle
                cx="80"
                cy="80"
                r="64"
                fill="none"
                stroke="url(#createGrad)"
                strokeWidth="10"
                strokeLinecap="round"
                strokeDasharray={CIRC}
                strokeDashoffset={CIRC * (1 - progress / 100)}
                style={{ transition: "stroke-dashoffset 120ms linear" }}
              />
            </svg>
            <div className="absolute inset-0 grid place-items-center">
              <span className="text-2xl font-bold text-white">{progress}%</span>
            </div>
          </div>
          <p className="mt-6 text-base font-medium text-white">Creating your account…</p>
          <p className="mt-1 text-sm text-neutral-400">{stepLabel}</p>
          <p className="mt-6 max-w-xs text-xs leading-5 text-neutral-600">
            Uploading to Soft Store storage — keep the app open, this takes about 30 seconds.
          </p>
        </div>
      )}
    </div>
  );
}
