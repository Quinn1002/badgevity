"use client";

import { useState } from "react";
import type { WorkoutCardData } from "@/lib/engine/workout-card";
import { formatNum } from "@/lib/format";

/**
 * "Why you earned it" as workout posts (owner directive, 2026-12-27).
 * The evidence a badge rests on is one or more real workouts, so each
 * renders as a Hevy-style post card: lifter header (monogram initial,
 * the API exposes no avatar), workout title, a stats row (duration,
 * volume, PRs — only what the payload carries), and exercise rows
 * with set counts and template thumbnails where they resolved.
 *
 * A single cited workout is a single card. Several stack as a deck:
 * the first card on top, the edges of the ones beneath peeking out,
 * and one tap unfolds the deck into the full list (grid-rows
 * transition; reduced motion collapses it to an instant toggle).
 */
export function WorkoutCards({
  username,
  cards,
  thumbs,
}: {
  username?: string;
  cards: WorkoutCardData[];
  /** templateId -> thumbnail URL (null = placeholder), resolved server-side. */
  thumbs: Record<string, string | null>;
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
            <PostCard
              key={card.id}
              username={username}
              card={card}
              thumbs={thumbs}
            />
          ) : (
            <div key={card.id} className="post-unfold" aria-hidden={!expanded}>
              <div className="post-unfold-inner">
                <PostCard username={username} card={card} thumbs={thumbs} />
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
  thumbs,
}: {
  username?: string;
  card: WorkoutCardData;
  thumbs: Record<string, string | null>;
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
            <span className="post-stat-label">Duration</span>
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
            <span className="post-stat-label">PRs</span>
            <span className="post-stat-value">{card.prCount}</span>
          </div>
        ) : null}
      </div>
      <ul className="post-exercises">
        {card.exercises.map((ex, i) => {
          const thumb = thumbs[ex.templateId];
          return (
            <li key={`${ex.templateId}-${i}`} className="post-ex">
              {thumb ? (
                // Hevy's own CDN thumbnails; a plain img keeps the
                // card independent of the image optimizer's allowlist.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  className="post-ex-thumb"
                  src={thumb}
                  alt=""
                  width={40}
                  height={40}
                  loading="lazy"
                />
              ) : (
                <span className="post-ex-thumb post-ex-thumb-empty" aria-hidden="true">
                  {(ex.title.trim()[0] ?? "E").toUpperCase()}
                </span>
              )}
              <span className="post-ex-sets">
                {ex.sets} {ex.sets === 1 ? "set" : "sets"}
              </span>
              <span className="post-ex-name">{ex.title}</span>
            </li>
          );
        })}
      </ul>
      {card.exerciseTotal > card.exercises.length ? (
        <p className="post-more">
          Plus {card.exerciseTotal - card.exercises.length} more{" "}
          {card.exerciseTotal - card.exercises.length === 1
            ? "exercise"
            : "exercises"}
        </p>
      ) : null}
    </article>
  );
}
