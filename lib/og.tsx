import { readFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * Shared pieces for the opengraph-image routes: brand fonts (Libre Franklin
 * for display, Archivo for text — the same families as the site) and badge
 * artwork read from public/ as data URIs for Satori.
 *
 * Fonts are fetched from Google Fonts at generation time; any failure
 * degrades to Satori's built-in font rather than breaking the image.
 */
interface OgFont {
  name: string;
  data: ArrayBuffer;
  style: "normal";
  weight: 500 | 600 | 800 | 900;
}

// The v1 CSS API + a plain user agent makes Google serve TTF files.
// (css2 + a modern UA serves WOFF2, which Satori's font parser rejects
// with "Unsupported OpenType signature wOF2".)
const FONT_CSS_URL =
  "https://fonts.googleapis.com/css?family=Archivo:500,600&family=Libre+Franklin:800,900&display=swap";
const FONT_UA = "Mozilla/5.0";

let fontsPromise: Promise<OgFont[]> | null = null;

export function loadOgFonts(): Promise<OgFont[]> {
  fontsPromise ??= (async () => {
    try {
      const css = await (
        await fetch(FONT_CSS_URL, { headers: { "User-Agent": FONT_UA } })
      ).text();
      const blocks = css.match(/@font-face\s*{[^}]+}/g) ?? [];
      const wanted: OgFont[] = [];
      for (const block of blocks) {
        // Only the latin subset blocks (the last block per family/weight).
        const family = /font-family:\s*'([^']+)'/.exec(block)?.[1];
        const weight = Number(/font-weight:\s*(\d+)/.exec(block)?.[1]);
        const url = /url\((https:[^)]+)\)/.exec(block)?.[1];
        if (!family || !url) continue;
        if (family !== "Libre Franklin" && family !== "Archivo") continue;
        if (![500, 600, 800, 900].includes(weight)) continue;
        const data = await (await fetch(url)).arrayBuffer();
        // Replace any earlier (non-latin) block for the same face.
        const idx = wanted.findIndex(
          (f) => f.name === family && f.weight === weight,
        );
        const font: OgFont = {
          name: family,
          data,
          style: "normal",
          weight: weight as OgFont["weight"],
        };
        if (idx >= 0) wanted[idx] = font;
        else wanted.push(font);
      }
      return wanted;
    } catch {
      return [];
    }
  })();
  return fontsPromise;
}

/** Read a public/ asset as a base64 data URI for <img> in Satori. */
export async function publicImageDataUri(
  relPath: string,
  mime: "image/png" | "image/jpeg",
): Promise<string | null> {
  try {
    const buf = await readFile(join(process.cwd(), "public", relPath));
    return `data:${mime};base64,${buf.toString("base64")}`;
  } catch {
    return null;
  }
}

export const OG_BG = "#0B0C0F";
export const OG_TEXT = "#F5F5F4";
export const OG_WEAK = "rgba(245,245,244,0.65)";
export const OG_ACCENT = "#0088FC";
export const DISPLAY_FONT = "'Libre Franklin', sans-serif";
export const UI_FONT = "'Archivo', sans-serif";
