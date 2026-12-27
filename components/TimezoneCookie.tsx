"use client";

import { useEffect } from "react";
import { TIMEZONE_COOKIE } from "@/lib/tz";

/**
 * Timezone capture: on every page view, mirror the browser's IANA
 * timezone (Intl) into a plain cookie. The server reads it on the data
 * path (lib/data.ts) and judges the user's history in that zone; the
 * OAuth callback also seeds the token record from it at connect time.
 * The cookie carries no account data, only a zone name like
 * "Asia/Shanghai", and is refreshed whenever the browser's zone
 * changes (travel), so the next page view re-judges in the new zone.
 */
export function TimezoneCookie() {
  useEffect(() => {
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (!tz) return;
      const current = document.cookie
        .split("; ")
        .find((c) => c.startsWith(`${TIMEZONE_COOKIE}=`))
        ?.slice(TIMEZONE_COOKIE.length + 1);
      if (current === encodeURIComponent(tz)) return;
      document.cookie = `${TIMEZONE_COOKIE}=${encodeURIComponent(tz)}; path=/; max-age=${30 * 24 * 60 * 60}; samesite=lax`;
    } catch {
      // Intl unavailable: the server falls back to the stored zone.
    }
  }, []);
  return null;
}
