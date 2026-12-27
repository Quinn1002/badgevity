import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { exchangeCodeForTokens } from "@/lib/hevy/oauth";
import {
  LEGACY_SESSION_COOKIE,
  SESSION_COOKIE,
  SESSION_COOKIE_OPTIONS,
  mintSession,
} from "@/lib/session";


/**
 * Step 2: Hevy redirects back here with ?code=&state=.
 * Verify state against the cookie set by /oauth/start, exchange the code,
 * persist the token pair in the token store, and start a session. The
 * session cookie carries only an opaque session id — the sid → user
 * mapping and the tokens themselves live server-side (lib/session.ts).
 * In legacy direct mode there is no session record, so the cookie falls
 * back to carrying the user key, as before. The client secret never
 * leaves the server.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const base = url.origin;
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const oauthError = url.searchParams.get("error");

  // Results surface as a toast (components/Toast.tsx), never as in-flow
  // page text: failures land on / with ?toast=<code>, success on The Case.
  const fail = (code: string) =>
    NextResponse.redirect(new URL(`/?toast=${code}`, base));

  if (oauthError) return fail("declined");
  if (!code || !state) return fail("missing");

  const cookieStore = await cookies();
  const expectedState = cookieStore.get("hevy_oauth_state")?.value;
  if (!expectedState || expectedState !== state) {
    return fail("state");
  }

  try {
    // Provisional key until the token response tells us the username.
    const provisionalKey = `pending:${state}`;
    const stored = await exchangeCodeForTokens(provisionalKey, code);
    const userKey = stored.username ?? stored.hevyUserId ?? provisionalKey;

    // Re-key the stored tokens under the real user key.
    if (userKey !== provisionalKey) {
      const { getTokenStore } = await import("@/lib/store/token-store");
      const { TIMEZONE_COOKIE, decodeTimeZoneCookie } = await import("@/lib/tz");
      const store = getTokenStore();
      // A reconnect must not reset connectedAt: FOUNDING is judged
      // against the first connection (lib/engine/judge.ts), so when a
      // record already exists under this user key, keep the earlier
      // connectedAt. Without this, anyone whose refresh token died and
      // who reconnected after the contest window closed would lose
      // FOUNDING for good, even if they first connected in time.
      const previous = await store.get(userKey);
      // Seed the judging timezone from the browser cookie captured on
      // the way in (components/TimezoneCookie.tsx); on a reconnect the
      // freshest cookie wins, else the stored zone survives.
      const timeZone =
        decodeTimeZoneCookie(cookieStore.get(TIMEZONE_COOKIE)?.value) ??
        previous?.timeZone;
      const toSave =
        previous && previous.connectedAt < stored.connectedAt
          ? { ...stored, connectedAt: previous.connectedAt, timeZone }
          : { ...stored, timeZone: timeZone ?? stored.timeZone };
      await store.save(userKey, toSave);
      await store.delete(provisionalKey);
    }

    const response = NextResponse.redirect(new URL("/album?toast=connected", base));
    const sessionId = await mintSession(userKey);
    if (sessionId) {
      response.cookies.set(SESSION_COOKIE, sessionId, SESSION_COOKIE_OPTIONS);
      response.cookies.delete(LEGACY_SESSION_COOKIE);
    } else {
      // Legacy direct mode: no session store, cookie carries the key.
      response.cookies.set(LEGACY_SESSION_COOKIE, userKey, SESSION_COOKIE_OPTIONS);
      response.cookies.delete(SESSION_COOKIE);
    }
    response.cookies.delete("hevy_oauth_state");
    return response;
  } catch (err) {
    console.error("OAuth callback failed", err);
    return fail("exchange");
  }
}
