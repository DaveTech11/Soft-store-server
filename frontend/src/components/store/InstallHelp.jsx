import React from "react";
import { X, Download, ShieldCheck } from "lucide-react";
import { platform } from "@/lib/install";

// Bottom sheet shown after Install/Update is tapped on a phone. A website
// can start the APK download, but Android always asks the person to confirm
// the install — this sheet walks them through exactly what happens next.
export default function InstallHelp({ open, onClose, appName = "this app", isUpdate = false }) {
  if (!open) return null;
  const p = platform();
  const verb = isUpdate ? "update" : "install";

  return (
    <div className="fixed inset-0 z-[90]" role="dialog" aria-modal="true" aria-label={`How to ${verb}`}>
      <button aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/70 backdrop-blur-sm" />
      <div className="absolute inset-x-0 bottom-0 mx-auto max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-white/10 bg-[#141416] p-5 pb-8 text-white shadow-2xl">
        <div className="mb-1 flex items-start justify-between gap-3">
          <h3 className="text-base font-semibold">
            {isUpdate ? "Update" : "Install"} {appName}
          </h3>
          <button onClick={onClose} aria-label="Close" className="rounded-full p-1.5 text-neutral-400 hover:bg-white/10 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        {p === "android" && (
          <>
            <p className="text-sm text-neutral-400">
              Your download has started. Finishing the {verb} takes about 20 seconds:
            </p>
            <ol className="mt-4 space-y-3 text-sm leading-6 text-neutral-200">
              <li className="flex gap-3">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white/10 text-xs font-semibold">1</span>
                <span>When the download finishes, tap the APK in your notifications, or open it from your <strong>Downloads</strong> folder.</span>
              </li>
              <li className="flex gap-3">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white/10 text-xs font-semibold">2</span>
                <span>If Android blocks it, tap <strong>Settings</strong>, then turn on <strong>Allow from this source</strong> for your browser, and go back. Android only lets the phone's owner confirm installs — no website can install silently.</span>
              </li>
              <li className="flex gap-3">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white/10 text-xs font-semibold">3</span>
                <span>Tap <strong>Install</strong> (or <strong>Update</strong>). {isUpdate ? "Your data stays in place." : "Play Store apps work the same way when sideloaded."} Done — the app opens from your home screen.</span>
              </li>
            </ol>
            <p className="mt-4 flex items-start gap-2 rounded-2xl bg-white/[0.04] p-3 text-xs leading-5 text-neutral-400">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-green-400" />
              Only install APKs from Soft Store you recognise. If a download looks wrong, delete it instead of installing.
            </p>
          </>
        )}

        {p === "ios" && (
          <p className="text-sm leading-6 text-neutral-300">
            Android apps can't install on iPhone. You can still browse Soft Store here, and add it to
            your Home Screen from the Share menu → <strong>Add to Home Screen</strong> so it opens like an app.
          </p>
        )}

        {p === "desktop" && (
          <p className="text-sm leading-6 text-neutral-300">
            The APK downloaded to this computer. Move it to your Android phone (USB, Nearby Share, or
            cloud drive), open it there, and tap <strong>Install</strong>.
          </p>
        )}

        {p === "mobile" && p !== "android" && p !== "ios" && (
          <p className="text-sm leading-6 text-neutral-300">
            Your download has started. Open the downloaded file and follow your phone's install prompts.
          </p>
        )}

        <button
          onClick={onClose}
          className="mt-5 flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[#a8c7fa] text-sm font-semibold text-[#062e6f] transition hover:brightness-110"
        >
          <Download className="h-4 w-4" /> Got it
        </button>
      </div>
    </div>
  );
}
