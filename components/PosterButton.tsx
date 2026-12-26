"use client";

import { useState } from "react";

const HOOK_EARNED = "Cast into something you can keep.";
const HOOK_GOAL = "The next medal on the list. Go and earn it.";

/** Poster hook by medal family, so reps and days medals never get a kilo line. */
function hookFor(badgeName: string, earned: boolean): string {
  if (!earned) return HOOK_GOAL;
  if (/volume|kilo/i.test(badgeName)) {
    return "Every kilo you've ever lifted, cast into something you can keep.";
  }
  if (/reps/i.test(badgeName)) {
    return "Every rep you've ever counted, cast into something you can keep.";
  }
  if (/streak|days|week/i.test(badgeName)) {
    return "Every day you showed up, cast into something you can keep.";
  }
  return HOOK_EARNED;
}

/**
 * The Poster: a 1080×1350 canvas share image drawn entirely client-side —
 * near-black ground, the badge face centred up top, hook C, the medal name,
 * @username, and a Badgevity footer line. Where the browser supports it the
 * PNG goes straight to the system share sheet (Web Share API with files);
 * everywhere else it falls back to a download.
 */
export function PosterButton({
  badgeName,
  username,
  imageSrc,
  fileSlug,
  earned = true,
}: {
  badgeName: string;
  username?: string;
  imageSrc: string;
  fileSlug: string;
  earned?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function share() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await document.fonts.ready;
      const canvas = document.createElement("canvas");
      canvas.width = 1080;
      canvas.height = 1350;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas is not available in this browser.");

      ctx.fillStyle = "#0B0C0F";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      const img = new Image();
      img.src = imageSrc;
      await img.decode();
      // Fit the face into the 560 box at its natural aspect: ladder faces
      // are tall shields (1024x1484), singles are square.
      const box = 560;
      const scale = Math.min(box / img.naturalWidth, box / img.naturalHeight);
      const dw = img.naturalWidth * scale;
      const dh = img.naturalHeight * scale;
      ctx.drawImage(img, (canvas.width - dw) / 2, 120 + (box - dh) / 2, dw, dh);

      ctx.textAlign = "center";
      ctx.fillStyle = "#F5F5F4";
      ctx.font = "800 64px 'Libre Franklin', 'Archivo', sans-serif";
      wrapText(ctx, badgeName, canvas.width / 2, 790, 880, 76);

      ctx.fillStyle = "#9BA0A6";
      ctx.font = "500 36px 'Archivo', sans-serif";
      wrapText(ctx, hookFor(badgeName, earned), canvas.width / 2, 920, 840, 48);
      if (!earned) {
        ctx.fillStyle = "#9BA0A6";
        ctx.font = "600 30px 'Archivo', sans-serif";
        ctx.fillText("Not yet earned", canvas.width / 2, 1010);
      }

      ctx.fillStyle = "#F5F5F4";
      ctx.font = "600 34px 'Archivo', sans-serif";
      ctx.fillText(`@${username ?? "demo"}`, canvas.width / 2, 1120);

      ctx.fillStyle = "#9BA0A6";
      ctx.font = "600 26px 'Archivo', sans-serif";
      ctx.fillText("Badgevity", canvas.width / 2, 1280);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/png"),
      );
      if (!blob) throw new Error("Poster render failed.");
      const fileName = `badgevity-${fileSlug}-poster.png`;
      const file = new File([blob], fileName, { type: "image/png" });

      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({
            files: [file],
            title: `${badgeName}, Badgevity`,
          });
          return;
        } catch (err) {
          // The user closing the share sheet is a fine outcome; anything
          // else falls through to the download below.
          if (err instanceof DOMException && err.name === "AbortError") return;
        }
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setNotice("Sharing isn't available here, so the poster was downloaded instead.");
    } catch {
      setError("The Poster could not be drawn. The badge artwork may still be on its way.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span>
      <button type="button" className="btn" onClick={share} disabled={busy}>
        {busy ? "Preparing…" : "Share the Poster"}
      </button>
      {error ? (
        <span className="small" style={{ display: "block", marginTop: 8 }}>
          {error}
        </span>
      ) : null}
      {notice ? (
        <span className="small" role="status" style={{ display: "block", marginTop: 8 }}>
          {notice}
        </span>
      ) : null}
    </span>
  );
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
) {
  const words = text.split(" ");
  let line = "";
  let lineY = y;
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, lineY);
      line = word;
      lineY += lineHeight;
    } else {
      line = test;
    }
  }
  if (line) ctx.fillText(line, x, lineY);
}
