import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { after } from "next/server";
import { DEMO_CONNECTED_AT, DEMO_WORKOUTS } from "./demo";
import {
  judgeBadges,
  type JudgeContext,
  type JudgeOutput,
} from "./engine/judge";
import {
  buildEvidenceCards,
  type WorkoutCardData,
} from "./engine/workout-card";
import { HevyClient } from "./hevy/client";
import {
  getValidAccessToken,
  refreshTokensIfStale,
  TokenEndpointError,
} from "./hevy/oauth";
import {
  kickoffBackfill,
  runIncrementalSync,
  toSyncStatusView,
  type SyncStatusView,
} from "./hevy/sync";
import type { HevyWorkout } from "./hevy/types";
import { getSessionUserKey } from "./session";
import { getSyncStore } from "./store/sync-store";
import { getTokenStore, tokenStorePersistsInline } from "./store/token-store";
import { TIMEZONE_COOKIE, decodeTimeZoneCookie, resolveTimeZone } from "./tz";

export interface AlbumData {
  source: "live" | "demo";
  username?: string;
  /** The timezone all judging and date display ran in (IANA name). */
  timeZone: string;
  output: JudgeOutput;
  /** Sync phase for the UI （同步中状态， 规格 §3.3) and the /api/sync poll. */
  sync: SyncStatusView;
  /**
   * Badge keys lit by the latest backfill/incremental pass that were not in
   * the previous baseline — the reveal layer （揭晓层） consumes this list to
   * distinguish "newly earned" from settled badges.
   */
  newlyEarnedKeys: string[];
  /** Most recent workouts (newest first, max 10) — the mount page picks a target workout from this list. */
  recentWorkouts: { id: string; title: string; start_time: string }[];
  /**
   * Workout-post card payloads for every workout some badge's evidence
   * cites, keyed by workout id (lib/engine/workout-card.ts). The badge
   * detail page renders the cited ones under "Why you earned it".
   */
  evidenceCards: Record<string, WorkoutCardData>;
}

/** Judge one history and build its evidence cards in the same pass. */
function judged(
  workouts: HevyWorkout[],
  ctx: JudgeContext,
  tz: string,
): { output: JudgeOutput; evidenceCards: Record<string, WorkoutCardData> } {
  const output = judgeBadges(workouts, ctx);
  return { output, evidenceCards: buildEvidenceCards(workouts, output, tz) };
}

/**
 * Outcome of a load. The demo fixture is ONLY ever returned for visitors
 * with no stored connection — a connected user whose live load fails gets
 * "session-expired" or "sync-failed", never the demo lifter's medals
 * (that silent substitution shipped once and read as "connected but
 * showing demo data"; see 交付说明 §10.17).
 */
export type AlbumLoadResult =
  | { status: "ok"; data: AlbumData }
  | { status: "session-expired"; username?: string }
  | { status: "sync-failed"; username?: string };

export interface LoadAlbumOptions {
  /** Where /api/refresh sends the visitor back to after refreshing. */
  returnTo?: string;
  /** True when this load already follows a refresh round-trip (loop guard). */
  alreadyRefreshed?: boolean;
  /**
   * How an expired access token is handled when the active token store
   * cannot persist a rotation from a render (legacy cookie store):
   * - "redirect" (pages): bounce through /api/refresh, a route handler,
   *   so the rotated refresh token is actually persisted. A refresh done
   *   during an RSC render cannot set cookies — the new pair survives
   *   only in that process's memory while the cookie keeps the old,
   *   now-dead refresh token (Hevy refresh tokens are single-use).
   * - "inline" (route handlers like /api/attach): the cookie context is
   *   writable, so getValidAccessToken may refresh in place.
   * - "none" (landing page): never refresh, never redirect; report
   *   "session-expired" and let the caller fall back to its showcase.
   *
   * With a server-side token store (persistsInline) the distinction is
   * moot: rotations persist from any context, so every mode simply
   * refreshes inline on the live path.
   */
  refreshMode?: "redirect" | "inline" | "none";
}

function recentWorkoutsOf(workouts: HevyWorkout[]) {
  return [...workouts]
    .sort((a, b) => b.start_time.localeCompare(a.start_time))
    .slice(0, 10)
    .map((w) => ({ id: w.id, title: w.title, start_time: w.start_time }));
}

/** Access tokens are proactively rotated once they are this close to expiry. */
const PROACTIVE_REFRESH_MARGIN_MS = 600_000;

/**
 * Keep the session warm: when the access token is within the proactive
 * margin, rotate it AFTER the response (never on the page's critical
 * path, never mid-render). Only scheduled when the token store persists
 * inline — with the legacy cookie store an after() callback can no
 * longer write the response's cookies, so the rotation would be lost;
 * cookie mode keeps the /api/refresh bounce instead.
 */
