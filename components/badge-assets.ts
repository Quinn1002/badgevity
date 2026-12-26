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
export const BADGE_ASSET_VERSION = "20261226-9";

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
  // 2026-12-26 (17:02): the tank reads wide and flat, so its bottleneck
  // is height share, not width. Raised 1.26 -> 1.45, the largest factor
  // whose ink stays inside the shelf grid's column gaps at every
  // breakpoint (ink width 0.762 * 1.45 = 1.105 of the cell, about 5% of
  // transparent-canvas overflow per side, inside the 18-32px gaps;
  // ink height 0.274 * 1.45 = 0.397, far clear of the caption).
  "volume-50000": 1.45,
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
  // Wave-2 stickers (2026-12-26): die-cut silhouettes like surge.
  // loaded is a full-canvas round plate, so it stays on the round
  // treatment; the four embroidered solar-term patches are full-bleed
  // round discs like winter-solstice, also not shaped.
  "swing",
  "ropes",
  "ignite",
]);

/** Accepts an engine badge id (FIRST_PR) or a slug (first-pr). */
export function isShapedSingle(id: string): boolean {
  return SHAPED_SINGLE_SLUGS.has(slugify(id));
}

/**
 * Non-metal materials among the singles (directive 2026-12-25: motion
 * follows the material, and a texture material never borrows another
 * material's flourish). Stickers are die-cut vinyl (peel, no glint);
 * embroidered patches get the plainest treatment of all: a tap just
 * presses the patch a little, matte, with no gloss sweep and no added
 * graphic element (an earlier stitch-ring flourish was built for them
 * and rejected in review as fussy, 2026-12-26; the shine they shipped
 * with before that was caught in the same review). Everything not
 * listed here is enamel. The hero flourish (HeroCoin) and the grid
 * reveal (RevealAnimator) both read this registry, so a future texture
 * badge registers in exactly one place.
 */
export type SingleMaterial = "enamel" | "sticker" | "embroidery";

const SINGLE_MATERIALS: Record<string, SingleMaterial> = {
  surge: "sticker",
  swing: "sticker",
  ropes: "sticker",
  ignite: "sticker",
  loaded: "sticker",
  "winter-solstice": "embroidery",
  lichun: "embroidery",
  dashu: "embroidery",
  qiufen: "embroidery",
  xiaohan: "embroidery",
};

/** Accepts an engine badge id (SURGE) or a slug (surge). */
export function singleMaterial(id: string): SingleMaterial {
  return SINGLE_MATERIALS[slugify(id)] ?? "enamel";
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
