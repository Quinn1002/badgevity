import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  SessionExpiredNotice,
  SyncFailedNotice,
} from "@/components/AlbumNotice";
import { BadgeImage, ObjectFace } from "@/components/BadgeImage";
import { HeroCoin } from "@/components/HeroCoin";
import { DetailLoading } from "@/components/LoadingPlaceholder";
import { PinSheet, type AttachWorkout } from "@/components/PinSheet";
import { PosterButton } from "@/components/PosterButton";
import { TopBar } from "@/components/SiteChrome";
import { Toast } from "@/components/Toast";
import {
  EvidenceCards,
  type EvidenceCardItem,
} from "@/components/WorkoutCards";
import {
  loadAlbumData,
  loadDemoAlbumData,
  type AlbumData,
} from "@/lib/data";
import {
  cardsForEvidence,
  ladderEvidenceSummary,
  type WorkoutCardData,
} from "@/lib/engine/workout-card";
import { formatDate, formatNum } from "@/lib/format";
import {
  AI_BADGES,
  LADDER_FAMILIES,
  LIMITED_BADGES,
  SINGLE_BADGES,
} from "@/lib/engine/catalog";
import type {
  EvidenceSummary,
  LadderResult,
  SingleResult,
} from "@/lib/engine/judge";
import { unitLabel } from "@/lib/engine/metrics";
import {
  evidenceText,
  excavatedOf,
  isShapedSingle,
  ladderImage,
  singleImage,
  singleMaterial,
  slugify,
  type ExcavatedBadge,
  ladderImageFor,
} from "@/components/badge-assets";

const ALL_SINGLES = [...SINGLE_BADGES, ...LIMITED_BADGES, ...AI_BADGES];

/**
 * Per-medal share metadata. The image itself is drawn by the colocated
 * opengraph-image.tsx; `images` below points back at that same route so
 * the per-medal alt text (Q24) can ride along.
 * Excavated medals are user-specific and keep the site defaults.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ family: string }>;
}): Promise<Metadata> {
  const { family } = await params;
  const key = family.toLowerCase();
  const ladder = LADDER_FAMILIES.find((f) => f.id.toLowerCase() === key);
  const single = ALL_SINGLES.find((b) => slugify(b.id) === key);
  const name = ladder?.name ?? single?.name;
  if (!name) return {};
  const description = single
    ? single.condition
    : `${name}, one of the Milestones in Your Medals, counted from your Hevy history.`;
  const title = `${name}, Badgevity`;
  // Q24: the colocated opengraph-image.tsx can only export one static
  // alt for every medal, so the per-medal alt is set here, pointing at
  // the same generated image route the file convention would emit.
  const ogImage = {
    url: `/badge/${key}/opengraph-image`,
    width: 1200,
    height: 630,
    alt: `${name}, a Badgevity medal`,
  };
  return {
    title,
    description,
    openGraph: { title, description, images: [ogImage] },
    twitter: { title, description, images: [ogImage] },
  };
}

/**
 * Badge detail, rearranged 2026-12-25 after a real-device review.
 * Before: a centred stack of identical sections — big coin, a floating
 * coloured status line, a boxed "proof" card, a next-tier block, a dead
 * display-only tier strip; every block the same title + card pattern at
 * the same spacing, which is where the template feel came from.
 * Now, Apple-Fitness style: the medal is the hero and enters once; name
 * and tier read as one graded meta group (scheme A: tier line, earned
 * date below; the status pill survives only on single-medal pages);
 * why-you-earned-it is plain
 * text under a small label (no box); the next medal is a single row with
 * its coin, its distance and one progress bar; and every tier in the
 * strip is a link to that tier's own view of this page (?tier=<index>).
 */
