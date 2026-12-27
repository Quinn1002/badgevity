/**
 * Hevy API payload shapes (public API v1, verified 2026-12-23 — see
 * 技术验证-进度.md). Notes from real data:
 * - Workouts payload uses 0 for empty numeric fields; exercise_history uses null.
 *   Treat both as empty (see `num()` in the engine).
 * - Template IDs come in two forms: 8-hex official templates, UUID custom ones.
 *   Always match by ID, never by title.
 * - `rpe` can be fractional (7.5, 8.5) — never validate as integer.
 */

export interface HevySet {
  index?: number;
  /** "normal" | "warmup" | "failure" | "dropset" | ... — warmup is excluded from PR judging. */
  type: string;
  weight_kg: number | null;
  reps: number | null;
  distance_meters: number | null;
  duration_seconds: number | null;
  rpe: number | null;
}

export interface HevyExercise {
  exercise_template_id: string;
  title?: string;
  superset_id?: number | null;
  notes?: string | null;
  sets: HevySet[];
}

export interface HevyWorkout {
  id: string;
  title: string;
  description?: string | null;
  /** ISO 8601. */
  start_time: string;
  /** ISO 8601. */
  end_time: string;
  is_private?: boolean;
  /** Attached media (images/videos); combined cap is 3 per workout. */
  media?: unknown[];
  exercises: HevyExercise[];
}

export interface WorkoutsPage {
  page: number;
  page_count: number;
  workouts: HevyWorkout[];
}

export interface WorkoutEvent {
  type: "updated" | "deleted" | string;
  /** Present on updated events: the full workout payload. */
  workout?: HevyWorkout;
  id?: string;
  updated_at?: string;
}

export interface WorkoutEventsResponse {
  events: WorkoutEvent[];
}

/** Shape returned by POST https://hevy.com/api/token (authorization_code & refresh_token grants). */
export interface HevyTokenResponse {
  access_token: string;
  refresh_token: string;
  /** Seconds until the access token expires (~3600). */
  expires_in: number;
  token_type?: string;
  scope?: string;
  /** The token response also carries basic user info (username / avatar). */
  user?: {
    id?: string;
    username?: string;
    profile_image_url?: string;
  };
  username?: string;
}

export interface StoredTokens {
  accessToken: string;
  refreshToken: string;
  /** Epoch ms when the access token expires. */
  expiresAt: number;
  username?: string;
  hevyUserId?: string;
  /** First time this user connected — DAY ONE / FOUNDING badges judge from this. */
  connectedAt: string;
  /**
   * The user's IANA timezone, captured from their browser. All calendar
   * judging and evidence display runs in this zone (lib/tz.ts). Absent
   * on records that predate capture; those judge in UTC until the next
   * visit backfills it.
   */
  timeZone?: string;
  updatedAt: string;
}
