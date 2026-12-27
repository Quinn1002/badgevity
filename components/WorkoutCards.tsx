"use client";

import { useState } from "react";
import type { WorkoutCardData } from "@/lib/engine/workout-card";
import { formatNum } from "@/lib/format";

/**
 * "Why you earned it" as workout-post cards (owner directives,
 * 2026-12-27). The evidence a badge rests on renders as simplified
 * Hevy-style posts, never as a text line above them: lifter header
 * (monogram initial, the API exposes no avatar) carrying the date,
 * the workout title large, and a stats row in Hevy's own words
 * (Time / Volume / Records), only what the payload carries. No
 * exercise rows, no descriptive headline — the card is the cited
 * workout's post. Every badge cites workouts (a ladder cites the one
 * that crossed its tier); the text line survives only as the fallback
 * for evidence no card could be built for.
 *
 * Several cards stack as a deck: the first on top, the edges of the
 * ones beneath peeking out, and one tap unfolds the deck into the
 * full list (grid-rows transition; reduced motion collapses it to an
 * instant toggle).
 */
export function EvidenceCards({
  username,
  cards,
}: {
  username?: string;
  cards: WorkoutCardData[];
}) {
  const [expanded, setExpanded] = useState(false);
  if (cards.length === 0) return null;
  const multi = cards.length > 1;
  return (
    <div
      className={`post-stack${multi ? " is-multi" : ""}${cards.length >= 3 ? " is-deep" : ""}${expanded ? " is-open" : ""}`}
    >
      <div className="post-deck">
        {cards.map((card, i) =>
          i === 0 ? (
            <PostCard key={card.id} username={username} card={card} />
          ) : (
            <div key={card.id} className="post-unfold" aria-hidden={!expanded}>
              <div className="post-unfold-inner">
                <PostCard username={username} card={card} />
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
            {expanded ? "Show less" : `Show all ${cards.length} workouts`}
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