function scheduleProactiveRefresh(userKey: string, expiresAt: number): void {
  if (Date.now() < expiresAt - PROACTIVE_REFRESH_MARGIN_MS) return;
  if (!tokenStorePersistsInline()) return;
  after(async () => {
    try {
      await refreshTokensIfStale(userKey, PROACTIVE_REFRESH_MARGIN_MS);
    } catch (err) {
      console.error("Proactive token refresh failed", err);
    }
  });
}

const DEMO_SYNC: SyncStatusView = {
  phase: "demo",
  fetchedWorkouts: DEMO_WORKOUTS.length,
  totalWorkouts: DEMO_WORKOUTS.length,
  watermark: null,
  newlyEarnedCount: 0,
};

/**
 * Data path for the album / badge pages.
 * - Connected, backfill complete: judge the cached history locally, then a
 *   cheap events?since= incremental pass applies any delta (lib/hevy/sync.ts).
 * - Connected, first visits: L1 sync (newest 3 pages, ~1.7s) then judge, and
 *   L2 backfill is kicked off in the background — it merges remaining pages
 *   batch by batch, re-judges, and records newly lit badges in sync state.
 * - Not connected: demo fixture, clearly labelled.
 * - Connected but the live path fails: the cached history when one exists,
 *   otherwise an explicit failure status — never the demo fixture.
 */
