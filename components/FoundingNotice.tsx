"use client";

import { useEffect, useRef, useState } from "react";
import { BadgeImage } from "./BadgeImage";
import { singleImage } from "./badge-assets";

/**
 * Founding announcement (directive 2026-12-27): a one-time modal for
 * signed-out landing visitors. FOUNDING is judged on the first
 * connection landing inside the Hevy Labs contest window
 * (lib/engine/judge.ts: connectedAt < 2027-01-16T23:59:59Z), so this
 * notice only ever shows while that promise can still be kept, only
 * to visitors who are not connected, and only once per browser:
 * dismissing it (close button, backdrop, Escape) or tapping Connect
 * records it in localStorage and it never pops again. A connected
 * visitor never sees it at all; the server passes `connected` from
 * the same load that decides live vs demo data on this page.
 */
const SEEN_KEY = "badgevity:founding-notice:v1";
const OFFER_CUTOFF_MS = Date.parse("2027-01-16T23:59:59Z");
const SHOW_DELAY_MS = 1000;
const LEAVE_MS = 290; // matches the sheet exit animation, like PinSheet

export function FoundingNotice({ connected }: { connected: boolean }) {
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestCloseRef = useRef<() => void>(() => {});

  // Decide once, shortly after first paint: connected visitors and
  // anyone past the window never see it, and a visitor who already
  // dismissed it is not asked twice.
  useEffect(() => {
    if (connected) return;
    if (Date.now() >= OFFER_CUTOFF_MS) return;
    let seen = false;
    try {
      seen = localStorage.getItem(SEEN_KEY) != null;
    } catch {
      seen = false;
    }
    if (seen) return;
    const t = setTimeout(() => setOpen(true), SHOW_DELAY_MS);
    return () => clearTimeout(t);
  }, [connected]);

  // The modal manners are PinSheet's: focus moves in, Tab stays
  // inside, Escape closes, and the page behind does not scroll.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") requestCloseRef.current();
      if (e.key === "Tab" && dialogRef.current) {
        const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
        );
        if (focusables.length === 0) return;
        const firstEl = focusables[0];
        const lastEl = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === firstEl) {
          e.preventDefault();
          lastEl.focus();
        } else if (!e.shiftKey && document.activeElement === lastEl) {
          e.preventDefault();
          firstEl.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open ]);

  useEffect(
    () => () => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
    },
    [],
  );

  function markSeen() {
    try {
      localStorage.setItem(SEEN_KEY, "1");
    } catch {
      // Storage can be unavailable (private mode); the notice then
      // simply behaves like a first visit on the next load.
    }
  }

  function close() {
    if (closing) return;
    markSeen();
    setClosing(true);
    closeTimer.current = setTimeout(() => {
      setOpen(false);
      setClosing(false);
    }, LEAVE_MS);
  }

  // The key handler above is registered once per opening and calls
  // through this ref, so it always reaches the current close().
  useEffect(() => {
    requestCloseRef.current = close;
  });

  if (!open) return null;

  return (
    <>
      <div
        className={`sheet-backdrop${closing ? " closing" : ""}`}
        onClick={close}
        aria-hidden="true"
      />
      <div
        ref={dialogRef}
        className={`sheet${closing ? " closing" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label="The Founding medal"
      >
        <div className="sheet-handle" aria-hidden="true" />
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button
            ref={closeRef}
            type="button"
            className="sheet-close"
            aria-label="Close"
            onClick={close}
          >
            ×
          </button>
        </div>
        <div style={{ textAlign: "center", paddingBottom: 6 }}>
          {/* BadgeImage renders a block-level img, which text-align
              cannot centre; the flex row puts the medal on the
              sheet's centre line. */}
          <div style={{ display: "flex", justifyContent: "center" }}>
            <BadgeImage
              src={singleImage("FOUNDING")}
              alt="Founding medal"
              size={160}
            />
          </div>
          <h2
            className="font-display"
            style={{ fontSize: 24, fontWeight: 800, margin: "18px 0 0" }}
          >
            Connect now, and the Founding medal is yours
          </h2>
          <p className="body-text centered" style={{ marginTop: 12 }}>
            A limited medal, cast only for lifters who connect during the
            Hevy Labs contest window. Connect on or before January 16,
            2027. After that date it is never cast again.
          </p>
          <div style={{ marginTop: 22 }}>
            <a
              href="/oauth/start"
              className="btn"
              style={{ width: "100%" }}
              onClick={markSeen}
            >
              Connect Hevy
            </a>
          </div>
        </div>
      </div>
    </>
  );
}
