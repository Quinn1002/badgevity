import { HEVY_API_BASE } from "../config";
import type {
  HevyWorkout,
  WorkoutEvent,
  WorkoutEventsResponse,
  WorkoutsPage,
} from "./types";

/**
 * Hevy API client (OAuth Bearer token).
 *
 * Performance constraints are measured, not guessed (技术验证-进度.md V3):
 * - pageSize is hard-capped at 10 by the API (asking for more → HTTP 400).
 * - One page costs ~570ms median; 1000 workouts sequentially ≈ 60s (too slow),
 *   with concurrency 5 ≈ 12s. Concurrency >= 5 is a hard requirement.
 * - Sync strategy: L1 pulls the newest 3 pages first (~1.7s, render the album),
 *   L2 backfills the rest in the background; afterwards use events?since=.
 */

export const PAGE_SIZE = 10;
export const FETCH_CONCURRENCY = 5;
/** L1 instant layer: newest pages fetched before first render. */
export const L1_PAGES = 3;

export class HevyApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export class HevyClient {
  constructor(private accessToken: string) {}

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${HEVY_API_BASE}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
        ...(init?.headers ?? {}),
      },
    });
    if (!res.ok) {
      throw new HevyApiError(res.status, `Hevy API ${path} → ${res.status}: ${await res.text()}`);
    }
    return (await res.json()) as T;
  }

  getWorkoutsPage(page: number): Promise<WorkoutsPage> {
    return this.request<WorkoutsPage>(
      `/workouts?page=${page}&pageSize=${PAGE_SIZE}`,
    );
  }

  /**
   * One exercise template (thumbnail resolution for the workout-post
   * cards). Returns null on 404 (deleted custom template); other
   * failures throw as HevyApiError for the caller to treat as
   * transient.
   */
  async getExerciseTemplate(
    templateId: string,
  ): Promise<{ thumbnail_url?: string | null } | null> {
    try {
      return await this.request<{ thumbnail_url?: string | null }>(
        `/exercise_templates/${encodeURIComponent(templateId)}`,
        { signal: AbortSignal.timeout(4000) },
      );
    } catch (err) {
      if (err instanceof HevyApiError && err.status === 404) return null;
      throw err;
    }
  }

  /** Newest N pages (L1 instant layer). Pages are returned newest-first by the API. */
  async fetchRecentWorkouts(pages: number = L1_PAGES): Promise<HevyWorkout[]> {
    const first = await this.getWorkoutsPage(1);
    const total = Math.min(pages, first.page_count);
    const rest = await mapWithConcurrency(
      range(2, total),
      FETCH_CONCURRENCY,
      (p) => this.getWorkoutsPage(p),
    );
    return [first, ...rest].flatMap((pg) => pg.workouts);
  }

  /**
   * Fetch an explicit set of pages with bounded concurrency.
   * `onProgress` reports cumulative fetched workouts within this call so the
   * L2 backfill can re-judge and light badges up batch by batch instead of
   * showing a spinner (规格 §3.3 同步中状态).
   */
  async fetchWorkoutPages(
    pages: number[],
    onProgress?: (fetchedInCall: number) => void,
  ): Promise<HevyWorkout[]> {
    let fetched = 0;
    const results = await mapWithConcurrency(pages, FETCH_CONCURRENCY, async (p) => {
      const pg = await this.getWorkoutsPage(p);
      fetched += pg.workouts.length;
      onProgress?.(fetched);
      return pg;
    });
    return results.flatMap((pg) => pg.workouts);
  }

  /**
   * Full history with bounded concurrency. `onProgress` reports
   * (fetchedWorkouts, totalWorkouts) so the UI can light badges up
   * incrementally instead of showing a spinner (规格 §3.3 同步中状态).
   */
  async fetchAllWorkouts(onProgress?: (fetched: number, total: number) => void): Promise<HevyWorkout[]> {
    const first = await this.getWorkoutsPage(1);
    const totalPages = first.page_count;
    const totalWorkouts = totalPages * PAGE_SIZE; // upper bound; last page may be partial
    let fetched = first.workouts.length;
    onProgress?.(fetched, totalWorkouts);

    const rest = await this.fetchWorkoutPages(range(2, totalPages), (n) => {
      fetched = first.workouts.length + n;
      onProgress?.(fetched, totalWorkouts);
    });
    return [...first.workouts, ...rest];
  }

  /**
   * Incremental sync: events after `since` (ISO timestamp watermark).
   * Verified live 2026-12-23: returns updated events with the full workout
   * payload plus deleted events. Without `since` it returns empty — always
   * store a watermark after the first full sync.
   */
  async getWorkoutEvents(since: string): Promise<WorkoutEvent[]> {
    const data = await this.request<WorkoutEventsResponse>(
      `/workouts/events?since=${encodeURIComponent(since)}`,
    );
    return data.events ?? [];
  }

  /**
   * Attach an image to a workout (the badge mount step).
   * Dedicated append endpoint — the raw image is the request body (not JSON,
   * not multipart) and no other workout field is touched, which is why the
   * MVP never uses PUT for mounting (see 技术验证-进度.md V2).
   * Limits: JPEG/PNG/WebP, ≤10MB, ≤50MP, max 3 media per workout, 100 uploads/24h/account.
   */
  async attachImageToWorkout(
    workoutId: string,
    image: ArrayBuffer | Uint8Array,
    contentType: "image/png" | "image/jpeg" | "image/webp",
  ): Promise<HevyWorkout> {
    const body: BodyInit =
      image instanceof Uint8Array ? new Uint8Array(image) : image;
    const res = await fetch(`${HEVY_API_BASE}/workouts/${workoutId}/images`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
        "Content-Type": contentType,
      },
      body,
    });
    if (!res.ok) {
      throw new HevyApiError(
        res.status,
        `Attach image to workout ${workoutId} → ${res.status}: ${await res.text()}`,
      );
    }
    return (await res.json()) as HevyWorkout;
  }
}

function range(from: number, to: number): number[] {
  const out: number[] = [];
  for (let i = from; i <= to; i++) out.push(i);
  return out;
}

/** Minimal concurrency pool: at most `limit` promises in flight. */
export async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const idx = next++;
      results[idx] = await fn(items[idx]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
