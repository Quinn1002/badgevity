import type { Metadata } from "next";
import { SiteFooter, TopBar } from "@/components/SiteChrome";

export const metadata: Metadata = {
  title: "Privacy Policy, Badgevity",
  description:
    "What Badgevity collects from your Hevy account, where it is kept, and how to remove it.",
};

const CONTACT_EMAIL = "zzj031002.sidebusiness@gmail.com";

export default function PrivacyPage() {
  return (
    <main className="wrap" style={{ paddingBottom: 8 }}>
      <TopBar cta={false} bordered back={{ href: "/", label: "Home" }} />
      <div className="legal">
        <h1
          className="font-display"
          style={{ fontSize: 30, fontWeight: 900, margin: "24px 0 8px" }}
        >
          Privacy Policy
        </h1>
        <p className="small">Last updated: December 26, 2026</p>
        <p style={{ marginTop: 16 }}>
          Badgevity turns your Hevy training history into medals. This page
          says what data that takes, where it is kept, and how to remove it.
        </p>

        <h2>1. What we collect</h2>
        <p>
          When you connect Hevy, you authorize Badgevity through Hevy OAuth.
          Hevy offers a single authorization scope, called modify-workout.
          Connecting therefore lets Badgevity read your workout history and,
          only through the Pin it action described in section 3, add an image
          to a workout.
        </p>
        <p>We receive and store:</p>
        <ul>
          <li>
            Your Hevy tokens (an access token and a refresh token), which keep
            the connection working.
          </li>
          <li>Your Hevy username.</li>
          <li>Your workout history, read from Hevy so medals can be counted.</li>
          <li>
            A judging cache: the counted results (medal progress, earned
            medals, duel state) derived from that history, kept so the site
            does not recount everything on every visit.
          </li>
        </ul>
        <p>
          We do not ask for your Hevy password, and we never see it. Sign-in
          happens on Hevy&rsquo;s own authorization page.
        </p>

        <h2>2. Where it is stored</h2>
        <p>
          Tokens are encrypted before storage with AES-256-GCM and kept in a
          private server-side store. Your browser holds only a random session
          id in a cookie, never a token. The judging cache is kept in the same
          server-side storage, under a key derived from your account, not
          under your username.
        </p>

        <h2>3. How it is used</h2>
        <p>
          Your history is used for one thing: counting and showing your
          medals, and running the Duel against your past self.
        </p>
        <ul>
          <li>
            Your data is never used to train AI models. Badgevity calls no
            external AI model at all. The pattern medals and the Duel are
            produced by fixed rules running in the product itself.
          </li>
          <li>Your data is not sold, and it is not used for advertising.</li>
          <li>
            Nothing is written to your Hevy account except through Pin it.
            When you open Pin it, choose a workout, and tap to confirm, a
            medal image is added to that workout. Nothing is posted, added,
            or changed without that tap.
          </li>
        </ul>

        <h2>4. Disconnecting and deletion</h2>
        <p>
          You can disconnect at any time from Settings. Disconnecting deletes
          your stored tokens, deletes the judging cache, destroys your
          session, and clears the session cookies. After that, Badgevity
          cannot read your Hevy account unless you connect again.
        </p>

        <h2>5. Who we are</h2>
        <p>
          Badgevity is an independent project. It is not affiliated with Hevy,
          and it is not endorsed by Hevy.
        </p>

        <h2>6. Contact</h2>
        <p>
          For privacy questions or deletion requests, email{" "}
          <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
        </p>
      </div>
      <SiteFooter />
    </main>
  );
}
