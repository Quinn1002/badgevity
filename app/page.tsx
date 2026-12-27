import { Suspense } from "react";
import Link from "next/link";
import { loadAlbumData, loadDemoAlbumData } from "@/lib/data";
import { BadgeImage } from "@/components/BadgeImage";
import { DuelCard } from "@/components/DuelCard";
import { FoundingNotice } from "@/components/FoundingNotice";
import { ChevronRight, SiteFooter, TopBar } from "@/components/SiteChrome";
import { Toast } from "@/components/Toast";
import {
  duelsOf,
  excavatedOf,
  ladderImage,
  singleImage,
  slugify,
} from "@/components/badge-assets";

/**
 * Landing page — structure and copy from 产品呈现-v1.md §3, with the product
 * renamed to Badgevity (2026-12-24). One idea per screen, portrait
 * first, real badge artwork and demo counts, no feature lists.
 */
export default function LandingPage({
  searchParams,
}: {
  searchParams: Promise<{ toast?: string }>;
}) {
  return (
    <Suspense fallback={null}>
      <LandingContent searchParams={searchParams} />
    </Suspense>
  );
}

/** "CAST · DECEMBER 2026" — month and year only, engraved-plate style. */
function castLine(earnedAt?: string): string {
  if (!earnedAt) return "EARNED FROM A REAL HEVY HISTORY";
  const d = new Date(earnedAt);
  if (Number.isNaN(d.getTime())) return "EARNED FROM A REAL HEVY HISTORY";
  const month = d
    .toLocaleDateString("en-US", { month: "long", timeZone: "UTC" })
    .toUpperCase();
  return `EARNED · ${month} ${d.getUTCFullYear()}`;
}

