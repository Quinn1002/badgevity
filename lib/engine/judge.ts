import type { HevyWorkout } from "../hevy/types";
import { excavateBadges, type ExcavatedBadge } from "./archaeology";
import {
  AI_BADGES,
  BIG_THREE_TEMPLATE_IDS,
  LADDER_FAMILIES,
  LIMITED_BADGES,
  SINGLE_BADGES,
  type LadderFamily,
  type MetricKey,
  type SingleBadge,
} from "./catalog";
import { generateDuels, type Duel } from "./duel";
import {
  clubTotalKg,
  computeMetrics,
  dayKey,
  formatDay,
  isoWeekKey,
  unitLabel,
  type UserMetrics,
} from "./metrics";
import { judgePRs, num, type PREvent } from "./pr";
import { hourInZone, monthDayInZone, resolveTimeZone, timeInZone, zonedParts } from "../tz";
import {
  COVERAGE_EXCLUDED_MUSCLES,
  TEMPLATE_INFO,
  templateMuscle,
} from "./templates";

/**
 * Badge judging: pure function of (workouts, connection context).
 * Every earned badge carries an evidence pointer so the detail page can
 * show *why* it was awarded (规格 §1.2: 判定可复算、可解释）.
 *
 * Badge faces NEVER carry the earned date (product decision, 2026-12-22) —
 * the date lives only on the detail page, next to the evidence.
 *
 * Dates are judged in the user's own timezone (JudgeContext.timeZone,
 * captured from their browser); "UTC" remains the fallback for records
 * that predate capture and for the demo fixture.
 */

/**
 * Structured form of an aggregate finding, for the detail page's
 * summary card (owner directive, 2026-12-27: when a card renders, the
 * evidence text line goes away — so a finding whose essence is an
 * aggregate (a streak, a lifetime total, a time-of-day pattern) states
 * itself inside a card instead: a headline plus a few key facts).
 */
export interface EvidenceSummary {
  /** The finding's key framing, e.g. "Back after a 66-day break". */
  headline: string;
  /** 2–4 key numbers / facts, label + value, taken at the judge site. */
  facts: { label: string; value: string }[];
}

export interface BadgeEvidence {
  /** Human-readable one-liner, e.g. "Crossed 50,000 kg, 'Push Day', May 20, 2026". */
  detail: string;
  /**
   * Aggregate findings carry a summary card payload; the detail page
   * renders it (plus any cited workout cards) INSTEAD of the detail
   * text line. Plain workout citations leave this unset — the workout
   * card alone tells their story.
   */
  summary?: EvidenceSummary;
  /** Workout that triggered the award, when applicable. */
  workoutId?: string;
  /**
   * Every workout the evidence genuinely rests on, trigger first
   * (the detail page renders them as workout-post cards, sorted
   * oldest first at build time). Present only when more than the
   * trigger workout is part of the evidence (a weekend pair, a
   * perfect week's sessions, the four seasons, a comeback's
   * before/after); single-workout evidence relies on workoutId alone.
   */
  workoutIds?: string[];
}

export interface LadderResult {
  kind: "ladder";
  family: LadderFamily;
  /** Current metric value. */
  current: number;
  /** Highest tier reached (index into family.tiers), -1 = none yet. */
  earnedTierIndex: number;
  /** Date the current highest tier was reached, when derivable. */
  earnedAt?: string;
  evidence?: BadgeEvidence;
  /** Next tier progress; null when maxed out. */
  next: { value: number; label: string; remaining: number; ratio: number } | null;
}

export interface SingleResult {
  kind: "single" | "limited" | "ai";
  badge: SingleBadge;
  earned: boolean;
  earnedAt?: string;
  evidence?: BadgeEvidence;
}

export type BadgeResult = LadderResult | SingleResult;

export interface JudgeContext {
  /** When the user first connected (drives DAY ONE / FOUNDING). */
  connectedAt: string;
  /**
   * The user's IANA timezone (e.g. "Asia/Shanghai"), captured from
   * their browser. Every calendar rule — training days, start hours,
   * weekends, solar-term windows, duel months — is judged in this
   * zone. Defaults to "UTC" when absent or invalid.
   */
  timeZone?: string;
}

export interface JudgeOutput {
  results: BadgeResult[];
  prEvents: PREvent[];
  metrics: UserMetrics;
  /** AI layer: personalised badges excavated from the user's own history. */
  excavated: ExcavatedBadge[];
  /** AI layer: deterministic duels against the user's best historical month. */
  duels: Duel[];
  /** "x of y" for the album header. */
  earnedCount: number;
  totalCount: number;
}

