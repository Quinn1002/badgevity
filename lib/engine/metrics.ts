import type { HevyWorkout } from "../hevy/types";
import { num } from "./pr";
import { COVERAGE_EXCLUDED_MUSCLES, templateMuscle } from "./templates";

/**
 * Aggregate metrics over a user's full workout history.
 * All functions are pure and re-runnable — judging must be reproducible
 * from the same payload (规格 §1.2: 判定结果可复算、可解释).
 *
 * Timezone note: Hevy timestamps are ISO strings; day/week bucketing below
 * uses the timestamp's own date portion. Aligning to the user's local
 * timezone is a TODO before public launch.
 */

/** Catalog units are simple plurals ("weeks", "sessions"); "kg" has no plural form. */
export function unitLabel(unit: string, n: number): string {
  return n === 1 && unit.endsWith("s") ? unit.slice(0, -1) : unit;
}

export interface UserMetrics {
  /** Distinct calendar days with ≥1 workout. */
  trainingDays: number;
  sessions: number;
  /** Longest run of consecutive ISO weeks each containing ≥1 workout. */
  longestStreakWeeks: number;
  /** Current streak (weeks) ending at the most recent workout week. */
  currentStreakWeeks: number;
  totalVolumeKg: number;
  totalHours: number;
  totalSets: number;
  totalReps: number;
  distinctExercises: number;
  /**
   * Distinct primary muscle groups across all exercises, via the official
   * template table (templates.ts); cardio / other / full_body excluded.
   * Unknown (custom) template IDs contribute nothing.
   */
  muscleGroups: number;
  /** exercise_template_id → heaviest single set (kg). */
  maxWeightByExercise: Map<string, number>;
  /** Longest gap between consecutive training days. */
  longestGapDays: number;
  /** Any workout starting before 07:00. */
  hasEarlyBird: boolean;
  /** Any workout starting at/after 23:00. */
  hasNightOwl: boolean;
  /** Longest single workout, minutes. */
  longestSessionMinutes: number;
  /** Any workout with attached media. */
  hasPhotoWorkout: boolean;
  /** Date (ISO) of the first workout that fell in the Christmas-week window check etc. */
  workoutDates: string[];
}

export function dayKey(iso: string): string {
  return iso.slice(0, 10);
}

/**
 * Display form of a day ("Mar 23, 2026"), matching lib/format's formatDate.
 * Evidence strings are built here in the engine, so they format dates at
 * the source instead of leaking the raw dayKey (Q9). UTC, because dayKey
 * itself is the timestamp's UTC date portion.
 */
export function formatDay(iso: string): string {
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** ISO week key like "2026-W52" (UTC-based, good enough for streak bucketing). */
export function isoWeekKey(iso: string): { key: string; ordinal: number } {
  const d = new Date(iso);
  const date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = (date.getUTCDay() + 6) % 7; // Mon=0
  date.setUTCDate(date.getUTCDate() - dayNum + 3); // Thursday of this week
  const isoYear = date.getUTCFullYear();
  const firstThursday = new Date(Date.UTC(isoYear, 0, 4));
  const fday = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - fday + 3);
  const week = 1 + Math.round((date.getTime() - firstThursday.getTime()) / (7 * 86_400_000));
  return {
    key: `${isoYear}-W${String(week).padStart(2, "0")}`,
    // Continuous week ordinal so year boundaries don't break streak runs.
    ordinal: Math.floor(date.getTime() / (7 * 86_400_000)),
  };
}

export function computeMetrics(workouts: HevyWorkout[]): UserMetrics {
  const sorted = [...workouts].sort((a, b) => a.start_time.localeCompare(b.start_time));

  const days = new Set<string>();
  const weekOrdinals = new Set<number>();
  const exercises = new Set<string>();
  const muscleGroups = new Set<string>();
  const maxWeightByExercise = new Map<string, number>();

  let totalVolumeKg = 0;
  let totalSeconds = 0;
  let totalSets = 0;
  let totalReps = 0;
  let hasEarlyBird = false;
  let hasNightOwl = false;
  let longestSessionMinutes = 0;
  let hasPhotoWorkout = false;

  for (const w of sorted) {
    days.add(dayKey(w.start_time));
    weekOrdinals.add(isoWeekKey(w.start_time).ordinal);

    const start = new Date(w.start_time);
    const hour = start.getUTCHours();
    if (hour < 7) hasEarlyBird = true;
    if (hour >= 23) hasNightOwl = true;

    const durationSec = (new Date(w.end_time).getTime() - start.getTime()) / 1000;
    if (durationSec > 0) {
      totalSeconds += durationSec;
      longestSessionMinutes = Math.max(longestSessionMinutes, durationSec / 60);
    }
    if (w.media && w.media.length > 0) hasPhotoWorkout = true;

    for (const ex of w.exercises) {
      exercises.add(ex.exercise_template_id);
      const muscle = templateMuscle(ex.exercise_template_id);
      if (muscle && !COVERAGE_EXCLUDED_MUSCLES.has(muscle)) muscleGroups.add(muscle);
      for (const set of ex.sets) {
        totalSets += 1;
        const weight = num(set.weight_kg);
        const reps = num(set.reps);
        if (reps !== null) totalReps += reps;
        if (weight !== null) {
          if (reps !== null) totalVolumeKg += weight * reps;
          const prev = maxWeightByExercise.get(ex.exercise_template_id) ?? 0;
          if (weight > prev) maxWeightByExercise.set(ex.exercise_template_id, weight);
        }
      }
    }
  }

  // Streaks: longest run of consecutive week ordinals, and the run that
  // ends at the most recent workout week.
  const ordinals = [...weekOrdinals].sort((a, b) => a - b);
  let longest = 0;
  let run = 0;
  let prev: number | null = null;
  for (const o of ordinals) {
    run = prev !== null && o === prev + 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = o;
  }
  const currentStreak = run; // after the loop, `run` is the trailing run

  // Longest gap between consecutive training days.
  const dayList = [...days].sort();
  let longestGapDays = 0;
  for (let i = 1; i < dayList.length; i++) {
    const gap =
      (new Date(dayList[i]).getTime() - new Date(dayList[i - 1]).getTime()) / 86_400_000;
    longestGapDays = Math.max(longestGapDays, gap);
  }

  return {
    trainingDays: days.size,
    sessions: sorted.length,
    longestStreakWeeks: longest,
    currentStreakWeeks: currentStreak,
    totalVolumeKg: Math.round(totalVolumeKg),
    totalHours: Math.round((totalSeconds / 3600) * 10) / 10,
    totalSets,
    totalReps,
    distinctExercises: exercises.size,
    muscleGroups: muscleGroups.size,
    maxWeightByExercise,
    longestGapDays,
    hasEarlyBird,
    hasNightOwl,
    longestSessionMinutes: Math.round(longestSessionMinutes),
    hasPhotoWorkout,
    workoutDates: dayList,
  };
}

/** Sum of the best bench + squat + deadlift; null unless all three exist. */
export function clubTotalKg(
  metrics: UserMetrics,
  templateGroups: { bench: string[]; squat: string[]; deadlift: string[] },
): number | null {
  const best = (ids: string[]) =>
    ids.reduce((m, id) => Math.max(m, metrics.maxWeightByExercise.get(id) ?? 0), 0);
  const b = best(templateGroups.bench);
  const s = best(templateGroups.squat);
  const d = best(templateGroups.deadlift);
  if (b === 0 || s === 0 || d === 0) return null;
  return b + s + d;
}
