"use client";

import { useState } from "react";
import type { WorkoutCardData } from "@/lib/engine/workout-card";
import type { EvidenceSummary } from "@/lib/engine/judge";
import { formatNum } from "@/lib/format";

/**
 * "Why you earned it" as cards (owner directives, 2026-12-27). The
 * evidence a badge rests on renders as cards in one shell, never as a
 * text line above them:
 *
 * - Workout cards: a simplified Hevy-style post — lifter header
 *   (monogram initial, the API exposes no avatar), workout title, and
 *   a stats row in Hevy's own words (Time / Volume / Records), only
 *   what the payload carries. No exercise rows.
 * - Summary cards: aggregate findings (a lifetime total, a streak, a
 *   time-of-day pattern) state a headline plus a few key facts in the
 *   same shell.
 *
 * Several cards stack as a deck: the first on top, the edges of the
 * ones beneath peeking out, and one tap unfolds the deck into the
 * full list (grid-rows transition; reduced motion collapses it to an
 * instant toggle).
 */
export type EvidenceCardItem =
  | { kind: "workout"; card: WorkoutCardData }
  | { kind: "summary"; summary: EvidenceSummary };

export function EvidenceCards({
  username,
  items,
}: {
  username?: string;
  items: EvidenceCardItem[];
}) {
  const [expanded, setExpanded] = useState(false);
  if (items.length === 0) return null;
  const multi = items.length > 1;
  const allWorkouts = items.every((i) => i.kind === "workout");
  return (
    <div
      className={`post-stack${multi ? " is-multi" : ""}${items.length >= 3 ? " is-deep" : ""}${expanded ? " is-open" : ""}`}
    >
      <div className="post-deck">
        {items.map((item, i) =>
          i === 0 ? (
            <EvidenceCard key={itemKey(item, i)} username={username} item={item} />
          ) : (
            <div key={itemKey(item, i)} className="post-unfold" aria-hidden={!expanded}>
              <div className="post-unfold-inner">
                <EvidenceCard username={username} item={item} />
              </div>
            </div>
          ),
        )}
      </div>
      {multi ? (
        <button
          type="button"
          className="post-stack-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
        >
          <span>
            {expanded
              ? "Show less"
              : `Show all ${items.length} ${allWorkouts ? "workouts" : "cards"}`}
          </span>
          <svg
            className="post-stack-chevron"
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M6 9l6 6 6-6"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      ) : null}
    </div>
  );
}

function itemKey(item: EvidenceCardItem, i: number): string {
  return item.kind === "workout" ? item.card.id : `summary-${i}`;
}

function EvidenceCard({
  username,
  item,
}: {
  username?: string;
  item: EvidenceCardItem;
}) {
  return item.kind === "summary" ? (
    <SummaryCard summary={item.summary} />
  ) : (
    <PostCard username={username} card={item.card} />
  );
}

function PostCard({
  username,
  card,
}: {
  username?: string;
  card: WorkoutCardData;
}) {
  const name = username ?? "You";
  const initial = (name.trim()[0] ?? "Y").toUpperCase();
  return (
    <article className="post-card">
      <header className="post-head">
        <span className="post-avatar" aria-hidden="true">
          {initial}
        </span>
        <span className="post-head-text">
          <span className="post-user">{name}</span>
          <span className="post-date">
            {card.weekdayLabel}, {card.dateLabel}, {card.timeLabel}
          </span>
        </span>
      </header>
      <h3 className="post-title">{card.title}</h3>
      <div className="post-stats">
        {card.durationMin !== null ? (
          <div className="post-stat">
            <span className="post-stat-label">Time</span>
            <span className="post-stat-value">{card.durationMin}min</span>
          </div>
        ) : null}
        <div className="post-stat">
          <span className="post-stat-label">Volume</span>
          <span className="post-stat-value">
            {formatNum(card.volumeKg)} kg
          </span>
        </div>
        {card.prCount > 0 ? (
          <div className="post-stat">
            <span className="post-stat-label">Records</span>
            <span className="post-stat-value">{card.prCount}</span>
          </div>
        ) : null}
      </div>
    </article>
  );
}

function SummaryCard({ summary }: { summary: EvidenceSummary }) {
  return (
    <article className="post-card">
      <header className="post-head">
        <span className="post-head-text">
          <span className="post-user">{summary.headline}</span>
        </span>
      </header>
      <div className="post-stats">
        {summary.facts.map((f) => (
          <div className="post-stat" key={f.label}>
            <span className="post-stat-label">{f.label}</span>
            <span className="post-stat-value">{f.value}</span>
          </div>
        ))}
      </div>
    </article>
  );
}
