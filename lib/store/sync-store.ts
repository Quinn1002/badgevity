import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { HevyWorkout } from "../hevy/types";

/**
 * Per-user sync state: the seam between the sync engine (lib/hevy/sync.ts)
 * and the pages. Same adapter pattern as the token store — file-backed for
 * the MVP, swap for a DB without touching sync or judging code.
 *
 * What lives here:
 * - `watermark`: cursor for `GET /workouts/events?since=`. Only set once a
 *   full sync has completed; incremental sync advances it.
 * - `workouts`: cached full history (newest first) after L2 backfill, so
 *   later visits judge locally and only pull the events delta.
 * - `backfill`: L2 progress for the syncing UI state (规格 §3.3).
 * - `earnedKeys` / `newlyEarnedKeys`: badge-key baseline vs. newly lit keys.
 *   The reveal layer (规格 §3.2 揭晓层） consumes `newlyEarnedKeys`; until it
 *   is acknowledged it stays in state, so a refresh doesn't lose the reveal.
 */
export type BackfillStatus = "idle" | "running" | "complete" | "failed";

export interface BackfillState {
  status: BackfillStatus;
  /** Workouts merged into the cache so far (L1 seed + backfilled pages). */
  fetchedWorkouts: number;
  /** Upper-bound total (page_count × pageSize); null until page 1 is read. */
  totalWorkouts: number | null;
  startedAt?: string;
  completedAt?: string;
  error?: string;
}

export interface UserSyncState {
  watermark: string | null;
  workouts: HevyWorkout[];
  backfill: BackfillState;
  earnedKeys: string[];
  newlyEarnedKeys: string[];
  updatedAt: string;
}

export function emptySyncState(): UserSyncState {
  return {
    watermark: null,
    workouts: [],
    backfill: { status: "idle", fetchedWorkouts: 0, totalWorkouts: null },
    earnedKeys: [],
    newlyEarnedKeys: [],
    updatedAt: new Date().toISOString(),
  };
}

export interface SyncStore {
  get(userKey: string): Promise<UserSyncState | null>;
  save(userKey: string, state: UserSyncState): Promise<void>;
  delete(userKey: string): Promise<void>;
}

type SyncFile = Record<string, UserSyncState>;

class FileSyncStore implements SyncStore {
  private filePath: string;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(filePath?: string) {
    // On Vercel the project filesystem is read-only/ephemeral — the only
    // writable scratch space is os.tmpdir() (per-instance, best-effort).
    this.filePath =
      filePath ??
      process.env.SYNC_STORE_PATH ??
      (process.env.VERCEL
        ? path.join(os.tmpdir(), "badgevity-sync.json")
        : path.join(process.cwd(), ".data", "sync.json"));
  }

  private async readAll(): Promise<SyncFile> {
    try {
      const raw = await fs.readFile(this.filePath, "utf8");
      return JSON.parse(raw) as SyncFile;
    } catch {
      return {};
    }
  }

  private async writeAll(data: SyncFile): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    await fs.writeFile(this.filePath, JSON.stringify(data, null, 2), "utf8");
  }

  async get(userKey: string): Promise<UserSyncState | null> {
    const all = await this.readAll();
    return all[userKey] ?? null;
  }

  async save(userKey: string, state: UserSyncState): Promise<void> {
    // Serialize writes: backfill progress saves must never interleave.
    this.writeChain = this.writeChain.then(async () => {
      const all = await this.readAll();
      all[userKey] = { ...state, updatedAt: new Date().toISOString() };
      await this.writeAll(all);
    });
    await this.writeChain;
  }

  async delete(userKey: string): Promise<void> {
    this.writeChain = this.writeChain.then(async () => {
      const all = await this.readAll();
      delete all[userKey];
      await this.writeAll(all);
    });
    await this.writeChain;
  }
}

/** In-memory fallback (tests, ephemeral environments). */
class MemorySyncStore implements SyncStore {
  private map = new Map<string, UserSyncState>();
  async get(userKey: string) {
    return this.map.get(userKey) ?? null;
  }
  async save(userKey: string, state: UserSyncState) {
    this.map.set(userKey, state);
  }
  async delete(userKey: string) {
    this.map.delete(userKey);
  }
}

let store: SyncStore | null = null;

export function getSyncStore(): SyncStore {
  if (!store) {
    store =
      process.env.SYNC_STORE === "memory"
        ? new MemorySyncStore()
        : new FileSyncStore();
  }
  return store;
}
