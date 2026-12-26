import { after } from "next/server";
import { refreshTokensIfStale } from "@/lib/hevy/oauth";
import { toSyncStatusView } from "@/lib/hevy/sync";
import { getSessionUserKey } from "@/lib/session";
import { getSyncStore } from "@/lib/store/sync-store";
import { tokenStorePersistsInline } from "@/lib/store/token-store";

/**
 * Sync status endpoint — the reserved interface for the reveal layer
 * （揭晓层， 规格 §3.2): the client polls this while L2 backfill runs; when
 * `phase` flips to "complete", `newlyEarnedKeys` lists the badges the
 * backfill lit beyond the L1 baseline, so the UI can present them as
 * newly earned instead of silently mixing them into the wall.
 * Read-only: sync itself is driven by the page path (lib/data.ts).
 *
 * The poll doubles as a session heartbeat: when the access token is
 * within 10 minutes of expiry, a proactive rotation is scheduled after
 * the response. Only with a server-side token store — an after()
 * callback can no longer write this response's cookies, so with the
 * legacy cookie store the rotation would be lost (the /api/refresh
 * bounce covers that mode instead).
 */
export async function GET() {
  const userKey = await getSessionUserKey();
  if (!userKey) {
    return Response.json({ error: "not_connected" }, { status: 401 });
  }
  if (tokenStorePersistsInline()) {
    after(async () => {
      try {
        await refreshTokensIfStale(userKey, 600_000);
      } catch (err) {
        console.error("Proactive token refresh failed", err);
      }
    });
  }
  const state = await getSyncStore().get(userKey);
  return Response.json({
    ...toSyncStatusView(state),
    newlyEarnedKeys: state?.newlyEarnedKeys ?? [],
  });
}
