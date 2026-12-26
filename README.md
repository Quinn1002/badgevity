# Badgevity

Medals for the training you have already done. Connect your Hevy account and
Badgevity counts the medals hidden in your workout history: tiered milestone
shields for days, streaks, volume, sets, reps and personal records, one-off
specials for moments like your first PR or a holiday session, and personal
finds dug out of your own past, like the day your lifetime volume crossed
50,000 kg.

Live: https://badgevity.vercel.app
A public demo with an invented training history lives at
https://badgevity.vercel.app/demo

## How it works

Badgevity connects to Hevy with OAuth, syncs your workouts, and runs a local,
deterministic rules engine over them. Detectors propose candidate medals from
patterns in your history. The frozen judging rules decide whether a medal was
earned, and every medal page shows the workout and the numbers behind it.
Nothing is written back to Hevy until you tap Pin it, which attaches the medal
image to the workout it came from.

No external AI model is involved, and your data is never used to train one.
AI proposes. Rules verify. You approve.

## Features

- 90 medals: 70 tiered Milestone shields across 14 families, plus 20 Special
  medals (first PR, night owl, comeback, holiday sessions and more)
- From Your History: personal milestones detected in your own data, each with
  its evidence on the medal page
- The Duel: a monthly card that pits you against your own best past month
- Pin it: attach a medal image to its source workout in Hevy
- Shareable poster and per-medal share images
- Reveal animation for medals earned since your last visit

## Tech

- Next.js 16 (App Router) and React 19, TypeScript
- Hevy OAuth 2.0 and the Hevy public API
- OAuth tokens sealed with AES-256-GCM and stored server side in Vercel Blob;
  the browser holds only an opaque session id
- Two-stage sync: newest workouts render first, full history backfills in the
  background, then incremental updates through the Hevy events feed

## Run locally

Prerequisites: Node.js 20 or newer.

1. Create an OAuth app in the Hevy Developer Portal
   (https://developers.hevy.com/apps). Set the Redirect URI to
   `http://localhost:3000/oauth/callback` for local development and note the
   Client ID and Client Secret.
2. Copy the environment template and fill in your credentials:

   ```bash
   cp .env.example .env.local
   ```

3. Install and start:

   ```bash
   npm install
   npm run dev
   ```

4. Open http://localhost:3000 and connect the Hevy account you want to test
   with.

## Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `HEVY_CLIENT_ID` | yes | OAuth app Client ID from the Hevy Developer Portal |
| `HEVY_CLIENT_SECRET` | yes | OAuth app Client Secret. Server only, never committed |
| `HEVY_REDIRECT_URI` | yes | Must match the portal value character for character |
| `HEVY_API_BASE` | no | Hevy API base URL override |
| `TOKEN_STORE` | no | Token store backend: `blob` on Vercel, `file` locally |
| `TOKEN_SEAL_SECRET` | no | Key material for sealing stored tokens (AES-256-GCM) |
| `BLOB_READ_WRITE_TOKEN` | no | Set automatically when a Vercel Blob store is linked |
| `TOKEN_STORE_PATH`, `SYNC_STORE_PATH`, `SESSION_STORE_PATH` | no | Local file paths for the file-backed stores |

The app requests a single Hevy scope, `modify-workout`, because Hevy offers no
read-only scope and Pin it needs to attach an image to a workout. Reads happen
on connect and on sync; the only write is the image attach you trigger
yourself.

## Project structure

| Path | What |
|---|---|
| `app/` | Routes: landing, `album` (Your Medals), `badge/[family]` detail pages, `demo`, `oauth` flow, `settings`, API routes |
| `components/` | Medal wall, hero medal with tap animation, reveal animator, Pin sheet, poster share, toasts |
| `lib/engine/` | The judging engine: PR rules, metrics, the medal catalog, history detectors, the Duel |
| `lib/hevy/` | OAuth token exchange and refresh, API client, two-stage sync |
| `lib/store/` | Sealed token store (Vercel Blob or local file), sync state, sessions |
| `public/badges/` | Medal artwork: Milestone shields and Special medals |
| `scripts/` | Smoke tests for sync and token storage |

## Privacy

- Tokens are sealed before storage and never reach the browser; disconnecting
  deletes the stored record.
- Workout data is used only to judge medals for the connected account.
- No analytics on workout content, no training of models on user data.