const fmtNum = (n: number) =>
  (Math.round(n * 10) / 10).toLocaleString("en-US");

function metricValue(
  key: MetricKey,
  metrics: UserMetrics,
  prCount: number,
): number {
  switch (key) {
    case "trainingDays": return metrics.trainingDays;
    case "sessions": return metrics.sessions;
    case "streakWeeks": return metrics.longestStreakWeeks;
    case "volumeKg": return metrics.totalVolumeKg;
    case "hours": return metrics.totalHours;
    case "sets": return metrics.totalSets;
    case "reps": return metrics.totalReps;
    case "prCount": return prCount;
    case "benchKg":
      return BIG_THREE_TEMPLATE_IDS.bench.reduce(
        (m, id) => Math.max(m, metrics.maxWeightByExercise.get(id) ?? 0), 0);
    case "squatKg":
      return BIG_THREE_TEMPLATE_IDS.squat.reduce(
        (m, id) => Math.max(m, metrics.maxWeightByExercise.get(id) ?? 0), 0);
    case "deadliftKg":
      return BIG_THREE_TEMPLATE_IDS.deadlift.reduce(
        (m, id) => Math.max(m, metrics.maxWeightByExercise.get(id) ?? 0), 0);
    case "clubKg":
      return clubTotalKg(metrics, BIG_THREE_TEMPLATE_IDS) ?? 0;
    case "distinctExercises": return metrics.distinctExercises;
    case "muscleGroups": return metrics.muscleGroups;
  }
}

/**
 * Cumulative replay for ladder families: walk the history in start_time
 * order, maintaining each metric incrementally, and find the workout on
 * which the metric first reached `tierValue`. That workout is the tier's
 * earnedAt + evidence ("Crossed 50,000 kg, 'Push Day', May 20, 2026").
 */
function ladderCrossing(
  family: LadderFamily,
  sorted: HevyWorkout[],
  prEvents: PREvent[],
  tierValue: number,
  tz: string,
): { earnedAt: string; evidence: BadgeEvidence } | null {
  const days = new Set<string>();
  const weekOrdinals = new Set<number>();
  const exercises = new Set<string>();
  const muscles = new Set<string>();
  const maxWeight = new Map<string, number>();
  const prsByWorkout = new Map<string, number>();
  for (const e of prEvents) {
    prsByWorkout.set(e.workoutId, (prsByWorkout.get(e.workoutId) ?? 0) + 1);
  }

  let sessions = 0;
  let volumeKg = 0;
  let seconds = 0;
  let sets = 0;
  let reps = 0;
  let prCount = 0;

  const groupBest = (ids: string[]) =>
    ids.reduce((m, id) => Math.max(m, maxWeight.get(id) ?? 0), 0);

  const valueNow = (): number => {
    switch (family.metric) {
      case "trainingDays": return days.size;
      case "sessions": return sessions;
      case "streakWeeks": {
        const ordinals = [...weekOrdinals].sort((a, b) => a - b);
        let longest = 0;
        let run = 0;
        let prev: number | null = null;
        for (const o of ordinals) {
          run = prev !== null && o === prev + 1 ? run + 1 : 1;
          longest = Math.max(longest, run);
          prev = o;
        }
        return longest;
      }
      case "volumeKg": return Math.round(volumeKg);
      case "hours": return Math.round((seconds / 3600) * 10) / 10;
      case "sets": return sets;
      case "reps": return reps;
      case "prCount": return prCount;
      case "benchKg": return groupBest(BIG_THREE_TEMPLATE_IDS.bench);
      case "squatKg": return groupBest(BIG_THREE_TEMPLATE_IDS.squat);
      case "deadliftKg": return groupBest(BIG_THREE_TEMPLATE_IDS.deadlift);
      case "clubKg": {
        const b = groupBest(BIG_THREE_TEMPLATE_IDS.bench);
        const s = groupBest(BIG_THREE_TEMPLATE_IDS.squat);
        const d = groupBest(BIG_THREE_TEMPLATE_IDS.deadlift);
        return b > 0 && s > 0 && d > 0 ? b + s + d : 0;
      }
      case "distinctExercises": return exercises.size;
      case "muscleGroups": return muscles.size;
    }
  };

  for (const w of sorted) {
    days.add(dayKey(w.start_time, tz));
    weekOrdinals.add(isoWeekKey(w.start_time, tz).ordinal);
    sessions += 1;
    const durationSec =
      (new Date(w.end_time).getTime() - new Date(w.start_time).getTime()) / 1000;
    if (durationSec > 0) seconds += durationSec;
    prCount += prsByWorkout.get(w.id) ?? 0;
    for (const ex of w.exercises) {
      exercises.add(ex.exercise_template_id);
      const muscle = templateMuscle(ex.exercise_template_id);
      if (muscle && !COVERAGE_EXCLUDED_MUSCLES.has(muscle)) muscles.add(muscle);
      for (const set of ex.sets) {
        sets += 1;
        const weight = num(set.weight_kg);
        const r = num(set.reps);
        if (r !== null) reps += r;
        if (weight !== null) {
          if (r !== null) volumeKg += weight * r;
          if (weight > (maxWeight.get(ex.exercise_template_id) ?? 0)) {
            maxWeight.set(ex.exercise_template_id, weight);
          }
        }
      }
    }
    const value = valueNow();
    if (value >= tierValue) {
      return {
        earnedAt: w.start_time,
        evidence: {
          detail: `Crossed ${fmtNum(tierValue)} ${unitLabel(family.unit, tierValue)}, '${w.title}', ${formatDay(w.start_time, tz)}`,
          workoutId: w.id,
        },
      };
    }
  }
  return null;
}

