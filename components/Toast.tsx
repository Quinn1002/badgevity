"use client";

import { useEffect, useRef, useState } from "react";

/**
 * System notices as a bottom pop-up (directive 2026-12-25): OAuth results and
 * other one-shot messages arrive as a `?toast=<code>` param, render here,
 * auto-dismiss, and can be closed by hand. The param is stripped from the
 * URL on mount so a refresh never replays the notice. Unknown codes render
 * nothing.
 */
const NOTICES: Record<string, { kind: "success" | "error"; message: string }> = {
  connected: {
    kind: "success",
    message: "Connected to Hevy. Your history is syncing into your medals.",
  },
  disconnected: {
    kind: "success",
    message: "Disconnected. Your tokens and judging cache were deleted.",
  },
  declined: {
    kind: "error",
    message: "Hevy authorization was declined.",
  },
  missing: {
    kind: "error",
    message: "Missing code or state from Hevy. Please try connecting again.",
  },
  state: {
    kind: "error",
    message: "That connection attempt expired. Please try connecting again.",
  },
  exchange: {
    kind: "error",
    message: "Token exchange failed. Please try again.",
  },
};

const AUTO_DISMISS_MS = 6000;
const LEAVE_MS = 300;

export type LocalToastState = {
  kind: "success" | "error";
  message: string;
} | null;

/**
 * The in-page half of the toast system (R3-U1): actions that resolve
 * without a navigation — Pin it, the Poster, Disconnect — report through
 * the same bottom pop-up as the ?toast= notices above, never through
 * inline text under a button. PinSheet first grew this pattern locally;
 * it lives here now so every component renders the one toast.
 */
export function useLocalToast() {
  const [toast, setToast] = useState<LocalToastState>(null);
  const [leaving, setLeaving] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  function show(kind: "success" | "error", message: string) {
    timers.current.forEach(clearTimeout);
    setLeaving(false);
    setToast({ kind, message });
    timers.current = [
      setTimeout(() => setLeaving(true), AUTO_DISMISS_MS),
      setTimeout(() => setToast(null), AUTO_DISMISS_MS + LEAVE_MS),
    ];
  }

  function dismiss() {
    timers.current.forEach(clearTimeout);
    setLeaving(true);
    setTimeout(() => setToast(null), LEAVE_MS);
  }

  return { toast, leaving, show, dismiss };
}

export function LocalToast({
  toast,
  leaving,
  onDismiss,
}: {
  toast: LocalToastState;
  leaving: boolean;
  onDismiss: () => void;
}) {
  if (!toast) return null;
  return (
    <div
      className={`toast ${toast.kind}${leaving ? " leaving" : ""}`}
      role={toast.kind === "error" ? "alert" : "status"}
    >
      <span className="toast-dot" aria-hidden="true" />
      <span>{toast.message}</span>
      <button
        type="button"
        className="toast-close"
        aria-label="Dismiss"
        onClick={onDismiss}
      >
        ×
      </button>
    </div>
  );
}

export function Toast({ code }: { code?: string | null }) {
  const notice = code ? NOTICES[code] : undefined;
  const [visible, setVisible] = useState(Boolean(notice));
  const [leaving, setLeaving] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    if (!notice) return;
    // Strip ?toast= so refresh / back-navigation doesn't replay the notice.
    const url = new URL(window.location.href);
    if (url.searchParams.has("toast")) {
      url.searchParams.delete("toast");
      window.history.replaceState(null, "", url.toString());
    }
    const leave = setTimeout(() => setLeaving(true), AUTO_DISMISS_MS);
    const hide = setTimeout(() => setVisible(false), AUTO_DISMISS_MS + LEAVE_MS);
    timers.current = [leave, hide];
    return () => timers.current.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  if (!notice || !visible) return null;

  function dismiss() {
    timers.current.forEach(clearTimeout);
    setLeaving(true);
    setTimeout(() => setVisible(false), LEAVE_MS);
  }

  return (
    <div
      className={`toast ${notice.kind}${leaving ? " leaving" : ""}`}
      role={notice.kind === "error" ? "alert" : "status"}
    >
      <span className="toast-dot" aria-hidden="true" />
      <span>{notice.message}</span>
      <button
        type="button"
        className="toast-close"
        aria-label="Dismiss"
        onClick={dismiss}
      >
        ×
      </button>
    </div>
  );
}
