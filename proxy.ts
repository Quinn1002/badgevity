import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/**
 * Q4: unknown badge slugs must return a real 404.
 *
 * The badge page streams behind a Suspense boundary, and under Cache
 * Components a streamed response has already sent its 200 status by
 * the time the inner notFound() runs (the Next.js loading docs cover
 * this and prescribe exactly this fix: check the slug in Proxy, before
 * streaming starts, and return a 404 response). The slug list mirrors
 * lib/engine/catalog.ts (14 ladder families, 29 single/limited/AI
 * entries after the 2026-12-26 wave-2 texture additions and the QUEST
 * removal).
 * Excavated medals carry user-specific arch- ids and pass through to
 * the page, whose own notFound() still guards them at content level.
 * QUEST was removed from the catalogue on 2026-12-26, so its slug is
 * gone here too and /badge/quest now 404s like any unknown slug.
 */
const KNOWN_SLUGS = new Set([
  "days", "sessions", "streak", "volume", "hours", "sets", "reps", "pr",
  "bench", "squat", "deadlift", "club", "explorer", "coverage",
  "day-one", "first-pr", "early-bird", "night-owl", "weekend-warrior",
  "perfect-week", "comeback", "marathon", "variety", "photo-finish",
  "surge", "swing", "ropes", "ignite", "loaded", "new-year-lift",
  "skip", "dumbbell", "barbell", "medball",
  "christmas-week", "lunar-new-year", "halloween-set", "summer-solstice",
  "winter-solstice", "lichun", "dashu", "qiufen", "xiaohan", "leap-day",
  "jingzhe", "mangzhong", "bailu", "daxue",
  "founding", "season", "archaeology",
]);

const NOT_FOUND_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Not found, Badgevity</title>
<style>
  body { margin: 0; background: #0b0c0f; color: #f5f5f4; font-family: system-ui, sans-serif; }
  main { max-width: 640px; margin: 0 auto; padding: 0 20px; }
  .wordmark { padding: 18px 0; border-bottom: 1px solid #26282f; }
  .wordmark img { display: block; width: 164px; height: 26px; }
  h1 { font-size: 34px; font-weight: 800; margin: 48px 0 14px; }
  p { font-size: 16px; line-height: 1.6; color: rgba(245,245,244,0.75); }
  .row { display: flex; gap: 12px; flex-wrap: wrap; margin-top: 24px; }
  a.btn { background: #006fd6; color: #fff; padding: 13px 26px; border-radius: 999px; font-weight: 600; font-size: 15px; text-decoration: none; }
  a.ghost { background: #15161a; color: #f5f5f4; padding: 12px 24px; border-radius: 999px; font-weight: 600; font-size: 15px; text-decoration: none; border: 1px solid #26282f; }
</style>
</head>
<body>
<main>
  <div class="wordmark"><img src="/wordmark-white.png" alt="Badgevity"></div>
  <h1>That page is not here.</h1>
  <p>The link may be old, or the medal may not exist. Your medals are where you left them.</p>
  <div class="row">
    <a class="btn" href="/">Back to the start</a>
    <a class="ghost" href="/album">Open Your Medals</a>
  </div>
</main>
</body>
</html>`;

export function proxy(request: NextRequest) {
  const segments = request.nextUrl.pathname.split("/").filter(Boolean);
  const family = (segments[1] ?? "").toLowerCase();
  if (KNOWN_SLUGS.has(family) || family.startsWith("arch-")) {
    return NextResponse.next();
  }
  return new NextResponse(NOT_FOUND_HTML, {
    status: 404,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

export const config = {
  matcher: "/badge/:path*",
};
