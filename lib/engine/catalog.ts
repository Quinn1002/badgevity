/**
 * Badge catalog — frozen 2026-12-25 (product decision, 2026-12-22 / freeze
 * revision 2026-12-25).
 *
 * - DAYS ladder is [1, 7, 50, 100, 1000] and STREAK is [1, 4, 12, 26, 52]:
 *   the extra tiers an earlier draft added (250/500, 104) are removed.
 * - BIRTHDAY_SET and ANNIVERSARY were removed from the catalog and moved
 *   to the backlog: the public Hevy API exposes neither birthdays nor
 *   account registration dates, so they cannot be judged.
 * - Limited badges are judged by month-day / yearly windows (see
 *   `recurringWindows` / `windows` on SingleBadge), not by one fixed year.
 * - Date handling follows the engine-wide UTC day cut (metrics.ts);
 *   aligning to the user's local timezone is still pending before launch.
 * - Added 2026-12-26 (owner-approved texture trials entering the
 *   catalogue): SURGE (sticker material) and WINTER_SOLSTICE
 *   (embroidery material, judged on the same recurring-window basis as
 *   the other solstice badge).
 * - Added 2026-12-26 (wave 2 of the texture line, owner-approved in
 *   full): four more embroidered solar-term patches (LICHUN, DASHU,
 *   QIUFEN, XIAOHAN, all recurring-window limiteds) and four more
 *   stickers (SWING, ROPES, IGNITE, LOADED). Catalogue total 36 -> 44.
 * - Added 2026-12-26 (wave 3 of the texture line, owner-approved in
 *   full): four more embroidered solar-term patches (JINGZHE, MANGZHONG,
 *   BAILU, DAXUE, all recurring-window limiteds) and four more stickers
 *   (SKIP, DUMBBELL, BARBELL, MEDBALL). Countable total 42 -> 50.
 * - Revised 2026-12-26 (second independent review, owner-approved):
 *   QUEST removed from the catalogue entirely (no product surface ever
 *   shipped for it, and its detail page had no artwork). The countable
 *   total is 42: the ARCHAEOLOGY placeholder stays listed for its
 *   detail page but, being judgeable:false, sits outside the count in
 *   judge.ts; its real form is the excavated arch- medals, which are
 *   not counted either.
 */

export type MetricKey =
  | "trainingDays"
  | "sessions"
  | "streakWeeks"
  | "volumeKg"
  | "hours"
  | "sets"
  | "reps"
  | "prCount"
  | "benchKg"
  | "squatKg"
  | "deadliftKg"
  | "clubKg"
  | "distinctExercises"
  | "muscleGroups";

export interface LadderTier {
  value: number;
  /** Display label, e.g. "52 WK". */
  label: string;
  /** Optional flavour line per tier (VOLUME's equivalent-object copy). */
  equivalent?: string;
}

export interface LadderFamily {
  kind: "ladder";
  id: string;
  name: string;
  unit: string;
  metric: MetricKey;
  tiers: LadderTier[];
}

export interface SingleBadge {
  kind: "single" | "limited" | "ai";
  id: string;
  name: string;
  /** One-line condition, shown on the badge detail page. */
  condition: string;
  /** False when the public API cannot supply the data (see header note). */
  judgeable: boolean;
  /** For limited badges: ISO date window [start, end] judged against workout dates. */
  window?: { start: string; end: string };
  /** Absolute ISO date windows (e.g. Lunar New Year, which moves each year). */
  windows?: { start: string; end: string }[];
  /**
   * Recurring yearly windows as "MM-DD" ranges, applied to every year in
   * the history (e.g. Christmas Week is Dec 21–27 every year).
   */
  recurringWindows?: { start: string; end: string }[];
}

export type CatalogEntry = LadderFamily | SingleBadge;

const ladder = (
  id: string,
  name: string,
  unit: string,
  metric: MetricKey,
  values: number[],
  labelFmt: (v: number) => string,
  equivalents?: string[],
): LadderFamily => ({
  kind: "ladder",
  id,
  name,
  unit,
  metric,
  tiers: values.map((v, i) => ({
    value: v,
    label: labelFmt(v),
    equivalent: equivalents?.[i],
  })),
});

