/**
 * Display formatting for numbers and dates (directive 2026-12-25,
 * scheme A): values that reach the page are always formatted — thousands
 * separators on counts, at most one decimal, and month-name dates
 * ("Apr 17, 2026") instead of slash dates. Raw data-layer strings never
 * render directly. Pair with the `.tnum` class (tabular-nums) wherever a
 * value sits in a meta line so digits align.
 */

/** 273190 → "273,190"; 36.74 → "36.7"; 45 → "45". */
export function formatNum(n: number): string {
  return (Math.round(n * 10) / 10).toLocaleString("en-US");
}

/**
 * ISO timestamp → "Apr 17, 2026" in the given timezone (the user's own
 * for live data; the demo fixture judges and displays in UTC). A bare
 * day key ("2026-04-17") is a calendar label, not an instant, so it is
 * rendered as that exact date regardless of zone. Returns "" for
 * unparseable input.
 */
export function formatDate(iso: string, timeZone = "UTC"): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: iso.length === 10 ? "UTC" : timeZone,
  });
}
