import type { HevyWorkout } from "../hevy/types";
import { unitLabel } from "./metrics";
import { num } from "./pr";
import { monthKeyInZone } from "../tz";

/**
 * Duels: deterministic, read-only challenges generated from the user's own
 * history — "beat your best month". The current month is the month of the
 * most recent workout (not wall-clock time), so judging stays a pure
 * function of the workouts payload.
 *
 * Histories with fewer than 10 workouts get no duels: there is no
 * meaningful "past you" to duel yet.
 */

export interface Duel {
  id: string;
  title: string;
  /** e.g. "October You" — the historical best month, personified. */
  opponent: string;
  condition: string;
  current: number;
  target: number;
  unit: string;
  /** current / target, 0..1+ (not clamped, so over-completion shows). */
  ratio: number;
  /** ISO date (last day of the current month). */
  deadline: string;
  completed: boolean;
}

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function monthKey(iso: string, tz: string): string {
  return tz === "UTC" ? iso.slice(0, 7) : monthKeyInZone(iso, tz);
}

function lastDayOfMonth(key: string): string {
  const [y, m] = key.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${key}-${String(last).padStart(2, "0")}`;
}

function workoutVolumeKg(w: HevyWorkout): number {
  let v = 0;
  for (const ex of w.exercises) {
    for (const set of ex.sets) {
      const weight = num(set.weight_kg);
      const reps = num(set.reps);
      if (weight !== null && reps !== null) v += weight * reps;
    }
  }
  return v;
}

export function generateDuels(workouts: HevyWorkout[], tz = "UTC"): Duel[] {
  if (workouts.length < 10) return [];
  const sorted = [...workouts].sort((a, b) => a.start_time.localeCompare(b.start_time));
  const currentKey = monthKey(sorted[sorted.length - 1].start_time, tz);

  const months = new Map<string, { volumeKg: number; sessions: number }>();
  for (const w of sorted) {
    const key = monthKey(w.start_time, tz);
    const entry = months.get(key) ?? { volumeKg: 0, sessions: 0 };
    entry.volumeKg += workoutVolumeKg(w);
    entry.sessions += 1;
    months.set(key, entry);
  }

  const current = months.get(currentKey)!;
  const historical = [...months.entries()].filter(([k]) => k !== currentKey);
  if (historical.length === 0) return [];

  const deadline = lastDayOfMonth(currentKey);
  const duels: Duel[] = [];

  const bestVolume = historical.reduce((a, b) => (b[1].volumeKg > a[1].volumeKg ? b : a));
  if (bestVolume[1].volumeKg > 0) {
    const opponent = `${MONTH_NAMES[Number(bestVolume[0].slice(5, 7)) - 1]} You`;
    const target = Math.round(bestVolume[1].volumeKg);
    const cur = Math.round(current.volumeKg);
    duels.push({
      id: `duel-volume-${bestVolume[0]}`,
      title: `Outlift ${opponent}`,
      opponent,
      condition: `Lift more total volume this month than your best month ever (${opponent}: ${target.toLocaleString("en-US")} kg).`,
      current: cur,
      target,
      unit: "kg",
      ratio: target > 0 ? Math.round((cur / target) * 1000) / 1000 : 0,
      deadline,
      completed: cur >= target,
    });
  }

  const bestSessions = historical.reduce((a, b) => (b[1].sessions > a[1].sessions ? b : a));
  if (bestSessions[1].sessions > 0) {
    const opponent = `${MONTH_NAMES[Number(bestSessions[0].slice(5, 7)) - 1]} You`;
    const target = bestSessions[1].sessions;
    const cur = current.sessions;
    duels.push({
      id: `duel-sessions-${bestSessions[0]}`,
      title: `Out-train ${opponent}`,
      opponent,
      condition: `Complete more sessions this month than your best month ever (${opponent}: ${target} ${unitLabel("sessions", target)}).`,
      current: cur,
      target,
      unit: "sessions",
      ratio: target > 0 ? Math.round((cur / target) * 1000) / 1000 : 0,
      deadline,
      completed: cur >= target,
    });
  }

  return duels;
}
