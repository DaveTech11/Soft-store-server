import React from "react";
export const SETTINGS_NAV = [
  { key: "general", label: "General" },
  { key: "notifications", label: "Notifications" },
  { key: "downloads", label: "Downloads & updates" },
  { key: "personalization", label: "Appearance & personalization" },
  { key: "storage", label: "Storage" },
  { key: "developer", label: "Developer account" },
  { key: "about", label: "About" },
  { key: "privacy", label: "Privacy" },
];
export default function SettingsNav({ activeNav, onSelect, search = "" }) {
  return SETTINGS_NAV.filter(n => n.label.toLowerCase().includes(search.toLowerCase())).map(n =>
    <button key={n.key} onClick={() => onSelect(n.key)} className={`block w-full rounded-lg px-3 py-2 text-left text-xs ${activeNav === n.key ? "bg-white/10 text-white" : "text-neutral-500"}`}>{n.label}</button>
  );
}
