import { ImageResponse } from "next/og";
import {
  DISPLAY_FONT,
  OG_BG,
  OG_TEXT,
  OG_WEAK,
  UI_FONT,
  loadOgFonts,
  publicImageDataUri,
} from "@/lib/og";

export const alt = "Badgevity, beat the lifter you were last season.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/**
 * Site OG image: the hook in Libre Franklin, three real ladder coins.
 * Generated from the actual badge artwork in public/badges.
 */
export default async function Image() {
  const [fonts, streak, days, volume] = await Promise.all([
    loadOgFonts(),
    publicImageDataUri("badges/ladder/streak-52.png", "image/png"),
    publicImageDataUri("badges/ladder/days-1000.png", "image/png"),
    publicImageDataUri("badges/ladder/volume-1000000.png", "image/png"),
  ]);

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          background: OG_BG,
          color: OG_TEXT,
          padding: "64px 72px",
          gap: 48,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
          <div
            style={{
              fontFamily: DISPLAY_FONT,
              fontWeight: 900,
              fontSize: 34,
              letterSpacing: -0.5,
              marginBottom: 28,
            }}
          >
            Badgevity
          </div>
          <div
            style={{
              fontFamily: DISPLAY_FONT,
              fontWeight: 900,
              fontSize: 68,
              lineHeight: 1.05,
              letterSpacing: -1,
            }}
          >
            Beat the lifter you were last season.
          </div>
          <div
            style={{
              fontFamily: UI_FONT,
              fontWeight: 500,
              fontSize: 27,
              lineHeight: 1.4,
              color: OG_WEAK,
              marginTop: 26,
            }}
          >
            Your Hevy history, cast into medals, every one with its proof.
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          {days ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={days} width={116} height={168} alt="" />
          ) : null}
          {streak ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={streak} width={160} height={232} alt="" />
          ) : null}
          {volume ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={volume} width={116} height={168} alt="" />
          ) : null}
        </div>
      </div>
    ),
    { ...size, fonts },
  );
}
