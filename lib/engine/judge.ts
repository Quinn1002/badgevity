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
 * Dates use the engine-wide UTC day cut (see metrics.ts); aligning to the
 * user's local timezone is still pending before launch.
 */

export interface BadgeEvidence {
  /** Human-readable one-liner, e.g. "Crossed 50,000 kg, 'Push Day', May 20, 2026". */
  detail: string;
  /** Workout that triggered the award, when applicable. */
  workoutId?: string;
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
    days.add(dayKey(w.start_time));
    weekOrdinals.add(isoWeekKey(w.start_time).ordinal);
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
          detail: `Crossed ${fmtNum(tierValue)} ${unitLabel(family.unit, tierValue)}, '${w.title}', ${formatDay(w.start_time)}`,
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

function evidenceFor(w: HevyWorkout, detail: string): BadgeEvidence {
  return { detail, workoutId: w.id };
}

/** All single-badge detectors, each returning the FIRST qualifying workout. */
function judgeSingles(
  sorted: HevyWorkout[],
  metrics: UserMetrics,
  prEvents: PREvent[],
  ctx: JudgeContext,
): Record<string, JudgedSingle> {
  const out: Record<string, JudgedSingle> = {};
  const first = (pred: (w: HevyWorkout) => boolean) => sorted.find(pred);

  out.DAY_ONE = {
    earned: true,
    earnedAt: ctx.connectedAt,
    evidence: { detail: "Connected Hevy to Badgevity" },
  };

  const firstPR = prEvents[0];
  out.FIRST_PR = firstPR
    ? {
        earned: true,
        earnedAt: firstPR.date,
        evidence: {
          detail: `First ${firstPR.type} PR, ${firstPR.value}`,
          workoutId: firstPR.workoutId,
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
              `${total} PRs in one workout, '${w.title}', ${formatDay(w.start_time)}`,
            ),
          }
        : NOT_EARNED;
  }

  const early = first((w) => new Date(w.start_time).getUTCHours() < 7);
  out.EARLY_BIRD = early
    ? {
        earned: true,
        earnedAt: early.start_time,
        evidence: evidenceFor(early, `Started at ${early.start_time.slice(11, 16)}, '${early.title}', ${formatDay(early.start_time)}`),
      }
    : NOT_EARNED;

  const owl = first((w) => new Date(w.start_time).getUTCHours() >= 23);
  out.NIGHT_OWL = owl
    ? {
        earned: true,
        earnedAt: owl.start_time,
        evidence: evidenceFor(owl, `Started at ${owl.start_time.slice(11, 16)}, '${owl.title}', ${formatDay(owl.start_time)}`),
      }
    : NOT_EARNED;

  // WEEKEND_WARRIOR: ≥2 workouts across the Saturday + Sunday of one ISO week.
  {
    const byWeek = new Map<number, HevyWorkout[]>();
    for (const w of sorted) {
      const dow = new Date(w.start_time).getUTCDay(); // 0=Sun, 6=Sat
      if (dow !== 0 && dow !== 6) continue;
      const { ordinal } = isoWeekKey(w.start_time);
      const arr = byWeek.get(ordinal) ?? [];
      arr.push(w);
      byWeek.set(ordinal, arr);
      if (arr.length >= 2) {
        out.WEEKEND_WARRIOR = {
          earned: true,
          earnedAt: w.start_time,
          evidence: evidenceFor(
            w,
            `${arr.length} sessions across one Sat + Sun (${[...new Set(arr.map((x) => formatDay(x.start_time)))].join(" + ")}), '${w.title}', ${formatDay(w.start_time)}`,
          ),
        };
        break;
      }
    }
    out.WEEKEND_WARRIOR ??= NOT_EARNED;
  }

  // PERFECT_WEEK: ≥5 distinct training days inside one ISO week.
  {
    const byWeek = new Map<number, { key: string; days: Set<string> }>();
    for (const w of sorted) {
      const { key, ordinal } = isoWeekKey(w.start_time);
      const entry = byWeek.get(ordinal) ?? { key, days: new Set<string>() };
      entry.days.add(dayKey(w.start_time));
      byWeek.set(ordinal, entry);
      if (entry.days.size >= 5) {
        out.PERFECT_WEEK = {
          earned: true,
          earnedAt: w.start_time,
          evidence: evidenceFor(
            w,
            `${entry.days.size} different training days in ISO week ${key}, '${w.title}', ${formatDay(w.start_time)}`,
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
        const w = first((x) => dayKey(x.start_time) === dayList[i])!;
        judged = {
          earned: true,
          earnedAt: w.start_time,
          evidence: evidenceFor(w, `Returned after a ${gap}-day break, '${w.title}', ${formatDay(dayList[i])}`),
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
          )} minutes, '${marathon.title}', ${formatDay(marathon.start_time)}`,
        ),
      }
    : NOT_EARNED;

  const variety = first(
    (w) => new Set(w.exercises.map((e) => e.exercise_template_id)).size >= 10,
  );
  out.VARIETY = variety
    ? {
        earned: true,
        earnedAt: variety.start_time,
        evidence: evidenceFor(
          variety,
          `${new Set(variety.exercises.map((e) => e.exercise_template_id)).size} different exercises, '${variety.title}', ${formatDay(variety.start_time)}`,
        ),
      }
    : NOT_EARNED;

  const photo = first((w) => Boolean(w.media && w.media.length > 0));
  out.PHOTO_FINISH = photo
    ? {
        earned: true,
        earnedAt: photo.start_time,
        evidence: evidenceFor(photo, `First workout with a photo, '${photo.title}', ${formatDay(photo.start_time)}`),
      }
    : NOT_EARNED;

  const newYear = first((w) => w.start_time.slice(5, 10) === "01-01");
  out.NEW_YEAR_LIFT = newYear
    ? {
        earned: true,
        earnedAt: newYear.start_time,
        evidence: evidenceFor(newYear, `Trained on New Year's Day, '${newYear.title}', ${formatDay(newYear.start_time)}`),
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
          evidence: evidenceFor(
            w,
            `${fmtNum(total)} kettlebell reps logged, '${w.title}', ${formatDay(w.start_time)}`,
          ),
        };
        break;
      }
    }
    out.SWING = judged;
  }

