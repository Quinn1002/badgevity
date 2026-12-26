"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LocalToast, useLocalToast } from "./Toast";

/** Disconnect: POST /api/disconnect, then back to the landing page. */
export function DisconnectButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  // R3-U1: a failed disconnect reports through the shared toast, like
  // Pin it — no inline text under the button.
  const { toast, leaving, show, dismiss } = useLocalToast();

  async function disconnect() {
    setBusy(true);
    try {
      const res = await fetch("/api/disconnect", { method: "POST" });
      if (!res.ok) throw new Error("disconnect failed");
      router.push("/?toast=disconnected");
      router.refresh();
    } catch {
      show("error", "Disconnect failed. Please try again.");
      setBusy(false);
    }
  }

  return (
    <span>
      <button type="button" className="btn-danger" onClick={disconnect} disabled={busy}>
        {busy ? "Disconnecting…" : "Disconnect"}
      </button>
      <LocalToast toast={toast} leaving={leaving} onDismiss={dismiss} />
    </span>
  );
}
