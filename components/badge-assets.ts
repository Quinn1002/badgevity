import type { JudgeOutput } from "@/lib/engine/judge";
import type { AlbumData } from "@/lib/data";
import type { HevyWorkout } from "@/lib/hevy/types";

/**
 * Asset paths + the (not-yet-landed) JudgeOutput extensions.
 *
 * Badge artwork is produced by a parallel line and referenced by path only:
 * - Ladder (coin) faces: /badges/ladder/<family lowercase>-<tier value>.png
 * - Single (enamel) faces: /badges/single/<id lowercase-hyphenated>.webp
 * Unearned faces reuse the same file with a CSS grey filter — no grey asset.
 *
 * The engine line is adding `excavated` / `duels` to JudgeOutput and
 * `recentWorkouts` to AlbumData. Until that lands, these optional views keep
 * the UI compiling and rendering with empty-state copy instead of crashing.
 */

export interface ExcavatedBadge {
  id?: string;
  name: string;
  story?: string;
  evidence?: { detail: string; workoutId?: string } | string;
  earnedAt?: string;
}

export interface Duel {
  id?: string;
  title: string;
  condition: string;
  /** 0..1 completion ratio, when the engine supplies one. */
  ratio?: number;
  progress?: number;
  current?: number;
  target?: number;
  unit?: string;
  deadline?: string;
}

export type ExtendedJudgeOutput = JudgeOutput & {
  excavated?: ExcavatedBadge[];
  duels?: Duel[];
};

export type ExtendedAlbumData = AlbumData & {
  recentWorkouts?: HevyWorkout[];
};

export function extendedOutput(data: AlbumData): ExtendedJudgeOutput {
  return data.output as ExtendedJudgeOutput;
}

export function excavatedOf(data: AlbumData): ExcavatedBadge[] {
  return extendedOutput(data).excavated ?? [];
}

export function duelsOf(data: AlbumData): Duel[] {
  return extendedOutput(data).duels ?? [];
}

export function recentWorkoutsOf(data: AlbumData): HevyWorkout[] {
  return (data as ExtendedAlbumData).recentWorkouts ?? [];
}

/** DAY_ONE -> day-one, STREAK -> streak */
export function slugify(id: string): string {
  return id.toLowerCase().replaceAll("_", "-");
}

/**
 * Cache-busting version for badge artwork URLs. The artwork files keep
 * stable filenames across redesigns, and some in-app browsers hold same-URL
 * images past a redeploy (field report 2026-12-26: a phone kept showing the
 * pre-fix layout minutes after the new files were live and verified). Every
 * browser-facing artwork URL carries `?v=`; bump this constant whenever a
 * batch replaces artwork under existing filenames. Server-side file reads
 * must strip the query first (see assetFilePath).
 */
export const BADGE_ASSET_VERSION = "20261226-7";

