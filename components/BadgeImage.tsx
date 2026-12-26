import {
  isLadderImage,
  ladderDisplayScale,
  objectFaceLayout,
  SHIELD_ASPECT,
} from "./badge-assets";

/**
 * A real badge face (shield for ladders, enamel for singles).
 * Unearned = the same artwork under a grey filter (per the design brief:
 * no separate grey assets).
 *
 * Ladder shields live on a 1024x1484 canvas: when the src is a ladder
 * face, `size` is the width and the height follows the shield aspect,
 * so the artwork is never squashed into a square coin box.
 */
export function BadgeImage({
  src,
  alt,
  earned = true,
  size = 120,
  boost = true,
}: {
  src: string;
  alt: string;
  earned?: boolean;
  size?: number;
  /**
   * Object-line display compensation (see OBJECT_LADDER_SCALE): scales
   * the rendered face about its center so a low-occupancy object reads
   * at shield weight. Only the transparent canvas can overflow the
   * layout box, never the ink. Surfaces that enlarge the layout box
   * themselves (the detail hero) pass boost={false}.
   */
  boost?: boolean;
}) {
  const shield = isLadderImage(src);
  const height = shield ? Math.round(size / SHIELD_ASPECT) : size;
  const cls = shield ? "badge-img badge-shield" : "badge-img";
  // Baked unearned shield variants carry their muting in the file
  // (mark drawn in numeral grey); the CSS filter must not mute them
  // a second time.
  const baked = src.includes("-unearned");
  const scale = boost ? ladderDisplayScale(src) : 1;
  return (
    // Plain <img>: artwork files land in public/badges from a parallel line.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      width={size}
      height={height}
      className={earned || baked ? cls : `${cls} badge-unearned`}
      style={
        scale !== 1
          ? { width: size, height, transform: `scale(${scale})` }
          : { width: size, height }
      }
    />
  );
}

/**
 * An object-line face (Total Volume) on a stage box exactly as wide as
 * its ink and `inkHeight` tall: the ink renders at a normalised height
 * and its bottom edge sits on the stage's bottom edge, so a row of
 * stages shares one baseline and every label under it starts at the
 * same height. Used by the detail page's tier strip and Next Medal
 * card; the shelf grid keeps its own width-first compensation
 * (OBJECT_LADDER_SCALE). Falls back to BadgeImage for unmeasured srcs.
 */
export function ObjectFace({
  src,
  alt,
  earned = true,
  inkHeight,
  maxInkWidth,
}: {
  src: string;
  alt: string;
  earned?: boolean;
  /** Target ink height in px; also the stage height. */
  inkHeight: number;
  /** Ink width cap in px; wider objects shrink to fit it. */
  maxInkWidth: number;
}) {
  const layout = objectFaceLayout(src, inkHeight, maxInkWidth);
  if (!layout) {
    return <BadgeImage src={src} alt={alt} earned={earned} size={56} />;
  }
  return (
    <span
      className="obj-stage"
      style={{ width: layout.inkWidth, height: inkHeight }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        width={Math.round(layout.imgWidth)}
        height={Math.round(layout.imgHeight)}
        className={earned ? "badge-img obj-face" : "badge-img obj-face badge-unearned"}
        style={{
          width: layout.imgWidth,
          height: layout.imgHeight,
          left: layout.offsetX,
          bottom: layout.offsetBottom,
        }}
      />
    </span>
  );
}
