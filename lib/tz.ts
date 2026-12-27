/**
 * Timezone helpers: every calendar judgment in the engine (training
 * days, start hours, weekends, month boundaries) is made in the user's
 * own IANA timezone, captured from their browser (see
 * components/TimezoneCookie.tsx and lib/data.ts). "UTC" is the fallback
 * for records that predate timezone capture and for the demo fixture,
 * whose fictional history is authored in UTC and must judge identically
 * for every visitor.
 *
 * All conversions go through Intl.DateTimeFormat with an explicit
 * timeZone, so results depend only on the stored zone, never on the
 * server's own clock zone.
 */

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function partsFormatter(tz: string): Intl.DateTimeFormat {
  let f = formatterCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    formatterCache.set(tz, f);
  }
  return f;
}

export function isValidTimeZone(tz: string | undefined | null): tz is string {
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Cookie that carries the browser-captured IANA timezone (see TimezoneCookie). */
export const TIMEZONE_COOKIE = "badgevity_tz";

/** Normalise an untrusted timezone value to a usable zone name. */
export function resolveTimeZone(tz: string | undefined | null): string {
  return isValidTimeZone(tz) ? tz : "UTC";
}

/**
 * Read a timezone out of the capture cookie: the value may arrive
 * percent-encoded ("Asia%2FShanghai") depending on the reader, so try
 * the decoded form first, then the raw form.
 */
export function decodeTimeZoneCookie(
  value: string | undefined | null,
): string | undefined {
  if (!value) return undefined;
  try {
    const decoded = decodeURIComponent(value);
    if (isValidTimeZone(decoded)) return decoded;
  } catch {
    // fall through to the raw value
  }
  return isValidTimeZone(value) ? value : undefined;
}

export interface ZonedParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  hour: number; // 0-23
  minute: number; // 0-59
  /** 0 = Sunday … 6 = Saturday, of the zoned calendar date. */
  weekday: number;
}

export function zonedParts(iso: string, tz: string): ZonedParts {
  const d = new Date(iso);
  const parts = partsFormatter(resolveTimeZone(tz)).formatToParts(d);
  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? "0");
  const year = get("year");
  const month = get("month");
  const day = get("day");
  return {
    year,
    month,
    day,
    hour: get("hour") % 24,
    minute: get("minute"),
    // Weekday of the zoned calendar date, derived from the date itself
    // so no second formatter (and no locale weekday names) is needed.
    weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay(),
  };
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/** "YYYY-MM-DD" of the instant in `tz` — the engine's day bucket. */
export function dayKeyInZone(iso: string, tz: string): string {
  const p = zonedParts(iso, tz);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

/** Start hour (0-23) of the instant in `tz`. */
export function hourInZone(iso: string, tz: string): number {
  return zonedParts(iso, tz).hour;
}

/** "HH:MM" wall-clock time of the instant in `tz`. */
export function timeInZone(iso: string, tz: string): string {
  const p = zonedParts(iso, tz);
  return `${pad2(p.hour)}:${pad2(p.minute)}`;
}

/** "MM-DD" of the instant in `tz` (recurring yearly windows). */
export function monthDayInZone(iso: string, tz: string): string {
  const p = zonedParts(iso, tz);
  return `${pad2(p.month)}-${pad2(p.day)}`;
}

/** "YYYY-MM" of the instant in `tz` (duel month buckets). */
export function monthKeyInZone(iso: string, tz: string): string {
  const p = zonedParts(iso, tz);
  return `${p.year}-${pad2(p.month)}`;
}