type JudgedSingle = {
  earned: boolean;
  earnedAt?: string;
  evidence?: BadgeEvidence;
};

const NOT_EARNED: JudgedSingle = { earned: false };

function evidenceFor(
  w: HevyWorkout,
  detail: string,
  also: HevyWorkout[] = [],
): BadgeEvidence {
  const ids = [...new Set([w.id, ...also.map((x) => x.id)])];
  return {
    detail,
    workoutId: w.id,
    ...(ids.length > 1 ? { workoutIds: ids } : {}),
  };
}

/** All single-badge detectors, each returning the FIRST qualifying workout. */
function judgeSingles(
  sorted: HevyWorkout[],
  metrics: UserMetrics,
  prEvents: PREvent[],
  ctx: JudgeContext,
  tz: string,
): Record<string, JudgedSingle> {
  const out: Record<string, JudgedSingle> = {};
  const first = (pred: (w: HevyWorkout) => boolean) => sorted.find(pred);

  out.DAY_ONE = {
    earned: true,
    earnedAt: ctx.connectedAt,
    evidence: {
      detail: "Connected Hevy to Badgevity",
      summary: {
        headline: "Connected Hevy to Badgevity",
        facts: [
          { label: "Connected", value: formatDay(ctx.connectedAt, tz) },
          {
            label: "Workouts on record",
            value: fmtNum(metrics.sessions),
          },
        ],
      },
    },
  };

  const firstPR = prEvents[0];
  const firstPRWorkout = firstPR
    ? sorted.find((x) => x.id === firstPR.workoutId)
    : undefined;
  out.FIRST_PR = firstPR
    ? {
        earned: true,
        earnedAt: firstPR.date,
        evidence: {
          detail: `First ${firstPR.type} PR, ${firstPR.value}`,
          workoutId: firstPR.workoutId,
          summary: {
            headline: "Your first personal record",
            facts: [
              {
                label: "Type",
                value:
                  firstPR.type === "weight"
                    ? "Max weight"
                    : firstPR.type === "e1rm"
                      ? "Estimated 1RM"
                      : "Most reps",
              },
              {
                label: "Value",
                value:
                  firstPR.type === "reps"
                    ? `${fmtNum(firstPR.value)} reps${
                        firstPR.weightKg
                          ? ` at ${fmtNum(firstPR.weightKg)} kg`
                          : ""
                      }`
                    : `${fmtNum(firstPR.value)} kg`,
              },
              ...(firstPRWorkout
                ? [
                    { label: "Workout", value: firstPRWorkout.title },
                    {
                      label: "Date",
                      value: formatDay(firstPRWorkout.start_time, tz),
                    },
                  ]
                : []),
            ],
          },
        },
      }
    : NOT_EARNED;

  // SURGE: 3 or more PRs landed inside one workout. Walk the PR stream
  // in order; the workout whose running count first reaches 3 is the
  // trigger, and the evidence reports that workout's full PR count.
  {
    const counts = new Map<string, number>();
    let triggerId: string | undefined;
    let triggerDate: string | undefined;
    for (const e of prEvents) {
      const n = (counts.get(e.workoutId) ?? 0) + 1;
      counts.set(e.workoutId, n);
      if (n >= 3) {
        triggerId = e.workoutId;
        triggerDate = e.date;
        break;
      }
    }
    const w = triggerId ? sorted.find((x) => x.id === triggerId) : undefined;
    const total = triggerId
      ? prEvents.filter((e) => e.workoutId === triggerId).length
      : 0;
    out.SURGE =
      w && triggerDate
        ? {
            earned: true,
            earnedAt: triggerDate,
            evidence: evidenceFor(
              w,
              `${total} PRs in one workout, '${w.title}', ${formatDay(w.start_time, tz)}`,
            ),
          }
        : NOT_EARNED;
  }

  const startHour = (w: HevyWorkout) =>
    tz === "UTC" ? new Date(w.start_time).getUTCHours() : hourInZone(w.start_time, tz);
  const early = first((w) => startHour(w) < 7);
  out.EARLY_BIRD = early
    ? {
        earned: true,
        earnedAt: early.start_time,
        evidence: {
          ...evidenceFor(early, `Started at ${timeInZone(early.start_time, tz)}, '${early.title}', ${formatDay(early.start_time, tz)}`),
          summary: {
            headline: "Started before 07:00",
            facts: [
              { label: "Started", value: timeInZone(early.start_time, tz) },
              { label: "Workout", value: early.title },
              { label: "Date", value: formatDay(early.start_time, tz) },
            ],
          },
        },
      }
    : NOT_EARNED;

  const owl = first((w) => startHour(w) >= 23);
  out.NIGHT_OWL = owl
    ? {
        earned: true,
        earnedAt: owl.start_time,
        evidence: {
          ...evidenceFor(owl, `Started at ${timeInZone(owl.start_time, tz)}, '${owl.title}', ${formatDay(owl.start_time, tz)}`),
          summary: {
            headline: "Started at 23:00 or later",
            facts: [
              { label: "Started", value: timeInZone(owl.start_time, tz) },
              { label: "Workout", value: owl.title },
              { label: "Date", value: formatDay(owl.start_time, tz) },
            ],
          },
        },
      }
    : NOT_EARNED;

  // WEEKEND_WARRIOR: ≥2 workouts across the Saturday + Sunday of one ISO week.
  {
    const byWeek = new Map<number, HevyWorkout[]>();
    for (const w of sorted) {
      const dow = zonedParts(w.start_time, tz).weekday; // 0=Sun, 6=Sat, in the user's zone
      if (dow !== 0 && dow !== 6) continue;
      const { ordinal } = isoWeekKey(w.start_time, tz);
      const arr = byWeek.get(ordinal) ?? [];
      arr.push(w);
      byWeek.set(ordinal, arr);
      if (arr.length >= 2) {
        out.WEEKEND_WARRIOR = {
          earned: true,
          earnedAt: w.start_time,
          evidence: evidenceFor(
            w,
            `${arr.length} sessions across one Sat + Sun (${[...new Set(arr.map((x) => formatDay(x.start_time, tz)))].join(" + ")}), '${w.title}', ${formatDay(w.start_time, tz)}`,
            arr.filter((x) => x.id !== w.id),
          ),
        };
        break;
      }
    }
    out.WEEKEND_WARRIOR ??= NOT_EARNED;
  }

  // PERFECT_WEEK: ≥5 distinct training days inside one ISO week.
  {
    const byWeek = new Map<
      number,
      { key: string; days: Set<string>; list: HevyWorkout[] }
    >();
    for (const w of sorted) {
      const { key, ordinal } = isoWeekKey(w.start_time, tz);
      const entry =
        byWeek.get(ordinal) ?? { key, days: new Set<string>(), list: [] };
      entry.days.add(dayKey(w.start_time, tz));
      entry.list.push(w);
      byWeek.set(ordinal, entry);
      if (entry.days.size >= 5) {
        out.PERFECT_WEEK = {
          earned: true,
          earnedAt: w.start_time,
          evidence: evidenceFor(
            w,
            `${entry.days.size} different training days in ISO week ${key}, '${w.title}', ${formatDay(w.start_time, tz)}`,
            entry.list.filter((x) => x.id !== w.id),
          ),
        };
        break;
      }
    }
    out.PERFECT_WEEK ??= NOT_EARNED;
  }

  // COMEBACK: first return after a ≥30-day gap between training days.
  {
    const dayList = metrics.workoutDates;
    let judged: JudgedSingle = NOT_EARNED;
    for (let i = 1; i < dayList.length; i++) {
      const gap =
        (new Date(dayList[i]).getTime() - new Date(dayList[i - 1]).getTime()) /
        86_400_000;
      if (gap >= 30) {
        const w = first((x) => dayKey(x.start_time, tz) === dayList[i])!;
        // The session before the break is half the story: its card
        // stands next to the return session's.
        const before = first(
          (x) => dayKey(x.start_time, tz) === dayList[i - 1],
        );
        judged = {
          earned: true,
          earnedAt: w.start_time,
          evidence: {
            ...evidenceFor(
              w,
              `Returned after a ${gap}-day break, '${w.title}', ${formatDay(dayList[i], tz)}`,
              before ? [before] : [],
            ),
            summary: {
              headline: `Back after a ${gap}-day break`,
              facts: [
                { label: "Days away", value: `${gap}` },
                ...(before
                  ? [
                      {
                        label: "Last session before",
                        value: formatDay(before.start_time, tz),
                      },
                    ]
                  : []),
                { label: "Returned with", value: w.title },
                { label: "Date", value: formatDay(w.start_time, tz) },
              ],
            },
          },
        };
        break;
      }
    }
    out.COMEBACK = judged;
  }

  const marathon = first(
    (w) =>
      (new Date(w.end_time).getTime() - new Date(w.start_time).getTime()) /
        60_000 >=
      120,
  );
  out.MARATHON = marathon
    ? {
        earned: true,
        earnedAt: marathon.start_time,
        evidence: evidenceFor(
          marathon,
          `${Math.round(
            (new Date(marathon.end_time).getTime() - new Date(marathon.start_time).getTime()) / 60_000,
          )} minutes, '${marathon.title}', ${formatDay(marathon.start_time, tz)}`,
        ),
      }
    : NOT_EARNED;

  const variety = first(
    (w) => new Set(w.exercises.map((e) => e.exercise_template_id)).size >= 10,
  );
  const varietyCount = variety
    ? new Set(variety.exercises.map((e) => e.exercise_template_id)).size
    : 0;
  out.VARIETY = variety
    ? {
        earned: true,
        earnedAt: variety.start_time,
        evidence: {
          ...evidenceFor(
            variety,
            `${varietyCount} different exercises, '${variety.title}', ${formatDay(variety.start_time, tz)}`,
          ),
          summary: {
            headline: "10 or more exercises in one workout",
            facts: [
              { label: "Exercises", value: `${varietyCount}` },
              { label: "Workout", value: variety.title },
              { label: "Date", value: formatDay(variety.start_time, tz) },
            ],
          },
        },
      }
    : NOT_EARNED;

  const photo = first((w) => Boolean(w.media && w.media.length > 0));
  out.PHOTO_FINISH = photo
    ? {
        earned: true,
        earnedAt: photo.start_time,
        evidence: evidenceFor(photo, `First workout with a photo, '${photo.title}', ${formatDay(photo.start_time, tz)}`),
      }
    : NOT_EARNED;

  const newYear = first((w) => monthDayInZone(w.start_time, tz) === "01-01");
  out.NEW_YEAR_LIFT = newYear
    ? {
        earned: true,
        earnedAt: newYear.start_time,
        evidence: evidenceFor(newYear, `Trained on New Year's Day, '${newYear.title}', ${formatDay(newYear.start_time, tz)}`),
      }
    : NOT_EARNED;

  // Wave-2 texture singles (2026-12-26). SWING and ROPES match on the
  // exercise title: the payload's own title when present, else the
  // official template table. Custom templates renamed by the user can
  // slip past the title match — a known, accepted judging limit.
  const titleOf = (ex: HevyWorkout["exercises"][number]) =>
    ex.title ?? TEMPLATE_INFO[ex.exercise_template_id]?.title ?? "";

  // SWING: cumulative reps over kettlebell-titled exercises reach 500.
  {
    let total = 0;
    let judged: JudgedSingle = NOT_EARNED;
    for (const w of sorted) {
      for (const ex of w.exercises) {
        if (!titleOf(ex).includes("Kettlebell")) continue;
        for (const s of ex.sets) total += num(s.reps) ?? 0;
      }
      if (total >= 500) {
        judged = {
          earned: true,
          earnedAt: w.start_time,
          evidence: {
            ...evidenceFor(
              w,
              `${fmtNum(total)} kettlebell reps logged, '${w.title}', ${formatDay(w.start_time, tz)}`,
            ),
            summary: {
              headline: "500 kettlebell reps logged",
              facts: [
                { label: "Kettlebell reps", value: fmtNum(total) },
                { label: "Crossed in", value: w.title },
                { label: "Date", value: formatDay(w.start_time, tz) },
              ],
            },
          },
        };
        break;
      }
    }
    out.SWING = judged;
  }

  // ROPES: battle ropes appear in 5 different workouts.
  {
    const seen = new Set<string>();
    const seenList: HevyWorkout[] = [];
    let judged: JudgedSingle = NOT_EARNED;
    for (const w of sorted) {
      if (!w.exercises.some((ex) => titleOf(ex).includes("Battle Rope"))) {
        continue;
      }
      if (!seen.has(w.id)) {
        seen.add(w.id);
        seenList.push(w);
      }
      if (seen.size >= 5) {
        judged = {
          earned: true,
          earnedAt: w.start_time,
          evidence: evidenceFor(
            w,
            `Battle ropes in 5 different workouts, '${w.title}', ${formatDay(w.start_time, tz)}`,
            seenList.filter((x) => x.id !== w.id),
          ),
        };
        break;
      }
    }
    out.ROPES = judged;
  }

  // IGNITE: 20 or more sets inside one workout shorter than 60 minutes.
  const ignite = first((w) => {
    const minutes =
      (new Date(w.end_time).getTime() - new Date(w.start_time).getTime()) /
      60_000;
    if (!(minutes > 0 && minutes < 60)) return false;
    return w.exercises.reduce((n, ex) => n + ex.sets.length, 0) >= 20;
  });
  const igniteSets = ignite
    ? ignite.exercises.reduce((n, ex) => n + ex.sets.length, 0)
    : 0;
  const igniteMinutes = ignite
    ? Math.round(
        (new Date(ignite.end_time).getTime() - new Date(ignite.start_time).getTime()) / 60_000,
      )
    : 0;
  out.IGNITE = ignite
    ? {
        earned: true,
        earnedAt: ignite.start_time,
        evidence: {
          ...evidenceFor(
            ignite,
            `${igniteSets} sets in ${igniteMinutes} minutes, '${ignite.title}', ${formatDay(ignite.start_time, tz)}`,
          ),
          summary: {
            headline: "20 or more sets inside an hour",
            facts: [
              { label: "Sets", value: `${igniteSets}` },
              { label: "Time", value: `${igniteMinutes} min` },
              { label: "Workout", value: ignite.title },
              { label: "Date", value: formatDay(ignite.start_time, tz) },
            ],
          },
        },
      }
    : NOT_EARNED;

  // LOADED: a single non-warmup set at 100 kg or more, any exercise.
  {
    let judged: JudgedSingle = NOT_EARNED;
    for (const w of sorted) {
      let best = 0;
      let bestExercise = "";
      for (const ex of w.exercises) {
        for (const s of ex.sets) {
          if (s.type === "warmup") continue;
          const weight = num(s.weight_kg) ?? 0;
          if (weight > best) {
            best = weight;
            bestExercise = titleOf(ex);
          }
        }
      }
      if (best >= 100) {
        judged = {
          earned: true,
          earnedAt: w.start_time,
          evidence: {
            ...evidenceFor(
              w,
              `${fmtNum(best)} kg in a single set, '${w.title}', ${formatDay(w.start_time, tz)}`,
            ),
            summary: {
              headline: "A single set at 100 kg or more",
              facts: [
                { label: "Heaviest set", value: `${fmtNum(best)} kg` },
                ...(bestExercise
                  ? [{ label: "Exercise", value: bestExercise }]
                  : []),
                { label: "Workout", value: w.title },
                { label: "Date", value: formatDay(w.start_time, tz) },
              ],
            },
          },
        };
        break;
      }
    }
    out.LOADED = judged;
  }

  // Wave-3 texture singles (2026-12-26). Same title-match basis as
  // SWING and ROPES above: the payload's own title when present, else
  // the official template table. Custom templates renamed by the user
  // can slip past the title match — a known, accepted judging limit.
  const repsByTitle = (needle: string, target: number, label: string) => {
    let total = 0;
    let judged: JudgedSingle = NOT_EARNED;
    for (const w of sorted) {
      for (const ex of w.exercises) {
        if (!titleOf(ex).includes(needle)) continue;
        for (const s of ex.sets) total += num(s.reps) ?? 0;
      }
      if (total >= target) {
        judged = {
          earned: true,
          earnedAt: w.start_time,
          evidence: {
            ...evidenceFor(
              w,
              `${fmtNum(total)} ${label} reps logged, '${w.title}', ${formatDay(w.start_time, tz)}`,
            ),
            summary: {
              headline: `${fmtNum(target)} ${label} reps logged`,
              facts: [
                {
                  label: `${label[0].toUpperCase()}${label.slice(1)} reps`,
                  value: fmtNum(total),
                },
                { label: "Crossed in", value: w.title },
                { label: "Date", value: formatDay(w.start_time, tz) },
              ],
            },
          },
        };
        break;
      }
    }
    return judged;
  };
  out.DUMBBELL = repsByTitle("Dumbbell", 1000, "dumbbell");
  out.BARBELL = repsByTitle("Barbell", 1000, "barbell");

  const workoutsByTitle = (needle: string, target: number, label: string) => {
    const seen = new Set<string>();
    const seenList: HevyWorkout[] = [];
    let judged: JudgedSingle = NOT_EARNED;
    for (const w of sorted) {
      if (!w.exercises.some((ex) => titleOf(ex).includes(needle))) {
        continue;
      }
      if (!seen.has(w.id)) {
        seen.add(w.id);
        seenList.push(w);
      }
      if (seen.size >= target) {
        judged = {
          earned: true,
          earnedAt: w.start_time,
          evidence: evidenceFor(
            w,
            `${label} in ${target} different workouts, '${w.title}', ${formatDay(w.start_time, tz)}`,
            seenList.filter((x) => x.id !== w.id),
          ),
        };
        break;
      }
    }
    return judged;
  };
  out.SKIP = workoutsByTitle("Jump Rope", 10, "Jump rope");
  out.MEDBALL = workoutsByTitle("Medicine Ball", 5, "Medicine ball");

  return out;
}

