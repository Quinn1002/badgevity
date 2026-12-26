import type { Metadata } from "next";
import { SiteFooter, TopBar } from "@/components/SiteChrome";

export const metadata: Metadata = {
  title: "Terms of Use, Badgevity",
  description:
    "The terms for using Badgevity, the medal collection counted from your Hevy history.",
};

const CONTACT_EMAIL = "zzj031002.sidebusiness@gmail.com";

export default function TermsPage() {
  return (
    <main className="wrap" style={{ paddingBottom: 8 }}>
      <TopBar cta={false} bordered back={{ href: "/", label: "Home" }} />
      <div className="legal">
        <h1
          className="font-display"
          style={{ fontSize: 30, fontWeight: 900, margin: "24px 0 8px" }}
        >
          Terms of Use
        </h1>
        <p className="small">Last updated: December 26, 2026</p>

        <h2>1. The service</h2>
        <p>
          Badgevity reads the Hevy history you authorize and presents it as a
          collection of medals. The service is provided as is, without
          warranties of any kind. It may change or close; if it closes, the
          disconnect and deletion behaviour in the Privacy Policy still
          applies to stored data.
        </p>

        <h2>2. Medals</h2>
        <p>
          Medals are counted from your Hevy data by fixed rules. If your Hevy
          history changes, your medal counts can change with it. Medals have
          no monetary value and cannot be transferred.
        </p>

        <h2>3. Pin it</h2>
        <p>
          Pin it is the only action that writes to your Hevy account. It adds
          a medal image to a workout you select, after you confirm. You are
          responsible for what you pin to your own workouts.
        </p>

        <h2>4. Your account</h2>
        <p>
          You connect through Hevy OAuth and can disconnect at any time from
          Settings. Disconnecting deletes your stored tokens and judging
          cache, as described in the Privacy Policy.
        </p>

        <h2>5. Independence</h2>
        <p>Badgevity is an independent project, not affiliated with Hevy.</p>

        <h2>6. Contact</h2>
        <p>
          Questions about these terms can be sent to{" "}
          <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
        </p>
      </div>
      <SiteFooter />
    </main>
  );
}
