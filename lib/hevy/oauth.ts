import { randomBytes } from "node:crypto";
import {
  HEVY_AUTHORIZE_URL,
  HEVY_SCOPE,
  HEVY_TOKEN_URL,
  getClientId,
  getClientSecret,
  getRedirectUri,
} from "../config";
import { getTokenStore } from "../store/token-store";
import type { HevyTokenResponse, StoredTokens } from "./types";

/** CSRF state for the authorize redirect (stored in an httpOnly cookie by /oauth/start). */
export function createOAuthState(): string {
  return randomBytes(24).toString("hex");
}

export function buildAuthorizeUrl(state: string): string {
  const url = new URL(HEVY_AUTHORIZE_URL);
  url.searchParams.set("client_id", getClientId());
  // Must match the registered Redirect URI character-for-character.
  url.searchParams.set("redirect_uri", getRedirectUri());
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", HEVY_SCOPE);
  url.searchParams.set("state", state);
  return url.toString();
}

/** Token-endpoint failure, typed so callers can tell a dead refresh token
 *  (invalid_grant — the stored pair can never work again, the user must
 *  reconnect) apart from a transient Hevy/network failure (worth a retry). */
export class TokenEndpointError extends Error {
  readonly status: number;
  readonly body: string;

  constructor(status: number, body: string) {
    super(`Hevy token endpoint failed: ${status} ${body}`);
    this.name = "TokenEndpointError";
    this.status = status;
    this.body = body;
  }

  get isInvalidGrant(): boolean {
    return this.body.includes("invalid_grant");
  }
}

async function postToken(params: Record<string, string>): Promise<HevyTokenResponse> {
  const res = await fetch(HEVY_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: getClientId(),
      client_secret: getClientSecret(),
      ...params,
    }),
  });
  if (!res.ok) {
    throw new TokenEndpointError(res.status, await res.text());
  }
  return (await res.json()) as HevyTokenResponse;
}

function toStoredTokens(
  token: HevyTokenResponse,
  previous?: StoredTokens | null,
): StoredTokens {
  const now = new Date().toISOString();
  return {
    accessToken: token.access_token,
    refreshToken: token.refresh_token,
    expiresAt: Date.now() + token.expires_in * 1000,
    username: token.user?.username ?? token.username ?? previous?.username,
    hevyUserId: token.user?.id ?? previous?.hevyUserId,
    connectedAt: previous?.connectedAt ?? now,
    timeZone: previous?.timeZone,
    updatedAt: now,
  };
}

/** Exchange an authorization code (valid 10 min, single use) and persist the tokens. */
export async function exchangeCodeForTokens(
  userKey: string,
  code: string,
): Promise<StoredTokens> {
  const token = await postToken({
    grant_type: "authorization_code",
    code,
    redirect_uri: getRedirectUri(),
  });
  const stored = toStoredTokens(token);
  await getTokenStore().save(userKey, stored);
  return stored;
}

// --- Refresh with rotation -------------------------------------------------
//
// Hevy refresh tokens are SINGLE-USE and rotate on every refresh:
// the response carries a brand-new refresh token and the old one dies.
// Therefore, in refreshTokens() below, the order is a hard requirement:
//
//   1. POST the refresh grant.
//   2. SAVE the new token pair (new refresh token first-class) to the store.
//   3. ONLY THEN hand the new access token to the caller.
//
// If step 3 happened before step 2 and the process died in between, the
// stored refresh token would already be invalid and the user would be
// forced to re-connect. Concurrency is handled on three levels:
// - Same process: refreshes are serialized per user via refreshLocks.
// - Across instances/devices: the token record lives server-side (blob
//   store) and is the single source of truth; saves are compare-and-swap.
// - The residual race — two writers POST the same refresh token at the
//   same moment — is healed, not fatal: the loser gets invalid_grant,
//   re-reads the store, and adopts the winner's rotated pair (see
//   rereadForNewerPair). Only when the store still holds the very pair
//   that Hevy rejected is the connection declared dead.
//
// Cookie-store caveat (legacy mode): a save only lands in the cookie from
// a writable context (Route Handler). A refresh during an RSC render
// drops the rotation — the failure that shipped once (2026-12-25,
// 交付说明 §10.17). The page data path therefore still bounces through
// /api/refresh whenever the active store cannot persist inline
// (tokenStorePersistsInline); with the server-side store, inline refresh
// is safe from any context.

