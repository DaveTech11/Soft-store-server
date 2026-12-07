import React, { useEffect, useRef, useState } from "react";
import { fetchAds, trackAd } from "@/api/store";

// House-ad slot: renders admin-created promos for this position, or nothing
// when no ad is active. Impressions count once per mount, clicks on tap.
export default function AdBanner({ position = "home" }) {
  const [ads, setAds] = useState([]);
  const fired = useRef(false);

  useEffect(() => {
    if (fired.current) return;
    fired.current = true;
    fetchAds(position)
      .then((d) => {
        const list = d.ads || [];
        setAds(list);
        list.forEach((a) => trackAd(a.id, "impression"));
      })
      .catch(() => {});
  }, [position]);

  if (!ads.length) return null;

  const open = (ad) => {
    trackAd(ad.id, "click");
    if (ad.linkUrl) window.open(ad.linkUrl, "_blank", "noopener,noreferrer");
  };

  return (
    <section className="mt-8" aria-label="Advertisement">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-medium text-neutral-400">Sponsored</h2>
      </div>
      <div className="flex gap-3 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {ads.map((ad) => (
          <button
            key={ad.id}
            onClick={() => open(ad)}
            className="relative w-[300px] shrink-0 overflow-hidden rounded-3xl border border-white/[0.08] bg-[#111113] text-left transition hover:border-white/20"
          >
            {ad.imageUrl ? (
              <img src={ad.imageUrl} alt="" loading="lazy" className="h-36 w-full object-cover" />
            ) : (
              <div className="grid h-36 w-full place-items-center bg-gradient-to-br from-violet-600/40 to-blue-600/30 text-3xl font-black text-white/80">
                {(ad.title || "A").charAt(0).toUpperCase()}
              </div>
            )}
            <span className="absolute right-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-white/80">
              Ad
            </span>
            <div className="p-3">
              <p className="truncate text-sm font-medium text-white">{ad.title}</p>
              {ad.subtitle && <p className="mt-0.5 line-clamp-2 text-xs leading-5 text-neutral-400">{ad.subtitle}</p>}
            </div>
          </button>
        ))}
      </div>
    </section>
  );
}