async function LandingContent({
  searchParams,
}: {
  searchParams: Promise<{ toast?: string }>;
}) {
  const { toast } = await searchParams;
  // The landing page is a public showcase: it never bounces through the
  // refresh route and never refreshes mid-render. A connected visitor
  // whose live data loads sees their own counts; anyone else — signed
  // out, or a connection that needs attention — sees the demo lifter's,
  // labelled as such below.
  const result = await loadAlbumData({ refreshMode: "none" });
  const data = result.status === "ok" ? result.data : loadDemoAlbumData();
  const { output } = data;
  const excavated = excavatedOf(data);
  const duels = duelsOf(data);

  // The Proof card is picked from real judging output: an excavated medal
  // when the engine has produced one, otherwise the first earned badge that
  // carries evidence. On this page the card is the medal's engraved plate —
  // face, name, cast line. The exact record (workout, date, kilos) stays on
  // the medal's own page, where proof belongs (directive 2026-12-25).
  const proofFromExcavated = excavated[0];
  const proofFromResults = output.results.find(
    (r) => r.kind !== "ladder" && r.earned && r.evidence,
  );
  const proof = proofFromExcavated
    ? {
        name: proofFromExcavated.name,
        cast: castLine(proofFromExcavated.earnedAt),
        image: singleImage("ARCHAEOLOGY"),
        href: proofFromExcavated.id
          ? `/badge/${slugify(proofFromExcavated.id)}`
          : null,
      }
    : proofFromResults && proofFromResults.kind !== "ladder"
      ? {
          name: proofFromResults.badge.name,
          cast: castLine(proofFromResults.earnedAt),
          image: singleImage(proofFromResults.badge.id),
          href: `/badge/${slugify(proofFromResults.badge.id)}`,
        }
      : null;

  const duel = duels[0] ?? null;
  // R3-C1: whenever this page is showing the demo lifter (anyone not
  // connected), the Proof and Duel cards say so on the card itself —
  // the count section's disclosure no longer has to speak for them.
  const isDemo = data.source === "demo";

  return (
    <main className="wrap">
      <TopBar />
      <Toast code={toast} />
      <FoundingNotice connected={!isDemo} />

      {/* Screen 1 — Hook A */}
      <section style={{ padding: "36px 0 8px" }}>
        <h1 className="hero-title">Beat the lifter you were last season.</h1>
        <p className="lede" style={{ marginTop: 16 }}>
          Badgevity reads your Hevy history and casts it into medals, and
          lets you pin them back onto the workouts that earned them.
        </p>
        <div className="badge-row">
          <BadgeImage src={ladderImage("REPS", 100000)} alt="100000 Reps medal" size={132} />
          <BadgeImage src={singleImage("WEEKEND_WARRIOR")} alt="Weekend Warrior medal" size={104} />
          <BadgeImage src={singleImage("IGNITE")} alt="Ignite sticker medal" size={104} />
          <BadgeImage src={singleImage("DUMBBELL")} alt="Dumbbell sticker medal" size={88} />
          <BadgeImage src={singleImage("LUNAR_NEW_YEAR")} alt="Lunar New Year medal" size={88} />
        </div>
        <div style={{ marginTop: 20 }}>
          <a href="/oauth/start" className="btn">
            Connect Hevy
          </a>
          <p className="small" style={{ marginTop: 12 }}>
            Connecting lets Badgevity read your history and, only when you
            tap Pin it, add a medal image to a workout. Nothing is posted
            without your tap.
          </p>
          <p className="small" style={{ marginTop: 6 }}>
            <Link href="/demo" style={{ color: "var(--accent)" }}>
              Preview your medals
            </Link>
          </p>
        </div>
      </section>

      {/* Screen 2 — Hook B */}
      <section className="screen">
        <h2 className="section-title">You&rsquo;ve already earned it.</h2>
        <p className="body-text">
          Years of training are sitting in your Hevy log, uncounted. The day
          you connect, Badgevity goes through all of it and casts what
          you&rsquo;ve already earned.
        </p>
        <p className="font-display" style={{ fontSize: 24, fontWeight: 800, marginTop: 20 }}>
          {output.earnedCount} of {output.totalCount} earned
        </p>
        <p className="small" style={{ marginTop: 6 }}>
          {data.source === "demo"
            ? "Counted from a demo lifter's invented history, judged exactly like a real one. Yours starts the day you connect."
            : "Counted from your Hevy history."}
        </p>
      </section>

      {/* Screen 3 — The Proof */}
      <section className="screen">
        <h2 className="section-title">Every medal comes with its proof.</h2>
        <p className="body-text">
          Tap a training medal and you&rsquo;ll see exactly why it exists:
          the workout, the lift, the number. No black box, no vibes. If the data
          doesn&rsquo;t prove it, the medal isn&rsquo;t cast.
        </p>
        {proof ? (
          <div className="card" style={{ marginTop: 20, display: "flex", gap: 18, alignItems: "center" }}>
            <BadgeImage src={proof.image} alt={proof.name} size={96} />
            <div>
              <div
                style={{
                  fontSize: 13,
                  fontWeight: 600,
                  color: "var(--muted)",
                  marginBottom: 6,
                }}
              >
                {isDemo ? "From the demo case" : "Why you earned it"}
              </div>
              <h3 className="font-display" style={{ fontSize: 20, fontWeight: 800, margin: "0 0 10px" }}>
                {proof.name}
              </h3>
              <div
                style={{
                  borderTop: "1px solid var(--border)",
                  paddingTop: 10,
                  fontSize: 12,
                  letterSpacing: 2,
                  color: "var(--muted)",
                }}
              >
                {proof.cast}
              </div>
              {isDemo ? (
                <p className="small" style={{ marginTop: 8 }}>
                  A demo medal, from a fictional lifter&rsquo;s history.
                </p>
              ) : null}
              {proof.href ? (
                <p style={{ marginTop: 10 }}>
                  <Link
                    href={isDemo ? `${proof.href}?from=demo` : proof.href}
                    style={{
                      color: "var(--accent)",
                      fontSize: 16,
                      fontWeight: 600,
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                    }}
                  >
                    See why you earned it
                    <ChevronRight />
                  </Link>
                </p>
              ) : null}
            </div>
          </div>
        ) : null}
      </section>

      {/* Screen 4 — The Duel */}
      <section className="screen">
        <h2 className="section-title">Then, duel the old you.</h2>
        <p className="body-text" style={{ marginBottom: 20 }}>
          Each month, Badgevity studies your history and sets duels only you
          can take: outlift your March self, outlast your best streak. Win, and
          the medal is cast. Lose, and it waits for next month.
        </p>
        <DuelCard duel={duel} demoNote={isDemo} />
        {!duel ? (
          <p className="small" style={{ marginTop: 10 }}>
            A duel needs a past worth beating. It unlocks once your history
            holds 10 sessions.
          </p>
        ) : null}
      </section>

      {/* Screen 5 — Pin it */}
      <section className="screen">
        <h2 className="section-title">
          Your medals live where your training lives.
        </h2>
        <p className="body-text">
          Pin a medal to its workout and it shows up in Hevy, on the session
          that earned it. Your medals sit here. The workouts that earned
          them stay in Hevy.
        </p>
        <div className="card" style={{ marginTop: 20 }}>
          <div style={{ display: "flex", gap: 18, alignItems: "center" }}>
            <BadgeImage src={singleImage("FIRST_PR")} alt="First PR medal" size={88} />
            <div>
              <div className="font-display" style={{ fontWeight: 800, fontSize: 18 }}>
                First PR
              </div>
              <p className="small" style={{ marginTop: 4 }}>
                will be added to the workout that earned it
              </p>
            </div>
          </div>
          <div
            style={{
              borderTop: "1px solid var(--border)",
              marginTop: 16,
              paddingTop: 14,
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 12,
              flexWrap: "wrap",
            }}
          >
            <span className="small">Nothing is pinned without your tap.</span>
            <span className="btn btn-small" aria-hidden="true">
              Pin it
            </span>
          </div>
        </div>
      </section>

      {/* Screen 6 — Privacy */}
      <section className="screen">
        <h2 className="section-title">Yours. Not ours, not a model&rsquo;s.</h2>
        <p className="body-text">Your data is never used to train AI models.</p>
        <p className="body-text" style={{ marginTop: 8 }}>
          Disconnect any time. Your tokens and judging cache are deleted.
        </p>
        {/* The independence line lives in the footer only (R3-C4): it
            used to run here as well, twice on one page. */}
      </section>

      {/* Footer CTA — Hook A again */}
      <section className="screen" style={{ paddingBottom: 0 }}>
        <h2 className="section-title">Beat the lifter you were last season.</h2>
        <a href="/oauth/start" className="btn">
          Connect Hevy
        </a>
      </section>

      <SiteFooter />
    </main>
  );
}