  // ROPES: battle ropes appear in 5 different workouts.
  {
    const seen = new Set<string>();
    let judged: JudgedSingle = NOT_EARNED;
    for (const w of sorted) {
      if (!w.exercises.some((ex) => titleOf(ex).includes("Battle Rope"))) {
        continue;
      }
      seen.add(w.id);
      if (seen.size >= 5) {
        judged = {
          earned: true,
          earnedAt: w.start_time,
          evidence: evidenceFor(
            w,
            `Battle ropes in 5 different workouts, '${w.title}', ${formatDay(w.start_time)}`,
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
  out.IGNITE = ignite
    ? {
        earned: true,
        earnedAt: ignite.start_time,
        evidence: evidenceFor(
          ignite,
          `${ignite.exercises.reduce((n, ex) => n + ex.sets.length, 0)} sets in ${Math.round(
            (new Date(ignite.end_time).getTime() - new Date(ignite.start_time).getTime()) / 60_000,
          )} minutes, '${ignite.title}', ${formatDay(ignite.start_time)}`,
        ),
      }
    : NOT_EARNED;

  // LOADED: a single non-warmup set at 100 kg or more, any exercise.
  {
    let judged: JudgedSingle = NOT_EARNED;
    for (const w of sorted) {
      let best = 0;
      for (const ex of w.exercises) {
        for (const s of ex.sets) {
          if (s.type === "warmup") continue;
          best = Math.max(best, num(s.weight_kg) ?? 0);
        }
      }
      if (best >= 100) {
        judged = {
          earned: true,
          earnedAt: w.start_time,
          evidence: evidenceFor(
            w,
            `${fmtNum(best)} kg in a single set, '${w.title}', ${formatDay(w.start_time)}`,
          ),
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
          evidence: evidenceFor(
            w,
            `${fmtNum(total)} ${label} reps logged, '${w.title}', ${formatDay(w.start_time)}`,
          ),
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
    let judged: JudgedSingle = NOT_EARNED;
    for (const w of sorted) {
      if (!w.exercises.some((ex) => titleOf(ex).includes(needle))) {
        continue;
      }
      seen.add(w.id);
      if (seen.size >= target) {
        judged = {
          earned: true,
          earnedAt: w.start_time,
          evidence: evidenceFor(
            w,
            `${label} in ${target} different workouts, '${w.title}', ${formatDay(w.start_time)}`,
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
): JudgedSingle {
  if (badge.id === "FOUNDING") {
    const earned = ctx.connectedAt < "2027-01-16T23:59:59Z";
    return earned
      ? { earned, earnedAt: ctx.connectedAt, evidence: { detail: "Connected during the Hevy Labs contest window" } }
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
    for (const w of sorted) {
      const year = w.start_time.slice(0, 4);
      const set = byYear.get(year) ?? new Set<string>();
      set.add(seasonOf(Number(w.start_time.slice(5, 7))));
      byYear.set(year, set);
      if (set.size >= 4) {
        return {
          earned: true,
          earnedAt: w.start_time,
          evidence: evidenceFor(w, `Trained in all four seasons of ${year}, '${w.title}', ${formatDay(w.start_time)}`),
        };
      }
    }
    return NOT_EARNED;
  }

  const hit =
    (badge.window &&
      sorted.find(
        (w) => dayKey(w.start_time) >= badge.window!.start && dayKey(w.start_time) <= badge.window!.end,
      )) ||
    (badge.windows &&
      sorted.find((w) =>
        badge.windows!.some(
          (win) => dayKey(w.start_time) >= win.start && dayKey(w.start_time) <= win.end,
        ),
      )) ||
    (badge.recurringWindows &&
      sorted.find((w) => {
        const md = w.start_time.slice(5, 10);
        return badge.recurringWindows!.some((win) => md >= win.start && md <= win.end);
      }));
  return hit
    ? {
        earned: true,
        earnedAt: hit.start_time,
        evidence: evidenceFor(hit, `'${hit.title}', ${formatDay(hit.start_time)}`),
      }
    : NOT_EARNED;
}

export function judgeBadges(
  workouts: HevyWorkout[],
  ctx: JudgeContext,
): JudgeOutput {
  const sorted = [...workouts].sort((a, b) => a.start_time.localeCompare(b.start_time));
  const metrics = computeMetrics(workouts);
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
        ? ladderCrossing(family, sorted, prEvents, family.tiers[earnedTierIndex].value)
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

  const singles = judgeSingles(sorted, metrics, prEvents, ctx);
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
      ? judgeLimited(badge, sorted, ctx)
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
    excavated: excavateBadges(workouts),
    duels: generateDuels(workouts),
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