/** Limited badges: fixed windows, yearly month-day windows, LNY table, seasons. */
function judgeLimited(
  badge: SingleBadge,
  sorted: HevyWorkout[],
  ctx: JudgeContext,
  tz: string,
): JudgedSingle {
  if (badge.id === "FOUNDING") {
    const earned = ctx.connectedAt < "2027-01-16T23:59:59Z";
    return earned
      ? {
          earned,
          earnedAt: ctx.connectedAt,
          evidence: {
            detail: "Connected during the Hevy Labs contest window",
            summary: {
              headline: "Connected during the Hevy Labs contest window",
              facts: [
                { label: "Connected", value: formatDay(ctx.connectedAt, tz) },
                { label: "Window", value: "Through Jan 16, 2027" },
              ],
            },
          },
        }
      : NOT_EARNED;
  }

  if (badge.id === "SEASON") {
    // All four seasons inside one calendar year; winter = Dec/Jan/Feb.
    const seasonOf = (month: number) =>
      month >= 3 && month <= 5 ? "spring"
      : month >= 6 && month <= 8 ? "summer"
      : month >= 9 && month <= 11 ? "autumn"
      : "winter";
    const byYear = new Map<string, Set<string>>();
    const firstOfSeason = new Map<string, HevyWorkout>();
    for (const w of sorted) {
      const p = zonedParts(w.start_time, tz);
      const year = String(p.year);
      const season = seasonOf(p.month);
      const set = byYear.get(year) ?? new Set<string>();
      set.add(season);
      byYear.set(year, set);
      const sKey = `${year}:${season}`;
      if (!firstOfSeason.has(sKey)) firstOfSeason.set(sKey, w);
      if (set.size >= 4) {
        // One card per season: the first session trained in each.
        const also = [...set]
          .map((s) => firstOfSeason.get(`${year}:${s}`)!)
          .filter((x) => x.id !== w.id);
        return {
          earned: true,
          earnedAt: w.start_time,
          evidence: evidenceFor(
            w,
            `Trained in all four seasons of ${year}, '${w.title}', ${formatDay(w.start_time, tz)}`,
            also,
          ),
        };
      }
    }
    return NOT_EARNED;
  }

  const hit =
    (badge.window &&
      sorted.find(
        (w) => dayKey(w.start_time, tz) >= badge.window!.start && dayKey(w.start_time, tz) <= badge.window!.end,
      )) ||
    (badge.windows &&
      sorted.find((w) =>
        badge.windows!.some(
          (win) => dayKey(w.start_time, tz) >= win.start && dayKey(w.start_time, tz) <= win.end,
        ),
      )) ||
    (badge.recurringWindows &&
      sorted.find((w) => {
        const md = monthDayInZone(w.start_time, tz);
        return badge.recurringWindows!.some((win) => md >= win.start && md <= win.end);
      }));
  return hit
    ? {
        earned: true,
        earnedAt: hit.start_time,
        evidence: evidenceFor(hit, `'${hit.title}', ${formatDay(hit.start_time, tz)}`),
      }
    : NOT_EARNED;
}