export default function BadgeDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ family: string }>;
  searchParams: Promise<{ tier?: string; toast?: string; from?: string }>;
}) {
  // Q4: unknown slugs are rejected in proxy.ts before streaming starts
  // (the Next.js docs' prescribed route for a real 404 status under
  // Cache Components). The inner notFound() below remains as the
  // content-level check for excavated ids that match nothing.
  return (
    <main className="wrap" style={{ paddingBottom: 48 }}>
      <Suspense
        fallback={
          <TopBar
            cta={false}
            bordered
            settings
            back={{ href: "/album", label: "Your Medals" }}
          />
        }
      >
        <DetailTopBar searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={<DetailLoading />}>
        <BadgeDetail params={params} searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={null}>
        <ToastFromParams searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function DetailTopBar({
  searchParams,
}: {
  searchParams: Promise<{ from?: string }>;
}) {
  // Source context (R2-3 fix, 2026-12-26): arriving from /demo keeps
  // the whole page — data, tier links, back target — on the demo
  // lifter; arriving from /album uses the visitor's own data. Read
  // inside Suspense: searchParams is request data, so awaiting it in
  // the page component itself would break prerendering.
  const { from } = await searchParams;
  return (
    <TopBar
      cta={false}
      bordered
      settings
      back={
        from === "demo"
          ? { href: "/demo", label: "Demo" }
          : { href: "/album", label: "Your Medals" }
      }
    />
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

interface EvidenceView {
  /** The summary card payload, when the evidence is an aggregate finding. */
  summary?: EvidenceSummary;
  /** Simplified workout cards for the workouts the evidence cites. */
  cards: WorkoutCardData[];
}

/**
 * The evidence cards one badge rests on. An aggregate finding renders
 * as its summary card alone; a workout citation renders as simplified
 * workout cards. Synchronous and total: a cited workout the history no
 * longer holds simply drops out, and the caller falls back to the
 * evidence text line only when no card of either kind remains.
 */
function evidenceView(
  data: AlbumData,
  ev?: {
    workoutId?: string;
    workoutIds?: string[];
    summary?: EvidenceSummary;
  } | string,
): EvidenceView {
  if (typeof ev === "string" || !ev) return { cards: [] };
  return {
    summary: ev.summary,
    cards: cardsForEvidence(data.evidenceCards, ev),
  };
}

/** Card items for the deck: a summary stands alone; otherwise the workouts. */
function evidenceItems(view?: EvidenceView): EvidenceCardItem[] {
  if (!view) return [];
  if (view.summary) return [{ kind: "summary", summary: view.summary }];
  return view.cards.map((card) => ({
    kind: "workout" as const,
    card,
  }));
}

/**
 * Ladder items: a ladder is a cumulative aggregate, so its evidence is
 * the summary card (tier crossed, total on record, crossing workout),
 * assembled from the result and the crossing workout's card.
 */
function ladderItems(
  result: LadderResult,
  view?: EvidenceView,
): EvidenceCardItem[] {
  const summary = ladderEvidenceSummary(result, view?.cards[0]);
  return summary
    ? [{ kind: "summary", summary }]
    : evidenceItems(view);
}

async function BadgeDetail({
  params,
  searchParams,
}: {
  params: Promise<{ family: string }>;
  searchParams: Promise<{ tier?: string; from?: string }>;
}) {
  const { family } = await params;
  const { tier, from } = await searchParams;
  const fromDemo = from === "demo";
  const returnTo = `/badge/${family}${tier ? `?tier=${encodeURIComponent(tier)}` : ""}`;
  if (fromDemo) {
    // Demo context: judge and present the fictional lifter only,
    // even for a connected visitor (their real data never enters).
    const data = loadDemoAlbumData();
    const { output, username } = data;
    const key = family.toLowerCase();
    const excavatedDemo = excavatedOf(data).find(
      (item) => item.id && slugify(item.id) === key,
    );
    if (excavatedDemo) {
      const demoEvidence = evidenceView(data, excavatedDemo.evidence);
      return (
        <ExcavatedDetail item={excavatedDemo} username={username} evidence={demoEvidence} />
      );
    }
    const demoResult = output.results.find((r) =>
      r.kind === "ladder"
        ? r.family.id.toLowerCase() === key
        : slugify(r.badge.id) === key,
    );
    if (!demoResult) notFound();
    const demoEvidence = evidenceView(data, demoResult.evidence);
    return demoResult.kind === "ladder" ? (
      <LadderDetail result={demoResult} username={username} workouts={[]} tierParam={tier} demoCtx evidence={demoEvidence} />
    ) : (
      <SingleDetail result={demoResult} username={username} workouts={[]} demoCtx evidence={demoEvidence} />
    );
  }
  const loaded = await loadAlbumData({ returnTo });
  // A connected visitor whose data cannot load gets an explicit notice —
  // never the demo lifter's version of this medal.
  if (loaded.status === "session-expired") return <SessionExpiredNotice />;
  if (loaded.status === "sync-failed") {
    return <SyncFailedNotice retryHref={returnTo} />;
  }
  const data = loaded.data;
  const { output, username } = data;
  const key = family.toLowerCase();
  const workouts: AttachWorkout[] = data.recentWorkouts;

  const excavated = excavatedOf(data).find(
    (item) => item.id && slugify(item.id) === key,
  );
  if (excavated) {
    const excavatedEvidence = evidenceView(data, excavated.evidence);
    return (
      <ExcavatedDetail item={excavated} username={username} timeZone={data.timeZone} evidence={excavatedEvidence} />
    );
  }

  const result = output.results.find((r) =>
    r.kind === "ladder"
      ? r.family.id.toLowerCase() === key
      : slugify(r.badge.id) === key,
  );
  if (!result) notFound();

  const liveEvidence = evidenceView(data, result.evidence);
  return result.kind === "ladder" ? (
    <LadderDetail result={result} username={username} workouts={workouts} tierParam={tier} timeZone={data.timeZone} evidence={liveEvidence} />
  ) : (
    <SingleDetail result={result} username={username} workouts={workouts} timeZone={data.timeZone} evidence={liveEvidence} />
  );
}

function StatusPill({ earned }: { earned: boolean }) {
  return (
    <span className={`status-pill${earned ? " earned" : ""}`}>
      <span className="dot" aria-hidden="true" />
      {earned ? "Earned" : "Not yet earned"}
    </span>
  );
}

function EarnedDate({ iso, timeZone = "UTC" }: { iso?: string; timeZone?: string }) {
  if (!iso) return null;
  const date = formatDate(iso, timeZone);
  if (!date) return null;
  return (
    <p className="small tnum" style={{ marginTop: 10 }}>
      Earned {date}
    </p>
  );
}

/**
 * Why you earned it: the evidence rendered as cards under a small
 * label (owner directives, 2026-12-27). Workout citations become
 * simplified workout cards; aggregate findings become a summary card
 * in the same shell. When any card renders, the evidence text line
 * does not — it only survives as the fallback for evidence no card
 * could be built for (e.g. the cited workout left the sync cache).
 */
function WhyEarned({
  detail,
  username,
  items,
}: {
  detail?: string | null;
  username?: string;
  items: EvidenceCardItem[];
}) {
  if (!detail && items.length === 0) return null;
  return (
    <section style={{ marginTop: 36 }}>
      <div className="detail-label">Why you earned it</div>
      {items.length > 0 ? (
        <EvidenceCards username={username} items={items} />
      ) : detail ? (
        <p style={{ fontSize: 16, lineHeight: 1.6, maxWidth: "60ch" }}>
          {detail}
        </p>
      ) : null}
    </section>
  );
}

function Actions({
  earned,
  badgeKey,
  badgeName,
  username,
  imageSrc,
  workouts,
  pinnable = true,
  pinNote,
  timeZone = "UTC",
}: {
  earned: boolean;
  badgeKey: string;
  badgeName: string;
  username?: string;
  imageSrc: string;
  workouts: AttachWorkout[];
  pinnable?: boolean;
  pinNote?: string;
  timeZone?: string;
}) {
  return (
    <div
      style={{
        marginTop: 36,
        display: "flex",
        gap: 12,
        flexWrap: "wrap",
        justifyContent: "center",
      }}
    >
      <PosterButton
        badgeName={badgeName}
        username={username}
        imageSrc={imageSrc}
        fileSlug={badgeKey}
        earned={earned}
      />
      {pinNote ? (
        <p className="small" style={{ flexBasis: "100%", textAlign: "center" }}>
          {pinNote}
        </p>
      ) : null}
      {earned && pinnable ? (
        <PinSheet
          badgeKey={badgeKey}
          badgeName={badgeName}
          imageSrc={imageSrc}
          workouts={workouts}
          timeZone={timeZone}
        />
      ) : null}
    </div>
  );
}

function LadderDetail({
  result,
  username,
  workouts,
  tierParam,
  demoCtx = false,
  timeZone = "UTC",
  evidence,
}: {
  result: LadderResult;
  username?: string;
  workouts: AttachWorkout[];
  tierParam?: string;
  demoCtx?: boolean;
  timeZone?: string;
  evidence?: EvidenceView;
}) {
  const { family } = result;
  const earnedIdx = result.earnedTierIndex;
  const hasEarned = earnedIdx >= 0;
  const defaultIdx = hasEarned
    ? earnedIdx
    : result.next
      ? earnedIdx + 1
      : 0;
  const parsed = tierParam !== undefined ? Number.parseInt(tierParam, 10) : NaN;
  const viewIdx =
    Number.isInteger(parsed) && parsed >= 0 && parsed < family.tiers.length
      ? parsed
      : defaultIdx;
  const tier = family.tiers[viewIdx];
  const tierEarned = viewIdx <= earnedIdx;
  const isTopTier = hasEarned && viewIdx === earnedIdx;
  // Holding the family's final tier, and looking at it: the one state
  // that celebrates a step above the rest (owner directive,
  // 2026-12-27) — gold ambient, a bigger entrance, a gold headline.
  const topHeld =
    hasEarned && earnedIdx === family.tiers.length - 1 && viewIdx === earnedIdx;
  const explicitTier = Number.isInteger(parsed) && parsed >= 0 && parsed < family.tiers.length;
  const image = ladderImageFor(family.id, tier.value, tierEarned);
  const topImage = hasEarned
    ? ladderImage(family.id, family.tiers[earnedIdx].value)
    : image;
  const remainingToViewed = tier.value - result.current;
  const viewedRatio =
    tier.value > 0 ? Math.min(1, Math.max(0, result.current / tier.value)) : 0;

  return (
    <div style={{ marginTop: 28 }} className={topHeld ? "top-held" : undefined}>
      <div className="detail-hero-img" style={{ display: "flex", justifyContent: "center" }}>
        <HeroCoin src={image} alt={`${family.name} ${tier.label}`} earned={tierEarned} size={topHeld ? 232 : 208} material={family.id === "VOLUME" ? "sticker" : "metal"} shaped />
      </div>

      <div className="detail-rise detail-rise-1" style={{ textAlign: "center", marginTop: 20 }}>
        <h1 className="font-display" style={{ fontSize: 32, fontWeight: 900, margin: 0 }}>
          {family.name}
        </h1>
        {/* Scheme A meta (2026-12-25): on ladder pages the status pill
            retires — the tier is the main line, the earned date the
            graded line below it. Single-medal pages keep the pill. */}
        <p style={{ fontWeight: 600, fontSize: 16, marginTop: 12 }}>
          {tier.label}
          {tier.equivalent ? `, ${tier.equivalent}` : ""}
        </p>
        {isTopTier ? <EarnedDate iso={result.earnedAt} timeZone={timeZone} /> : null}
        {!tierEarned && explicitTier ? (
          <div style={{ maxWidth: 420, margin: "18px auto 0", textAlign: "left" }}>
            <div className="progress">
              <div style={{ width: `${viewedRatio * 100}%` }} />
            </div>
            <p className="small tnum" style={{ marginTop: 8, textAlign: "center" }}>
              {formatNum(result.current)} of {formatNum(tier.value)}{" "}
              {unitLabel(family.unit, tier.value)},{" "}
              {formatNum(remainingToViewed)}{" "}
              {unitLabel(family.unit, remainingToViewed)} to go
            </p>
          </div>
        ) : null}
      </div>

      <div className="detail-rise detail-rise-2">
        {isTopTier ? (
          <WhyEarned
            detail={result.evidence?.detail}
            username={username}
            items={ladderItems(result, evidence)}
          />
        ) : null}

        {!explicitTier && result.next ? (
          <section style={{ marginTop: 36 }}>
            <div className="detail-label">Next Medal</div>
            <div className="card" style={{ display: "flex", gap: 16, alignItems: "center" }}>
              {family.id === "VOLUME" ? (
                <ObjectFace
                  src={ladderImage(family.id, result.next.value)}
                  alt={`${family.name} ${result.next.label}`}
                  earned={false}
                  inkHeight={52}
                  maxInkWidth={128}
                />
              ) : (
                <BadgeImage
                  src={ladderImageFor(family.id, result.next.value, false)}
                  alt={`${family.name} ${result.next.label}`}
                  earned={false}
                  size={64}
                />
              )}
              <div style={{ flex: 1, minWidth: 0 }}>
                <p style={{ fontSize: 16, fontWeight: 600, lineHeight: 1.55 }}>
                  {result.next.label}
                  {family.id === "VOLUME"
                    ? ` (${formatNum(result.next.value)} kg)`
                    : ""}
                </p>
                <div className="progress" style={{ marginTop: 10 }}>
                  <div style={{ width: `${result.next.ratio * 100}%` }} />
                </div>
                <p className="small tnum" style={{ marginTop: 8 }}>
                  {formatNum(result.next.remaining)}{" "}
                  {unitLabel(family.unit, result.next.remaining)} to go,{" "}
                  {formatNum(result.current)}{" "}
                  {unitLabel(family.unit, result.current)} on record
                </p>
              </div>
            </div>
          </section>
        ) : null}
        {topHeld ? (
          <p className="top-held-line font-display">
            You hold the top medal in this set.
          </p>
        ) : null}
      </div>

      <section className="detail-rise detail-rise-3" style={{ marginTop: 36 }}>
        <div className="detail-label">All tiers</div>
        <div className="tier-strip">
          {family.tiers.map((t, i) => (
            <Link
              key={t.label}
              href={`/badge/${family.id.toLowerCase()}?tier=${i}${demoCtx ? "&from=demo" : ""}`}
              className={`tier-chip${i === viewIdx ? " current" : ""}${i === viewIdx && i === family.tiers.length - 1 ? " gold-focus" : ""}`}
              aria-current={i === viewIdx ? "true" : undefined}
            >
              <span className="tier-face">
                {family.id === "VOLUME" ? (
                  <ObjectFace
                    src={ladderImage(family.id, t.value)}
                    alt={`${family.name} ${t.label}`}
                    earned={i <= earnedIdx}
                    inkHeight={46}
                    maxInkWidth={100}
                  />
                ) : (
                  <BadgeImage
                    src={ladderImageFor(family.id, t.value, i <= earnedIdx)}
                    alt={`${family.name} ${t.label}`}
                    earned={i <= earnedIdx}
                    size={56}
                  />
                )}
              </span>
              <span className="tier-label">{t.label}</span>
            </Link>
          ))}
        </div>
      </section>

      <Actions
        earned={hasEarned}
        pinnable={!demoCtx}
        pinNote={
          demoCtx && hasEarned
            ? "Demo medals can't be pinned. Connect Hevy to pin your own."
            : hasEarned && !tierEarned
              ? `Pin it uses your earned ${family.tiers[earnedIdx].label} medal.`
              : undefined
        }
        badgeKey={family.id.toLowerCase()}
        badgeName={family.name}
        username={username}
        imageSrc={topImage}
        workouts={workouts}
        timeZone={timeZone}
      />
    </div>
  );
}

function SingleDetail({
  result,
  username,
  workouts,
  demoCtx = false,
  timeZone = "UTC",
  evidence,
}: {
  result: SingleResult;
  username?: string;
  workouts: AttachWorkout[];
  demoCtx?: boolean;
  timeZone?: string;
  evidence?: EvidenceView;
}) {
  const { badge } = result;
  const image = singleImage(badge.id);
  return (
    <div style={{ marginTop: 28 }}>
      <div className="detail-hero-img" style={{ display: "flex", justifyContent: "center" }}>
        <HeroCoin src={image} alt={badge.name} earned={result.earned} size={208} material={singleMaterial(badge.id)} shaped={isShapedSingle(badge.id)} />
      </div>
      <div className="detail-rise detail-rise-1" style={{ textAlign: "center", marginTop: 20 }}>
        <h1 className="font-display" style={{ fontSize: 32, fontWeight: 900, margin: 0 }}>
          {badge.name}
        </h1>
        <div style={{ marginTop: 12 }}>
          <StatusPill earned={result.earned} />
        </div>
        <p className="body-text centered" style={{ margin: "12px auto 0" }}>
          {badge.condition}
        </p>
        {result.earned ? <EarnedDate iso={result.earnedAt} timeZone={timeZone} /> : null}
      </div>
      <div className="detail-rise detail-rise-2">
        <WhyEarned
          detail={result.evidence?.detail}
          username={username}
          items={evidenceItems(evidence)}
        />
      </div>
      <Actions
        earned={result.earned}
        pinnable={!demoCtx}
        pinNote={
          demoCtx && result.earned
            ? "Demo medals can't be pinned. Connect Hevy to pin your own."
            : undefined
        }
        badgeKey={slugify(badge.id)}
        badgeName={badge.name}
        username={username}
        imageSrc={image}
        workouts={workouts}
        timeZone={timeZone}
      />
    </div>
  );
}

function ExcavatedDetail({
  item,
  username,
  timeZone = "UTC",
  evidence: evidenceCards,
}: {
  item: ExcavatedBadge;
  username?: string;
  timeZone?: string;
  evidence?: EvidenceView;
}) {
  const image = singleImage("ARCHAEOLOGY");
  const evidence = evidenceText(item.evidence);
  return (
    <div style={{ marginTop: 28 }}>
      <div className="detail-hero-img" style={{ display: "flex", justifyContent: "center" }}>
        <HeroCoin src={image} alt={item.name} size={208} material="enamel" />
      </div>
      <div className="detail-rise detail-rise-1" style={{ textAlign: "center", marginTop: 20 }}>
        <p className="small">
          From your history
        </p>
        <h1 className="font-display" style={{ fontSize: 32, fontWeight: 900, margin: "6px 0 0" }}>
          {item.name}
        </h1>
        <div style={{ marginTop: 12 }}>
          <StatusPill earned />
        </div>
        {item.story ? (
          <p className="body-text centered" style={{ margin: "12px auto 0" }}>
            {item.story}
          </p>
        ) : null}
        <EarnedDate iso={item.earnedAt} timeZone={timeZone} />
      </div>
      <div className="detail-rise detail-rise-2">
        <WhyEarned detail={evidence} username={username} items={evidenceItems(evidenceCards)} />
      </div>
      {/* Excavated medals have no catalogue key the attach endpoint can
          resolve, so there is no Pin button here — Poster only. */}
      <Actions
        earned
        badgeKey={item.id ? slugify(item.id) : "archaeology"}
        badgeName={item.name}
        username={username}
        imageSrc={image}
        workouts={[]}
        pinnable={false}
        timeZone={timeZone}
      />
    </div>
  );
}
