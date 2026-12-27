import { HevyClient } from "./client";
import { getValidAccessToken } from "./oauth";

/**
 * Exercise-template thumbnail resolution for the workout-post cards
 * (owner directive, 2026-12-27). The workout payload carries only
 * exercise_template_id + a display title; the demonstration image
 * lives on the template (GET /v1/exercise_templates/{id} ->
 * thumbnail_url, verified against the live API).
 *
 * Server-side only, resolved lazily for the handful of templates one
 * badge's evidence cards actually show, and cached in module memory:
 * official thumbnails are immutable, so a resolved URL never needs a
 * second fetch in this process. A template the API does not know
 * (deleted custom templates) caches as null and renders a placeholder.
 * Transient failures (no token, network, timeout) resolve to null for
 * this render WITHOUT caching, so the next visit can retry.
 */

const cache = new Map<string, string | null>();

async function fetchThumb(
  client: HevyClient,
  templateId: string,
): Promise<{ ok: boolean; url: string | null }> {
  try {
    const t = await client.getExerciseTemplate(templateId);
    if (t === null) return { ok: true, url: null };
    const url = t.thumbnail_url;
    return { ok: true, url: typeof url === "string" && url ? url : null };
  } catch {
    return { ok: false, url: null };
  }
}

/**
 * Resolve thumbnail URLs for a set of template ids. `userKey` null
 * (demo context, no connection) answers null for everything without
 * touching the network — demo cards render placeholders.
 */
export async function resolveTemplateThumbs(
  userKey: string | null,
  templateIds: string[],
): Promise<Record<string, string | null>> {
  const out: Record<string, string | null> = {};
  const missing: string[] = [];
  for (const id of new Set(templateIds)) {
    if (cache.has(id)) out[id] = cache.get(id) ?? null;
    else missing.push(id);
  }
  if (missing.length === 0 || !userKey) {
    for (const id of missing) out[id] = null;
    return out;
  }
  let client: HevyClient;
  try {
    client = new HevyClient(await getValidAccessToken(userKey));
  } catch {
    for (const id of missing) out[id] = null;
    return out;
  }
  // Small parallel batches: one badge's cards cite at most a few
  // dozen templates, and the API is not ours to hammer.
  for (let i = 0; i < missing.length; i += 8) {
    const batch = missing.slice(i, i + 8);
    const results = await Promise.all(
      batch.map((id) => fetchThumb(client, id)),
    );
    batch.forEach((id, j) => {
      const r = results[j];
      out[id] = r.url;
      if (r.ok) cache.set(id, r.url);
    });
  }
  return out;
}