export function assetFilePath(src: string): string {
  return src.split("?")[0].replace(/^\//, "");
}

export function ladderImage(familyId: string, tierValue: number): string {
  return `/badges/ladder/${familyId.toLowerCase()}-${tierValue}.png?v=${BADGE_ASSET_VERSION}`;
}

/**
 * Total Volume is the object line (2026-12-26): die-cut objects on the
 * same 1024x1484 canvas as the shields, but an object occupies far less
 * of the canvas than a shield face does, so at equal layout size the
 * objects read visibly smaller in the grid (field report 2026-12-26).
 * Display surfaces compensate with this per-tier factor, derived from
 * each PNG's measured alpha bbox against the shield ink footprint
 * (0.96 of canvas width, 0.99 of canvas height):
 * s = min(0.96 / inkW, 0.99 / inkH), ink measured on the shipped PNGs.
 * The masters are never recomposed for this; it is presentation only,
 * and only the transparent canvas overflows the layout box.
 */
export const OBJECT_LADDER_SCALE: Record<string, number> = {
  "volume-1000": 1.59,
  "volume-10000": 1.4,
  "volume-50000": 1.26,
  "volume-100000": 1.14,
  "volume-500000": 1.05,
  "volume-1000000": 1.31,
};

/** Display scale for a ladder face src; 1 for shields and singles. */
export function ladderDisplayScale(src: string): number {
  const file = assetFilePath(src).split("/").pop() ?? "";
  return OBJECT_LADDER_SCALE[file.replace(/\.png$/, "")] ?? 1;
}

/**
 * Ladder faces are shield-shaped since the v3 collection (2026-12-25):
 * die-cut shields on a 1024x1484 canvas (W/H = 0.690), not round coins.
 * Every display surface must treat them as shaped artwork: no circular
 * masks or clips, gloss/reveal effects masked by the artwork's alpha,
 * and layout boxes at the shield aspect instead of square.
 */
export const SHIELD_ASPECT = 1024 / 1484; // width / height

export function isLadderImage(src: string): boolean {
  return src.startsWith("/badges/ladder/");
}

export function singleImage(badgeId: string): string {
  return `/badges/single/${slugify(badgeId)}.webp?v=${BADGE_ASSET_VERSION}`;
}

/**
 * Die-cut (shaped) singles, v2 collection 2026-12-25: these faces are NOT
 * round coins — the enamel follows the subject's silhouette. Display
 * containers must not apply circular masks/clips to them; gloss effects
 * are masked by the artwork's own alpha instead. Round singles and all
 * ladder coins are unaffected.
 */
export const SHAPED_SINGLE_SLUGS = new Set([
  "first-pr",
  "night-owl",
  "weekend-warrior",
  "duel",
  "lunar-new-year",
  "halloween-set",
  "leap-day",
  "comeback",
  "variety",
  // v8 (2026-12-26): photo-finish is the camera alone on transparency,
  // and surge is a die-cut vinyl sticker.
  "photo-finish",
  "surge",
]);

/** Accepts an engine badge id (FIRST_PR) or a slug (first-pr). */
export function isShapedSingle(id: string): boolean {
  return SHAPED_SINGLE_SLUGS.has(slugify(id));
}

/**
 * From Your History entries are archive records, not medals (directive
 * 2026-12-25): each detector family gets its own soft-3D icon under
 * /history/, keyed by the excavated id prefix from the archaeology engine.
 * Unknown or missing ids fall back to the generic archive icon.
 */
export function historyIcon(id: string | undefined): string {
  if (id) {
    if (id.startsWith("arch-volume-")) return `/history/volume.webp?v=${BADGE_ASSET_VERSION}`;
    if (id.startsWith("arch-reps-")) return `/history/reps.webp?v=${BADGE_ASSET_VERSION}`;
    if (id.startsWith("arch-comeback-")) return `/history/comeback.webp?v=${BADGE_ASSET_VERSION}`;
    if (id.startsWith("arch-exercise-")) return `/history/exercise.webp?v=${BADGE_ASSET_VERSION}`;
    if (id.startsWith("arch-hour-")) return `/history/hour.webp?v=${BADGE_ASSET_VERSION}`;
    if (id.startsWith("arch-twice-")) return `/history/twice.webp?v=${BADGE_ASSET_VERSION}`;
  }
  return `/history/archive.webp?v=${BADGE_ASSET_VERSION}`;
}

export function evidenceText(
  evidence: ExcavatedBadge["evidence"] | { detail: string } | undefined,
): string | null {
  if (!evidence) return null;
  return typeof evidence === "string" ? evidence : evidence.detail;
}

/** 0..1 progress ratio for a duel, from whichever field the engine sends. */
export function duelRatio(duel: Duel): number | null {
  if (typeof duel.ratio === "number") return Math.min(1, Math.max(0, duel.ratio));
  if (typeof duel.progress === "number") {
    return Math.min(1, Math.max(0, duel.progress > 1 ? duel.progress / 100 : duel.progress));
  }
  if (
    typeof duel.current === "number" &&
    typeof duel.target === "number" &&
    duel.target > 0
  ) {
    return Math.min(1, duel.current / duel.target);
  }
  return null;
}
