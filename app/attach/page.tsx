import { Suspense } from "react";
import { redirect } from "next/navigation";

/**
 * The old full-page Pin it flow is retired (directive 2026-12-25): pinning
 * now happens in a bottom sheet on the badge's own page. This route stays
 * only so old links land somewhere sensible — the badge page when a badge
 * is named, Your Medals otherwise.
 */
export default function AttachPage({
  searchParams,
}: {
  searchParams: Promise<{ badge?: string }>;
}) {
  return (
    <Suspense fallback={null}>
      <AttachRedirect searchParams={searchParams} />
    </Suspense>
  );
}

async function AttachRedirect({
  searchParams,
}: {
  searchParams: Promise<{ badge?: string }>;
}) {
  const { badge } = await searchParams;
  if (badge) redirect(`/badge/${badge.toLowerCase()}`);
  redirect("/album");
  return null;
}
