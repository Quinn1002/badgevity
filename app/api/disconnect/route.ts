import { NextResponse } from "next/server";
import {
  LEGACY_SESSION_COOKIE,
  SESSION_COOKIE,
  destroyCurrentSession,
  getSessionUserKey,
} from "@/lib/session";
import { getSyncStore } from "@/lib/store/sync-store";
import { TOKEN_COOKIE, getTokenStore } from "@/lib/store/token-store";

/**
 * Disconnect: delete the stored token pair and the judging cache (sync
 * store), destroy the server-side session record, and clear the session
 * cookies. Matches the privacy screen's promise — "Disconnect any time —
 * your tokens and judging cache are deleted." Because the tokens live
 * server-side now, this signs the user out on every device, not just
 * this browser.
 */
export async function POST() {
  const userKey = await getSessionUserKey();
  if (userKey) {
    await getTokenStore().delete(userKey);
    await getSyncStore().delete(userKey);
  }
  await destroyCurrentSession();
  const response = NextResponse.json({ ok: true });
  response.cookies.delete(SESSION_COOKIE);
  response.cookies.delete(LEGACY_SESSION_COOKIE);
  response.cookies.delete(TOKEN_COOKIE);
  return response;
}
