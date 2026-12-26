import { promises as fs } from "node:fs";
import path from "node:path";
import { loadAlbumData } from "@/lib/data";
import { HevyClient } from "@/lib/hevy/client";
import { getValidAccessToken } from "@/lib/hevy/oauth";
import { getSessionUserKey } from "@/lib/session";
import {
  assetFilePath,
  ladderImage,
  singleImage,
  slugify,
} from "@/components/badge-assets";

/**
 * Pin it — the one write Badgevity ever makes to a Hevy account, and only
 * on the user's explicit tap in /attach.
 * - Demo mode: no account is connected, so the pin is simulated and the
 *   response says so ({ ok: true, demo: true }).
 * - Live mode: the badge's PNG bytes are read from public/badges and handed
 *   to HevyClient.attachImageToWorkout (the dedicated append endpoint —
 *   no other workout field is touched). Failures are reported as-is.
 */
export async function POST(request: Request) {
  let badge: string | undefined;
  let workoutId: string | undefined;
  try {
    const body = (await request.json()) as {
      badge?: string;
      workoutId?: string;
    };
    badge = body.badge;
    workoutId = body.workoutId;
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }
  if (!badge || !workoutId) {
    return Response.json(
      { error: "badge and workoutId are required" },
      { status: 400 },
    );
  }
  const key = badge.toLowerCase();

  // Route handler = writable cookie context, so the token may refresh in
  // place here ("inline"). A dead connection is reported, not papered
  // over with demo data — pinning against the demo lifter's medals would
  // attach the wrong image to a real workout.
  const loaded = await loadAlbumData({ refreshMode: "inline" });
  if (loaded.status === "session-expired") {
    return Response.json({ error: "session_expired" }, { status: 401 });
  }
  if (loaded.status === "sync-failed") {
    return Response.json({ error: "sync_failed" }, { status: 502 });
  }
  const data = loaded.data;
  const result = data.output.results.find((r) =>
    r.kind === "ladder"
      ? r.family.id.toLowerCase() === key
      : slugify(r.badge.id) === key,
  );
  if (!result) {
    return Response.json({ error: "unknown_badge" }, { status: 404 });
  }
  const earned =
    result.kind === "ladder" ? result.earnedTierIndex >= 0 : result.earned;
  if (!earned) {
    return Response.json({ error: "badge_not_cast" }, { status: 403 });
  }

  if (data.source === "demo") {
    return Response.json({ ok: true, demo: true });
  }

  const userKey = await getSessionUserKey();
  if (!userKey) {
    return Response.json({ error: "not_connected" }, { status: 401 });
  }

  const imagePath =
    result.kind === "ladder"
      ? ladderImage(
          result.family.id,
          result.family.tiers[result.earnedTierIndex].value,
        )
      : singleImage(result.badge.id);

  const imageFile = assetFilePath(imagePath);
  let bytes: Buffer;
  try {
    bytes = await fs.readFile(path.join(process.cwd(), "public", imageFile));
  } catch {
    return Response.json(
      { error: "badge_artwork_missing" },
      { status: 404 },
    );
  }

  try {
    const accessToken = await getValidAccessToken(userKey);
    const client = new HevyClient(accessToken);
    const contentType = imageFile.endsWith(".webp")
      ? "image/webp"
      : "image/png";
    await client.attachImageToWorkout(workoutId, bytes, contentType);
    return Response.json({ ok: true, demo: false });
  } catch (err) {
    console.error("Pin it failed", err);
    return Response.json(
      { error: "hevy_attach_failed" },
      { status: 502 },
    );
  }
}