export const LADDER_FAMILIES: LadderFamily[] = [
  ladder("DAYS", "Training Days", "days", "trainingDays",
    [1, 7, 50, 100, 1000], (v) => `${v} DAY${v === 1 ? "" : "S"}`),
  ladder("SESSIONS", "Sessions", "sessions", "sessions",
    [10, 50, 100, 250, 500, 1000], (v) => `${v}`),
  ladder("STREAK", "Week Streak", "weeks", "streakWeeks",
    [1, 4, 12, 26, 52], (v) => `${v} WK`),
  ladder("HOURS", "Total Hours", "hours", "hours",
    [10, 50, 100, 250, 500], (v) => `${v}H`),
  ladder("SETS", "Total Sets", "sets", "sets",
    [100, 1000, 5000, 10000], (v) => `${v}`),
  ladder("REPS", "Total Reps", "reps", "reps",
    [1000, 10000, 50000, 100000], (v) => `${v}`),
  ladder("PR", "Personal Records", "PRs", "prCount",
    [1, 10, 25, 50, 100, 250], (v) => `${v} PR`),
  ladder("BENCH", "Bench Press", "kg", "benchKg",
    [40, 60, 80, 100, 120, 140], (v) => `${v} KG`),
  ladder("SQUAT", "Squat", "kg", "squatKg",
    [40, 60, 80, 100, 120, 140], (v) => `${v} KG`),
  ladder("DEADLIFT", "Deadlift", "kg", "deadliftKg",
    [40, 60, 80, 100, 120, 140], (v) => `${v} KG`),
  ladder("CLUB", "Big Three Club", "kg", "clubKg",
    [100, 200, 300], (v) => `${v} KG`),
  ladder("EXPLORER", "Exercise Explorer", "exercises", "distinctExercises",
    [10, 25, 50, 100, 200], (v) => `${v}`),
  // COVERAGE counts distinct primary muscle groups via lib/engine/templates.ts
  // (cardio / other / full_body excluded).
  ladder("COVERAGE", "Muscle Coverage", "groups", "muscleGroups",
    [3, 5, 8], (v) => `${v}`),
  // Total Volume closes the list (directive 2026-12-26): it is the object
  // line, die-cut objects instead of shields, so the shield families read
  // as one set first and the special line is the finale.
  ladder("VOLUME", "Total Volume", "kg", "volumeKg",
    [1_000, 10_000, 50_000, 100_000, 500_000, 1_000_000],
    (v) => `${v / 1000}T`,
    ["an Atlantic walrus, 900 kg",
      "the largest African bush elephant on record, 10,400 kg",
      "an M1 Abrams tank, 54,000 kg",
      "a blue whale, 100,000 kg",
      "an Airbus A380 at maximum take-off weight, 575,000 kg",
      "Shanghai Tower's tuned mass damper, 1,000,000 kg"]),
];

export const SINGLE_BADGES: SingleBadge[] = [
  { kind: "single", id: "DAY_ONE", name: "Day One", condition: "Connect Hevy to Badgevity for the first time.", judgeable: true },
  { kind: "single", id: "FIRST_PR", name: "First PR", condition: "Set your first personal record.", judgeable: true },
  { kind: "single", id: "EARLY_BIRD", name: "Early Bird", condition: "Start a workout before 07:00.", judgeable: true },
  { kind: "single", id: "NIGHT_OWL", name: "Night Owl", condition: "Start a workout at or after 23:00.", judgeable: true },
  { kind: "single", id: "WEEKEND_WARRIOR", name: "Weekend Warrior", condition: "Train at least twice across one Saturday + Sunday.", judgeable: true },
  { kind: "single", id: "PERFECT_WEEK", name: "Perfect Week", condition: "Train on 5 or more different days in one ISO week.", judgeable: true },
  { kind: "single", id: "COMEBACK", name: "Comeback", condition: "Return to training after a break of 30+ days.", judgeable: true },
  { kind: "single", id: "MARATHON", name: "Marathon Session", condition: "A single workout lasting 2 hours or more.", judgeable: true },
  { kind: "single", id: "VARIETY", name: "Variety", condition: "10 or more different exercises in one workout.", judgeable: true },
  { kind: "single", id: "PHOTO_FINISH", name: "Photo Finish", condition: "Add a photo to a workout for the first time.", judgeable: true },
  { kind: "single", id: "NEW_YEAR_LIFT", name: "New Year Lift", condition: "Train on January 1st (any year).", judgeable: true },
  { kind: "single", id: "SURGE", name: "Surge", condition: "Set 3 or more personal records in a single workout.", judgeable: true },
  { kind: "single", id: "SWING", name: "Swing", condition: "Log 500 total reps of kettlebell exercises.", judgeable: true },
  { kind: "single", id: "ROPES", name: "Ropes", condition: "Include battle ropes in 5 different workouts.", judgeable: true },
  { kind: "single", id: "IGNITE", name: "Ignite", condition: "Complete 20 or more sets in a single workout lasting under 60 minutes.", judgeable: true },
  { kind: "single", id: "LOADED", name: "Loaded", condition: "Lift 100 kg or more in a single set, any exercise (warmup sets do not count).", judgeable: true },
  { kind: "single", id: "SKIP", name: "Skip", condition: "Include jump rope in 10 different workouts.", judgeable: true },
  { kind: "single", id: "DUMBBELL", name: "Dumbbell", condition: "Log 1,000 total reps of dumbbell exercises.", judgeable: true },
  { kind: "single", id: "BARBELL", name: "Barbell", condition: "Log 1,000 total reps of barbell exercises.", judgeable: true },
  { kind: "single", id: "MEDBALL", name: "Medball", condition: "Include medicine ball exercises in 5 different workouts.", judgeable: true },
];

