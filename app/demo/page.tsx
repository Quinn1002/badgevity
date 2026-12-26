import type { Metadata } from "next";
import { CaseView } from "@/components/CaseView";
import { SiteFooter, TopBar } from "@/components/SiteChrome";
import { loadDemoAlbumData } from "@/lib/data";

export const metadata: Metadata = {
  title: "Your Medals, demo, Badgevity",
  description:
    "A fictional lifter's medals, earned end to end from an invented history: the finished thing, no Hevy connection needed.",
};

/**
 * The public Demo Case: the full collection rendered from the fictional
 * demo history, so anyone — judges included — can see the finished
 * product without connecting an account. Clearly labelled demo; the data
 * is invented, the judging is real.
 */
export default function DemoPage() {
  const data = loadDemoAlbumData();
  return (
    <main className="wrap wrap-wide" style={{ paddingBottom: 8 }}>
      {/* R3-U2: the card below carries this page's Connect button; the
          top bar's CTA would put a second one a screen above it. */}
      <TopBar cta={false} />
      <div className="card" style={{ marginTop: 8 }}>
        <div
          style={{
            fontSize: 12,
            letterSpacing: 2,
            color: "var(--muted)",
            marginBottom: 6,
          }}
        >
          DEMO
        </div>
        <p style={{ fontSize: 16, lineHeight: 1.6 }}>
          This is a fictional lifter&rsquo;s medal collection, earned end
          to end so you can see the finished thing, no connection needed.
          The history is invented; the counting is exactly what your Hevy
          log would get.
        </p>
        <p style={{ marginTop: 14 }}>
          <a href="/oauth/start" className="btn btn-small">
            Connect Hevy, see yours
          </a>
        </p>
      </div>
      <CaseView data={data} fromDemo />
      <SiteFooter demoLink={false} />
    </main>
  );
}
