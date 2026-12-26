import Link from "next/link";
import { SiteFooter, TopBar } from "@/components/SiteChrome";

/**
 * Branded 404 (Q16): the framework default white page dropped visitors
 * out of the product. Same dark shell as the rest of the site, one line,
 * and two ways back in.
 */
export default function NotFound() {
  return (
    <main className="wrap" style={{ paddingBottom: 8 }}>
      <TopBar cta={false} bordered settings />
      <section style={{ padding: "48px 0 8px" }}>
        <h1 className="section-title">That page is not here.</h1>
        <p className="body-text">
          The link may be old, or the medal may not exist. Your medals are
          where you left them.
        </p>
        <div
          style={{
            marginTop: 24,
            display: "flex",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <Link href="/" className="btn">
            Back to the start
          </Link>
          <Link href="/album" className="btn-ghost">
            Open Your Medals
          </Link>
        </div>
      </section>
      <SiteFooter />
    </main>
  );
}
