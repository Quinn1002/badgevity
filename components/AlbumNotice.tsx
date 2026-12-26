import Link from "next/link";

/**
 * Full-page notices for the two ways a connected visitor's medals can fail
 * to load. These exist so a connected user is NEVER shown the demo
 * lifter's medals as a silent fallback: either their own data loads, or
 * they see one of these, with a way forward.
 */

/** The stored Hevy sign-in is dead (its refresh token was rotated away or
 *  revoked). Only reconnecting helps; medals are recounted from the full
 *  Hevy history on reconnect, so nothing is lost. */
export function SessionExpiredNotice() {
  return (
    <div className="card" style={{ marginTop: 24 }}>
      <h1
        className="font-display"
        style={{ fontSize: 24, fontWeight: 900, margin: "0 0 10px" }}
      >
        Your Hevy connection has expired
      </h1>
      <p className="body-text">
        Hevy sign-ins don&rsquo;t last forever, and yours has run out.
        Reconnect to see your medals again, they&rsquo;re counted from
        your full Hevy history every time, so nothing is lost.
      </p>
      <p style={{ marginTop: 18 }}>
        <a href="/oauth/start" className="btn">
          Reconnect Hevy
        </a>
      </p>
      <p className="small" style={{ marginTop: 14 }}>
        Just looking around?{" "}
        <Link href="/demo" style={{ color: "var(--accent)" }}>
          Browse the demo medals
        </Link>
      </p>
    </div>
  );
}

/** The live load failed transiently (Hevy unreachable, network). The
 *  connection itself is still saved; a retry is the honest next step. */
export function SyncFailedNotice({ retryHref }: { retryHref: string }) {
  return (
    <div className="card" style={{ marginTop: 24 }}>
      <h1
        className="font-display"
        style={{ fontSize: 24, fontWeight: 900, margin: "0 0 10px" }}
      >
        We couldn&rsquo;t load your medals
      </h1>
      <p className="body-text">
        Badgevity couldn&rsquo;t reach Hevy just now. Your connection is
        still saved, give it a moment and try again.
      </p>
      <p style={{ marginTop: 18, display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Link href={retryHref} className="btn">
          Try again
        </Link>
        <a href="/oauth/start" className="btn btn-ghost">
          Reconnect Hevy
        </a>
      </p>
    </div>
  );
}
