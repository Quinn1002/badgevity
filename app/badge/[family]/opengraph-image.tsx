import { ImageResponse } from "next/og";
import {
  AI_BADGES,
  LADDER_FAMILIES,
  LIMITED_BADGES,
  SINGLE_BADGES,
} from "@/lib/engine/catalog";
import {
  DISPLAY_FONT,
  OG_BG,
  OG_TEXT,
  OG_WEAK,
  UI_FONT,
  loadOgFonts,
  publicImageDataUri,
} from "@/lib/og";
import {
  assetFilePath,
  ladderImage,
  singleImage,
  slugify,
} from "@/components/badge-assets";

// Q24: the framework uses this single static alt for every medal's OG
// image; it names the surface instead of pretending to name one medal.
// Per-medal naming lives in generateMetadata's title and description.
export const alt = "Badgevity, Your Medals";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const ALL_SINGLES = [...SINGLE_BADGES, ...LIMITED_BADGES, ...AI_BADGES];

/**
 * Per-medal OG image: the real face, the medal's name, and its condition —
 * so a shared badge link carries the medal, not just the site hook.
 * Unknown keys fall back to the site-level composition's essentials.
 */
export default async function Image({
  params,
}: {
  params: Promise<{ family: string }>;
}) {
  const { family } = await params;
  const key = family.toLowerCase();

  const ladder = LADDER_FAMILIES.find((f) => f.id.toLowerCase() === key);
  const single = ALL_SINGLES.find((b) => slugify(b.id) === key);

  let name = "Badgevity";
  let sub = "Beat the lifter you were last season.";
  let img: string | null = null;

  if (ladder) {
    const top = ladder.tiers[ladder.tiers.length - 1];
    name = ladder.name;
    sub = `A Milestone medal, top tier ${top.label}.`;
    img = await publicImageDataUri(
      assetFilePath(ladderImage(ladder.id, top.value)),
      "image/png",
    );
  } else if (single) {
    name = single.name;
    sub = single.condition;
    // Satori cannot decode WebP — the single medals have JPEG twins
    // (flattened onto the OG background) under badges/single-og/.
    const file = assetFilePath(singleImage(single.id))
      .replace("badges/single/", "badges/single-og/")
      .replace(/\.webp$/, ".jpg");
    img = await publicImageDataUri(file, "image/jpeg");
  }

  const fonts = await loadOgFonts();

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
          padding: "64px 80px",
          gap: 64,
        }}
      >
        {img ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={img}
            width={ladder ? 235 : 340}
            height={340}
            alt=""
          />
        ) : null}
        <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
          <div
            style={{
              fontFamily: UI_FONT,
              fontWeight: 600,
              fontSize: 22,
              letterSpacing: 3,
              color: OG_WEAK,
              marginBottom: 22,
            }}
          >
            BADGEVITY · YOUR MEDALS
          </div>
          <div
            style={{
              fontFamily: DISPLAY_FONT,
              fontWeight: 800,
              fontSize: 72,
              lineHeight: 1.08,
              letterSpacing: -1,
            }}
          >
            {name}
          </div>
          <div
            style={{
              fontFamily: UI_FONT,
              fontWeight: 500,
              fontSize: 28,
              lineHeight: 1.45,
              color: OG_WEAK,
              marginTop: 24,
            }}
          >
            {sub}
          </div>
        </div>
      </div>
    ),
    { ...size, fonts },
  );
}
