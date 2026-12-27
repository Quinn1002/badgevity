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
export const BADGE_ASSET_VERSION = "20261227-1";

export function assetFilePath(src: string): string {
  return src.split("?")[0].replace(/^\//, "");
}

export function ladderImage(familyId: string, tierValue: number): string {
  return `/badges/ladder/${familyId.toLowerCase()}-${tierValue}.png?v=${BADGE_ASSET_VERSION}`;
}

/**
 * Unearned shield variant (2026-12-26, 19:22 directive): every shield
 * ships a second file with the unearned muting baked in — the whole
 * face at the greyscale x 0.55 the CSS filter used to apply, except
 * the bottom mark, drawn flat in the grey the numerals land on. The
 * earlier in-asset halo ring read as a white sticker outline at the
 * mark's small size, so unearned shields render from this variant
 * and skip the CSS filter (BadgeImage checks the src). The Volume
 * object line has no mark and no variant; it keeps the CSS filter.
 */
export function ladderUnearnedImage(
  familyId: string,
  tierValue: number,
): string {
  return `/badges/ladder/${familyId.toLowerCase()}-${tierValue}-unearned.png?v=${BADGE_ASSET_VERSION}`;
}

/**
 * Earned state picks the file: earned art, or the baked variant.
 * The Volume object line is the exception (see the note above
 * ladderUnearnedImage): it ships no -unearned files at all, so an
 * unearned volume tier must resolve to the plain face and let the
 * CSS filter do the muting. Returning the variant path here 404s
 * and blanks the detail hero for every unearned volume tier
 * (field report 2026-12-27: whale, plane and tower would not open).
 */
export function ladderImageFor(
  familyId: string,
  tierValue: number,
  earned: boolean,
): string {
  if (earned || familyId.toUpperCase() === "VOLUME") {
    return ladderImage(familyId, tierValue);
  }
  return ladderUnearnedImage(familyId, tierValue);
}

/**
 * Total Volume is the object line (2026-12-26; re-issued as die-cut
 * STICKERS 2026-12-27 — same six objects, sticker craft: white die-cut
 * border, matte paper, one notch simpler; the family registers as
 * sticker material everywhere material is named). Die-cut objects on
 * the same 1024x1484 canvas as the shields, but an object occupies far
 * less of the canvas than a shield face does, so at equal layout size
 * the objects read visibly smaller in the grid (field report
 * 2026-12-26).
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
  // ink height 0.280 * 1.45 = 0.406, far clear of the caption).
  "volume-50000": 1.45,
  "volume-100000": 1.14,
  "volume-500000": 1.05,
  // 2026-12-27: re-derived for the sticker re-issue. The tower's ink
  // grew on the new master (0.721 x 0.755 -> 0.769 x 0.802 of canvas),
  // so the formula value drops 1.31 -> 1.23 to hold the same shelf
  // footprint. The other five tiers re-measured within 0.014 of their
  // old ink boxes and keep their factors.
  "volume-1000000": 1.23,
};

/** Display scale for a ladder face src; 1 for shields and singles. */
export function ladderDisplayScale(src: string): number {
  const file = assetFilePath(src).split("/").pop() ?? "";
  return OBJECT_LADDER_SCALE[file.replace(/\.png$/, "")] ?? 1;
}

/**
 * Object-line ink geometry, measured on the shipped PNGs (alpha bbox,
 * fractions of the 1024x1484 canvas). The grid compensation above keys
 * off ink WIDTH inside a tall shield cell; the detail page's tier strip
 * and Next Medal card are short, wide surfaces where that caliber
 * breaks down (field report 2026-12-26: in the strip the tower rendered
 * about 80px of ink against the whale's 22px, every object floating on
 * its own centre line, labels ragged). Those surfaces instead normalise
 * by ink HEIGHT and stand every object on one shared baseline, computed
 * from the full bbox below. Two parameter sets, one measurement source;
 * the masters are never recomposed for either.
 */
export interface ObjectInkBox {
  /** Ink bbox as fractions of the canvas: left/top offsets, size, and
   *  the transparent gap under the ink (canvas bottom to ink bottom). */
  left: number;
  top: number;
  width: number;
  height: number;
  bottom: number;
}

export const OBJECT_INK_BOX: Record<string, ObjectInkBox> = {
  // Re-measured 2026-12-27 on the sticker re-issue masters (shipped
  // palette PNGs, alpha bbox): five tiers within 0.014 of the original
  // illustration measurements; the tower's ink grew (see the scale
  // note above).
  "volume-1000": { left: 0.197, top: 0.406, width: 0.605, height: 0.301, bottom: 0.292 },
  "volume-10000": { left: 0.158, top: 0.341, width: 0.684, height: 0.367, bottom: 0.292 },
  "volume-50000": { left: 0.119, top: 0.427, width: 0.762, height: 0.28, bottom: 0.292 },
  "volume-100000": { left: 0.08, top: 0.338, width: 0.84, height: 0.253, bottom: 0.408 },
  "volume-500000": { left: 0.041, top: 0.265, width: 0.918, height: 0.398, bottom: 0.336 },
  "volume-1000000": { left: 0.115, top: 0.099, width: 0.769, height: 0.802, bottom: 0.099 },
};

export interface ObjectFaceLayout {
  /** Rendered size of the full transparent canvas. */
  imgWidth: number;
  imgHeight: number;
  /** Ink width at that size; the stage box is exactly this wide. */
  inkWidth: number;
  /** Absolute offsets inside the stage: ink left edge flush with the
   *  stage's left, ink bottom edge on the stage's bottom (baseline). */
  offsetX: number;
  offsetBottom: number;
}

/**
 * Layout for one object face whose ink renders `inkHeight` px tall
 * (shrunk proportionally if the ink would exceed `maxInkWidth`), with
 * the ink's bottom on the stage baseline. Returns null for any src
 * that is not a measured object face.
 */
export function objectFaceLayout(
  src: string,
  inkHeight: number,
  maxInkWidth: number,
): ObjectFaceLayout | null {
  const file = assetFilePath(src).split("/").pop() ?? "";
  const box = OBJECT_INK_BOX[file.replace(/\.png$/, "")];
  if (!box) return null;
  let imgHeight = inkHeight / box.height;
  let imgWidth = imgHeight * SHIELD_ASPECT;
  if (imgWidth * box.width > maxInkWidth) {
    imgWidth = maxInkWidth / box.width;
    imgHeight = imgWidth / SHIELD_ASPECT;
  }
  return {
    imgWidth,
    imgHeight,
    inkWidth: imgWidth * box.width,
    offsetX: -imgWidth * box.left,
    offsetBottom: -imgHeight * box.bottom,
  };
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
  // v11 redesign (2026-12-26): eight enamel singles redrawn as rimless
  // die-cuts on the image-generation route; halloween-set was already
  // shaped, the other seven join here. perfect-week ships the star-ring
  // cut, not the rimmed annulus alternate (kept in the batch archive).
  "perfect-week",
  "marathon",
  "new-year-lift",
  "christmas-week",
  "summer-solstice",
  "founding",
  "season",
  // v12 (2026-12-26): the archaeology ammonite leaves its navy disc
  // and silver rim — the shell's own outline is the badge now.
  "archaeology",
  // Wave-3 stickers (2026-12-26): die-cut silhouettes like surge.
  // medball is a full round ball, so it stays on the round treatment;
  // the four wave-3 embroidered patches are full-bleed discs like the
  // earlier solar-term patches, also not shaped.
  "skip",
  "dumbbell",
  "barbell",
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
  skip: "sticker",
  dumbbell: "sticker",
  barbell: "sticker",
  medball: "sticker",
  "winter-solstice": "embroidery",
  lichun: "embroidery",
  dashu: "embroidery",
  qiufen: "embroidery",
  xiaohan: "embroidery",
  jingzhe: "embroidery",
  mangzhong: "embroidery",
  bailu: "embroidery",
  daxue: "embroidery",
  // 2026-12-26: the Lunar New Year lantern was reworked as an
  // embroidered die-cut patch (owner-approved candidate); the enamel
  // original is archived under files/badge-assets/
  // lunar-embroidery-2026-12-26/archive-enamel/.
  "lunar-new-year": "embroidery",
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
