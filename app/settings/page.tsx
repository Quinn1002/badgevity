import { Suspense } from "react";
import Link from "next/link";
import { DisconnectButton } from "@/components/DisconnectButton";
import { ChevronRight, SiteFooter, TopBar } from "@/components/SiteChrome";
import { formatDate } from "@/lib/format";
import { getSessionUserKey } from "@/lib/session";
import { getTokenStore } from "@/lib/store/token-store";

/** Settings: connection state and the one destructive action — disconnect. */
export default function SettingsPage() {
  return (
    <main className="wrap" style={{ paddingBottom: 8 }}>
      <TopBar
        cta={false}
        bordered
        back={{ href: "/album", label: "Your Medals" }}
      />
      <h1 className="font-display" style={{ fontSize: 30, fontWeight: 900, margin: "24px 0 24px" }}>
        Settings
      </h1>
      <Suspense fallback={<p>Loading…</p>}>
        <SettingsContent />
      </Suspense>
      <SiteFooter />
    </main>
  );
}

async function SettingsContent() {
  const userKey = await getSessionUserKey();
  const stored = userKey ? await getTokenStore().get(userKey) : null;

  if (!stored) {
    return (
      <>
        <div className="card">
          <p style={{ fontSize: 16 }}>
            Demo mode. You are browsing a demo lifter&rsquo;s medals.
          </p>
          <p className="small" style={{ marginTop: 8 }}>
            Connect Hevy to earn your own medals.
          </p>
          <p style={{ marginTop: 16 }}>
            <a href="/oauth/start" className="btn">
              Connect Hevy
            </a>
          </p>
        </div>
        <p className="body-text" style={{ marginTop: 24 }}>
          Nothing of yours is stored while you browse the demo.
        </p>
      </>
    );
  }

  return (
    <>
      <div className="card">
        <p style={{ fontSize: 16 }}>
          Connected as <strong>@{stored.username ?? userKey}</strong>
        </p>
        <p className="small tnum" style={{ marginTop: 8 }}>
          Live, since {formatDate(stored.connectedAt)}
        </p>
        <p style={{ marginTop: 16 }}>
          <Link
            href="/album"
            style={{
              color: "var(--accent)",
              fontWeight: 600,
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
            }}
          >
            Open your medals
            <ChevronRight />
          </Link>
        </p>
      </div>
      <p className="body-text" style={{ marginTop: 24 }}>
        Disconnecting deletes your stored tokens and judging cache. Nothing
        about your training is kept here.
      </p>
      <div style={{ marginTop: 16 }}>
        <DisconnectButton />
      </div>
    </>
  );
}