export async function loadAlbumData(
  opts: LoadAlbumOptions = {},
): Promise<AlbumLoadResult> {
  const {
    returnTo = "/album",
    alreadyRefreshed = false,
    refreshMode = "redirect",
  } = opts;

  const userKey = await getSessionUserKey();
  if (!userKey) return { status: "ok", data: loadDemoAlbumData() };

  const store = getTokenStore();
  let stored: Awaited<ReturnType<typeof store.get>> = null;
  let storeReadFailed = false;
  try {
    stored = await store.get(userKey);
  } catch (err) {
    console.error("Token store read failed", err);
    storeReadFailed = true;
  }
  if (!stored) {
    // A session exists but its token record could not be READ (store
    // outage): that is a transient failure, not a missing connection —
    // never answer it with the demo fixture.
    if (storeReadFailed) return { status: "sync-failed" };
    return { status: "ok", data: loadDemoAlbumData() };
  }

  // --- Timezone resolution --------------------------------------------------
  // Judging runs in the user's own timezone. The freshest source is the
  // badgevity_tz cookie, which the browser rewrites from Intl on every
  // page view (components/TimezoneCookie.tsx); the token record is the
  // persistent copy, backfilled here the first time a zone shows up or
  // whenever the browser reports a different one (travel). Records with
  // neither judge in UTC, exactly as before this change.
  let tz = resolveTimeZone(stored.timeZone);
  try {
    const cookieTz = decodeTimeZoneCookie(
      (await cookies()).get(TIMEZONE_COOKIE)?.value,
    );
    if (cookieTz) tz = cookieTz;
  } catch {
    // No cookie scope (should not happen on the page path): keep the
    // record's zone.
  }
  if (tz !== stored.timeZone) {
    const toStore = { ...stored, timeZone: tz };
    stored = toStore;
    after(async () => {
      try {
        await store.save(userKey, toStore);
      } catch (err) {
        console.error("Timezone backfill save failed", err);
      }
    });
  }
  const judgeCtx = { connectedAt: stored.connectedAt, timeZone: tz };

  // --- Refresh gate -------------------------------------------------------
  // The access token is expired (or within the 60s safety margin
  // getValidAccessToken uses). What happens next depends on the store:
  //
  // - Server-side store (persistsInline): refreshes are safe from ANY
  //   context — the rotated pair is written to shared server storage,
  //   not to a cookie this render cannot set. Fall through to the live
  //   path; getValidAccessToken refreshes inline, and a truly dead pair
  //   surfaces as session-expired via the failure path below.
  //
  // - Legacy cookie store: refreshing mid-render would rotate the
  //   single-use refresh token without persisting the new one — the
  //   exact failure that stranded a connected user on demo data
  //   (§10.17). Bounce through /api/refresh instead; it refreshes in a
  //   route handler where the cookie write lands, then returns here
  //   with ?rf=1. If we already made that trip and the token is still
  //   stale, the stored pair is dead: session-expired, not a loop.
  const tokenStale = Date.now() >= stored.expiresAt - 60_000;
  if (tokenStale && refreshMode !== "inline" && !tokenStorePersistsInline()) {
    if (refreshMode === "redirect" && !alreadyRefreshed) {
      redirect(`/api/refresh?next=${encodeURIComponent(returnTo)}`);
    }
    return { status: "session-expired", username: stored.username };
  }

  // Kept in outer scope so the failure path can fall back to the cache.
  let cachedState: Awaited<ReturnType<ReturnType<typeof getSyncStore>["get"]>> = null;
  try {
    const syncStore = getSyncStore();
    const syncState = await syncStore.get(userKey);
    cachedState = syncState;

    if (syncState?.backfill.status === "complete") {
      try {
        const { state } = await runIncrementalSync(userKey, stored.connectedAt, {}, tz);
        scheduleProactiveRefresh(userKey, stored.expiresAt);
        return {
          status: "ok",
          data: {
            source: "live",
            timeZone: tz,
            username: stored.username,
            ...judged(state.workouts, judgeCtx, tz),
            sync: toSyncStatusView(state),
            newlyEarnedKeys: state.newlyEarnedKeys,
            recentWorkouts: recentWorkoutsOf(state.workouts),
          },
        };
      } catch (err) {
        // Incremental failed (e.g. token/network): serve the cache.
        console.error("Incremental sync failed, serving cached history", err);
        return {
          status: "ok",
          data: {
            source: "live",
            timeZone: tz,
            username: stored.username,
            ...judged(syncState.workouts, judgeCtx, tz),
            sync: toSyncStatusView(syncState),
            newlyEarnedKeys: syncState.newlyEarnedKeys,
            recentWorkouts: recentWorkoutsOf(syncState.workouts),
          },
        };
      }
    }

    const accessToken = await getValidAccessToken(userKey);
    const client = new HevyClient(accessToken);
    const workouts = await client.fetchRecentWorkouts();
    // L1 result renders now; L2 backfill runs after the response via
    // after(), with the client pre-built from the token captured here —
    // fire-and-forget fetches started inside the render get rejected
    // when the prerender completes (Cache Components), and the backfill
    // must not need cookie access later anyway.
    after(() =>
      kickoffBackfill(userKey, workouts, stored.connectedAt, { source: client }, tz),
    );
    scheduleProactiveRefresh(userKey, stored.expiresAt);
    return {
      status: "ok",
      data: {
        source: "live",
        timeZone: tz,
        username: stored.username,
        ...judged(workouts, judgeCtx, tz),
        sync: {
          phase: "backfilling",
          fetchedWorkouts: workouts.length,
          totalWorkouts: syncState?.backfill.totalWorkouts ?? null,
          watermark: syncState?.watermark ?? null,
          newlyEarnedCount: syncState?.newlyEarnedKeys.length ?? 0,
        },
        newlyEarnedKeys: syncState?.newlyEarnedKeys ?? [],
        recentWorkouts: recentWorkoutsOf(workouts),
      },
    };
  } catch (err) {
    console.error("Live album load failed", err);
    // Live path failed but a cached history exists: serve the cache with
    // phase=failed rather than dropping the user into the demo fixture.
    if (cachedState && cachedState.workouts.length > 0) {
      return {
        status: "ok",
        data: {
          source: "live",
          timeZone: tz,
          username: stored.username,
          ...judged(cachedState.workouts, judgeCtx, tz),
          sync: {
            phase: "failed",
            fetchedWorkouts: cachedState.workouts.length,
            totalWorkouts: cachedState.backfill.totalWorkouts,
            watermark: cachedState.watermark,
            newlyEarnedCount: cachedState.newlyEarnedKeys.length,
          },
          newlyEarnedKeys: cachedState.newlyEarnedKeys,
          recentWorkouts: recentWorkoutsOf(cachedState.workouts),
        },
      };
    }
    // No cache to stand on. A dead refresh token means the connection
    // itself is over — only reconnecting helps. Anything else is a
    // transient failure the user can retry.
    if (err instanceof TokenEndpointError && err.isInvalidGrant) {
      return { status: "session-expired", username: stored.username };
    }
    return { status: "sync-failed", username: stored.username };
  }
}

/**
 * The demo fixture judged on its own — used by the public /demo page, which
 * must show the fictional lifter's Case even to visitors who are themselves
 * connected (loadAlbumData would serve their live data instead).
 */
export function loadDemoAlbumData(): AlbumData {
  return {
    source: "demo",
    timeZone: "UTC",
    username: "demo",
    ...judged(
      DEMO_WORKOUTS,
      { connectedAt: DEMO_CONNECTED_AT, timeZone: "UTC" },
      "UTC",
    ),
    sync: DEMO_SYNC,
    newlyEarnedKeys: [],
    recentWorkouts: recentWorkoutsOf(DEMO_WORKOUTS),
  };
}
