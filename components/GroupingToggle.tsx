"use client";

import { useState, type ReactNode } from "react";

/**
 * Shelf grouping switch for the Case (/album and /demo): the same
 * medals regrouped by type (Milestones / Special / Seasonal) or by
 * material (Shields / Enamel / Sticker / Embroidery / Illustration). Both
 * arrangements are rendered on the server and passed in as elements;
 * the switch only chooses which one is mounted, so regrouping is
 * instant and never refetches. Every medal appears exactly once in
 * each arrangement. Default is By type.
 */
export function GroupingToggle({
  typeView,
  materialView,
}: {
  typeView: ReactNode;
  materialView: ReactNode;
}) {
  const [mode, setMode] = useState<"type" | "material">("type");
  return (
    <>
      <div className="grouping-toggle" role="group" aria-label="Shelf grouping">
        <button
          type="button"
          className={mode === "type" ? "active" : ""}
          aria-pressed={mode === "type"}
          onClick={() => setMode("type")}
        >
          By type
        </button>
        <button
          type="button"
          className={mode === "material" ? "active" : ""}
          aria-pressed={mode === "material"}
          onClick={() => setMode("material")}
        >
          By material
        </button>
      </div>
      {mode === "type" ? typeView : materialView}
    </>
  );
}
