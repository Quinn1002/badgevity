import { cookies } from "next/headers";
import { getSessionStore } from "./store/session-store";

/**
 * Session handling.
 *
 * Server-side mode (production): the browser cookie carries ONLY an
 * opaque session id (`badgevity_session`); the sid → userKey mapping is
 * a server-side record (lib/store/session-store.ts), and the Hevy tokens
 * themselves live in the server-side token store. The connection
 * therefore survives across browsers/devices, individual cookie loss no
 * longer kills it, and disconnect can revoke it centrally.
 *
 * Legacy direct mode (TOKEN_STORE=cookie): no session records exist; the
 * old `credevy_user` cookie value IS the user key. That cookie is also
 * still honoured as a fallback in server-side mode — a visitor carrying
 * only the legacy cookie is a pre-migration session whose value is the
 * user key — so an in-flight session is never stranded by the switch.
 */
export const SESSION_COOKIE = "badgevity_session";
export const LEGACY_SESSION_COOKIE = "credevy_user";

export const SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
  maxAge: 30 * 24 * 60 * 60,
} as const;

/** Resolve cache: sid → userKey, short TTL, per process. Session records
 *  are immutable once created (destroy is the only mutation, and a stale
 *  hit here is bounded by the TTL and by the token record check that
 *  always follows in the data path). */
const resolveCache = new Map<string, { userKey: string; at: number }>();
const RESOLVE_TTL_MS = 60_000;

async function resolveSessionId(sessionId: string): Promise<string | null> {
  const cached = resolveCache.get(sessionId);
  if (cached && Date.now() - cached.at < RESOLVE_TTL_MS) return cached.userKey;
  const store = getSessionStore();
  if (!store) return null;
  let userKey: string | null = null;
  try {
    userKey = await store.resolve(sessionId);
  } catch (err) {
    console.error("Session resolve failed", err);
    return null;
  }
  if (userKey) {
    resolveCache.set(sessionId, { userKey, at: Date.now() });
  }
  return userKey;
}

/** The user key for the current request's session, or null. */
export async function getSessionUserKey(): Promise<string | null> {
  const cookieStore = await cookies();
  const sessionId = cookieStore.get(SESSION_COOKIE)?.value;
  if (sessionId) {
    if (!getSessionStore()) {
      // Direct mode has no session records; an opaque sid is meaningless
      // there. (The legacy cookie below is the direct-mode credential.)
      return cookieStore.get(LEGACY_SESSION_COOKIE)?.value ?? null;
    }
    // A presented sid that no longer resolves was destroyed (disconnect)
    // or never existed — do NOT fall back to the legacy cookie, or a
    // signed-out session could resurrect itself.
    return resolveSessionId(sessionId);
  }
  return cookieStore.get(LEGACY_SESSION_COOKIE)?.value ?? null;
}

/**
 * Mint a session for a freshly connected user (route-handler context —
 * OAuth callback). Returns the opaque session id to put in the cookie,
 * or null in legacy direct mode, where the caller sets the legacy cookie
 * with the user key instead.
 */
export async function mintSession(userKey: string): Promise<string | null> {
  const store = getSessionStore();
  if (!store) return null;
  try {
    const sessionId = await store.create(userKey);
    resolveCache.set(sessionId, { userKey, at: Date.now() });
    return sessionId;
  } catch (err) {
    // Session-store outage: callers fall back to the legacy cookie
    // session rather than failing the sign-in flow.
    console.error("Session create failed; legacy cookie fallback", err);
    return null;
  }
}

/** Destroy the current request's session record (disconnect). */
export async function destroyCurrentSession(): Promise<void> {
  const store = getSessionStore();
  if (!store) return;
  const cookieStore = await cookies();
  const sessionId = cookieStore.get(SESSION_COOKIE)?.value;
  if (!sessionId) return;
  resolveCache.delete(sessionId);
  try {
    await store.destroy(sessionId);
  } catch (err) {
    console.error("Session destroy failed", err);
  }
}
