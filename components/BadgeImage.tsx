import { isLadderImage, ladderDisplayScale, SHIELD_ASPECT } from "./badge-assets";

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
  const scale = boost ? ladderDisplayScale(src) : 1;
  return (
    // Plain <img>: artwork files land in public/badges from a parallel line.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      width={size}
      height={height}
      className={earned ? cls : `${cls} badge-unearned`}
      style={
        scale !== 1
          ? { width: size, height, transform: `scale(${scale})` }
          : { width: size, height }
      }
    />
  );
}