const refreshLocks = new Map<string, Promise<StoredTokens>>();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * After an invalid_grant, check whether the store now holds a DIFFERENT
 * pair than the one Hevy just rejected — proof that a concurrent writer
 * (another tab, device, or server instance) rotated successfully and our
 * rejection is a race artifact, not a dead connection. Retries a few
 * times to ride out write-visibility lag on the winning writer's side.
 */
async function rereadForNewerPair(
  store: ReturnType<typeof getTokenStore>,
  userKey: string,
  rejectedRefreshToken: string,
): Promise<StoredTokens | null> {
  for (const delay of [0, 500, 1500]) {
    if (delay) await sleep(delay);
    let latest: StoredTokens | null = null;
    try {
      latest = await store.get(userKey);
    } catch (err) {
      console.error("Self-heal re-read failed", err);
    }
    if (latest && latest.refreshToken !== rejectedRefreshToken) return latest;
  }
  return null;
}

async function refreshTokensUnlocked(
  userKey: string,
  store: ReturnType<typeof getTokenStore>,
): Promise<StoredTokens> {
  let current = await store.get(userKey);
  if (!current) throw new Error(`No stored tokens for user ${userKey}`);

  let lastError: unknown = null;
  // At most two POSTs: ours, plus one retry with a healed pair whose own
  // access token is already stale.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const token = await postToken({
        grant_type: "refresh_token",
        refresh_token: current.refreshToken,
      });
      const stored = toStoredTokens(token, current);
      // Persist BEFORE returning — the new access token is not used
      // anywhere until this save has completed (rotation contract above).
      await store.save(userKey, stored);
      return stored;
    } catch (err) {
      lastError = err;
      if (!(err instanceof TokenEndpointError) || !err.isInvalidGrant) {
        throw err;
      }
      const healed = await rereadForNewerPair(store, userKey, current.refreshToken);
      if (!healed) throw err; // Store still holds the rejected pair: truly dead.
      if (Date.now() < healed.expiresAt - 60_000) return healed;
      current = healed; // Newer pair, but its access token is stale too.
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error(`Refresh failed for user ${userKey}`);
}

export function refreshTokens(
  userKey: string,
  store: ReturnType<typeof getTokenStore> = getTokenStore(),
): Promise<StoredTokens> {
  const inFlight = refreshLocks.get(userKey);
  if (inFlight) return inFlight;

  const promise = refreshTokensUnlocked(userKey, store);
  refreshLocks.set(userKey, promise);
  promise.finally(() => refreshLocks.delete(userKey)).catch(() => {});
  return promise;
}

/**
 * Refresh only when the stored access token expires within `marginMs`.
 * Used by proactive paths (route handlers, post-response hooks) that
 * keep the session warm without ever blocking a page on a rotation.
 * Returns the (possibly unchanged) stored pair, or null when the user
 * has no stored tokens.
 */
export async function refreshTokensIfStale(
  userKey: string,
  marginMs: number,
  store: ReturnType<typeof getTokenStore> = getTokenStore(),
): Promise<StoredTokens | null> {
  const stored = await store.get(userKey);
  if (!stored) return null;
  if (Date.now() < stored.expiresAt - marginMs) return stored;
  return refreshTokens(userKey, store);
}

/** Return a valid access token, refreshing (with rotation) when within 60s of expiry. */
export async function getValidAccessToken(
  userKey: string,
  store: ReturnType<typeof getTokenStore> = getTokenStore(),
): Promise<string> {
  const stored = await store.get(userKey);
  if (!stored) throw new Error(`User ${userKey} is not connected`);
  if (Date.now() < stored.expiresAt - 60_000) return stored.accessToken;
  const refreshed = await refreshTokens(userKey, store);
  return refreshed.accessToken;
}