export const LIMITED_BADGES: SingleBadge[] = [
  {
    kind: "limited", id: "CHRISTMAS_WEEK", name: "Christmas Week",
    condition: "Complete a workout between Dec 21 and Dec 27 (any year).",
    judgeable: true, recurringWindows: [{ start: "12-21", end: "12-27" }],
  },
  {
    kind: "limited", id: "LUNAR_NEW_YEAR", name: "Lunar New Year",
    condition: "Train during Lunar New Year week.",
    judgeable: true,
    // Window table (Lunar New Year day itself: 2026-02-17, 2027-02-06).
    windows: [
      { start: "2026-02-16", end: "2026-02-22" },
      { start: "2027-02-05", end: "2027-02-11" },
    ],
  },
  {
    kind: "limited", id: "HALLOWEEN_SET", name: "Halloween Set",
    condition: "Train on October 31 (any year).",
    judgeable: true, recurringWindows: [{ start: "10-31", end: "10-31" }],
  },
  {
    kind: "limited", id: "SUMMER_SOLSTICE", name: "Summer Solstice",
    condition: "Train on the summer solstice (Jun 20–21, any year).",
    judgeable: true, recurringWindows: [{ start: "06-20", end: "06-21" }],
  },
  {
    kind: "limited", id: "WINTER_SOLSTICE", name: "Winter Solstice",
    condition: "Train during the winter solstice (Dec 21–23, any year).",
    judgeable: true, recurringWindows: [{ start: "12-21", end: "12-23" }],
  },
  {
    kind: "limited", id: "LICHUN", name: "Lichun",
    condition: "Train during Lichun, the start of spring (Feb 3–5, any year).",
    judgeable: true, recurringWindows: [{ start: "02-03", end: "02-05" }],
  },
  {
    kind: "limited", id: "DASHU", name: "Dashu",
    condition: "Train during Dashu, the height of summer heat (Jul 22–24, any year).",
    judgeable: true, recurringWindows: [{ start: "07-22", end: "07-24" }],
  },
  {
    kind: "limited", id: "QIUFEN", name: "Qiufen",
    condition: "Train during Qiufen, the autumn equinox (Sep 22–24, any year).",
    judgeable: true, recurringWindows: [{ start: "09-22", end: "09-24" }],
  },
  {
    kind: "limited", id: "XIAOHAN", name: "Xiaohan",
    condition: "Train during Xiaohan, the depth of winter cold (Jan 5–7, any year).",
    judgeable: true, recurringWindows: [{ start: "01-05", end: "01-07" }],
  },
  {
    kind: "limited", id: "JINGZHE", name: "Jingzhe",
    condition: "Train during Jingzhe, when thunder wakes the insects (Mar 5–7, any year).",
    judgeable: true, recurringWindows: [{ start: "03-05", end: "03-07" }],
  },
  {
    kind: "limited", id: "MANGZHONG", name: "Mangzhong",
    condition: "Train during Mangzhong, the grain-in-ear rush (Jun 5–7, any year).",
    judgeable: true, recurringWindows: [{ start: "06-05", end: "06-07" }],
  },
  {
    kind: "limited", id: "BAILU", name: "Bailu",
    condition: "Train during Bailu, when dew turns white (Sep 7–9, any year).",
    judgeable: true, recurringWindows: [{ start: "09-07", end: "09-09" }],
  },
  {
    kind: "limited", id: "DAXUE", name: "Daxue",
    condition: "Train during Daxue, the heavy snow (Dec 7–9, any year).",
    judgeable: true, recurringWindows: [{ start: "12-07", end: "12-09" }],
  },
  {
    kind: "limited", id: "LEAP_DAY", name: "Leap Day",
    condition: "Train on February 29 (any leap year).",
    judgeable: true, recurringWindows: [{ start: "02-29", end: "02-29" }],
  },
  {
    kind: "limited", id: "FOUNDING", name: "Founding",
    condition: "Connect during the Hevy Labs contest window (before Jan 16, 2027).",
    judgeable: true,
  },
  {
    kind: "limited", id: "SEASON", name: "Four Seasons",
    condition: "Train in all four seasons (spring Mar–May, summer Jun–Aug, autumn Sep–Nov, winter Dec/Jan/Feb) of one calendar year.",
    judgeable: true,
  },
];

export const AI_BADGES: SingleBadge[] = [
  { kind: "ai", id: "ARCHAEOLOGY", name: "Archaeology", condition: "An AI-discovered pattern in your own history, checked by the rules engine.", judgeable: false },
];

export const CATALOG: CatalogEntry[] = [
  ...LADDER_FAMILIES,
  ...SINGLE_BADGES,
  ...LIMITED_BADGES,
  ...AI_BADGES,
];

/**
 * Big-three template-ID groups live in ./templates.ts (filled from the
 * official template table); re-exported here for existing importers.
 */
export { BIG_THREE_TEMPLATE_IDS } from "./templates";
