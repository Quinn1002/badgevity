import type { HevyWorkout } from "../hevy/types";
import { dayKey, formatDay } from "./metrics";
import { num } from "./pr";
import { templateTitle } from "./templates";
import { hourInZone } from "../tz";
import type { EvidenceSummary } from "./judge";

/**
 * Archaeology layer: pattern detectors that excavate personalised badges
 * from a user's own history. Patterns were validated against a prototype
 * (AI层原型验证）; this implementation is fully generic — detectors replay
 * whatever workouts they are given and hardcode no user's data.
 *
 * Counting conventions (deliberately different from PR judging):
 * - Volume / reps replay includes warmup sets: these milestones measure
 *   total work done, not records.
 * - Days and start hours use the user's own timezone (lib/tz.ts),
 *   threaded through as `tz` like everywhere else in the engine.
 * - At most ONE badge per detector family: the most representative hit.
 *   When one workout crosses both the highest volume and highest reps
 *   milestone, they merge into a single badge (prototype §1.1).
 */

export interface ExcavatedBadge {
  id: string;
  name: string;
  story: string;
  earnedAt: string;
  evidence: { detail: string; workoutId?: string; summary?: EvidenceSummary };
}

const VOLUME_MILESTONES: { value: number; words: string }[] = [
  { value: 10_000, words: "Ten Thousand Kilos" },
  { value: 50_000, words: "Fifty Thousand Kilos" },
  { value: 100_000, words: "One Hundred Thousand Kilos" },
  { value: 250_000, words: "Two Hundred Fifty Thousand Kilos" },
  { value: 500_000, words: "Five Hundred Thousand Kilos" },
  { value: 1_000_000, words: "One Million Kilos" },
];

const REPS_MILESTONES: { value: number; words: string }[] = [
  { value: 1_000, words: "One Thousand Reps" },
  { value: 5_000, words: "Five Thousand Reps" },
  { value: 10_000, words: "Ten Thousand Reps" },
  { value: 50_000, words: "Fifty Thousand Reps" },
  { value: 100_000, words: "One Hundred Thousand Reps" },
];

const EXERCISE_REPS_MILESTONES = [100, 250, 500, 1000];

const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

interface WorkoutTotals {
  workout: HevyWorkout;
  volumeKg: number;
  reps: number;
}

function workoutTotals(w: HevyWorkout): WorkoutTotals {
  let volumeKg = 0;
  let reps = 0;
  for (const ex of w.exercises) {
    for (const set of ex.sets) {
      const r = num(set.reps);
      if (r !== null) reps += r;
      const weight = num(set.weight_kg);
      if (weight !== null && r !== null) volumeKg += weight * r;
    }
  }
  return { workout: w, volumeKg, reps };
}

interface Crossing {
  milestone: { value: number; words: string };
  workout: HevyWorkout;
  before: number;
  after: number;
}

/** Highest milestone crossed per cumulative series, with its crossing workout. */
function highestCrossing(
  totals: WorkoutTotals[],
  pick: (t: WorkoutTotals) => number,
  milestones: { value: number; words: string }[],
): Crossing | null {
  let cumulative = 0;
  let best: Crossing | null = null;
  for (const t of totals) {
    const before = cumulative;
    cumulative += pick(t);
    for (const m of milestones) {
      if (before < m.value && cumulative >= m.value) {
        if (!best || m.value > best.milestone.value) {
          best = { milestone: m, workout: t.workout, before, after: cumulative };
        }
      }
    }
  }
  return best;
}

