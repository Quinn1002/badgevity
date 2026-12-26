import Link from "next/link";

/**
 * Shared chrome. The landing page uses the plain bar (wordmark + Connect
 * CTA). Interior pages pass `bordered` and get the hairline, a Settings
 * entry on the right, and — where a parent exists — the back row, so no
 * page opens with a bare text back link again.
 */
export function TopBar({
  cta = true,
  bordered = false,
  settings = false,
  back,
}: {
  cta?: boolean;
  bordered?: boolean;
  settings?: boolean;
  back?: { href: string; label: string };
}) {
  return (
    <header className={bordered ? "topbar-bordered" : undefined}>
      <div className="topbar">
        <Link href="/" className="wordmark" aria-label="Badgevity">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/wordmark-white.png"
            alt="Badgevity"
            className="wordmark-img"
            width={164}
            height={26}
          />
        </Link>
        <div className="topbar-right">
          {settings ? (
            <Link href="/settings" className="topbar-link">
              Settings
            </Link>
          ) : null}
          {cta ? (
            <a href="/oauth/start" className="btn btn-small">
              Connect Hevy
            </a>
          ) : null}
        </div>
      </div>
      {back ? (
        <div className="back-row">
          <Link href={back.href} className="back-link">
            <svg
              width="9"
              height="15"
              viewBox="0 0 9 15"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M7.5 1.5 1.5 7.5l6 6"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            {back.label}
          </Link>
        </div>
      ) : null}
    </header>
  );
}

/**
 * Forward chevron for action links, drawn to match the back chevron above:
 * same viewBox, stroke weight and caps. Character arrows are banned in UI
 * copy (design lock, 2026-12-25) — a link that needs a direction cue gets
 * this icon; the rest get none.
 */
export function ChevronRight() {
  return (
    <svg
      width="9"
      height="15"
      viewBox="0 0 9 15"
      fill="none"
      aria-hidden="true"
      style={{ flex: "none" }}
    >
      <path
        d="M1.5 1.5l6 6-6 6"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function SiteFooter({ demoLink = true }: { demoLink?: boolean }) {
  return (
    <footer className="footer">
      <div className="footer-links">
        <Link href="/album">Your Medals</Link>
        {/* R3-N3: on /demo itself the Demo Case link points at the page
            the visitor is already on; the page passes demoLink={false}. */}
        {demoLink ? <Link href="/demo">Demo Case</Link> : null}
        <Link href="/settings">Settings</Link>
        <Link href="/privacy">Privacy</Link>
        <Link href="/terms">Terms</Link>
        <span>Badgevity is an independent project, not affiliated with Hevy.</span>
      </div>
    </footer>
  );
}
