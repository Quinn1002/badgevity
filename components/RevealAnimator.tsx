"use client";

import { useEffect } from "react";
import { singleMaterial } from "./badge-assets";

/**
 * The reveal layer (research line B §4): the server renders freshly earned
 * faces with .reveal-pending (grey blank) and hands their keys here; this
 * island lights them up one at a time — grey → colour, overshoot pop, one
 * gloss sweep, one ring burst (all in CSS, transform/opacity/filter only).
 * The flourish is material-scoped: only metal gets the pop, ring and
 * gloss; enamel gets colour and a glaze; the sticker and embroidery
 * singles get their own treatments and no sweep at all.
 *
 * Played keys are remembered in localStorage per user, so the ceremony
 * happens once, not on every visit — the sync layer keeps returning
 * newlyEarnedKeys until the next pass, and "newly cast" is only news once.
 * prefers-reduced-motion: no ceremony, faces simply show cast.
 */
export function RevealAnimator({
  keys,
  storageId,
}: {
  keys: string[];
  storageId: string;
}) {
  useEffect(() => {
    if (keys.length === 0) return;
    const storeKey = `badgevity:revealed:${storageId}`;
    let seen: string[] = [];
    try {
      seen = JSON.parse(localStorage.getItem(storeKey) ?? "[]") as string[];
    } catch {
      seen = [];
    }
    const seenSet = new Set(seen);
    const fresh = keys.filter((k) => !seenSet.has(k));

    // Motion follows the material (directive 2026-12-25): ladder shields
    // are metal, most singles are enamel, and the texture singles
    // registered in badge-assets get their own reveal — the sticker
    // never sees a glaze sweep, and the embroidered patch gets the
    // colour restore alone, no element and no sweep (the enamel shine
    // on it, and a stitch-ring flourish after it, were both caught in
    // review, 2026-12-26).
    const materialClassFor = (key: string) => {
      if (key.startsWith("ladder:")) return "reveal-metal";
      if (key.startsWith("single:")) {
        const material = singleMaterial(key.slice("single:".length));
        if (material === "sticker") return "reveal-sticker";
        if (material === "embroidery") return "reveal-embroidery";
        return "reveal-enamel";
      }
      if (key.startsWith("arch:")) return "reveal-enamel";
      return null;
    };

    const settle = (key: string) => {
      document
        .querySelectorAll(`[data-reveal-key="${CSS.escape(key)}"]`)
        .forEach((el) =>
          el.classList.remove(
            "reveal-pending",
            "reveal-play",
            "reveal-metal",
            "reveal-enamel",
            "reveal-sticker",
            "reveal-embroidery",
          ),
        );
    };

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      fresh.forEach(settle);
      try {
        localStorage.setItem(storeKey, JSON.stringify([...seen, ...fresh]));
      } catch {
        /* storage unavailable, the CSS media query still covers us */
      }
      return;
    }

    // DOM order, not key order: the eye travels down the shelves.
    const freshSet = new Set(fresh);
    const targets = [...document.querySelectorAll("[data-reveal-key]")].filter(
      (el) => freshSet.has(el.getAttribute("data-reveal-key") ?? ""),
    );

    // Q8: a medal is only revealed when it actually enters the viewport.
    // Playing on load marked off-screen medals as seen in localStorage
    // before the user ever scrolled to them, so the ceremony was lost.
    // Now each target waits for IntersectionObserver, plays, and only
    // then is its key written to the seen set.
    const timers: ReturnType<typeof setTimeout>[] = [];
    const played = new Set<string>();
    const markSeen = (key: string) => {
      played.add(key);
      try {
        const current = JSON.parse(
          localStorage.getItem(storeKey) ?? "[]",
        ) as string[];
        localStorage.setItem(
          storeKey,
          JSON.stringify([...new Set([...current, key])]),
        );
      } catch {
        /* ignore */
      }
    };
    const play = (el: Element) => {
      const key = el.getAttribute("data-reveal-key") ?? "";
      if (!key || played.has(key)) return;
      const material = materialClassFor(key);
      const playMs =
        material === "reveal-enamel"
          ? 2100
          : material === "reveal-embroidery"
            ? 1700
            : material === "reveal-sticker"
              ? 1500
              : 1400;
      el.classList.remove("reveal-pending");
      el.classList.add("reveal-play");
      if (material) el.classList.add(material);
      markSeen(key);
      timers.push(
        setTimeout(() => {
          el.classList.remove("reveal-play");
          if (material) el.classList.remove(material);
        }, playMs),
      );
    };

    if (typeof IntersectionObserver === "undefined") {
      targets.forEach(play);
      return () => timers.forEach(clearTimeout);
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            play(entry.target);
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.35 },
    );
    targets.forEach((el) => observer.observe(el));
    return () => {
      observer.disconnect();
      timers.forEach(clearTimeout);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys.join("|"), storageId]);

  return null;
}
