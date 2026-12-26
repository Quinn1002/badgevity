"use client";

import { useEffect, useRef, useState } from "react";
import { formatDate } from "@/lib/format";
import { BadgeImage } from "./BadgeImage";

export interface AttachWorkout {
  id: string;
  title: string;
  start_time: string;
}

type Phase =
  | { kind: "idle" }
  | { kind: "pinning" }
  | { kind: "done"; demo: boolean }
  | { kind: "error"; message: string };

const TOAST_LEAVE_MS = 300;

/**
 * Pin it, as a bottom sheet (directive 2026-12-25): the whole flow —
 * pick a workout, confirm, done — happens over the badge's own page.
 * Nothing reaches Hevy until the Pin it tap; POST /api/attach does the
 * write. Closing after a successful pin leaves a toast behind.
 */
export function PinSheet({
  badgeKey,
  badgeName,
  imageSrc,
  workouts,
}: {
  badgeKey: string;
  badgeName: string;
  imageSrc: string;
  workouts: AttachWorkout[];
}) {
  const [open, setOpen] = useState(false);
  const [workoutId, setWorkoutId] = useState(workouts[0]?.id ?? "");
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [toast, setToast] = useState<string | null>(null);
  const [toastLeaving, setToastLeaving] = useState(false);
  const toastTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const sheetRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const selected = workouts.find((w) => w.id === workoutId) ?? workouts[0];

  // Q13: focus moves into the sheet on open, Tab stays inside it, and
  // closing returns focus to the Pin it button that opened it.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
      if (e.key === "Tab" && sheetRef.current) {
        const focusables = sheetRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), select, a[href], [tabindex]:not([tabindex="-1"])',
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
    const trigger = triggerRef.current;
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
      trigger?.focus();
    };
  }, [open ]);

  useEffect(() => () => toastTimers.current.forEach(clearTimeout), []);

  function showToast(message: string) {
    toastTimers.current.forEach(clearTimeout);
    setToastLeaving(false);
    setToast(message);
    toastTimers.current = [
      setTimeout(() => setToastLeaving(true), 6000),
      setTimeout(() => setToast(null), 6000 + TOAST_LEAVE_MS),
    ];
  }

  function close() {
    if (phase.kind === "done") {
      showToast(
        phase.demo
          ? `Demo pin, ${badgeName} would be added to '${selected?.title}'.`
          : `${badgeName} was pinned to '${selected?.title}'.`,
      );
    }
    setOpen(false);
  }

  async function pin() {
    if (!selected) return;
    setPhase({ kind: "pinning" });
    try {
      const res = await fetch("/api/attach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ badge: badgeKey, workoutId: selected.id }),
      });
      const body = (await res.json().catch(() => null)) as
        | { ok?: boolean; demo?: boolean; error?: string }
        | null;
      if (!res.ok || !body?.ok) {
        setPhase({
          kind: "error",
          message: body?.error ?? "Pinning failed, please try again.",
        });
        return;
      }
      setPhase({ kind: "done", demo: Boolean(body.demo) });
    } catch {
      setPhase({ kind: "error", message: "Pinning failed, please try again." });
    }
  }

  return (
    <>
      <button ref={triggerRef} type="button" className="btn-ghost" onClick={() => setOpen(true)}>
        Pin it to a workout
      </button>

      {open ? (
        <>
          <div className="sheet-backdrop" onClick={close} aria-hidden="true" />
          <div ref={sheetRef} className="sheet" role="dialog" aria-modal="true" aria-label={`Pin ${badgeName} to a workout`}>
            <div className="sheet-handle" aria-hidden="true" />
            <div className="sheet-head">
              <h2 className="font-display" style={{ fontSize: 22, fontWeight: 800, margin: 0 }}>
                Pin it to a workout
              </h2>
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

            {workouts.length === 0 ? (
              <p className="body-text">
                No workouts to pin to yet. Finish a session in Hevy and it
                will show up here.
              </p>
            ) : phase.kind === "done" ? (
              <div>
                <div style={{ display: "flex", gap: 16, alignItems: "center" }}>
                  <BadgeImage src={imageSrc} alt={badgeName} size={72} />
                  <div>
                    <div className="font-display" style={{ fontWeight: 800, fontSize: 19 }}>
                      Pinned.
                    </div>
                    <p className="small" style={{ marginTop: 4 }}>
                      {badgeName} was added to &lsquo;{selected?.title}&rsquo;
                      {phase.demo
                        ? " (demo mode, nothing was written to Hevy)"
                        : ""}
                      .
                    </p>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 12, marginTop: 20, flexWrap: "wrap" }}>
                  <button type="button" className="btn" onClick={close}>
                    Done
                  </button>
                  {!phase.demo ? (
                    <a
                      href="https://www.hevy.com"
                      target="_blank"
                      rel="noreferrer"
                      className="btn-ghost"
                    >
                      Open Hevy
                    </a>
                  ) : null}
                </div>
              </div>
            ) : (
              <div>
                <label
                  className="small"
                  htmlFor={`pin-workout-${badgeKey}`}
                  style={{ display: "block", marginBottom: 8 }}
                >
                  Workout
                </label>
                <select
                  id={`pin-workout-${badgeKey}`}
                  className="workout-select"
                  value={selected?.id ?? ""}
                  onChange={(e) => setWorkoutId(e.target.value)}
                >
                  {workouts.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.title}, {formatDate(w.start_time)}
                    </option>
                  ))}
                </select>

                <div
                  style={{
                    marginTop: 18,
                    display: "flex",
                    gap: 16,
                    alignItems: "center",
                    background: "var(--surface-2)",
                    borderRadius: 14,
                    padding: 14,
                  }}
                >
                  <BadgeImage src={imageSrc} alt={badgeName} size={72} />
                  <div>
                    <div className="font-display" style={{ fontWeight: 800, fontSize: 17 }}>
                      {badgeName}
                    </div>
                    <p className="small" style={{ marginTop: 4 }}>
                      will be added to &lsquo;{selected?.title}&rsquo;
                    </p>
                  </div>
                </div>

                {phase.kind === "error" ? (
                  <p style={{ color: "var(--danger)", marginTop: 14, fontSize: 15 }}>
                    {phase.message}
                  </p>
                ) : null}

                <div style={{ marginTop: 20 }}>
                  <button
                    type="button"
                    className="btn"
                    onClick={pin}
                    disabled={phase.kind === "pinning"}
                  >
                    {phase.kind === "pinning" ? "Pinning…" : "Pin it"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      ) : null}

      {toast ? (
        <div className={`toast success${toastLeaving ? " leaving" : ""}`} role="status">
          <span className="toast-dot" aria-hidden="true" />
          <span>{toast}</span>
          <button
            type="button"
            className="toast-close"
            aria-label="Dismiss"
            onClick={() => {
              toastTimers.current.forEach(clearTimeout);
              setToastLeaving(true);
              setTimeout(() => setToast(null), TOAST_LEAVE_MS);
            }}
          >
            ×
          </button>
        </div>
      ) : null}
    </>
  );
}
