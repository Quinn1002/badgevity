import type { HevySet, HevyWorkout } from "../hevy/types";

/**
 * PR judging — FROZEN methodology (技术验证-进度.md V5, locked 2026-12-23).
 *
 * Validated against the official count on a real account: this exact
 * methodology reproduced Hevy's own Year-in-Review PR count in full,
 * while a weight-only variant found only a fraction of it. Do not
 * "simplify" it back to weight-only.
 *
 * Rules:
 * - Three PR types: max weight / Epley estimated 1RM / max reps at same weight.
 * - Warmup sets never count.
 * - The FIRST workout for an exercise only builds the baseline — no PRs.
 * - Per workout × exercise × type: at most ONE PR (this cap is what makes
 *   the count match Hevy's official number).
 * - Weight comparisons carry a 0.05kg tolerance: lb→kg conversion residue
 *   (long-tail float values just above a round weight) must not fabricate PRs.
 * - A set exceeding 2.5× the historical max still counts but is flagged
 *   `needsReview` (minimum anti-abuse measure, 规格 §1.3) — it is awarded
 *   with the flag, not silently dropped.
 * - Replay strictly in start_time ascending order (API history is NOT
 *   guaranteed chronological), and judge from the workouts payload locally —
 *   never fan out to exercise_history per exercise (76 extra requests ≈ 42s).
 */

export const WEIGHT_TOLERANCE_KG = 0.05;
export const ANOMALY_MULTIPLIER = 2.5;

export type PRType = "weight" | "e1rm" | "reps";

export interface PREvent {
  exerciseTemplateId: string;
  workoutId: string;
  /** Workout start time (ISO). */
  date: string;
  type: PRType;
  /** The PR value: kg for weight/e1rm, reps for reps. */
  value: number;
  /** Baseline value this PR beat. */
  previousValue: number;
  /** Weight context for reps PRs (the weight at which reps were beaten). */
  weightKg?: number;
  needsReview: boolean;
}

/** Empty values arrive as 0 in workouts payloads and null in history — both mean "none". */
export function num(v: number | null | undefined): number | null {
  return v === null || v === undefined || v === 0 ? null : v;
}

export function epley1RM(weightKg: number, reps: number): number {
  if (reps <= 1) return weightKg;
  return weightKg * (1 + reps / 30);
}

/** Bucket weights so float residue lands in the same bucket (0.05kg grid). */
function weightBucket(weightKg: number): number {
  return Math.round(weightKg * 20) / 20;
}

interface ExerciseBaseline {
  seenInWorkout: boolean;
  maxWeight: number;
  bestE1RM: number;
  /** bucket weight → best reps at that weight */
  bestRepsAtWeight: Map<number, number>;
}

export function judgePRs(workouts: HevyWorkout[]): PREvent[] {
  const sorted = [...workouts].sort((a, b) =>
    a.start_time.localeCompare(b.start_time),
  );
  const baselines = new Map<string, ExerciseBaseline>();
  const events: PREvent[] = [];

  for (const workout of sorted) {
    for (const exercise of workout.exercises) {
      const sets = exercise.sets.filter((s) => s.type !== "warmup");
      if (sets.length === 0) continue;

      const id = exercise.exercise_template_id;
      let base = baselines.get(id);
      const isFirstWorkout = !base;
      if (!base) {
        base = {
          seenInWorkout: true,
          maxWeight: 0,
          bestE1RM: 0,
          bestRepsAtWeight: new Map(),
        };
        baselines.set(id, base);
      }

      // Judge the whole workout against the baseline as it stood BEFORE it,
      // emitting at most one PR per type (frozen cap rule).
      if (!isFirstWorkout) {
        const found = judgeWorkoutAgainstBaseline(sets, base);
        for (const f of found) {
          events.push({
            exerciseTemplateId: id,
            workoutId: workout.id,
            date: workout.start_time,
            ...f,
          });
        }
      }

      // Then fold this workout into the baseline.
      for (const set of sets) foldSetIntoBaseline(set, base);
    }
  }

  return events;
}

function judgeWorkoutAgainstBaseline(
  sets: HevySet[],
  base: ExerciseBaseline,
): Array<Omit<PREvent, "exerciseTemplateId" | "workoutId" | "date">> {
  const out: Array<Omit<PREvent, "exerciseTemplateId" | "workoutId" | "date">> = [];

  let bestWeightSet: { weight: number; anomaly: boolean } | null = null;
  let bestE1RMSet: { value: number; weight: number } | null = null;
  let bestRepsSet: { reps: number; weight: number } | null = null;

  for (const set of sets) {
    const weight = num(set.weight_kg);
    const reps = num(set.reps);
    if (weight === null) continue;

    if (weight > base.maxWeight + WEIGHT_TOLERANCE_KG) {
      if (!bestWeightSet || weight > bestWeightSet.weight) {
        bestWeightSet = {
          weight,
          anomaly: base.maxWeight > 0 && weight > base.maxWeight * ANOMALY_MULTIPLIER,
        };
      }
    }

    if (reps !== null) {
      const e1rm = epley1RM(weight, reps);
      if (e1rm > base.bestE1RM + WEIGHT_TOLERANCE_KG) {
        if (!bestE1RMSet || e1rm > bestE1RMSet.value) {
          bestE1RMSet = { value: e1rm, weight };
        }
      }
      const bucket = weightBucket(weight);
      const prevReps = base.bestRepsAtWeight.get(bucket);
      if (prevReps !== undefined && reps > prevReps) {
        if (!bestRepsSet || reps > bestRepsSet.reps) {
          bestRepsSet = { reps, weight };
        }
      }
    }
  }

  if (bestWeightSet) {
    out.push({
      type: "weight",
      value: bestWeightSet.weight,
      previousValue: base.maxWeight,
      needsReview: bestWeightSet.anomaly,
    });
  }
  if (bestE1RMSet) {
    out.push({
      type: "e1rm",
      value: Math.round(bestE1RMSet.value * 10) / 10,
      previousValue: Math.round(base.bestE1RM * 10) / 10,
      needsReview: false,
    });
  }
  if (bestRepsSet) {
    out.push({
      type: "reps",
      value: bestRepsSet.reps,
      previousValue: base.bestRepsAtWeight.get(weightBucket(bestRepsSet.weight)) ?? 0,
      weightKg: bestRepsSet.weight,
      needsReview: false,
    });
  }
  return out;
}

function foldSetIntoBaseline(set: HevySet, base: ExerciseBaseline): void {
  const weight = num(set.weight_kg);
  const reps = num(set.reps);
  if (weight === null) return;
  if (weight > base.maxWeight) base.maxWeight = weight;
  if (reps !== null) {
    const e1rm = epley1RM(weight, reps);
    if (e1rm > base.bestE1RM) base.bestE1RM = e1rm;
    const bucket = weightBucket(weight);
    const prev = base.bestRepsAtWeight.get(bucket) ?? 0;
    if (reps > prev) base.bestRepsAtWeight.set(bucket, reps);
  }
}
