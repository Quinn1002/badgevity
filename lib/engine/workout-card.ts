import type { HevyWorkout } from "../hevy/types";
import { timeInZone, zonedParts } from "../tz";
import { formatDay, unitLabel } from "./metrics";
import { num, type PREvent } from "./pr";
import type {
  EvidenceSummary,
  JudgeOutput,
  LadderResult,
} from "./judge";

/**
 * Evidence cards for the detail page's "Why you earned it" section.
 * Two card kinds share one shell (owner directives, 2026-12-27):
 *
 * - Workout cards: the evidence IS one or more real workouts, so each
 *   renders as a simplified Hevy-style post — lifter header (monogram
 *   initial; the API exposes no avatar), workout title, and a stats
 *   row (Time / Volume / Records, Hevy's own words, only what the
 *   payload carries). No exercise rows: the simplified card replaced
 *   the detailed post after the owner's device review.
 * - Summary cards: evidence whose essence is an aggregate finding (a
 *   lifetime total, a streak, a time-of-day pattern) states itself as
 *   an EvidenceSummary headline plus a few key facts, built at the
 *   judge site (singles, archaeology) or here for ladders.
 *
 * When a card renders, the old evidence text line does not — the card
 * carries the workout's title and date itself. The text line survives
 * only as the fallback for evidence no card could be built for.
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

const fmt = (n: number) =>
  (Math.round(n * 10) / 10).toLocaleString("en-US");

/**
 * The summary card for an earned ladder tier. A ladder is a cumulative
 * aggregate by construction (a lifetime total, a streak, a best lift),
 * so its evidence states the aggregate: the tier crossed, the total
 * on record now, and the workout the crossing landed in (from its
 * workout card, when the history still holds it).
 */
export function ladderEvidenceSummary(
  result: LadderResult,
  crossing?: WorkoutCardData,
): EvidenceSummary | undefined {
  const idx = result.earnedTierIndex;
  if (idx < 0) return undefined;
  const { family } = result;
  const tier = family.tiers[idx];
  const tierText = `${fmt(tier.value)} ${unitLabel(family.unit, tier.value)}`;
  const currentText = `${fmt(result.current)} ${unitLabel(family.unit, result.current)}`;
  const headline = (() => {
    switch (family.metric) {
      case "volumeKg":
        return `Lifetime volume crossed ${tierText}`;
      case "reps":
        return `Lifetime reps crossed ${tierText}`;
      case "sets":
        return `Lifetime sets crossed ${tierText}`;
      case "streakWeeks":
        return `${tier.value} ${unitLabel("weeks", tier.value)} in a row`;
      case "benchKg":
      case "squatKg":
      case "deadliftKg":
        return `${family.name} best reached ${tierText}`;
      case "clubKg":
        return `Combined best reached ${tierText}`;
      case "distinctExercises":
        return `Tried ${fmt(tier.value)} different exercises`;
      case "muscleGroups":
        return `Covered ${fmt(tier.value)} muscle groups`;
      default:
        return `Reached ${tierText}`;
    }
  })();
  return {
    headline,
    facts: [
      { label: "On record", value: currentText },
      ...(crossing
        ? [
            { label: "Crossing workout", value: crossing.title },
            { label: "Date", value: crossing.dateLabel },
          ]
        : []),
    ],
  };
}
