import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import { BadgeImage, ObjectFace } from "@/components/BadgeImage";
import { DuelCard, DUEL_EMPTY_COPY } from "@/components/DuelCard";
import { GroupingToggle } from "@/components/GroupingToggle";
import { RevealAnimator } from "@/components/RevealAnimator";
import type { AlbumData } from "@/lib/data";
import { formatNum } from "@/lib/format";
import type { LadderResult, SingleResult } from "@/lib/engine/judge";
import { unitLabel } from "@/lib/engine/metrics";
import {
  duelsOf,
  excavatedOf,
  historyIcon,
  isShapedSingle,
  ladderImage,
  ladderImageFor,
  singleImage,
  singleMaterial,
  slugify,
  type SingleMaterial,
} from "@/components/badge-assets";

/**
 * The Case, shared by /album (the visitor's own data) and /demo (the
 * fictional lifter's, publicly browsable). Faces listed in
 * data.newlyEarnedKeys render as grey blanks (.reveal-pending) and are lit
 * up by RevealAnimator — the reveal layer.
 *
 * Every tile's face sits in a .shelf-stage box of one fixed height per
 * breakpoint (globals.css), centred on both axes, so a row's captions
 * share a baseline whatever each family's canvas aspect is.
 *
 * The medal shelves carry a grouping switch (GroupingToggle): By type
 * (Milestones / Special / Seasonal) or By material (Shields / Enamel /
 * Sticker / Embroidery, per the badge-assets registry; the Total
 * Volume object line belongs to the Sticker group since its 2026-12-27
 * re-issue as die-cut stickers). Every medal appears exactly once in
 * each arrangement; From Your History and The Duel sit outside the
 * switch.
 */
