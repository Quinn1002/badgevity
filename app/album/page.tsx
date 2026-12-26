import { Suspense } from "react";
import {
  SessionExpiredNotice,
  SyncFailedNotice,
} from "@/components/AlbumNotice";
import { CaseView } from "@/components/CaseView";
import { AlbumLoading } from "@/components/LoadingPlaceholder";
import { SiteFooter, TopBar } from "@/components/SiteChrome";
import { Toast } from "@/components/Toast";
import { loadAlbumData } from "@/lib/data";

/**
 * Your Medals: "{earned} of {total} earned" up top, then the shelves —
 * ladder families as coin faces, one-off and seasonal medals as enamel
 * faces, medals from your history with their stories, and The Duel.
 * Rendering lives in CaseView (shared with the public /demo page); this
 * route supplies the visitor's own data and any ?toast= notice from the
 * OAuth callback.
 *
 * A connected visitor whose data cannot load gets an explicit notice
 * (SessionExpiredNotice / SyncFailedNotice) — never the demo fixture.
 * ?auth=expired is where /api/refresh sends visitors whose stored Hevy
 * sign-in turned out to be dead; it renders the reconnect notice without
 * touching the data path again.
 */
export default function AlbumPage({
  searchParams,
}: {
  searchParams: Promise<{ toast?: string; auth?: string; rf?: string }>;
}) {
  return (
    <main className="wrap wrap-wide" style={{ paddingBottom: 8 }}>
      <TopBar cta={false} bordered settings />
      <Suspense fallback={<AlbumLoading />}>
        <AlbumContent searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={null}>
        <ToastFromParams searchParams={searchParams} />
      </Suspense>
      <SiteFooter />
    </main>
  );
}

async function ToastFromParams({
  searchParams,
}: {
  searchParams: Promise<{ toast?: string }>;
}) {
  const { toast } = await searchParams;
  return <Toast code={toast} />;
}

async function AlbumContent({
  searchParams,
}: {
  searchParams: Promise<{ toast?: string; auth?: string; rf?: string }>;
}) {
  const { auth, rf } = await searchParams;
  if (auth === "expired") return <SessionExpiredNotice />;

  const result = await loadAlbumData({
    returnTo: "/album",
    alreadyRefreshed: rf === "1",
  });
  if (result.status === "session-expired") return <SessionExpiredNotice />;
  if (result.status === "sync-failed") {
    return <SyncFailedNotice retryHref="/album" />;
  }
  return <CaseView data={result.data} />;
}
