import { formatDate, formatNum } from "@/lib/format";
import { duelRatio, type Duel } from "./badge-assets";

export const DUEL_EMPTY_COPY =
  "Duels unlock after 10 sessions. Your past self needs a record worth beating.";

/** The Duel card, shared by the landing page and The Case. On the
 * landing page the card can be showing the demo lifter's duel to a
 * signed-out visitor; `demoNote` labels it at the point of display
 * (R3-C1) instead of leaving the only demo disclosure elsewhere. */
export function DuelCard({
  duel,
  demoNote = false,
}: {
  duel?: Duel | null;
  demoNote?: boolean;
}) {
  if (!duel) {
    return (
      <div className="card">
        <p style={{ fontSize: 16, lineHeight: 1.6 }}>{DUEL_EMPTY_COPY}</p>
      </div>
    );
  }
  const ratio = duelRatio(duel);
  return (
    <div className="card">
      <div
        style={{
          fontSize: 12,
          letterSpacing: 2,
          color: "var(--muted)",
          marginBottom: 8,
        }}
      >
        THE DUEL
      </div>
      <h3 className="font-display" style={{ fontSize: 22, fontWeight: 800, margin: "0 0 8px" }}>
        {duel.title}
      </h3>
      <p className="body-text" style={{ marginBottom: ratio !== null || duel.deadline ? 14 : 0 }}>
        {duel.condition}
      </p>
      {ratio !== null ? (
        <div className="progress" aria-label="Duel progress">
          <div style={{ width: `${ratio * 100}%` }} />
        </div>
      ) : null}
      {typeof duel.current === "number" && typeof duel.target === "number" ? (
        <p className="small tnum" style={{ marginTop: 8 }}>
          {formatNum(duel.current)} of {formatNum(duel.target)}
          {duel.unit ? ` ${duel.unit}` : ""}
        </p>
      ) : null}
      {duel.deadline ? (
        <p className="small tnum" style={{ marginTop: 8 }}>
          By {formatDate(duel.deadline)}
        </p>
      ) : null}
      {demoNote ? (
        <p className="small" style={{ marginTop: 10 }}>
          A demo duel, set from a fictional lifter&rsquo;s history.
        </p>
      ) : null}
    </div>
  );
}