export function CaseView({
  data,
  fromDemo = false,
}: {
  data: AlbumData;
  /** Rendered by /demo: badge links carry the demo context so the
   * detail page stays on the fictional lifter's data (R2-3 fix,
   * 2026-12-26 — a connected visitor tapping through from /demo used
   * to land on their own real album data). */
  fromDemo?: boolean;
}) {
  const { source, username, output, sync, newlyEarnedKeys } = data;
  const ctx = fromDemo ? "?from=demo" : "";
  const newly = new Set(newlyEarnedKeys);
  const ladders = output.results.filter(
    (r): r is LadderResult => r.kind === "ladder",
  );
  const oneOffs = output.results.filter(
    (r): r is SingleResult => r.kind === "single",
  );
  const seasonal = output.results.filter(
    (r): r is SingleResult => r.kind === "limited",
  );
  const excavated = excavatedOf(data);
  const duels = duelsOf(data);

  const ladderTile = (r: LadderResult) => {
    const earned = r.earnedTierIndex >= 0;
    const tier = earned
      ? r.family.tiers[r.earnedTierIndex]
      : (r.next ? r.family.tiers[r.earnedTierIndex + 1] : r.family.tiers[0]);
    const revealKey = earned
      ? `ladder:${r.family.id}@${r.earnedTierIndex}`
      : null;
    return (
      <Link key={r.family.id} href={`/badge/${r.family.id.toLowerCase()}${ctx}`} aria-label={earned ? undefined : `${r.family.name} ${tier.label}, not yet earned`}>
        <span className="shelf-stage">
        <RevealWrap revealKey={revealKey} isNew={revealKey !== null && newly.has(revealKey)} maskSrc={ladderImage(r.family.id, tier.value)}>
          {r.family.id === "VOLUME" ? (
            // Object line in the shelf grid: the full-canvas face in a
            // shield-height box leaves the ink floating at half the
            // neighbours' presence with the caption far below it
            // (field report 2026-12-27). The grid therefore renders
            // the ink-normalised stage, same as the tier strip: ink
            // height matched to the singles' shelf presence, ink
            // width capped, caption on the ink's own baseline.
            <span className="obj-grid">
              <ObjectFace
                src={ladderImageFor(r.family.id, tier.value, earned)}
                alt={earned ? `${r.family.name} ${tier.label}` : `${r.family.name} ${tier.label}, not yet earned`}
                earned={earned}
                inkHeight={104}
                maxInkWidth={152}
              />
            </span>
          ) : (
            <BadgeImage
              src={ladderImageFor(r.family.id, tier.value, earned)}
              alt={earned ? `${r.family.name} ${tier.label}` : `${r.family.name} ${tier.label}, not yet earned`}
              earned={earned}
              size={110}
            />
          )}
        </RevealWrap>
        </span>
        <div className="shelf-caption">
          <span className="shelf-name">{r.family.name}</span>
          {earned ? (
            <span className="shelf-value">
              {formatNum(r.current)} {unitLabel(r.family.unit, r.current)}
            </span>
          ) : r.next ? (
            <span className="shelf-value">
              {formatNum(r.current)} of {formatNum(r.next.value)}{" "}
              {unitLabel(r.family.unit, r.next.value)}
            </span>
          ) : null}
        </div>
      </Link>
    );
  };

  const singleTile = (r: SingleResult) => {
    const revealKey = r.earned ? `single:${r.badge.id}` : null;
    return (
      <Link key={r.badge.id} href={`/badge/${slugify(r.badge.id)}${ctx}`} aria-label={r.earned ? undefined : `${r.badge.name}, not yet earned`}>
        <span className="shelf-stage">
        <RevealWrap revealKey={revealKey} isNew={revealKey !== null && newly.has(revealKey)} maskSrc={isShapedSingle(r.badge.id) ? singleImage(r.badge.id) : undefined} material={singleMaterial(r.badge.id)}>
          <BadgeImage
            src={singleImage(r.badge.id)}
            alt={r.earned ? r.badge.name : `${r.badge.name}, not yet earned`}
            earned={r.earned}
            size={110}
          />
        </RevealWrap>
        </span>
        <div className="shelf-caption">
          <span className="shelf-name">{r.badge.name}</span>
        </div>
      </Link>
    );
  };

  const typeView = (
    <>
      <section style={{ marginTop: 36 }}>
        <h2 className="shelf-title">Milestones</h2>
        <div className="shelf-grid">{ladders.map(ladderTile)}</div>
      </section>
      <section style={{ marginTop: 40 }}>
        <h2 className="shelf-title">Special</h2>
        <div className="shelf-grid">{oneOffs.map(singleTile)}</div>
      </section>
      {seasonal.length > 0 ? (
        <section style={{ marginTop: 40 }}>
          <h2 className="shelf-title">Seasonal</h2>
          <div className="shelf-grid shelf-grid-seasonal">{seasonal.map(singleTile)}</div>
        </section>
      ) : null}
    </>
  );

  const allSingles = [...oneOffs, ...seasonal];
  const materialGroups: { title: string; tiles: ReactNode[] }[] = [
    {
      title: "Shields",
      tiles: ladders.filter((r) => r.family.id !== "VOLUME").map(ladderTile),
    },
    {
      title: "Enamel",
      tiles: allSingles.filter((r) => singleMaterial(r.badge.id) === "enamel").map(singleTile),
    },
    {
      // The Total Volume line joined the sticker family when its
      // objects were re-issued as die-cut stickers (2026-12-27); its
      // tile rides at the end of the Sticker shelf, and the old
      // Illustration group is retired (empty groups are filtered
      // below regardless).
      title: "Sticker",
      tiles: [
        ...allSingles.filter((r) => singleMaterial(r.badge.id) === "sticker").map(singleTile),
        ...ladders.filter((r) => r.family.id === "VOLUME").map(ladderTile),
      ],
    },
    {
      title: "Embroidery",
      tiles: allSingles.filter((r) => singleMaterial(r.badge.id) === "embroidery").map(singleTile),
    },
  ];
  const materialView = (
    <>
      {materialGroups
        .filter((g) => g.tiles.length > 0)
        .map((g, i) => (
          <section key={g.title} style={{ marginTop: i === 0 ? 36 : 40 }}>
            <h2 className="shelf-title">{g.title}</h2>
            <div className="shelf-grid">{g.tiles}</div>
          </section>
        ))}
    </>
  );

  return (
    <>
      {/* R3-U3: /album without a connection renders this same demo
          fixture (the honest fallback), but unlike /demo it used to
          disclose that only in two faint lines under the username.
          Give it the /demo page's disclosure, as a banner, up top. */}
      {source === "demo" && !fromDemo ? (
        <div className="card" style={{ marginTop: 8, marginBottom: 4 }}>
          <div
            style={{
              fontSize: 13,
              fontWeight: 600,
              color: "var(--muted)",
              marginBottom: 6,
            }}
          >
            Demo
          </div>
          <p style={{ fontSize: 16, lineHeight: 1.6 }}>
            You are looking at a demo lifter&rsquo;s medals, earned from
            an invented history so you can see the finished thing. The
            counting is exactly what your Hevy log would get.
          </p>
          <p style={{ marginTop: 14 }}>
            <a href="/oauth/start" className="btn btn-small">
              Connect Hevy, see yours
            </a>
          </p>
        </div>
      ) : null}
      <header style={{ padding: "10px 0 8px" }}>
        <div className="small">@{username}</div>
        {source === "demo" ? (
          <div className="small" style={{ color: "var(--weak-45)", marginTop: 2 }}>
            Demo data
          </div>
        ) : null}
        <h1 className="font-display" style={{ margin: "6px 0 4px", fontSize: 34, fontWeight: 900 }}>
          Your Medals
        </h1>
        <p className="font-display" style={{ fontSize: 20, fontWeight: 800 }}>
          {output.earnedCount} of {output.totalCount} earned
        </p>
        <div className="progress" style={{ marginTop: 12 }}>
          <div
            style={{
              width: `${output.totalCount ? (output.earnedCount / output.totalCount) * 100 : 0}%`,
            }}
          />
        </div>
        {sync.phase === "backfilling" ? (
          <p className="small" style={{ marginTop: 10 }}>
            Syncing your full history… {formatNum(sync.fetchedWorkouts)} workouts so far,
            badges keep lighting up as more pages land.
          </p>
        ) : null}
        {sync.phase === "failed" ? (
          <p className="small" style={{ marginTop: 10 }}>
            Full-history sync hit a snag, showing your most recent workouts;
            the rest will retry on your next visit.
          </p>
        ) : null}
        {newlyEarnedKeys.length > 0 ? (
          <p style={{ fontSize: 16, marginTop: 10 }}>
            ✦ {newlyEarnedKeys.length} newly earned since your last visit
          </p>
        ) : null}
      </header>

      <GroupingToggle typeView={typeView} materialView={materialView} />

      <section style={{ marginTop: 40 }}>
        <h2 className="shelf-title">From Your History</h2>
        {excavated.length > 0 ? (
          <div className="history-list">
            {excavated.map((item, i) => {
              const revealKey = item.id ? `arch:${item.id}` : null;
              const rowInner = (
                <>
                  <RevealWrap
                    revealKey={revealKey}
                    isNew={revealKey !== null && newly.has(revealKey)}
                    shape="tile"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={historyIcon(item.id)}
                      alt=""
                      width={72}
                      height={72}
                      className="history-icon"
                    />
                  </RevealWrap>
                  <div>
                    <h3 className="font-display history-title">
                      {item.name}
                    </h3>
                    {item.story ? <p className="body-text">{item.story}</p> : null}
                  </div>
                </>
              );
              // Q6: every history entry has a detail page; the whole row
              // links to it (no nested interactive elements inside).
              return item.id ? (
                <Link
                  key={item.id}
                  href={`/badge/${slugify(item.id)}${ctx}`}
                  className="history-row"
                >
                  {rowInner}
                </Link>
              ) : (
                <div key={`${item.name}-${i}`} className="history-row">
                  {rowInner}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="history-row" style={{ alignItems: "center" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={historyIcon(undefined)}
              alt=""
              width={72}
              height={72}
              className="history-icon badge-unearned"
            />
            <p className="body-text">
              Nothing here yet. These entries surface once your history
              has patterns worth digging up.
            </p>
          </div>
        )}
      </section>

      <section style={{ marginTop: 40 }}>
        <h2 className="shelf-title">The Duel</h2>
        {duels.length > 0 ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {duels.map((duel, i) => (
              <DuelCard key={duel.id ?? `${duel.title}-${i}`} duel={duel} />
            ))}
          </div>
        ) : (
          <p className="body-text">{DUEL_EMPTY_COPY}</p>
        )}
      </section>

      {newlyEarnedKeys.length > 0 ? (
        <RevealAnimator
          keys={newlyEarnedKeys}
          storageId={username ?? source}
        />
      ) : null}
    </>
  );
}

/**
 * Wraps an earned face so RevealAnimator can find and light it. Earned
 * faces always carry their reveal key; .reveal-pending (the grey blank) is
 * only added when the key is in the newly-earned set.
 */
function RevealWrap({
  revealKey,
  isNew,
  shape = "coin",
  maskSrc,
  material,
  children,
}: {
  revealKey: string | null;
  isNew: boolean;
  /** "coin" for round medal faces, "tile" for the square history icons. */
  shape?: "coin" | "tile";
  /** Die-cut shaped face: the reveal gloss is masked by the artwork's own
   *  alpha (via --badge-mask) instead of the circular clip. */
  maskSrc?: string;
  /** Texture material of a single (badge-assets registry): the fx layer
   *  carries the material's own reveal element — a fold shade for the
   *  sticker. Embroidery carries nothing at all: its reveal is the
   *  colour restore alone (a stitch-ring element was tried and
   *  rejected in review, 2026-12-26). */
  material?: SingleMaterial;
  children: ReactNode;
}) {
  if (!revealKey) return <>{children}</>;
  return (
    <span
      className={`reveal-wrap${shape === "tile" ? " tile" : ""}${maskSrc ? " reveal-shaped" : ""}${isNew ? " reveal-pending" : ""}`}
      data-reveal-key={revealKey}
      style={
        maskSrc
          ? ({ "--badge-mask": `url(${maskSrc})` } as CSSProperties)
          : undefined
      }
    >
      {children}
      <span className="reveal-fx" aria-hidden="true">
        {material === "sticker" ? (
          <span className="reveal-sticker-shade" />
        ) : null}
      </span>
    </span>
  );
}
