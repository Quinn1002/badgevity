import { NextResponse } from "next/server";
import { refreshTokensIfStale } from "@/lib/hevy/oauth";
import { getSessionUserKey } from "@/lib/session";
import { getTokenStore } from "@/lib/store/token-store";

/**
 * Route-handler token refresh.
 *
 * History: this was once the ONLY place page-driven refreshes could
 * happen — with the legacy cookie store, an RSC render cannot set
 * cookies, so a mid-render refresh silently dropped the rotated pair
 * (Hevy refresh tokens are single-use) and stranded the connection.
 * Pages bounced through here so the rotation landed in a writable
 * cookie context. With the server-side token store, pages refresh
 * inline and this route is the proactive/legacy path; it stays because
 * the bounce contract (?rf=1 loop guard, auth=expired landing) is wired
 * into lib/data.ts and the album page.
 *
 * Behaviour:
 * - Token still fresh (>10 min left): no rotation, straight back.
 * - Refresh succeeds: back to ?next with rf=1.
 * - Refresh fails but the stored access token is still usable: back to
 *   ?next — the page can serve with the current token; a transient Hevy
 *   error must not read as a dead connection.
 * - Refresh fails and the access token is spent: /album?auth=expired,
 *   which renders a reconnect notice — never demo data under a
 *   "connected" session.
 */
function safeNext(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/album";
  return raw;
}

const PROACTIVE_MARGIN_MS = 600_000;
const HARD_STALE_MS = 30_000;

export async function GET(request: Request) {
  const url = new URL(request.url);
  const next = safeNext(url.searchParams.get("next"));

  const userKey = await getSessionUserKey();
  if (!userKey) return NextResponse.redirect(new URL(next, url));

  const store = getTokenStore();
  const stored = await store.get(userKey);
  if (!stored) return NextResponse.redirect(new URL(next, url));

  const backToNext = () => {
    const dest = new URL(next, url);
    dest.searchParams.set("rf", "1");
    return NextResponse.redirect(dest);
  };

  try {
    await refreshTokensIfStale(userKey, PROACTIVE_MARGIN_MS, store);
    return backToNext();
  } catch (err) {
    console.error("Token refresh failed", err);
    // Re-read: a concurrent writer may have healed the pair meanwhile,
    // and even without healing the current access token may still be
    // usable — only a spent access token earns the reconnect notice.
    let latest = stored;
    try {
      latest = (await store.get(userKey)) ?? stored;
    } catch {
      // keep the earlier snapshot
    }
    if (Date.now() < latest.expiresAt - HARD_STALE_MS) return backToNext();
    return NextResponse.redirect(new URL("/album?auth=expired", url));
  }
}
