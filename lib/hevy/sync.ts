import {
  diffEarnedKeys,
  earnedBadgeKeys,
  judgeBadges,
} from "../engine/judge";
import {
  emptySyncState,
  getSyncStore,
  type SyncStore,
  type UserSyncState,
} from "../store/sync-store";
import { FETCH_CONCURRENCY, HevyClient, L1_PAGES, PAGE_SIZE } from "./client";
import { getValidAccessToken } from "./oauth";
import type { HevyWorkout, WorkoutEvent } from "./types";

/**
 * Two-stage sync engine (技术验证-进度.md V3, 规格 §3.2/§3.3):
 *
 * - L1 (page path, lib/data.ts): newest 3 pages → judge → render immediately.
 * - L2 (here): background backfill of the remaining pages, concurrency 5
 *   (measured hard requirement). Pages are merged in batches; after each
 *   batch the merged history is re-judged and any badge keys that were not
 *   in the L1 baseline are recorded as `newlyEarnedKeys` — the reveal layer
 *   （揭晓层） renders those as "newly earned", everything else as settled.
 * - After L2 completes, a watermark is stored and later visits only pull
 *   `GET /workouts/events?since=<watermark>` and apply the delta.
 *
 * The watermark is the moment the backfill STARTED, not when it finished:
 * anything changed mid-backfill is re-delivered by the events feed and
 * upserts are idempotent, so overlap is safe and gaps are impossible.
 */

/** Minimal source interface so the engine can be smoke-tested with a fake. */
export interface WorkoutSource {
  getWorkoutsPage(page: number): Promise<{ page_count: number; workouts: HevyWorkout[] }>;
  getWorkoutEvents(since: string): Promise<WorkoutEvent[]>;
}

export interface SyncStatusView {
  phase: "demo" | "idle" | "backfilling" | "complete" | "failed";
  fetchedWorkouts: number;
  totalWorkouts: number | null;
  watermark: string | null;
  newlyEarnedCount: number;
}

export function toSyncStatusView(state: UserSyncState | null): SyncStatusView {
  if (!state) {
    return { phase: "idle", fetchedWorkouts: 0, totalWorkouts: null, watermark: null, newlyEarnedCount: 0 };
  }
  const phase =
    state.backfill.status === "running"
      ? "backfilling"
      : state.backfill.status === "complete"
        ? "complete"
        : state.backfill.status === "failed"
          ? "failed"
          : "idle";
  return {
    phase,
    fetchedWorkouts: state.backfill.fetchedWorkouts,
    totalWorkouts: state.backfill.totalWorkouts,
    watermark: state.watermark,
    newlyEarnedCount: state.newlyEarnedKeys.length,
  };
}

// --- Pure merge helpers (smoke-tested) --------------------------------------

function byNewestFirst(a: HevyWorkout, b: HevyWorkout): number {
  return b.start_time.localeCompare(a.start_time);
}

/** Upsert `incoming` into `existing` by workout id; result newest-first. */
export function mergeWorkouts(
  existing: HevyWorkout[],
  incoming: HevyWorkout[],
): HevyWorkout[] {
  const map = new Map(existing.map((w) => [w.id, w]));
  for (const w of incoming) map.set(w.id, w);
  return [...map.values()].sort(byNewestFirst);
}

/** Apply an events delta: `updated` upserts the full payload, `deleted` removes. */
export function applyWorkoutEvents(
  workouts: HevyWorkout[],
  events: WorkoutEvent[],
): HevyWorkout[] {
  const map = new Map(workouts.map((w) => [w.id, w]));
  for (const ev of events) {
    if (ev.type === "deleted") {
      const id = ev.id ?? ev.workout?.id;
      if (id) map.delete(id);
    } else if (ev.workout) {
      map.set(ev.workout.id, ev.workout);
    }
  }
  return [...map.values()].sort(byNewestFirst);
}

// --- L2 backfill -------------------------------------------------------------

const backfillJobs = new Map<string, Promise<UserSyncState>>();

export interface BackfillDeps {
  source?: WorkoutSource;
  store?: SyncStore;
}

async function resolveSource(userKey: string, deps: BackfillDeps): Promise<WorkoutSource> {
  if (deps.source) return deps.source;
  const accessToken = await getValidAccessToken(userKey);
  return new HevyClient(accessToken);
}

/**
 * Run the L2 backfill to completion (awaitable — used by tests and by
 * kickoffBackfill). `seedWorkouts` are the L1 pages the page already judged;
 * the earned keys from that seed are the baseline for the reveal diff.
 */