export function judgeBadges(
  workouts: HevyWorkout[],
  ctx: JudgeContext,
): JudgeOutput {
  const sorted = [...workouts].sort((a, b) => a.start_time.localeCompare(b.start_time));
  const tz = resolveTimeZone(ctx.timeZone);
  const metrics = computeMetrics(workouts, tz);
  const prEvents = judgePRs(workouts);
  const results: BadgeResult[] = [];

  for (const family of LADDER_FAMILIES) {
    const current = metricValue(family.metric, metrics, prEvents.length);
    let earnedTierIndex = -1;
    family.tiers.forEach((tier, i) => {
      if (current >= tier.value) earnedTierIndex = i;
    });
    const nextTier =
      earnedTierIndex + 1 < family.tiers.length
        ? family.tiers[earnedTierIndex + 1]
        : null;
    const prevValue =
      earnedTierIndex >= 0 ? family.tiers[earnedTierIndex].value : 0;
    const crossing =
      earnedTierIndex >= 0
        ? ladderCrossing(family, sorted, prEvents, family.tiers[earnedTierIndex].value, tz)
        : null;
    results.push({
      kind: "ladder",
      family,
      current,
      earnedTierIndex,
      earnedAt: crossing?.earnedAt,
      evidence:
        crossing?.evidence ??
        (earnedTierIndex >= 0
          ? { detail: `${fmtNum(current)} ${unitLabel(family.unit, current)} on record` }
          : undefined),
      next: nextTier
        ? {
            value: nextTier.value,
            label: nextTier.label,
            remaining: nextTier.value - current,
            ratio: Math.min(
              1,
              (current - prevValue) / (nextTier.value - prevValue),
            ),
          }
        : null,
    });
  }

  const singles = judgeSingles(sorted, metrics, prEvents, ctx, tz);
  for (const badge of [...SINGLE_BADGES, ...AI_BADGES]) {
    const judged = singles[badge.id];
    results.push({
      kind: badge.kind,
      badge,
      earned: badge.judgeable ? (judged?.earned ?? false) : false,
      earnedAt: judged?.earnedAt,
      evidence: judged?.evidence,
    });
  }

  for (const badge of LIMITED_BADGES) {
    const judged = badge.judgeable
      ? judgeLimited(badge, sorted, ctx, tz)
      : NOT_EARNED;
    results.push({
      kind: "limited",
      badge,
      earned: judged.earned,
      earnedAt: judged.earnedAt,
      evidence: judged.evidence,
    });
  }

  // "x of y": ladders count once per family (highest tier), singles count once each.
  // Non-judgeable placeholders (the ARCHAEOLOGY catalogue entry) sit outside
  // the count, so the denominator only holds medals a user can actually
  // earn: 42 since the 2026-12-26 revision removed QUEST.
  const totalCount = results.filter((r) =>
    r.kind === "ladder" ? true : r.badge.judgeable,
  ).length;
  const earnedCount = results.filter((r) =>
    r.kind === "ladder" ? r.earnedTierIndex >= 0 : r.earned,
  ).length;

  return {
    results,
    prEvents,
    metrics,
    excavated: excavateBadges(workouts, tz),
    duels: generateDuels(workouts, tz),
    earnedCount,
    totalCount,
  };
}

/**
 * Stable identity keys for everything currently earned. Ladders include the
 * tier index (`ladder:STREAK@2`) so a tier-up registers as a new key; singles
 * are `single:<ID>`. The sync engine diffs these across sync stages to tell
 * the reveal layer which badges were *newly* lit (vs. earned long ago).
 */
export function earnedBadgeKeys(output: JudgeOutput): string[] {
  const keys: string[] = [];
  for (const r of output.results) {
    if (r.kind === "ladder") {
      if (r.earnedTierIndex >= 0) keys.push(`ladder:${r.family.id}@${r.earnedTierIndex}`);
    } else if (r.earned) {
      keys.push(`single:${r.badge.id}`);
    }
  }
  for (const e of output.excavated) keys.push(`arch:${e.id}`);
  return keys.sort();
}

/** Keys present in `after` but not in `before` — the newly-earned set. */
export function diffEarnedKeys(before: string[], after: string[]): string[] {
  const prev = new Set(before);
  return after.filter((k) => !prev.has(k));
}
