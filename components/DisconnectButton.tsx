"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/** Disconnect: POST /api/disconnect, then back to the landing page. */
export function DisconnectButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function disconnect() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/disconnect", { method: "POST" });
      if (!res.ok) throw new Error("disconnect failed");
      router.push("/?toast=disconnected");
      router.refresh();
    } catch {
      setError("Disconnect failed, please try again.");
      setBusy(false);
    }
  }

  return (
    <span>
      <button type="button" className="btn-danger" onClick={disconnect} disabled={busy}>
        {busy ? "Disconnecting…" : "Disconnect"}
      </button>
      {error ? (
        <span className="small" style={{ display: "block", marginTop: 8 }}>
          {error}
        </span>
      ) : null}
    </span>
  );
}
