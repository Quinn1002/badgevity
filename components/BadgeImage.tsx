import { isLadderImage, SHIELD_ASPECT } from "./badge-assets";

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
}: {
  src: string;
  alt: string;
  earned?: boolean;
  size?: number;
}) {
  const shield = isLadderImage(src);
  const height = shield ? Math.round(size / SHIELD_ASPECT) : size;
  const cls = shield ? "badge-img badge-shield" : "badge-img";
  return (
    // Plain <img>: artwork files land in public/badges from a parallel line.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      width={size}
      height={height}
      className={earned ? cls : `${cls} badge-unearned`}
      style={{ width: size, height }}
    />
  );
}
