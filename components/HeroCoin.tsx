"use client";

import { useRef, type CSSProperties } from "react";
import { BadgeImage } from "./BadgeImage";
import { ladderDisplayScale } from "./badge-assets";

/**
 * The detail-page hero medal, tappable (directive 2026-12-25): a press
 * gives an instant scale-down touch, and a clean tap plays one short
 * flourish — a slight 3D tilt out and back, one gloss sweep across the
 * face, a soft settle. No loop, no ambient light.
 *
 * Gesture rules: the flourish only fires on a real tap — pointer travel
 * past ~10px (a scroll starting on the coin) cancels the press, and a
 * pointer-cancel from the browser does the same. Keyboard activation
 * (Enter/Space on the button) plays it too; the click that follows a
 * pointer tap is deduplicated so it never plays twice.
 *
 * Layering: the entrance animation lives on the page's .detail-hero-img
 * wrapper and this component renders inside it, so entrance and tap
 * transforms never fight — the tap layer only takes over once the user
 * touches the coin. prefers-reduced-motion disables both layers (CSS
 * kills the keyframes; the JS check skips the class work entirely).
 * Only transform / opacity animate; the gloss is a masked band moved by
 * transform, visible only while the flourish runs.
 *
 * Material follows the artwork (directive 2026-12-25): metal tilts with
 * a glint, enamel softens the tilt and widens the glaze, and the
 * sticker material (SURGE, 2026-12-26) gets no glint at all. Its first
 * tap flourish tilted the whole face a few degrees around the
 * bottom-right corner, which read on device as just "it moves a bit";
 * since 2026-12-27 the sticker's corner itself lifts: a second copy of
 * the face, clipped to the corner triangle, folds up around the fold
 * line and brightens toward the paper back while the fold shade
 * deepens on the base beneath it, then settles flat (globals.css,
 * sticker-lift). The embroidery material (the solar-term patches)
 * inherits the retired whole-face tilt as its tap flourish (owner
 * directive, 2026-12-27), still with no gloss band and no added
 * element — the tilt is transform-only and matte. (Embroidery's
 * earlier plain press, and before it a stitch-ring flourish rejected
 * as fussy, are retired.)
 */
export function HeroCoin({
  src,
  alt,
  earned = true,
  size = 208,
  material = "metal",
  shaped = false,
}: {
  src: string;
  alt: string;
  earned?: boolean;
  size?: number;
  material?: "metal" | "enamel" | "sticker" | "embroidery";
  /** Die-cut silhouette face (v2 shaped singles): no circular clip; the
   *  gloss layer is masked by the artwork's own alpha via --badge-mask. */
  shaped?: boolean;
}) {
  const btnRef = useRef<HTMLButtonElement>(null);
  const innerRef = useRef<HTMLSpanElement>(null);
  const downAt = useRef<{ x: number; y: number } | null>(null);
  const cancelled = useRef(false);
  const lastTapPlay = useRef(0);
  const cleanupTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const reducedMotion = () =>
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const play = () => {
    const inner = innerRef.current;
    if (!inner || reducedMotion()) return;
    lastTapPlay.current = Date.now();
    inner.classList.remove("hero-coin-playing");
    // Restart the keyframes even if a flourish is mid-flight.
    void inner.offsetWidth;
    inner.classList.add("hero-coin-playing");
    if (cleanupTimer.current) clearTimeout(cleanupTimer.current);
    cleanupTimer.current = setTimeout(() => {
      inner.classList.remove("hero-coin-playing");
    }, 1000);
  };

  const releasePress = () => {
    btnRef.current?.classList.remove("hero-coin-pressed");
    downAt.current = null;
  };

  return (
    <button
      ref={btnRef}
      type="button"
      className={`hero-coin${material === "enamel" ? " hero-coin-enamel" : ""}${material === "sticker" ? " hero-coin-sticker" : ""}${material === "embroidery" ? " hero-coin-embroidery" : ""}${shaped ? " hero-coin-shaped" : ""}`}
      aria-label={
        material === "sticker"
          ? `${alt}, tap to lift the corner`
          : material === "embroidery"
            ? `${alt}, tap to replay`
            : `${alt}, tap to replay the shine`
      }
      onPointerDown={(e) => {
        downAt.current = { x: e.clientX, y: e.clientY };
        cancelled.current = false;
        if (!reducedMotion()) {
          btnRef.current?.classList.add("hero-coin-pressed");
        }
      }}
      onPointerMove={(e) => {
        if (!downAt.current || cancelled.current) return;
        const dx = e.clientX - downAt.current.x;
        const dy = e.clientY - downAt.current.y;
        if (dx * dx + dy * dy > 100) {
          // Past ~10px this is a scroll, not a tap.
          cancelled.current = true;
          releasePress();
        }
      }}
      onPointerUp={() => {
        const wasTap = downAt.current !== null && !cancelled.current;
        releasePress();
        if (wasTap) play();
      }}
      onPointerCancel={releasePress}
      onPointerLeave={releasePress}
      onClick={() => {
        // Keyboard (and assistive) activation arrives as a click with no
        // pointer tap before it; a pointer tap already played above.
        if (Date.now() - lastTapPlay.current > 600) play();
      }}
    >
      <span
        ref={innerRef}
        className={
          material === "enamel"
            ? "hero-coin-inner hero-coin-enamel"
            : material === "sticker"
              ? "hero-coin-inner hero-coin-sticker"
              : material === "embroidery"
                ? "hero-coin-inner hero-coin-embroidery"
                : "hero-coin-inner"
        }
      >
        <span
          className="hero-coin-face"
          style={
            shaped
              ? ({ "--badge-mask": `url(${src})` } as CSSProperties)
              : undefined
          }
        >
          <BadgeImage
            src={src}
            alt={alt}
            earned={earned}
            size={Math.round(size * ladderDisplayScale(src))}
            boost={false}
          />
          {material === "embroidery" ? null : (
            <span className="hero-coin-gloss" aria-hidden="true" />
          )}
          {material === "sticker" ? (
            <span className="hero-coin-flap" aria-hidden="true">
              <BadgeImage
                src={src}
                alt=""
                earned={earned}
                size={Math.round(size * ladderDisplayScale(src))}
                boost={false}
              />
            </span>
          ) : null}
        </span>
      </span>
    </button>
  );
}