export async function runBackfill(
  userKey: string,
  seedWorkouts: HevyWorkout[],
  connectedAt: string,
  deps: BackfillDeps = {},
  timeZone?: string,
): Promise<UserSyncState> {
  const store = deps.store ?? getSyncStore();
  const source = await resolveSource(userKey, deps);
  const startedAt = new Date().toISOString();

  const prior = (await store.get(userKey)) ?? emptySyncState();
  const baselineKeys =
    prior.backfill.status === "complete" && prior.earnedKeys.length > 0
      ? prior.earnedKeys
      : earnedBadgeKeys(judgeBadges(seedWorkouts, { connectedAt, timeZone }));

  let state: UserSyncState = {
    ...prior,
    workouts: mergeWorkouts(prior.workouts, seedWorkouts),
    earnedKeys: baselineKeys,
    backfill: {
      status: "running",
      fetchedWorkouts: seedWorkouts.length,
      totalWorkouts: prior.backfill.totalWorkouts,
      startedAt,
    },
  };
  await store.save(userKey, state);

  try {
    const first = await source.getWorkoutsPage(1);
    const totalPages = first.page_count;
    state = {
      ...state,
      workouts: mergeWorkouts(state.workouts, first.workouts),
      backfill: {
        ...state.backfill,
        totalWorkouts: totalPages * PAGE_SIZE, // upper bound; last page may be partial
      },
    };
    await store.save(userKey, state);

    // Remaining pages in concurrency-sized batches: merge + re-judge after
    // each batch so badges light up progressively during the wait.
    const remaining: number[] = [];
    for (let p = L1_PAGES + 1; p <= totalPages; p++) remaining.push(p);
    for (let i = 0; i < remaining.length; i += FETCH_CONCURRENCY) {
      const batch = remaining.slice(i, i + FETCH_CONCURRENCY);
      const pages = await Promise.all(batch.map((p) => source.getWorkoutsPage(p)));
      const merged = mergeWorkouts(state.workouts, pages.flatMap((pg) => pg.workouts));
      const keys = earnedBadgeKeys(judgeBadges(merged, { connectedAt, timeZone }));
      state = {
        ...state,
        workouts: merged,
        newlyEarnedKeys: diffEarnedKeys(baselineKeys, keys),
        backfill: { ...state.backfill, fetchedWorkouts: merged.length },
      };
      await store.save(userKey, state);
    }

    const finalKeys = earnedBadgeKeys(judgeBadges(state.workouts, { connectedAt, timeZone }));
    state = {
      ...state,
      watermark: startedAt,
      earnedKeys: finalKeys,
      newlyEarnedKeys: diffEarnedKeys(baselineKeys, finalKeys),
      backfill: {
        ...state.backfill,
        status: "complete",
        fetchedWorkouts: state.workouts.length,
        completedAt: new Date().toISOString(),
      },
    };
    await store.save(userKey, state);
    return state;
  } catch (err) {
    state = {
      ...state,
      backfill: {
        ...state.backfill,
        status: "failed",
        error: err instanceof Error ? err.message : String(err),
      },
    };
    await store.save(userKey, state);
    throw err;
  }
}

/**
 * Fire-and-forget entry used by the page path: starts L2 if it isn't already
 * running or complete. NOTE (MVP, single instance): the job lives in this
 * process; on a serverless platform this seam becomes a queue/cron trigger,
 * the engine functions stay the same.
 */
export function kickoffBackfill(
  userKey: string,
  seedWorkouts: HevyWorkout[],
  connectedAt: string,
  deps: BackfillDeps = {},
  timeZone?: string,
): void {
  if (backfillJobs.has(userKey)) return;
  const store = deps.store ?? getSyncStore();
  void (async () => {
    const state = await store.get(userKey);
    if (state?.backfill.status === "complete") return;
    const job = runBackfill(userKey, seedWorkouts, connectedAt, deps, timeZone);
    backfillJobs.set(userKey, job);
    try {
      await job;
    } catch (err) {
      console.error(`L2 backfill failed for ${userKey}`, err);
    } finally {
      backfillJobs.delete(userKey);
    }
  })();
}

// --- Incremental sync (events?since=) ----------------------------------------

export interface IncrementalResult {
  appliedEvents: number;
  newlyEarnedKeys: string[];
  state: UserSyncState;
}

/**
 * Pull the events delta since the stored watermark, apply it to the cached
 * history, re-judge, and advance the watermark. Requires a completed
 * backfill (watermark set); callers fall back to L1 + kickoff otherwise.
 */
export async function runIncrementalSync(
  userKey: string,
  connectedAt: string,
  deps: BackfillDeps = {},
  timeZone?: string,
): Promise<IncrementalResult> {
  const store = deps.store ?? getSyncStore();
  const state = (await store.get(userKey)) ?? emptySyncState();
  if (!state.watermark || state.backfill.status !== "complete") {
    throw new Error("Incremental sync requires a completed backfill (no watermark)");
  }
  const source = await resolveSource(userKey, deps);
  const fetchStartedAt = new Date().toISOString();
  const events = await source.getWorkoutEvents(state.watermark);

  const merged = applyWorkoutEvents(state.workouts, events);
  const keys = earnedBadgeKeys(judgeBadges(merged, { connectedAt, timeZone }));
  const fresh = diffEarnedKeys(state.earnedKeys, keys);

  const next: UserSyncState = {
    ...state,
    workouts: merged,
    watermark: fetchStartedAt,
    earnedKeys: keys,
    // Union with any still-unacknowledged reveals from the backfill.
    newlyEarnedKeys: [...new Set([...state.newlyEarnedKeys, ...fresh])],
  };
  await store.save(userKey, next);
  return { appliedEvents: events.length, newlyEarnedKeys: fresh, state: next };
}
