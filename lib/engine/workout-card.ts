import type { HevyWorkout } from "../hevy/types";
import { timeInZone, zonedParts } from "../tz";
import { formatDay } from "./metrics";
import { num, type PREvent } from "./pr";
import type { JudgeOutput } from "./judge";

/**
 * Evidence cards for the detail page's "Why you earned it" section
 * (owner directives, 2026-12-27). Every earned badge's evidence renders
 * as one or more simplified Hevy-style workout posts: lifter header
 * (monogram initial; the API exposes no avatar) carrying the date, the
 * workout title large, and a stats row (Time / Volume / Records, Hevy's
 * own words, only what the payload carries). No exercise rows, and no
 * descriptive headline: the card IS the cited workout's post. Ladder
 * badges cite the workout that crossed the tier; aggregate findings
 * cite the workout their judging rests on. The evidence text line
 * survives only as the fallback for the rare badge no workout can be
 * cited for (the connection badges) or a cited workout the sync cache
 * no longer holds.
 *
 * Cards are built once per album load, for exactly the workouts some
 * badge's evidence cites, and keyed by workout id in AlbumData.
 */

export interface WorkoutCardData {
  id: string;
  title: string;
  /** Raw payload start_time (ISO); the chronological sort key. */
  startIso: string;
  /** "Dec 21, 2026" in the user's timezone. */
  dateLabel: string;
  /** "Monday" in the user's timezone. */
  weekdayLabel: string;
  /** Start time "11:09" in the user's timezone. */
  timeLabel: string;
  /** Whole minutes between start and end; null when the payload's
   *  end does not follow its start. */
  durationMin: number | null;
  /** Sum of weight x reps over every set, rounded to whole kg. */
  volumeKg: number;
  /** Records (PRs) the frozen PR engine counted inside this workout. */
  prCount: number;
}

const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

export function buildWorkoutCard(
  w: HevyWorkout,
  prEvents: PREvent[],
  tz: string,
): WorkoutCardData {
  const durationMin = Math.round(
    (new Date(w.end_time).getTime() - new Date(w.start_time).getTime()) /
      60_000,
  );
  let volumeKg = 0;
  for (const ex of w.exercises) {
    for (const s of ex.sets) {
      const weight = num(s.weight_kg);
      const reps = num(s.reps);
      if (weight !== null && reps !== null) volumeKg += weight * reps;
    }
  }
  return {
    id: w.id,
    title: w.title,
    startIso: w.start_time,
    dateLabel: formatDay(w.start_time, tz),
    weekdayLabel: WEEKDAYS[zonedParts(w.start_time, tz).weekday] ?? "",
    timeLabel: timeInZone(w.start_time, tz),
    durationMin: durationMin > 0 ? durationMin : null,
    volumeKg: Math.round(volumeKg),
    prCount: prEvents.filter((e) => e.workoutId === w.id).length,
  };
}

/** Every workout id any judged evidence cites (results + excavated). */
export function citedWorkoutIds(output: JudgeOutput): string[] {
  const ids = new Set<string>();
  const add = (ev?: { workoutId?: string; workoutIds?: string[] }) => {
    if (!ev) return;
    if (ev.workoutId) ids.add(ev.workoutId);
    for (const id of ev.workoutIds ?? []) ids.add(id);
  };
  for (const r of output.results) add(r.evidence);
  for (const x of output.excavated) add(x.evidence);
  return [...ids];
}

/**
 * Card payloads for the cited workouts of one judged history, sorted
 * per badge at read time. Workouts the sync cache no longer holds are
 * skipped silently — the text evidence still renders as fallback.
 */
export function buildEvidenceCards(
  workouts: HevyWorkout[],
  output: JudgeOutput,
  tz: string,
): Record<string, WorkoutCardData> {
  const byId = new Map(workouts.map((w) => [w.id, w]));
  const out: Record<string, WorkoutCardData> = {};
  for (const id of citedWorkoutIds(output)) {
    const w = byId.get(id);
    if (w) out[id] = buildWorkoutCard(w, output.prEvents, tz);
  }
  return out;
}

/** The cards one badge's evidence rests on, oldest first. */
export function cardsForEvidence(
  cards: Record<string, WorkoutCardData>,
  ev?: { workoutId?: string; workoutIds?: string[] },
): WorkoutCardData[] {
  if (!ev) return [];
  const ids = ev.workoutIds ?? (ev.workoutId ? [ev.workoutId] : []);
  return ids
    .map((id) => cards[id])
    .filter((c): c is WorkoutCardData => Boolean(c))
    .sort((a, b) => a.startIso.localeCompare(b.startIso));
}