export function excavateBadges(workouts: HevyWorkout[], tz = "UTC"): ExcavatedBadge[] {
  const sorted = [...workouts].sort((a, b) => a.start_time.localeCompare(b.start_time));
  if (sorted.length === 0) return [];
  const totals = sorted.map(workoutTotals);
  const out: ExcavatedBadge[] = [];

  // ① + ② Lifetime volume / reps milestones (merged when the same workout
  // crosses both highest milestones — one workout, one story).
  const volCross = highestCrossing(totals, (t) => t.volumeKg, VOLUME_MILESTONES);
  const repCross = highestCrossing(totals, (t) => t.reps, REPS_MILESTONES);
  const merged = volCross && repCross && volCross.workout.id === repCross.workout.id;
  if (volCross) {
    const w = volCross.workout;
    const day = formatDay(w.start_time, tz);
    out.push({
      id: `arch-volume-${volCross.milestone.value}`,
      name: volCross.milestone.words,
      story: merged
        ? `'${w.title}' on ${day} carried you past ${fmt(volCross.milestone.value)} kg of lifetime volume AND ${fmt(repCross!.milestone.value)} total reps in a single session, ${fmt(volCross.before)} kg before it, ${fmt(volCross.after)} kg after.`
        : `'${w.title}' on ${day} carried your lifetime volume past ${fmt(volCross.milestone.value)} kg, ${fmt(volCross.before)} kg before it, ${fmt(volCross.after)} kg after.`,
      earnedAt: w.start_time,
      evidence: {
        detail: `Crossed ${fmt(volCross.milestone.value)} kg, '${w.title}', ${day}`,
        workoutId: w.id,
        summary: {
          headline: merged
            ? `Crossed ${fmt(volCross.milestone.value)} kg and ${fmt(repCross!.milestone.value)} reps in one session`
            : `Lifetime volume crossed ${fmt(volCross.milestone.value)} kg`,
          facts: merged
            ? [
                { label: "Volume after", value: `${fmt(volCross.after)} kg` },
                { label: "Reps crossed", value: fmt(repCross!.milestone.value) },
                { label: "Workout", value: w.title },
                { label: "Date", value: day },
              ]
            : [
                { label: "Before", value: `${fmt(volCross.before)} kg` },
                { label: "After", value: `${fmt(volCross.after)} kg` },
                { label: "Workout", value: w.title },
                { label: "Date", value: day },
              ],
        },
      },
    });
  }
  if (repCross && !merged) {
    const w = repCross.workout;
    const day = formatDay(w.start_time, tz);
    out.push({
      id: `arch-reps-${repCross.milestone.value}`,
      name: repCross.milestone.words,
      story: `'${w.title}' on ${day} carried your lifetime reps past ${fmt(repCross.milestone.value)}, ${fmt(repCross.before)} before it, ${fmt(repCross.after)} after.`,
      earnedAt: w.start_time,
      evidence: {
        detail: `Crossed ${fmt(repCross.milestone.value)} reps, '${w.title}', ${day}`,
        workoutId: w.id,
        summary: {
          headline: `Lifetime reps crossed ${fmt(repCross.milestone.value)}`,
          facts: [
            { label: "Before", value: fmt(repCross.before) },
            { label: "After", value: fmt(repCross.after) },
            { label: "Workout", value: w.title },
            { label: "Date", value: day },
          ],
        },
      },
    });
  }

  // ③ The comeback: largest gap (≥30 days) between consecutive training days.
  const days = [...new Set(sorted.map((w) => dayKey(w.start_time, tz)))].sort();
  let bestGap: { days: number; returnWorkout: HevyWorkout; prevDay: string } | null = null;
  for (let i = 1; i < days.length; i++) {
    const gap =
      (new Date(days[i]).getTime() - new Date(days[i - 1]).getTime()) / 86_400_000;
    if (gap >= 30 && (!bestGap || gap > bestGap.days)) {
      const returnWorkout = sorted.find((w) => dayKey(w.start_time, tz) === days[i])!;
      bestGap = { days: gap, returnWorkout, prevDay: days[i - 1] };
    }
  }
  if (bestGap) {
    const w = bestGap.returnWorkout;
    out.push({
      id: `arch-comeback-${bestGap.days}`,
      name: `Back After ${bestGap.days} Days`,
      story: `After ${bestGap.days} days away, the longest break in your history, you came back with '${w.title}' on ${formatDay(w.start_time, tz)}.`,
      earnedAt: w.start_time,
      evidence: {
        detail: `${bestGap.days}-day gap after ${formatDay(bestGap.prevDay, tz)}, returned with '${w.title}', ${formatDay(w.start_time, tz)}`,
        workoutId: w.id,
        summary: {
          headline: `Back after ${bestGap.days} days away`,
          facts: [
            { label: "Days away", value: `${bestGap.days}` },
            { label: "Previous session", value: formatDay(bestGap.prevDay, tz) },
            { label: "Returned with", value: w.title },
            { label: "Date", value: formatDay(w.start_time, tz) },
          ],
        },
      },
    });
  }

  // ④ Per-exercise cumulative reps milestone (highest tier reached anywhere;
  // ties broken by the exercise's total reps).
  const perExercise = new Map<
    string,
    { total: number; crossing?: { milestone: number; workout: HevyWorkout } }
  >();
  for (const w of sorted) {
    // Aggregate this workout's reps per exercise first, so a crossing is
    // attributed to the workout as a whole.
    const perWorkout = new Map<string, number>();
    for (const ex of w.exercises) {
      let r = 0;
      for (const set of ex.sets) {
        const reps = num(set.reps);
        if (reps !== null) r += reps;
      }
      if (r > 0) perWorkout.set(ex.exercise_template_id, (perWorkout.get(ex.exercise_template_id) ?? 0) + r);
    }
    for (const [id, r] of perWorkout) {
      const entry = perExercise.get(id) ?? { total: 0 };
      const before = entry.total;
      entry.total += r;
      for (const m of EXERCISE_REPS_MILESTONES) {
        if (before < m && entry.total >= m) {
          if (!entry.crossing || m > entry.crossing.milestone) {
            entry.crossing = { milestone: m, workout: w };
          }
        }
      }
      perExercise.set(id, entry);
    }
  }
  let bestExercise: { id: string; total: number; milestone: number; workout: HevyWorkout } | null = null;
  for (const [id, entry] of perExercise) {
    if (!entry.crossing) continue;
    if (
      !bestExercise ||
      entry.crossing.milestone > bestExercise.milestone ||
      (entry.crossing.milestone === bestExercise.milestone && entry.total > bestExercise.total)
    ) {
      bestExercise = { id, total: entry.total, milestone: entry.crossing.milestone, workout: entry.crossing.workout };
    }
  }
  if (bestExercise) {
    const title = templateTitle(bestExercise.id) ?? "Unknown Exercise";
    const w = bestExercise.workout;
    out.push({
      id: `arch-exercise-${bestExercise.id}-${bestExercise.milestone}`,
      name: `${title} × ${bestExercise.milestone}`,
      story: `No fanfare, just reps: '${w.title}' on ${formatDay(w.start_time, tz)} took your lifetime ${title} total past ${bestExercise.milestone} reps (now ${fmt(bestExercise.total)}).`,
      earnedAt: w.start_time,
      evidence: {
        detail: `Crossed ${bestExercise.milestone} lifetime reps of ${title}, '${w.title}', ${formatDay(w.start_time, tz)}`,
        workoutId: w.id,
        summary: {
          headline: `Crossed ${bestExercise.milestone} lifetime reps of ${title}`,
          facts: [
            { label: "Lifetime reps", value: fmt(bestExercise.total) },
            { label: "Crossed in", value: w.title },
            { label: "Date", value: formatDay(w.start_time, tz) },
          ],
        },
      },
    });
  }

  // ⑤ Start-hour fingerprint: ≥10 workouts and ≥60% in a single hour.
  if (sorted.length >= 10) {
    const hourCounts = new Map<number, number>();
    for (const w of sorted) {
      const h = tz === "UTC" ? new Date(w.start_time).getUTCHours() : hourInZone(w.start_time, tz);
      hourCounts.set(h, (hourCounts.get(h) ?? 0) + 1);
    }
    let modalHour = -1;
    let modalCount = 0;
    for (const [h, c] of hourCounts) {
      if (c > modalCount) { modalHour = h; modalCount = c; }
    }
    if (modalHour >= 0 && modalCount / sorted.length >= 0.6) {
      // First workout at which the fingerprint held (≥10 seen, ≥60% modal).
      let seen = 0;
      let modalSeen = 0;
      let earned: HevyWorkout | undefined;
      for (const w of sorted) {
        seen += 1;
        if ((tz === "UTC" ? new Date(w.start_time).getUTCHours() : hourInZone(w.start_time, tz)) === modalHour) modalSeen += 1;
        if (seen >= 10 && modalSeen / seen >= 0.6) { earned = w; break; }
      }
      out.push({
        id: `arch-hour-${modalHour}`,
        name: `The ${modalHour} O'Clock Lifter`,
        story: `${modalCount} of your ${sorted.length} workouts started in the ${String(modalHour).padStart(2, "0")}:00 hour, a fingerprint no generic badge would ever notice.`,
        earnedAt: (earned ?? sorted[sorted.length - 1]).start_time,
        evidence: {
          detail: `${modalCount}/${sorted.length} workouts started at ${String(modalHour).padStart(2, "0")}:00`,
          workoutId: earned?.id,
          summary: {
            headline: `The ${String(modalHour).padStart(2, "0")}:00 lifter`,
            facts: [
              {
                label: `Workouts started at ${String(modalHour).padStart(2, "0")}:00`,
                value: `${modalCount} of ${sorted.length}`,
              },
              {
                label: "Share",
                value: `${Math.round((modalCount / sorted.length) * 100)}%`,
              },
            ],
          },
        },
      });
    }
  }

  // ⑥ Twice in a day: first day with ≥2 workouts.
  const byDay = new Map<string, HevyWorkout[]>();
  for (const w of sorted) {
    const d = dayKey(w.start_time, tz);
    const arr = byDay.get(d) ?? [];
    arr.push(w);
    byDay.set(d, arr);
  }
  for (const [day, ws] of [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (ws.length >= 2) {
      out.push({
        id: `arch-twice-${day}`,
        name: "Twice in a Day",
        story: `Two sessions in one day: ${ws.map((w) => `'${w.title}'`).join(" and ")} on ${formatDay(day, tz)}.`,
        earnedAt: ws[ws.length - 1].start_time,
        evidence: {
          detail: `${ws.length} workouts on ${formatDay(day, tz)}, ${ws.map((w) => `'${w.title}'`).join(", ")}`,
          workoutId: ws[ws.length - 1].id,
          summary: {
            headline: "Two workouts in one day",
            facts: [
              { label: "Date", value: formatDay(day, tz) },
              { label: "Sessions", value: `${ws.length}` },
              {
                label: "Workouts",
                value: ws.map((w) => w.title).join(" and "),
              },
            ],
          },
        },
      });
      break;
    }
  }

  return out;
}
