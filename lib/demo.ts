import type { HevyExercise, HevySet, HevyWorkout } from "./hevy/types";

/**
 * DEMO fixture v2 — a fully fictional lifter, "Alex": ~46 workouts from
 * 2026-03 to 2026-12, generated deterministically below (seeded PRNG, no
 * hand-written workout literals). Clearly labelled DEMO in the UI — never
 * mix this into real judging output.
 *
 * The history is shaped so the demo album lights a meaningful spread:
 * mostly 06:30 starts (EARLY_BIRD + the 6-o'clock archaeology fingerprint),
 * one 2h+ session (MARATHON), one session with media (PHOTO_FINISH), a
 * 40-day break (COMEBACK + comeback archaeology), a 2026-12-23 session
 * (CHRISTMAS_WEEK), progressive big-three weights (PRs), and lifetime
 * volume crossing 50,000 kg. Exercises use official template IDs.
 */
export const DEMO_CONNECTED_AT = "2026-12-22T09:00:00Z";

// Official template IDs (lib/engine/templates.ts).
const BENCH = "79D0BB3A"; // Bench Press (Barbell)
const SQUAT = "D04AC939"; // Squat (Barbell)
const DEADLIFT = "C6272009"; // Deadlift (Barbell)
const ROW = "23E92538"; // Bent Over Row (Dumbbell)
const OHP = "6AC96645"; // Overhead Press (Dumbbell)
const CURL = "37FCC2BB"; // Bicep Curl (Dumbbell)
const LAT = "6A6C31A5"; // Lat Pulldown (Cable)
const LEG_PRESS = "C7973E0E"; // Leg Press (Machine)
const FLY = "12017185"; // Chest Fly (Dumbbell)
const HIP_THRUST = "D57C2EC7"; // Hip Thrust (Barbell)
const CALF = "062AB91A"; // Seated Calf Raise
const PLANK = "C6C9B8A0"; // Plank

/** mulberry32 — tiny deterministic PRNG so the fixture never changes. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const set = (type: string, weight_kg: number | null, reps: number | null, duration_seconds: number | null = null): HevySet => ({
  type,
  weight_kg,
  reps,
  distance_meters: null,
  duration_seconds,
  rpe: null,
});

function exercise(
  templateId: string,
  topWeight: number,
  reps: number,
  normalSets = 3,
): HevyExercise {
  const sets: HevySet[] = [
    set("warmup", Math.max(5, Math.round(topWeight * 0.5)), 10),
  ];
  for (let i = 0; i < normalSets; i++) sets.push(set("normal", topWeight, reps));
  return { exercise_template_id: templateId, sets };
}

function plankExercise(): HevyExercise {
  return {
    exercise_template_id: PLANK,
    sets: [set("normal", null, null, 60), set("normal", null, null, 60)],
  };
}

interface SessionSpec {
  date: string; // YYYY-MM-DD
  startHour: string; // "HH:MM"
  minutes: number;
  title: string;
  exercises: HevyExercise[];
  media?: unknown[];
}

function buildSchedule(): SessionSpec[] {
  const rand = rng(20261225);
  const specs: SessionSpec[] = [];

  // Training days: Mon + Fri 2026-03-02 .. 2026-05-15, then a 40-day break,
  // resume Wed 2026-06-24, then Mondays (a few skipped) .. 2026-12-14,
  // plus a final session on 2026-12-23 (Christmas Week).
  const days: string[] = [];
  const push = (d: Date) => days.push(d.toISOString().slice(0, 10));
  for (let d = new Date("2026-03-02T00:00:00Z"); d <= new Date("2026-05-15T00:00:00Z"); d.setUTCDate(d.getUTCDate() + 1)) {
    const dow = d.getUTCDay();
    if (dow === 1 || dow === 5) push(d);
  }
  push(new Date("2026-06-24T00:00:00Z")); // comeback after 40 days
  for (let d = new Date("2026-06-29T00:00:00Z"); d <= new Date("2026-12-14T00:00:00Z"); d.setUTCDate(d.getUTCDate() + 7)) {
    if (rand() < 0.06) continue; // occasional skipped Monday
    push(d);
  }
  push(new Date("2026-12-23T00:00:00Z"));

  const titles = ["Push Day", "Pull Day", "Leg Day"];
  days.forEach((date, i) => {
    const kind = i % 3;
    // Progressive overload across the year (drives PR events).
    const step = Math.floor(i / 3);
    const bench = 40 + step * 2.5;
    const squat = 55 + step * 2.5;
    const deadlift = 70 + step * 5;
    let exercises: HevyExercise[];
    if (kind === 0) {
      exercises = [
        exercise(BENCH, bench, 8),
        exercise(OHP, 18 + step, 10),
        exercise(FLY, 12, 12),
        plankExercise(),
      ];
    } else if (kind === 1) {
      exercises = [
        exercise(DEADLIFT, deadlift, 5, 3),
        exercise(ROW, 20 + step, 12),
        exercise(LAT, 45 + step * 2, 10),
        exercise(CURL, 12, 12, 2),
      ];
    } else {
      exercises = [
        exercise(SQUAT, squat, 8),
        exercise(LEG_PRESS, 80 + step * 5, 10),
        exercise(HIP_THRUST, 50 + step * 2.5, 10),
        exercise(CALF, 30, 15, 2),
      ];
    }
    specs.push({
      date,
      startHour: "06:30",
      minutes: 40 + Math.floor(rand() * 16),
      title: titles[kind],
      exercises,
    });
  });

  // A couple of off-pattern start times (fingerprint stays ≥60% at 06:xx).
  if (specs[5]) specs[5].startHour = "19:30";
  if (specs[20]) specs[20].startHour = "12:15";
  // One marathon session and one photo session.
  const marathon = specs[Math.floor(specs.length / 2)];
  if (marathon) {
    marathon.minutes = 135;
    marathon.title = "Long Session";
  }
  if (specs[8]) specs[8].media = [{ type: "image", url: "demo://alex-workout-photo" }];
  // Christmas Week session gets its own title.
  const last = specs[specs.length - 1];
  if (last) last.title = "Christmas Week Lift";
  return specs;
}

function toWorkout(spec: SessionSpec, index: number): HevyWorkout {
  const start = new Date(`${spec.date}T${spec.startHour}:00Z`);
  const end = new Date(start.getTime() + spec.minutes * 60_000);
  return {
    id: `demo-alex-${String(index + 1).padStart(3, "0")}`,
    title: spec.title,
    start_time: start.toISOString().replace(".000Z", "Z"),
    end_time: end.toISOString().replace(".000Z", "Z"),
    media: spec.media,
    exercises: spec.exercises,
  };
}

export const DEMO_WORKOUTS: HevyWorkout[] = buildSchedule().map(toWorkout);
