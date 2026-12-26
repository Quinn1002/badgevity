/**
 * Smoke test for the two-stage sync engine (lib/hevy/sync.ts) against a fake
 * Hevy source — no network, no real account.
 *
 * Run:  node --experimental-transform-types scripts/smoke-sync.ts
 *
 * Scenario: 75 workouts over ~25 weeks (8 pages). L1 sees only the newest 30
 * (3 pages); L2 backfill must merge the rest, light additional badges
 * (newlyEarnedKeys), complete, and set a watermark. An events delta then
 * adds one workout and deletes one; incremental sync must apply both and
 * advance the watermark.
 */
process.env.SYNC_STORE = "memory";

import type { HevyWorkout, WorkoutEvent } from "../lib/hevy/types";

let runBackfill: typeof import("../lib/hevy/sync").runBackfill;
let runIncrementalSync: typeof import("../lib/hevy/sync").runIncrementalSync;
let getSyncStore: typeof import("../lib/store/sync-store").getSyncStore;
let judgeBadges: typeof import("../lib/engine/judge").judgeBadges;
let earnedBadgeKeys: typeof import("../lib/engine/judge").earnedBadgeKeys;

const CONNECTED_AT = "2026-12-22T09:00:00Z";
const USER = "smoke-user";

function makeWorkout(id: string, date: string, weight: number): HevyWorkout {
  return {
    id,
    title: "Smoke workout",
    start_time: `${date}T07:30:00Z`,
    end_time: `${date}T08:10:00Z`,
    exercises: [
      {
        exercise_template_id: "23E92538",
        sets: [
          { type: "warmup", weight_kg: 5, reps: 10, distance_meters: null, duration_seconds: null, rpe: null },
          { type: "normal", weight_kg: weight, reps: 10, distance_meters: null, duration_seconds: null, rpe: null },
        ],
      },
    ],
  };
}

// 75 workouts: Mon/Wed/Fri for 25 weeks ending 2026-12-21, newest first.
const all: HevyWorkout[] = [];
{
  const end = new Date("2026-12-21T07:30:00Z").getTime();
  let n = 0;
  for (let i = 0; i < 75; i++) {
    const d = new Date(end - i * 3 * 24 * 3600 * 1000);
    const iso = d.toISOString().slice(0, 10);
    all.push(makeWorkout(`w-${String(75 - i).padStart(3, "0")}`, iso, 10 + (n++ % 3)));
  }
  all.sort((a, b) => b.start_time.localeCompare(a.start_time));
}

const PAGE = 10;
const pageCount = Math.ceil(all.length / PAGE);
let pendingEvents: WorkoutEvent[] = [];

const fakeSource = {
  async getWorkoutsPage(page: number) {
    return {
      page_count: pageCount,
      workouts: all.slice((page - 1) * PAGE, page * PAGE),
    };
  },
  async getWorkoutEvents(_since: string) {
    const evs = pendingEvents;
    pendingEvents = [];
    return evs;
  },
};

function assert(cond: boolean, label: string) {
  if (!cond) {
    console.error(`FAIL: ${label}`);
    process.exit(1);
  }
  console.log(`ok: ${label}`);
}

async function main() {
  ({ runBackfill, runIncrementalSync } = await import("../lib/hevy/sync"));
  ({ getSyncStore } = await import("../lib/store/sync-store"));
  ({ judgeBadges, earnedBadgeKeys } = await import("../lib/engine/judge"));

  const store = getSyncStore();
  const seed = all.slice(0, 30); // L1: newest 3 pages
  const baselineKeys = earnedBadgeKeys(judgeBadges(seed, { connectedAt: CONNECTED_AT }));

  const state = await runBackfill(USER, seed, CONNECTED_AT, { source: fakeSource, store });
  assert(state.backfill.status === "complete", "L2 backfill completes");
  assert(state.workouts.length === all.length, `full history merged (${state.workouts.length}/${all.length})`);
  assert(typeof state.watermark === "string" && state.watermark.length > 0, "watermark stored after backfill");
  assert(state.newlyEarnedKeys.length > 0, `backfill lit new badges beyond L1 baseline (${state.newlyEarnedKeys.length}: ${state.newlyEarnedKeys.join(", ")})`);
  // Ladder tier-ups replace the old key (STREAK@1 → STREAK@3), so verify
  // against a fresh re-judge + diff rather than naive addition.
  const { diffEarnedKeys } = await import("../lib/engine/judge");
  const finalKeys = earnedBadgeKeys(judgeBadges(state.workouts, { connectedAt: CONNECTED_AT }));
  assert(
    JSON.stringify(state.earnedKeys) === JSON.stringify(finalKeys),
    "earnedKeys match a fresh re-judge of the full history",
  );
  assert(
    JSON.stringify(state.newlyEarnedKeys) === JSON.stringify(diffEarnedKeys(baselineKeys, finalKeys)),
    "newlyEarnedKeys = diff(baseline, final)",
  );

  const firstWatermark = state.watermark!;
  await new Promise((r) => setTimeout(r, 10));

  const added = makeWorkout("w-new", "2026-12-23", 20);
  pendingEvents = [
    { type: "updated", workout: added },
    { type: "deleted", id: all[all.length - 1].id },
  ];
  const inc = await runIncrementalSync(USER, CONNECTED_AT, { source: fakeSource, store });
  assert(inc.appliedEvents === 2, "incremental applied 2 events");
  assert(inc.state.workouts.length === all.length, "add + delete keeps count stable");
  assert(inc.state.workouts.some((w) => w.id === "w-new"), "new workout upserted");
  assert(!inc.state.workouts.some((w) => w.id === all[all.length - 1].id), "deleted workout removed");
  assert(inc.state.watermark! > firstWatermark, "watermark advanced");

  console.log("\nSMOKE PASS: L2 backfill + events incremental sync");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
