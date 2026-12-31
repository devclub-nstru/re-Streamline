# Streamline Development Change Log

This file records every meaningful technical and architectural change made to Streamline throughout development. It provides an evolving, verifiable record of the platform's implementation history, architectural decisions, validation results, known limitations, and next steps without requiring developers or AI agents to mine Git commit logs or lost conversational context.

## Guidelines for Maintaining This Log

- **Mandatory Update:** Every task that introduces a meaningful change (architecture, feature, bug fix, refactor, documentation, infrastructure, security, testing) must append an entry before concluding.
- **Reverse Chronological:** Always add the newest entry at the top under `## Change Entries`.
- **Honest Validation:** Record actual commands executed and their real outcomes. Never claim that checks passed or builds succeeded if they failed or were not run.
- **Distinguish States:** When documenting tasks, clearly separate existing repository state, changes made during the current task, and proposed future changes.
- **Trivial Edits Excluded:** Do not log formatting-only edits, typo fixes, or trivial single-line changes unless they alter functional contracts or system behavior.

---

## Change Entries

### 2026-12-28 — Sign in with Kael (OpenID Connect) replaces the password form

- **Type:** Feature / Security / Architecture (api, web, database, auth package, deployment config)
- **Status:** Implemented on branch `feat/kael-auth` and opened as a pull request. A Kael client (`kael_Fzyen2O3…`) is registered with the redirect URI `http://localhost:4001/auth/kael/callback`. Production still needs `${PUBLIC_URL}/api/auth/kael/callback` added on that client, plus `KAEL_CLIENT_ID` and `KAEL_CLIENT_SECRET` in `.env.production`.
- **Why:** the project moves from its own email/password sign-in to Kael (`https://kael.devclubxnst.com`, issuer `https://api.kael.devclubxnst.com`).
- **Architectural decision:** [`docs/decisions/0016-kael-oidc-sign-in.md`](../decisions/0016-kael-oidc-sign-in.md). The API acts as the confidential OIDC client: PKCE S256, `state` and `nonce`, server-side code exchange, and ID-token verification against Kael's JWKS. After that it issues StreamLine's existing session (access JWT plus rotating refresh cookie), so realtime, media auth and the sessions list are unchanged.
- **Changes made in this task:**
  - **Database:** migration `20261228120000_kael_oidc`. `users.kael_sub` added (unique, nullable); `users.password_hash` made nullable.
  - **`packages/auth`:** `createPkcePair`, `randomUrlToken`, `verifyOidcIdToken` (RS256, `typ: JWT`, issuer, audience, nonce, cached remote JWKS), and `sign/verifySuspensionTicket`. `verifyPassword` returns false for a null hash.
  - **API:**
    - New `modules/auth/kael.service.ts` and `kael.routes.ts`, mounted at `/auth`:
      - `GET /auth/kael/login`
      - `GET /auth/kael/callback`
      - `GET /auth/kael/suspension`
      - `POST /auth/kael/suspension/appeal`
    - Account linking, in order: by `kael_sub`, then by verified email (links an existing password account), then create a new account. New accounts respect paused sign-ups and staff invites, get a unique username, have no password, are email-verified, and record terms acceptance.
    - Suspended accounts get a 30-minute ticket cookie instead of a session, so the reason and appeal flow still works.
    - Callback failures redirect to `/login?error=<code>`.
    - `config.kael` reads `KAEL_ISSUER`, `KAEL_CLIENT_ID`, `KAEL_CLIENT_SECRET` and `KAEL_REDIRECT_URI`.
    - `authService` gained `clearExpiredSuspension`, `suspensionForUser` and `appealSuspensionForUser`.
    - OpenAPI documents the four routes.
  - **Web:**
    - `/login` and `/signup` now show one "Continue with Kael" button (new `components/auth/KaelSignIn.tsx`). Each page has a one-line note under the button. The age/Terms/Privacy text is a separate, smaller block below a divider. Callback errors are shown inline, and `next` is kept.
    - `SuspendedNotice` now appeals with the ticket instead of email and password.
    - `lib/api.ts` gained `kaelLoginUrl`, `kaelSuspension` and `kaelAppealSuspension`.
    - `auth.css` makes the link-styled button readable.
  - **Deployment/config:**
    - `.env.example` and `.env.production.example` document the Kael variables.
    - `docker-compose.prod.yml` requires `KAEL_CLIENT_ID` and `KAEL_CLIENT_SECRET`, and sets `KAEL_REDIRECT_URI=${PUBLIC_URL}/api/auth/kael/callback`.
    - The local, gitignored `.env` got empty Kael entries, with redirect `http://localhost:4001/auth/kael/callback`.
  - **Tests:** new `apps/api/tests/kael-auth.test.ts` runs against a local fake Kael (JWKS and token endpoint). It covers: account creation and cookies, a repeat sign-in by `sub`, linking by email, an unverified email, a bad state, `access_denied`, and the suspension ticket with an appeal. `jose` was added as an API devDependency.
- **Files changed:**
  - Database: `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261228120000_kael_oidc/migration.sql`
  - Auth package: `packages/auth/src/index.ts`
  - API:
    - `apps/api/src/app.ts`, `apps/api/src/config/env.ts`, `apps/api/src/openapi.ts`
    - `apps/api/src/modules/auth/{auth.service.ts,kael.service.ts,kael.routes.ts}`
    - `apps/api/tests/kael-auth.test.ts`, `apps/api/package.json`
  - Web:
    - `apps/web/src/app/{login,signup}/page.tsx`
    - `apps/web/src/components/auth/{KaelSignIn.tsx,SuspendedNotice.tsx}`
    - `apps/web/src/lib/api.ts`, `apps/web/src/styles/auth.css`
  - Config and lockfile: `.env.example`, `.env.production.example`, `docker-compose.prod.yml`, `pnpm-lock.yaml`
  - Docs: `docs/decisions/0016-kael-oidc-sign-in.md`, `docs/development/CHANGELOG.md`
- **Validation:**
  - Typecheck:
    - `apps/api`: `pnpm typecheck` passed.
    - `apps/web`: `tsc --noEmit` reports no errors in `src/`. It does still report errors in stale generated `.next/types` files for pages that moved before this task.
  - ESLint on the changed API, web and auth-package files: clean.
  - Tests:
    - `apps/api`: `pnpm test`, the full suite with the new file, gave **218/218 pass**.
    - `packages/auth`: `pnpm test` gave 13/13 pass.
  - Dev database: `prisma migrate deploy` applied the migration.
  - Manual check: the web app ran on :3317 and the API on :4001, with no Kael client set.
    - `/login` and `/signup` render the Kael button.
    - The button goes to `/auth/kael/login`, which redirects back to `/login?error=kael_unavailable`.
    - The page shows "Kael sign-in isn't configured on this server yet." and removes `error` from the URL.
  - Checks against the real Kael with the registered client:
    - `/auth/kael/login` → Kael's `/oidc/authorize` → redirected to Kael's `/login`. Client ID and redirect URI were accepted; an unknown client would render Kael's error page.
    - A bogus code sent to `/oidc/token` returned `invalid_grant`, not `invalid_client`, which confirms the secret.
    - The owner then completed a real sign-in on `http://localhost:3000` (web) and `:4001` (API) and reported that it works.
  - **Not run:** the production deploy.
- **Known limitations / follow-ups:**
  - Kael-only accounts have no password. Settings → change email, delete account and change password still ask for one, so they cannot be used by these accounts yet.
  - Signing out does not end the Kael session. There is no RP-initiated logout and no back-channel logout webhook yet.
  - The password endpoints (`/auth/login`, `/auth/signup`, forgot/reset password) still work at the API level. Tests and CLIs use them; the UI no longer links to them.
  - The leftover signup channel-preview CSS in `auth.css` is now unused.
  - The untracked `docker-compose.lan.yml` (LAN mode work in progress) does not pass the Kael variables yet.

### 2026-12-27 — Fix: admin "System health" showed Realtime chat as Down in production

- **Type:** Bug fix (deployment config)
- **Status:** Implemented on branch `fix/prod-realtime-health`.
- **Why:** On the production server, Admin → System health reported _Realtime chat: Down_ while chat worked. `apps/api/src/modules/admin/admin.service.ts` pings `${REALTIME_INTERNAL_URL || 'http://localhost:4002'}/health`. `docker-compose.prod.yml` never set `REALTIME_INTERNAL_URL` for `api`, so inside the API container it pinged itself on `localhost:4002`.
- **Changes made in this task:** `docker-compose.prod.yml`: `api` now sets `REALTIME_INTERNAL_URL: http://realtime:4002`.
- **Files changed:** `docker-compose.prod.yml`, `docs/development/CHANGELOG.md`.
- **Architectural decisions:** none.
- **Validation:**
  - Run on the production VM, from inside the `api` container:
    - `http://localhost:4002/health` → `ECONNREFUSED` (what the check used).
    - `http://realtime:4002/health` → `{"status":"ok","service":"realtime",…}`.
  - `docker compose -f docker-compose.prod.yml config` was run locally to check that the file parses.
  - Not run: the deploy itself. It happens after merge (pull, then recreate `api`).
- **Known limitations:** none.

### 2026-12-27 — UI completion: auth, watch and replay, Explore/Following/Notifications, admin, Studio leftovers, docs, 404, CSS cleanup

- **Type:** UI (web), email template (api), cleanup
- **Status:** Implemented in steps, one commit per step, on branch `Shikhar/ui-completion`. The branch is stacked on the local, unpushed `Shikhar/creator-studio` branch. Not pushed.
- **Why:** an audit of every route found pages still on the first-generation look: purple auth pages, the teal docs site and 404, and old-layout admin and Studio pages. It also found one notifications bug.
- **Changes made in this task:**
  1. **Bug:** staff-action notices (suspensions, ended streams, removed replays and meetings, cleared profiles) showed as _"Your recording '…' is ready"_. `lib/notifications.ts` now handles `PLATFORM_ACTION` and only uses the recording wording for `RECORDING_READY`.
  2. **Sign in / sign up ("multiview wall"):**
     - New `components/auth/AuthShell.tsx`. On the left, a tilted, slowly drifting wall of real broadcasts: live streams first (red tally), then popular replays, padded with placeholders on an empty install. It shows a live/replay count and pauses on hover; with reduced motion it doesn't move. The form sits on the right.
     - **Sign up:**
       - Asks for a **username** directly, suggested from the email until edited. Before, it was silently derived from a "name" field.
       - Adds a password strength meter and the paused-sign-ups notice.
       - A **preview of your channel card** (avatar, @handle, channel link, Go live) appears on the wall as you type.
     - **Log in:** the suspension flow is unchanged and restyled.
     - **Forgot / reset / verify** moved out of the app shell (`app/forgot-password`, `app/reset-password`, `app/verify-email`; same URLs) onto the same frame. `verify-email` brings its own `SessionProvider`.
     - `styles/auth.css` was rewritten on the design tokens, with light and dark. `AuthBrandingPanel` and `AuthCard` were removed.
     - **Emails** (`apps/api/src/lib/mailer.ts`): warm grey canvas, white card, ink button. The purple was removed.
  3. **Watch (live) and replay:** both now use the same info layout: title, channel row with Follow and actions, and a grey details box (live viewers with a pulsing dot, start time, peak, chips, description, quality). The side panel and chat get underline tabs. The "Watch the replay" button on the dark player is readable in light mode.
  4. **Explore, Following, Notifications:**
     - **Explore:**
       - Page header.
       - Category chips with icons and "N live" counts, replacing the dark tiles that duplicated Home's category tiles.
       - Tag filter row.
       - Live now and Past broadcasts as sections with empty states.
       - Data now comes through React Query.
     - **Following:** page header, sections, and a section-style "Channels you follow" rail.
     - **Notifications:**
       - Rebuilt with filters (All, Unread, Live, Your channel, From StreamLine) with counts.
       - Grouped by Today / Yesterday / This week / Earlier.
       - Type glyphs: avatar with a live ring or follower badge, film, gavel, an amber shield for staff actions.
       - Clicking an item marks it read and updates the bell.
  5. **Admin console:**
     - Dashboard, Reports, Users, User, Live streams, Appeals, Categories, Staff and Audit log now use the page header with an "Admin console" crumb.
     - One scoped CSS block (`.sl-app .sl-adm …`) converts panels, counters, filter tabs and tables to the design system.
     - Categories and Staff now render inside `.sl-adm`.
     - Audit lines no longer show empty quotes when the target name is unavailable (dashboard list).
  6. **Creator Studio:**
     - **Recordings:** page header, glance cards, underline tabs, toolbar and table card, matching Streams.
     - **Moderation:** page header and underline tabs. It reuses the admin block, so its panels, stats and tables match.
  7. **Docs, 404, error screen:**
     - **Docs home:** a large title, two "start here" cards with the first steps taken from each guide (the creator card is dark with a live dot), and grouped sections with each doc's first topics as deep links and its update date.
     - **Doc pages:** a 72ch reading column, a 52px title, lighter headings, a sticky "On this page" list with an active marker, card pager and a red reading-progress line.
     - The docs styles moved to the new `styles/docs.css`, now on the design tokens; the old docs block was removed from `app.css`.
     - **404:** an "Off air" screen.
     - **Root error boundary:** restyled.
  8. **CSS cleanup:**
     - A one-off PostCSS pass removed every rule whose selectors only target `sl-*` classes that no source file uses. It kept template-literal prefixes such as `sl-state-${…}` and library classes, and dropped emptied media queries and unused keyframes. Result: **696 rules removed, 316 unused classes**.
     - `app/globals.css` (the original dark landing-page stylesheet) went from 695 to 52 lines (a reset only). Its element rules leaked into the app:
       - `dl/dd` grid and monospace
       - `header` border
       - `label` margin
       - dark `input` backgrounds
       - teal links
     - Removed the unused Inter and Outfit fonts.
     - **Line counts:**
       - `app.css`: 10,935 → 6,292 lines.
       - All stylesheets: 18,608 → 15,267 lines, including the new auth, docs and page styles.
     - **Theme:** the "System" theme in Settings → Playback now works (`enableSystem` in `Providers`).
- **Validation:**
  - `pnpm typecheck` and `pnpm lint` pass in apps/web and apps/api. Prettier is clean on every changed file.
  - `pnpm test` (apps/web): 21 pass, 1 fail — the known `categories()` seed-data check.
  - **Flows (headless Chrome):**
    - Log-in validation, wrong password and success.
    - Sign-up with the suggested username creates the account and lands on Home. The test account was then deleted.
    - The forgot-password email checked in Mailpit.
    - The System theme follows `prefers-color-scheme` in both directions.
  - **Pixel comparison of the CSS cleanup:**
    - 48 full-page screenshots (36 pages, light, plus 12 in dark) before and after the cleanup, diffed with Pillow.
    - Every change was reviewed. Most came from data that changed between the runs (new audit entries, a replay removed by another staff member, notification counts).
    - The remaining changes are intended effects of removing the leaking globals: the settings shortcut list no longer has the global `dl` gaps, and toolbar labels lost a stray 6px margin. No page broke.
  - Screenshots of every redesigned page at 1440px, a 390px sign-up, and dark sign-in, docs and replay views.
- **Known limitations:**
  - The admin dashboard shows "Realtime chat: Down": the API's health check does not reach this worktree's realtime service. This is not caused by this work.
  - The `uiadmin` test account was demoted by another staff member. I promoted it only while taking admin screenshots, then set it back to `USER`.
  - The old token layers at the top of `app.css` (pre–design-system colours) are still there, because some remaining rules use variables only defined there. They need a careful pass of their own.
  - Not checked visually: the notification bell dropdown, profile menu, top-bar search results and the video player controls (unchanged by this work).

### 2026-12-23 — Creator Studio redesign, part 3: analytics

- **Type:** UI (web) and feature (client only; no API changes)
- **Status:** Implemented. Checked with screenshots and a CSV download. Branch `Shikhar/creator-studio`.
- **Changes made in this task:**
  - **Overview** (`studio/analytics/page.tsx`, rewritten):
    - Page header with a 7 days / 30 days / All time switch (30 days by default) and **Download CSV**: one row per day, then one row per stream.
    - **Metric tiles** (watch time, peak viewers, chat messages, new followers) select the chart. Each shows the change **vs the previous 7 or 30 days**, worked out from the all-time daily series (`GET /analytics/overview?range=all`, up to 365 days).
    - The chart uses the live accent.
    - **Audience and broadcasts:** unique viewers, average watch time, time live, reconnects.
    - **Insights:** best day, top stream, watch time per broadcast, chat per viewer, follower conversion.
    - **Streams in this period:** sortable columns, each stream's share of watch time as a bar, and links to the detail page.
  - **Stream detail** (`studio/analytics/[id]/page.tsx`, rewritten):
    - Header with links to All analytics, **Watch replay** (when a ready recording of the stream exists), Stream manager, and **CSV** (one row per minute).
    - Tiles: peak (with its time), unique viewers, watch time, chat.
    - Viewers-per-minute and chat-per-minute charts.
    - **Moments:** peak audience, busiest chat minute, new followers with the share of viewers.
    - **Connection:** drops and when they happened, average watch time.
  - **`components/studio/kit.tsx`:** `downloadCsv` (quotes fields when needed); `minutesText` shows "<1 min" for fractions.
  - **`styles/design-system.css`:** `.sl-range`, `.sl-metric`, `.sl-chart-card`, `.sl-sort`, `.sl-an-*`.
- **Validation:**
  - `pnpm typecheck` and `pnpm lint` pass; Prettier applied.
  - **Screenshots:** overview and detail (light, 1440px); overview in dark at 1024px.
  - **CSV:** the download in headless Chrome produced `streamline-analytics-30d.csv`, with the daily rows and the three test streams.
  - "Watch replay" appears on the stream that has a ready recording.
- **Known limitations:**
  - "Vs previous period" is not shown for All time.
  - Insights are worked out from the loaded range only.
  - The old analytics rules in `app.css` (`.sl-metric-tab*`, `.sl-chart-panel`, `.sl-analytics*`) are now unused.

### 2026-12-23 — Stream manager: chat fixed in this worktree, cleaner chat controls

- **Type:** Dev environment and UI (web)
- **Status:** Implemented. Checked with a two-account live chat test. Branch `Shikhar/creator-studio`.
- **Chat not working (cause and fix):**
  - The cause was the dev setup, not the code. The web app on :3100 connected to the realtime server on :4002, which belongs to the other worktree and only accepts its own frontend origin, so the Socket.IO handshake failed (400).
  - This worktree now runs its own realtime server on :4012 (`REALTIME_PORT=4012`, `FRONTEND_URL=http://localhost:3100`). `.env` sets `NEXT_PUBLIC_REALTIME_URL=http://localhost:4012`, and `next dev` was restarted with it.
- **Chat controls** (`components/studio/manager.tsx`, `.sl-mgr-chatctl`): the four wrapping pills are now one toolbar of four equal cells, each showing an icon, the name and the current state: Chat On/Off, Slow mode Off/N s, Followers Everyone/Only, Shield On/Off.
  - Slow mode opens a menu ("One message every…", Off/3/10/30/60 seconds) instead of a native select.
  - Tooltips explain each control; the "on" state is filled, and Chat off and Shield on are amber.
- **Chat column:** it now fits the first screen (`calc(100vh - 200px)`, 520–900px), so the message box is visible without scrolling.
- **Validation:**
  - `pnpm typecheck` and `pnpm lint` pass.
  - **Live test:** host `uidemo` went live; viewer `uidemo2` on the watch page sent "Hi from the audience!", which appeared in the stream manager. The host replied, and the viewer saw it. The stream was ended.
  - Screenshots of the toolbar and the slow-mode menu (light). The dark screenshot was blocked by the login rate limit.
- **Known limitations:** the chat message list itself (the shared `ChatPanel`, also used on the watch page) keeps its older look; it will be restyled with the watch page.

### 2026-12-23 — Creator Studio redesign, part 2: stream manager

- **Type:** UI (web), feature (client only; no API changes) and bug fix
- **Status:** Implemented. Checked with a real browser broadcast and screenshots. Branch `Shikhar/creator-studio`.
- **Changes made in this task:**
  - **`app/(platform)/studio/[id]/page.tsx`** (stream manager): new layout on the design-system patterns.
    - **Unchanged:** the broadcast logic (WHIP publishing, auto-reconnect, tab takeover and the "replaced" check, screen + camera compositing and audio mix, the audio-only republish, OBS key rotation).
    - **Header:** status, live clock, viewers, "Sharing your screen"; **Copy link**, Watch page, Go live / End stream.
    - **Stage:** Webcam / Streaming software switch; the preview with a "Preview: only you see this" or "Live · time" tag, the viewer count, the mic, camera and screen controls, and Reconnect camera. Alerts are restyled.
    - **New, working features:**
      - **Camera and microphone pickers**, switchable while live through `replaceTrack` (no reconnect). Disabled during a screen share.
      - **Mic level meter** on the preview (`MicMeter`, with its own render loop).
      - **This broadcast:** watching now with a live viewer chart, peak, unique viewers and watch time, chat messages and chatters, new followers. Polls `GET /analytics/streams/:id` every 20 s while live.
      - **Bitrate chart** in Stream health (the last 90 s of WebRTC stats) next to bitrate, frame rate, resolution, packet loss and the viewer qualities.
      - **Quick edit:** title and category saved with `PATCH /streams/:id` without leaving the manager, also while live.
      - **Chat controls** above the chat (`ChatControls`): chat on/off, slow mode (off/3/10/30/60 s), followers only, Shield Mode, using `/moderation/settings`.
    - **Stream details:** description, tags and facts, with a link to the full edit form.
    - **Encoder setup** (streaming software only) uses the new copy fields, with a link to Stream setup.
  - **New `components/studio/manager.tsx`:** `MicMeter`, `useDeviceList`, `useHistory`, `QuickEdit`, `ChatControls`.
  - **Bug fix in Stream setup** (`studio/setup/page.tsx`, from part 1): a new key was shown as the bare key, but OBS's stream-key field needs `username?user=publisher&pass=KEY` (as the stream manager uses). The field now shows that value, labelled "paste this into OBS".
  - **`styles/design-system.css`:** `.sl-mgr-*` styles (the prefix avoids the old `.sl-sm`/`.sl-sm-clock` in `app.css`). Single column below 1240px, with `minmax(0, 1fr)` columns so the device pickers cannot widen the page. Two-column session tiles on phones; the breadcrumb shows only the page name on phones.
- **Validation:**
  - `pnpm typecheck` and `pnpm lint` (apps/web) pass; Prettier applied.
  - **Real broadcast** (headless Chrome, fake camera) on "Friday Q&A with viewers": Go live; the session tiles, bitrate chart, 720p/20 fps and 720/480/360 qualities showed; Followers only on and off; quick edit changed the title (header updated) and changed it back; End stream showed Ended.
  - **Screenshots:** offline, camera preview with the device pickers and mic meter, live, Streaming software in dark, and 390px mobile.
  - **Fixed from the screenshots:** the page was wider than the screen on mobile (`1fr` grid columns); the chat-on icon.
  - **Not checked:** switching between two real cameras (headless has one fake device), screen share (headless cannot pick a screen), the chat controls with viewers present.
- **Known limitations:** the old stream-manager rules in `app.css` (`.sl-cr-*`, `.sl-cam-ph`, `.sl-sm-*`) are now unused (`.sl-cam-thumb`, `.sl-cam-screen` and `.sl-cr-chat` are still used); remove them in a cleanup.

### 2026-12-23 — Creator Studio redesign, part 1: shell, dashboard, streams, stream setup, stream form

- **Type:** UI (web) and feature (client only; no API changes)
- **Status:** Implemented. Checked with screenshots and scripted browser runs, including a real browser broadcast. Branch `Shikhar/creator-studio` (from `main` after PR #37).
- **Research and plan:** `docs/design/creator-studio-plan.md`.
  - It lists what each Studio page does today, checked against the running stack with a real WHIP broadcast (fake camera, 720/480/360 ladder, recording saved).
  - It covers the gaps compared with mainstream creator studios that today's API can serve, the later items that need backend work, and the order of work.
- **Changes made in this task:**
  - **Shell** (`components/shell/StudioShell.tsx`):
    - Two nav groups: Channel (Dashboard, Streams, Analytics, Recordings) and Community & setup (Moderation, the new Stream setup).
    - A breadcrumb in the top bar ("Creator Studio / page"); page titles live in the page header.
    - **Live banner** on every Studio page while a stream is live or starting: time live, viewers, and a Stream manager button. It is hidden on that stream's own manager and shares the `['streams','mine']` query.
  - **Dashboard** (`app/(platform)/studio/page.tsx`, rewritten):
    - **Last 30 days:** followers, watch time, peak viewers and chat, with sparklines and week-over-week trends from the overview's daily series. Sparklines are hidden when there is no data.
    - **Get ready for your next stream:** the soonest scheduled stream, otherwise the newest draft. A progress bar over the required details (description, category, thumbnail, tags) and the optional ones (start time, stream key), with a link to fix each, plus Go live.
    - **Latest stream** with its stats; **Your streams**.
    - **Side column:** Upcoming and **Recent activity** (new followers, replay ready, unban requests, from notifications). It stays in view while scrolling on wide screens. Latest replay and Shortcuts cards were tried and then removed at the user's request (they made the side column too long).
    - When the creator has no streams: three start tiles (create, setup, chat rules).
  - **Streams** (`studio/streams/page.tsx`): page header with Schedule and Create, underline tabs with counts, toolbar (search, sort), and the table in a card.
  - **Duplicate stream** (`components/app/streams.tsx`, `useDuplicateStream`): ⋯ menu → Duplicate creates a draft "Copy of …" with the same description, category, tags, visibility, language, 18+, paid promotion and replay setting, then opens its edit page. Custom thumbnails are not copied.
  - **New Stream setup page** (`studio/setup/page.tsx`):
    - Choose browser or streaming software.
    - Server URL with copy; stream key: create, or create a new one with a confirmation. A new key is shown once, in an amber box with show/hide and copy; afterwards only the prefix and the created/changed dates are shown.
    - Connect OBS in four steps.
    - Recommended encoder settings that match the ADR-0004 ladder: H.264 CBR 3,000–4,500 kbps, 2 s keyframes, 1280×720 30 fps, AAC 128–160 kbps at 48 kHz.
    - Troubleshooting answers (collapsible), and a link to the Going live guide.
  - **Create / edit stream form** (`components/studio/StreamDetailsForm.tsx`): page header, and each group (Details, Visibility, Audience, Replay & chat, Preview) as a grey section with a white card. Form logic is unchanged.
  - **Shared pieces:** `components/studio/kit.tsx` (`StatTile`, `Sparkline`, `Trend`, `minutesText`, `timeAgo`, `periodChange`). The Studio block in `styles/design-system.css` covers tiles, sparklines, readiness, lists, the list-page toolbar, tables in cards, setup and form styles, and restyled stream rows and state chips.
- **Validation:**
  - `pnpm typecheck` and `pnpm lint` (apps/web) pass; Prettier is clean.
  - **Real broadcast** (headless Chrome, fake camera) on test streams: Go live, health stats shown (720p, 21 fps, 720/480/360), End stream, recording ready.
  - **Live banner:** shown on the dashboard while live (timer and viewers).
  - **Stream key:** Create stream key shows the key once, hidden by default.
  - **Duplicate:** opened `/studio/streams/<new>/edit` with "Copy of Lo-fi study session".
  - **Screenshots:** dashboard, streams, setup and form in light; form in dark.
  - **Fixed from the screenshots:**
    - `.sl-studio` and `.sl-shortcuts` already existed in `app.css` (renamed to `.sl-studio-page` and `.sl-dash-links`).
    - A global `dl` grid broke the settings list.
    - Toggle labels were greyed out by the global `label` style.
- **Dev notes:**
  - The worktree had been switched to `Shikhar/admin-controls` by another session after PR #35 merged. My uncommitted Studio work moved to a new branch from `origin/main`, with upstream tracking removed so a push cannot reach `main`.
  - Regenerated Prisma and rebuilt `packages/*` for the admin-controls migration; the shared DB was already migrated.
  - Test data on `uidemo`: 4 streams (one scheduled, one duplicated draft), 2 short broadcasts with a replay, and a stream key.
- **Not done yet (next):** stream manager, analytics (and CSV export), recordings, moderation; mobile and dark checks for the dashboard, streams and setup.

### 2026-12-23 — Admin controls: replay takedowns, meetings, account controls, staff notes, feature switches

- **Type:** Feature (API, database, web)
- **Status:** Implemented and tested. Branch `Shikhar/admin-controls` (based on `main` after PR #36 merged); committed and opened as a PR.
- **Architecture decision:** [`docs/decisions/0015-admin-controls-takedowns-feature-switches.md`](../decisions/0015-admin-controls-takedowns-feature-switches.md).
- **Research:** compared what the console could do (ADR-0013) with every model and service in the API. Gaps found:
  - No staff action on replays; the creator could undo `published = false`.
  - No view of meetings.
  - No actions short of suspension.
  - No shared staff context.
  - Maintenance mode was the only platform lever.
- **Changes made in this task:**
  - **Database:** migration `20261223120000_admin_controls` (additive).
    - `platform_settings`: `streaming_enabled`, `meetings_enabled`, `replays_enabled`, `require_verified_email_to_live`, `max_live_meetings_per_host`.
    - `recordings`: `taken_down_at`, `takedown_category`, `takedown_reason`, `taken_down_by_id`.
    - New table `admin_notes`.
    - Applied to the shared dev database with `pnpm migrate:deploy`; the test database is migrated by the test runner.
  - **Types/validation:**
    - Settings fields; `PlatformStatus.features`; `RecordingDTO.takedown`.
    - `AdminUserDetail` gains `bannerUrl`, `links`, `streamKey` and `notes`.
    - `AdminNoteDTO`, `AdminRecordingDTO/Page`, `AdminMeetingDTO`, `PROFILE_RESET_FIELDS/LABELS`.
    - New `platformActionNotice` kinds: `replay_takedown`, `replay_restored`, `profile_reset`, `meeting_end`.
    - Schemas: `takedownSchema`, `profileResetSchema`, `adminNoteSchema`, `adminDeleteUserSchema`, `adminRecordingsQuerySchema`, `adminMeetingsQuerySchema`.
  - **API:**
    - New `modules/admin/admin.controls.ts` and routes.
      - Replays: `GET /admin/recordings` (search, status, sort incl. most reported, counts, storage); `POST /admin/recordings/:id/takedown|restore`; `POST /admin/recordings/:id/delete` (super admin).
      - Meetings: `GET /admin/meetings` (no invite codes); `POST /admin/meetings/:id/end`.
      - Users: `POST /admin/users/:id/reset-profile|revoke-stream-key|password-reset`; `POST /admin/users/:id/delete` (super admin, typed confirmation); `GET|POST /admin/users/:id/notes`; `DELETE /admin/notes/:id`.
      - All documented in `openapi.ts`.
    - Admins cannot use these controls on other staff.
    - Every action is audited, and the affected user is emailed and notified with the reason.
  - **Enforcement (staff exempt):**
    - `streamsService.goLive`: going-live pause and the verified-email rule; broadcasts already starting or live may reconnect.
    - `recordingsService.startForUser`: replays pause.
    - `meetingsService.create/join`: meetings pause and the per-host limit.
    - Takedowns are excluded from `canView`, public replay lists, channel stats and liked lists; re-publishing one returns `403 TAKEN_DOWN`.
    - `accountService.deleteAccount` now uses a shared `purgeAccount()`.
  - **Web:**
    - **New pages (on the design system):**
      - **Replays** (`/admin/recordings`): filter cards with counts, search, sort, a table with thumbnail, status, views, likes, open reports, size and date. Actions: Watch, Open creator, Remove (reason dialog), Restore, Delete permanently (super admin). Pagination.
      - **Meetings** (`/admin/meetings`): live, in-call and waiting totals; Live / Recently ended; End with a reason.
    - **Settings:** a new "Features & limits" tab (going live, verified email to go live, replays, meetings, meetings per host; pauses ask for confirmation) and a Features card in the overview.
    - **User page:** Account controls (clear profile content with a field picker, stream key status and revoke, send a password reset link, delete account) and Staff notes.
    - **Elsewhere:** dashboard flags for paused features; sidebar entries for Replays and Meetings; new audit-log wording.
    - **Creators see takedowns:** Studio shows "Removed by StreamLine" instead of the publish switch; the replay page shows the reason to the creator.
    - New generic `ReasonDialog` in `components/admin/shared.tsx`.
    - CSS: `.sl-adm2-*`, `.sl-adm-ctl`, `.sl-adm-notes`; `.sl-sg-table-wrap` is now `position: relative`, which fixes visually hidden table headers widening the page on mobile.
  - **Docs:** ADR-0015; `docs/product/MODERATION.md` next steps updated.
- **Validation:**
  - `pnpm typecheck` and `pnpm lint` pass in apps/api and apps/web; Prettier is clean on the changed files.
  - **New `apps/api/tests/admin-controls.test.ts` (12 tests, all pass):** settings validation and permissions; going-live pause (staff exempt); verified-email rule; replays pause; meetings pause and the per-host limit; meeting list without codes and ending; takedown hides the replay, blocks re-publish, then restore; permanent delete by super admin only; profile reset and the staff-target guard; stream key revoke and the password reset email; notes permissions; account deletion with typed confirmation.
  - **Full API suite:** 214 tests pass with `FRONTEND_URL=http://localhost:3000`. Without that override, the existing suites fail with `CSRF_ORIGIN_MISMATCH`, because this worktree's `.env` uses port 3100 and they hard-code 3000. The new test reads `config.frontendUrl`.
  - `pnpm test` (apps/web): 21 pass, 1 fail (the known `categories()` seed-data check). One earlier run also failed two signup tests because of the auth rate limit after many screenshot logins; they pass on re-run.
  - **Browser runs (headless Chrome, `uiadmin` and `uidemo`), against a test replay and a test meeting created for `uidemo`:**
    - Removed the replay with the reason dialog: the row shows "Removed" with reason and staff member; Studio shows "Removed by StreamLine".
    - Created a meeting as `uidemo` and ended it from Meetings.
    - Added a staff note.
    - Deleted the test replay permanently.
    - Checked the audit-log wording.
    - Screenshots of every new page at 1440px (light and dark) and 390px.
  - **Fixed from the screenshots:** section headings repeated the selected filter and the Live tab repeated the Live-now count; staff-note and profile-reset audit lines read badly without a target name; table overflow on mobile.
- **Known limitations:**
  - Clearing profile fields was not exercised in the browser, because `uidemo` has no avatar, bio or links.
  - Feature switches were not toggled in the shared dev database (covered by the API tests instead).
  - The "Most reported" sort ranks in memory over up to 1000 replays.
  - Admin pages other than Settings, Replays and Meetings still use the older panel look.
  - Not added (would need new infrastructure or decisions): platform-wide banned words (in the realtime service), broadcast notifications to all users, DMCA forms, a transparency report.
  - Test data left on `uidemo`: one staff note and one ended meeting.

### 2026-12-23 — UI redesign 5: channel page (/channel/<username>)

- **Type:** UI (web) and client-side features (no API changes)
- **Status:** Implemented. Checked with screenshots and scripted browser runs. Branch `Shikhar/channel-redesign` (from `main` after PR #35); committed and opened as a PR.
- **Changes made in this task:**
  - **Rebuilt `app/(platform)/(viewer)/channel/[username]/page.tsx`** on the design-system patterns; new `components/channel/parts.tsx` and `components/channel/ReplaysTab.tsx`.
  - **No more poster:** the large latest-replay hero is now a compact "Latest broadcast" (or "Live now") row: 360px thumbnail with title, views, date, category, description, Watch and peak viewers.
  - **Nothing shown twice** (the user's request):
    - Followers appear only in the header; views, likes, replays, hours streamed and join date only in About.
    - Bio, links and categories appear only in the About column (they were in both the header and the About tab).
    - On Home, the featured replay, "More replays" (6) and "Most watched" never repeat a replay (popular list is filtered by id).
    - The About and Upcoming tabs were removed: About is the right-hand column on Home, upcoming streams are a Home section. Replays tab is hidden when there are none.
    - Owner header drops Go live and Creator Studio (already in the top bar and sidebar).
  - **Header:** shorter banner (130–200px) with Add/Change banner for the owner, avatar overlapping the banner (red ring and Live tag when live, links to the stream), name, staff badge, @handle, followers, "Live now" or "Last live today / 3 days ago".
  - **Visitor actions:** Follow, live bell, Share (native share or copy), More menu (Copy link, Report, Block).
  - **Owner actions:** Customize channel, Share, More menu (View as a visitor, Copy link, Manage replays, Channel analytics).
  - **New features:**
    - **View as a visitor** preview for the owner, with an exit bar; the Liked tab follows the owner's real privacy setting while previewing.
    - **Set up your channel** checklist for the owner (photo, banner, bio, links, first broadcast) with progress; each step links to the matching settings group (uses the settings `#anchor` jump); can be hidden (localStorage `sl-ch-setup-hidden`).
    - **Coming up** section with date tiles; visitors get "Get notified" (follows, or turns the bell on); the owner gets Manage and edit links.
    - **Replays tab:** search with clear, sort (newest, most viewed, oldest), category chips from the channel's top categories, grid/list view (remembered in `sl-ch-view`), result count, Show more up to the API limit of 50 with an explanation after that.
    - **About column:** bio with Show more, numbers, "Streams about" chips that open the Replays tab filtered by that category (`?tab=replays&topic=<slug>`), links with host names.
  - **`styles/design-system.css`:** new "Channel" block (`.sl-chx-*`) and button support for `.sl-utabs`; overrides the global `dl/dd` grid and monospace styles from `globals.css` for the About numbers. Breakpoints at 1180px (About moves under the content, in columns) and 760px.
- **Validation:**
  - `pnpm typecheck`, `pnpm lint` (apps/web) pass; Prettier clean.
  - **Screenshots** (headless Chrome, `next dev` :3100, API :4011, signed in as `uidemo`): `/channel/shikhar` as a follower at 1440px light, 1100px, 390px, and the Replays tab in dark; `/channel/uidemo` as the owner (setup checklist) and in visitor preview.
  - **Scripted runs:** About category chip opens `?tab=replays&topic=education` with 1 result; list view; search "meow" gives 2 results; preview hides Liked (the test account's likes are private).
  - **Fixed from the screenshots:** the name overlapped the banner; avatar initials lost centering; global `dl` styles split the About numbers into a grid in a monospace font; the filter param `category` also changed the top-bar category picker (renamed to `topic`); the owner's empty state repeated the checklist's first-broadcast step.
  - Not checked: the live state (no one was live), and Get notified / bell / block clicks (they call existing endpoints unchanged).
- **Known limitations:**
  - The old `.sl-ch-*` rules in `app.css` are now unused and can be removed in a cleanup.
  - Replays beyond the first 50 are reachable only through search or category filters (API `limit` max is 50 and there is no offset).

### 2026-12-23 — UI redesign 4: account settings (/settings) and platform settings (/admin/settings)

- **Type:** UI (web) and small client-side features (no API changes)
- **Status:** Implemented. Checked with screenshots and scripted browser runs. Branch `Shikhar/UI-Redesign`, not committed.
- **Changes made in this task:**
  - **Layout taken from the user's reference screenshot, drawn with the design system:** page header (52px title, description, settings search on the right), underline tabs, a short lead for the tab, then groups with the title and description on the left and the controls on the right, separated by hairlines. Plain fields sit straight in the group; lists, switch rows and tables sit in a grey section holding a white card.
  - **New shared primitives in `components/settings/shared.tsx`:** `SettingsTabs`, `Group`, `Box`, `Row`, `Field` (with `hideLabel`), `FieldGrid`, `Choice` (radio row), `SaveBar`, `Switch` (now `role="switch"`), `Pill`, `fmtDate`. The old `Card` is gone. Admin settings uses the same primitives.
  - **New `components/settings/SettingsSearch.tsx`:** search box that finds a setting by name or keyword on any tab and jumps to it (scrolls the group into view and highlights it briefly; follows `#anchor` links on load). Keyboard: arrows, Enter, Escape. No `/` shortcut, because the viewer top-bar search already uses it.
  - **`/settings` tabs:** Profile (`/settings`), Account, Security, Notifications, Playback, Privacy & data, Channel. Existing URLs keep working; `/settings/account` now holds username/email/delete instead of the profile form.
    - **Profile** (new `ProfileSection.tsx`): photo, display name, bio, links. Client-side link checks (must start with http(s)://, needs a label) match the server's rules. A save bar sticks to the bottom while there are unsaved changes and offers Discard.
    - **Account:** username and email shown as rows with Change (inline forms unchanged), member since, account ID with Copy, and Delete account (moved here from Security, with Download data first).
    - **Security:** password form (two-column new/confirm, strength meter, Clear); devices as a table (This device first, then most recent), showing 5 with "Show all N". On mobile the table drops to one column.
    - **Notifications:** the in-app/email matrix is a table; channel bells list gains "Turn every bell On / Off" (one existing `setNotify` call per channel that needs to change).
    - **Playback:** theme as picture tiles; default quality as a radio list with descriptions; autoplay; shortcuts as a two-column key list.
    - **Privacy & data:** liked replays, watch history, blocked users as a table, data download.
    - **Channel:** link (Copy, Open), banner preview, stream key row (the new key shows in an amber box until copied), Studio links.
  - **`/admin/settings`** (`app/(platform)/admin/settings/page.tsx`): same header, search and tabs (`?tab=general|maintenance|announcement|legal`), plus a "glance" section with sign-ups, maintenance and announcement status that links to each tab. Minimum age and announcement tone are radio lists with what each option means; the announcement has a live preview, an end-time check (a past time disables Publish) and its own sticky bar (Remove banner, Discard, Publish/Update). Maintenance message and legal details use the save bar. Switches still save immediately, maintenance still asks for confirmation, and non-super-admins still get a read-only view.
  - **`styles/design-system.css`:** new "Settings" block (`.sl-utabs`, `.sl-sg*`, `.sl-sf*`, `.sl-sg-radio*`, `.sl-savebar`, `.sl-sg-pill`, `.sl-sg-table`, `.sl-theme-*`, `.sl-setsearch*`, `.sl-glance`) with 960px and 640px breakpoints and reduced-motion handling. Both settings pages use the full panel width: no page or column max-width; the text column and controls column share it 1 : 2.2 (follow-up after user feedback, checked at 1920px). Names avoid existing `app.css` classes (`.sl-choice`, `.sl-radio`, `.sl-pill` are already used elsewhere).
- **Validation:**
  - `pnpm typecheck`, `pnpm lint` (apps/web) pass; Prettier clean on the changed files.
  - `pnpm test` (apps/web): 21 pass, 1 fail — the same `categories() returns the seeded categories` data failure recorded in the previous entry.
  - **Screenshots** (headless Chrome, `next dev` :3100, API :4011): every `/settings` tab at 1440px light, Profile dirty state in dark, Security/Profile/Playback at 390px; every `/admin/settings` tab at 1440px light, Maintenance in dark, Legal at 390px.
  - **Scripted runs:** profile save bar appears, Discard resets, Save persists (bio saved, reloaded, then cleared again); default quality saved as 720p (localStorage updated) then set back to Auto; settings search "obs" + Enter opens `/settings/channel#stream-key`; Security "Show all" goes from 5 to 32 rows; password strength and mismatch messages; announcement preview and "Not published yet" bar (not published).
  - **Fixed from the screenshots:** existing `.sl-choice`/`.sl-pill` styles leaked into the new radio rows and pills (renamed); shortcut labels rendered in a monospace face; the Ends field sat lower than Link; tables widened the page on mobile; the verify-email banner overflowed at 390px; the `/` shortcut opened the top-bar search instead.
  - Not run: toggling sign-ups, maintenance, minimum age or publishing an announcement, because the dev database is shared with other worktrees; those handlers are unchanged apart from the layout.
- **Known limitations:**
  - Old settings styles in `app.css` (`.sl-settings-grid`, `.sl-settings-nav`, `.sl-set-*`, `.sl-notif-*`, `.sl-sessions`, `.sl-bells`, `.sl-shortcuts`, `.sl-adm-form`, `.sl-adm-preview`) are now unused and can be removed in a cleanup; `.sl-mset*` is still used by Studio moderation.
  - Other admin pages (dashboard, reports, users, etc.) still use the older `sl-dash-head`/`sl-panel` look with the new tokens; they need their own pass.
  - Test account `uiadmin` (SUPER_ADMIN, set directly in the shared dev database) was added for admin screenshots; delete it with `uidemo`/`uidemo2` when the redesign is finished.

### 2026-12-23 — UI redesign 4: in-call screen with new meeting features

- **Type:** UI (web) and feature (client only; no API changes)
- **Status:** Implemented. Checked in live two-person calls (headless Chrome, fake devices, the local LiveKit). Branch `Shikhar/UI-Redesign`, not committed.
- **Changes made in this task (`components/meet/Call.tsx`, rewritten; `styles/design-system.css` `.sl-call*`):**
  - **Look**, consistent with the lobby:
    - Open header: logo mark, title, live timer, people count, raised-hand count, Locked, "Private, not recorded", copyable code, Invite.
    - Dark rounded video tiles that keep 16:9. Grid tile size comes from the available space through a `ResizeObserver`.
    - The side panel holds grey sections with white cards, and switches between People, Chat and Details with segmented tabs.
    - Control dock: clock and title on the left; mic and camera (with device menus), present, raise hand, reactions, More and a red **Leave** in the centre; Details, People and Chat on the right.
  - **New features:**
    - **Raise hand:** sent on the `hand` data topic, never stored.
      - The tile gets an amber outline and a "Hand raised" badge; the header shows the count; others get a toast; people with raised hands go to the top of the People list.
      - People who join later get the current state.
      - The host can lower one hand or all hands. The person whose hand was lowered gets a toast.
      - Shortcut ⌘⇧H.
    - **Layouts** (More menu): Auto (grid, spotlight when someone presents), Grid, and Speaker (follows the last person who spoke). Pin still overrides.
    - **Hide my own tile** and **Only show people with video.**
    - **Full screen.**
    - **Settings dialog:** microphone, camera and speaker pickers (the speaker could not be changed during the call before), plus Mirror my video (saved with the lobby choice) and the two view options.
    - **Keyboard shortcuts dialog** (`?` or the More menu). New shortcuts: ⌘⇧C for chat and ⌘⇧P for people.
    - **Connection quality bars** on every tile, and "Your connection" in Details.
    - **Host:** Mute everyone (uses the existing mute endpoint for each person whose mic is on), and Lower all hands.
    - **Find someone** filter in People when more than 5 people are in the call.
    - **Chat:** messages from the same person within 3 minutes are grouped, links are clickable (new tab, `noopener`), there is an empty state, and your own messages sit on the right.
    - **Details tab:** meeting info (host, running time, how people join, who can present), invite link, code, Copy invitation and Share.
  - **Kept:** waiting-room toasts with Admit, Admit/Deny in People, host switches, mute and remove from a tile, pin, reactions, screen share (stops when the host disallows it), the "only one here" banner, the reconnecting banner, ⌘D/⌘E.
  - Toast action buttons use the primary colours (the "Open chat" button could not be read in dark mode).
- **Validation:**
  - `pnpm typecheck` passes; Prettier applied to the changed files.
  - `pnpm lint` fails with 3 errors, all in files from another session working in this worktree at the same time: `app/(platform)/admin/settings/page.tsx` and `components/settings/ProfileSection.tsx` use the `react-hooks/exhaustive-deps` rule, which is not configured. The files from this task pass lint.
  - **Live calls** (host `uidemo`, guest `uidemo2`, new meeting per run):
    - Guest Raise hand: host tile badge and outline, header "1 raised", toast, guest first in People.
    - Guest chat with a link rendered as `<a href=… target=_blank rel="noopener noreferrer">`; grouping and own-message style checked.
    - More menu: Speaker layout, Settings dialog, and the `?` shortcuts dialog.
    - Host **Mute everyone**: the guest's mic turned off.
    - Pin.
    - Screens checked in light and dark at 1440px, and at 390px.
  - **Fixed from the screenshots:**
    - Grid tiles stretched to full height.
    - A global `dl` style broke Details.
    - Unreadable toast action in dark mode.
    - On mobile the dock overflowed and Leave was off screen: the dock is now compact, and the screen-share and Details buttons are hidden at that width (Details is still reachable through the panel tabs).
  - Not checked: screen sharing (headless cannot pick a screen), three or more people, the waiting-room toast during a call, full screen (headless).
- **Known limitations:**
  - Raised hands are client state over data messages: if two hosts lower hands at the same moment, or messages are lost, a hand can stay visible until it is raised and lowered again.
  - The older `.sl-meet-*` call rules in `app.css` are now unused by the call screen (the shared `.sl-meet-room`, `.sl-meet-mirror`, `.sl-meet-start-audio` and the reaction picker are still used). Remove them in a cleanup.
  - Test-only helper scripts `apps/web/.app-shot.mjs` and `apps/web/.call.mjs` (untracked) were used for screenshots. Delete them before committing.

### 2026-12-23 — UI redesign 3: meeting lobby (/meet/<code>) with new setup features

- **Type:** UI (web) and feature (client only; no API changes)
- **Status:** Implemented. Checked with screenshots and scripted browser runs. Branch `Shikhar/UI-Redesign`, not committed.
- **Changes made in this task:**
  - **`components/meet/PreJoin.tsx`:** rebuilt on the design-system patterns from the Meetings page.
    - **Page header:** breadcrumb back to Meetings, the meeting name as the large title, host and creation time, a Locked pill, the description, and Edit (host) and Copy link actions.
    - **Two columns:**
      - Left: the camera preview with mic and camera controls, a name tag, a level meter and a quality tag; then "Check your setup" and "Sound and video".
      - Right (sticky): the join card (who is in the call, guest facts, Join / Ask to join, and mic and camera chips you can click); then, for the host, Asking to join, Invite people and Meeting settings, with End meeting as a row.
    - **New, working features** (saved in the existing `sl-meet-choices` localStorage entry):
      - **Microphone test:** records 4 s with `MediaRecorder` and plays it back on the chosen speaker.
      - **Video quality:** HD 720p or Standard 360p. Used for the preview and passed to LiveKit `videoCaptureDefaults.resolution`.
      - **Noise suppression, echo cancellation and automatic volume** switches. Used for the preview's `getUserMedia` and passed to LiveKit `audioCaptureDefaults`. Before this they were always on.
      - **Mirror my video:** applies to the lobby preview and to your own tile in the call (`Call.tsx` reads the saved choice).
      - **Connection check:** median round trip of four `GET /health` requests, shown as Good / Fair / Slow / Offline with the time in ms, plus Check again.
      - **Lighting check:** samples the preview's brightness every 1.5 s and warns when the picture is dark.
      - **Speaker card always shown.** Browsers that cannot switch output (no `setSinkId`) get an explanation, and the test sound still plays on the system speaker.
      - **Copy invitation:** copies the meeting name, link and code as text.
    - Unchanged: device pickers, ⌘D/⌘E shortcuts, permission errors with Try again, join requests (Admit / Deny / Admit all), host settings, the Edit dialog and the share dialog.
  - **`components/meet/MeetingRoom.tsx`:**
    - LiveKit room options take the quality and sound-processing choices from the lobby; `audioProcessing()` and `captureResolution()` are exported from `PreJoin`.
    - The old breadcrumb was removed; the lobby renders its own header.
  - **`styles/design-system.css`:**
    - `.sl-lobby*` styles.
    - Restyled waiting, warning and blocked/left/ended screens (`.sl-meet-center`).
    - The dark-mode switch knob uses `--primary-ink`, so it stays visible.
    - A breadcrumb back-link style.
    - Setup cards stack through a container query when the main column is under 600px.
    - Below 960px the page is one column: preview, then Join (and requests), then the setup. The preview height is capped at 56vh.
- **Validation:**
  - `pnpm typecheck` and `pnpm lint` (apps/web) pass; Prettier applied.
  - **Headless Chrome with fake camera and microphone**, as host (`uidemo`) and guest (`uidemo2`) on meeting `dzu-vojs-fdf`:
    - 1440px light and dark (host), guest view, 1100px, 390px mobile.
    - **Scripted run:**
      - Standard 360p made the preview 640×360 and saved `quality: 'sd'`.
      - Test microphone went "Recording…" then "Playing it back".
      - The Camera chip turned the camera off.
      - The guest's Ask to join appeared in the host's "Asking to join".
      - Deny showed the guest "You were not let in".
  - **Fixed from the screenshots:**
    - A global `label` style greyed out the switch labels.
    - Card footers wrapped to three lines.
    - On narrow screens the preview collapsed to zero width (`align-items: start`) and the Join card sat below all the setup.
  - **`pnpm test` (apps/web): 21 pass, 1 fail.** `categories() returns the seeded categories` expects at least 8 categories. The shared dev database now returns 6 (Gaming and Sports are gone; they were present earlier today), so this is a data change, not caused by this work.
  - Not checked in a real call: joining with 360p or with processing turned off reaching other participants (only one browser was in the call path), and the speaker choice for playback (headless).
  - 1280px (sidebar plus two columns) checked after the login rate limit (10 per 15 min, hit by the screenshot runs) reset: the setup cards stack through the container query and Join stays at the top right.
- **Known limitations:**
  - Background blur was not added. It needs `@livekit/track-processors`, a new dependency that has not been agreed.
  - The connection check measures the API, not the LiveKit media server.
  - In-call screens (`Call.tsx`) and `MeetingDialogs` keep their earlier look with the new tokens.
  - Test account `uidemo2` was added (delete with `uidemo` when the redesign is finished).

### 2026-12-23 — UI redesign 2: Meetings home (/meet)

- **Type:** UI (web)
- **Status:** Implemented. Checked with screenshots. Branch `Shikhar/UI-Redesign`, not committed.
- **Changes made in this task:**
  - **`components/meet/MeetingsHome.tsx`:** rebuilt on the design-system page patterns (the user said the old page looked AI-generated and the bottom-right panel was not useful).
    - **Removed:** the decorative call illustration (fake tiles, floating emoji, "Only people you let in" chip), the "Private · Invite only · Never recorded" kicker, the feature bullet row, and the "How it works" panel with its privacy note.
    - **Page header:** breadcrumb, large "Meetings" title, one line of description that keeps the useful facts (up to 20 people, only people you let in, nothing recorded), and the join-with-code box on the right.
    - **Start a meeting:** the three options that were hidden in the "New meeting" dropdown are now visible tiles: Start an instant meeting (primary), Create a meeting for later, Set up and start. They call the same `create` and `CustomizeDialog` flows as before.
    - **Happening now:** a grey section of white meeting cards, with status, flags, menu, description, host and start time, and a footer showing who is in the call, Invite and Open/Rejoin. Card actions are unchanged.
    - **Recent meetings:** a row list in a white card with Start again, and the same empty state.
    - No API or behaviour changes.
  - **`styles/design-system.css`:** reusable page patterns for the next pages.
    - `.sl-ph*`: page header.
    - `.sl-sec*`: grey section holding white cards, with a count, an empty state and `.sl-cols-2`/`.sl-cols-3`.
    - `.sl-opt*`: large option tile; on tablet widths it becomes a compact row.
    - `.sl-rowlist*`: rows in a card.
    - Meeting-specific `.sl-joinbox*` and `.sl-mcard*`.
  - The old `.sl-mh-*` rules in `app.css` remain, because `MeetingDialogs.tsx` still uses some of them. The page-level ones are now unused and can be removed in a later cleanup.
- **Validation:**
  - `pnpm typecheck` and `pnpm lint` (apps/web) pass; Prettier applied.
  - **Screenshots of `/meet`** as the test user, with one open meeting ("Design review") and one ended meeting ("Weekly sync") created through the API:
    - 1440px light and dark.
    - 1024px: the option tiles were tall and empty, so they became rows.
    - 390px: recent meeting titles were truncated, so they now wrap.
  - The New meeting / Create for later / Set up dialogs were not opened in this pass.
- **Known limitations:**
  - `MeetingDialogs` (customize and share) and the lobby and in-call screens still use their previous styling with the new tokens. They will be redesigned with the meeting room.
  - Test meetings "Design review" (open) and "Weekly sync" (ended) belong to the `uidemo` account.

### 2026-12-23 — UI redesign 1: design system, app shell and Home

- **Type:** UI (web)
- **Status:** Implemented. Checked with screenshots against the running dev stack. Branch `Shikhar/UI-Redesign`, not committed. First of a page-by-page rollout.
- **Changes made in this task:**
  - **New `apps/web/src/styles/design-system.css`** (v4 tokens and patterns from the approved preview, `docs/design/streamline-ui-preview.html`).
    - Loaded after `app.css` in `app/(platform)/layout.tsx`, so it overrides the older theme layers.
    - **Tokens:** a warm grey canvas, a white work panel, grey section cards holding white cards, warm neutral text, and dark-mode values for all of them.
    - **Primary action is ink:** `--primary` is near-black in light and near-white in dark.
    - **One accent:** `--live` (signal red) is used for live state, Go live, unread dots and the Create tag.
    - **Type and icons:** Geist is the app font; Lucide icons are 1.6 stroke.
    - Every page that is not redesigned yet still picks up the new colours, font and radii through the shared tokens.
  - **App shell** (`components/shell/parts.tsx`, `ViewerShell.tsx`, `StudioShell.tsx`, `AdminShell.tsx`):
    - **Layout:** the sidebar sits on the canvas, and the page is a white panel (22px radius).
    - **Brand row:** the StreamLine mark plus the `streamline` wordmark (no box), a small outlined area badge (Viewer: eye; Creator: clapperboard, red; Admin: shield or crown, amber) and a collapse button.
    - **Collapsible sidebar:** wide screens can switch to icons only, remembered in `localStorage` (`sl-side-collapsed`). Nav labels are wrapped in `.sl-nav-text` so they hide.
    - The viewer nav group has the label "Watch".
    - `GoLiveButton` uses the live accent (`sl-btn-live`) instead of the primary colour.
  - **Shared components restyled:**
    - Buttons: 10px radius.
    - Badges: sentence case, rounded.
    - Video cards: no lift on hover, an outline instead; titles clamp to two lines.
    - Section heads, top-bar search, the category picker and icon buttons.
  - **Home (Discover):**
    - Featured banner with a lighter, larger title and 44px buttons.
    - Category tiles are white tiles inside a grey section.
    - Restyled the replay grid, the empty state, the creator call to action and the first-run hero.
    - No content or behaviour changed.
- **Validation:**
  - `pnpm typecheck` and `pnpm lint` (apps/web) pass.
  - `pnpm test` (apps/web): 22 pass.
  - Prettier is clean on the changed files.
  - **Screenshots** (headless Chrome against `next dev` on :3100 and this worktree's API on :4011):
    - Home signed out and signed in (Following list filled), light and dark, full page.
    - Collapsed sidebar, light and dark.
    - 390px mobile.
    - Studio dashboard, to confirm the shared shell still works.
  - **Fixed from the screenshots:**
    - The area badge clashed with the admin Staff page's `.sl-role-badge`; renamed to `.sl-area-tag`.
    - Category tiles wrapped 7+1.
    - A missing divider before Creator Studio.
    - The avatar was hidden in the collapsed sidebar.
- **Dev setup notes:**
  - This worktree had no `.env`. I copied the `Streamline` worktree's file (gitignored) with `API_PORT=4011`, `NEXT_PUBLIC_API_URL=http://localhost:4011` and `FRONTEND_URL=http://localhost:3100`, because ports 3000 and 4001 are used by other running projects.
  - Built `packages/*` (`pnpm build`) and ran `pnpm db:generate`.
  - Created the test account `uidemo` (follows shikhar, piyush, prince_goswami) for screenshots; delete it when the redesign is finished.
- **Known limitations:**
  - No live stream was running, so the live banner, live badges and live channel grid were checked only in the preview.
  - The realtime socket on :4002 belongs to the other worktree and refuses this origin (chat and presence not checked).
  - Studio, Admin and all other pages only have the new tokens and shell so far; each gets its own redesign pass.
  - The preview's sidebar search was not added; the existing top-bar search stays, to avoid two search boxes.

### 2026-12-23 — UI redesign: standalone design preview

- **Type:** Design / documentation (no app code changed)
- **Status:** Draft for review. Nothing in `apps/web` changed yet; the design will be applied after sign-off. Not committed.
- **Changes made in this task:**
  - Added `docs/design/streamline-ui-preview.html`, a self-contained preview of the new UI, based on the reference screenshot the user supplied.
    - **Layout:** warm grey canvas, white rounded work panel, grey section cards holding white cards, breadcrumb + large page title + toolbar, underline tabs.
    - **Themes:** light and dark tokens. The Light / Dark / System theme picker works.
    - **Accent:** one accent, used only for live state, Go live, unread, focus and charts. Four candidates to switch between (signal red is the default), plus three typefaces (Geist, Inter, Onest).
    - **Screens:** design system, Home, Explore, Watch (player and chat), Settings (Account / Notifications / Playback), Creator Studio dashboard, Admin dashboard, Log in. All use real StreamLine copy from the current pages.
  - The preview loads Google Fonts and Lucide from a CDN, so it needs internet. These are not app dependencies.
  - **Revision (user feedback):**
    - Sidebar header: the boxed workspace card is replaced by the real StreamLine logo (the flowing-S paths from `apps/web/src/components/Logo.tsx`), the lowercase `streamline` wordmark in the chosen typeface, and a small outlined role badge: Viewer (eye), Creator (clapperboard, accent colour) or Admin (crown, amber). The collapse button stays.
    - The sidebar is 312px wide; when collapsed, only the logo shows.
    - The log-in page uses the same logo.
- **Validation:** Rendered with `puppeteer-core` and headless Chrome at 1440×900 in light and dark, and at 390px for mobile. Fixed the problems the screenshots showed: sidebar items shrinking, card grids wrapping 3+1, the login screen hidden behind the sidebar, label alignment, and player controls overflowing on mobile. No page errors. No app tests run because no app code changed.
- **Known limitations:**
  - Only desktop layouts are worked out. Mobile navigation still needs to be designed.
  - Channel, VOD, Meetings, Notifications, Studio sub-pages, the other admin pages and docs are not mocked yet; they will follow the same patterns.
  - The local dev server on port 3000 was serving a different project, so the current StreamLine UI was read from source, not screenshots.

### 2026-12-23 — Meeting lobby: setup check, host controls before joining, rename

- **Type:** Feature / UI (web), API change
- **Status:** Implemented. Checked with screenshots and API calls. Branch `feat/meetings`, not committed.
- **Changes made in this task:**
  - **API:**
    - `PATCH /meetings/:code` also accepts `title` (1–80) and `description` (≤500; empty or `null` clears it). See `updateMeetingSchema` in `packages/validation`.
    - OpenAPI updated; new test "the host renames a meeting and clears its description".
  - **Lobby** (`components/meet/PreJoin.tsx`):
    - **Check your setup:**
      - Microphone, camera and speaker cards, each with a status (Working / Off / Starting… / Not working) and a microphone level bar.
      - Speaker picker with **Play test sound**, shown only where the browser can switch outputs (`setSinkId`). The chosen speaker is passed to LiveKit as `audioOutput` (`MeetingRoom.tsx`).
      - A level indicator on the preview; ⌘D/⌘E shortcuts in the lobby, with tooltips; **Try again** after a camera/mic error; a "You will join with microphone on · camera on" line.
    - **Host, before joining:**
      - **Asking to join** list with Admit / Deny / Admit all, polled every 3 s.
      - Full invite link with Copy and the share sheet, plus the code.
      - **Settings** switches: waiting room, lock, everyone can present. They save at once.
      - **End meeting for everyone**, with confirmation.
      - **Edit** (pencil) dialog for the name and description.
    - **Guests** see what to expect: "The host lets you in" or "You join straight away", whether they can present, and Locked.
- **Validation:**
  - `apps/api`: meetings and OpenAPI tests 26 passed; typecheck and lint pass.
  - `packages/validation` rebuilt (`pnpm build`).
  - `apps/web`: typecheck, lint and `pnpm test` (22) pass. The earlier rate-limited signup test passes again.
  - **Against the running dev stack (LAN edge):**
    - Renaming returned 200.
    - A guest's "Ask to join" appeared in the host's lobby, and **Admit** put the guest into the call.
    - The Lock switch saved (`locked: true` read back).
    - The Edit dialog opened.
  - Screenshots: host and guest lobby, Edit dialog. They showed device cards out of line, caused by `globals.css` `label { margin-bottom }` and grid row stretch; fixed with `align-content: start` and a margin reset.
  - Test accounts deleted.
- **Known limitations:**
  - The test sound was not heard (headless).
  - Speaker choice is not offered in Safari/Firefox, where `setSinkId` is missing.
  - The host can admit people before joining, so a guest may wait alone in the call until the host joins.

### 2026-12-23 — In-call screen in Streamline's style

- **Type:** UI (web)
- **Status:** Implemented. Checked with screenshots. Branch `feat/meetings`, not committed.
- **Changes made in this task** (`components/meet/Call.tsx`, `styles/app.css`):
  - The call still covers the whole window. It now follows the app's light/dark theme on the app frame background; only the video tiles and the lobby preview stay dark.
  - **Header card:** StreamLine mark, title, live dot with timer and people count, Locked; "Private · not recorded" pill; the code with copy; an **Invite** button that opens the share sheet.
  - **Controls:** a rounded dock card. Mic and camera buttons use the theme's soft grey; leave stays red.
  - **Side panels:** People and Chat are app cards (radius 22).
  - **"You are the only one here":** a single-row card with Copy link and Share.
  - Toasts are offset to sit above the dock.
  - Phone width: smaller padding; the code and privacy pill are hidden.
- **Validation:**
  - `apps/web`: typecheck and lint pass.
  - `pnpm test` in `apps/web`: 21 passed, 1 failed. The failing suite ("Frontend Signup Submission") signs up against the running dev API and got 429 "Too many authentication attempts": the signup rate limit, used up by this task's screenshot accounts. It is not caused by the change. Not re-run after the 15-minute window.
  - **Screenshots** (two headless Chrome instances, fake cameras, LAN edge): host alone (dark); two people with People panel (dark); guest with Chat open (light).
  - The first light-theme pass showed dark tile name labels on dark video; fixed by giving video surfaces their own text colour.
  - Test accounts deleted.
- **Known limitations:** phone-width call and screen-share spotlight were not re-screenshotted after the restyle.

### 2026-12-23 — Meeting lobby in the app layout; call uses the app's dark palette

- **Type:** UI (web), small API change
- **Status:** Implemented. Checked with screenshots through the LAN edge. Branch `feat/meetings`, not committed.
- **Changes made in this task:**
  - **Route:** `/meet/<code>` moved from `app/(platform)/meet/[code]` to `app/(platform)/(viewer)/meet/[code]`.
    - The lobby, waiting and ended screens now use the normal sidebar and top bar.
    - Only the call itself still covers the whole window.
  - **Lobby** (`PreJoin.tsx`, `MeetingRoom.tsx`), built from app cards and tokens, follows the light/dark theme:
    - Breadcrumb (Meetings / title).
    - Preview card: name chip, mic and camera buttons, microphone and camera pickers, mic level bars.
    - Side card:
      - "Private meeting" pill, title, host and description;
      - who is in the call, with avatars when allowed;
      - settings chips (waiting room, presenting, locked);
      - a full-width Join/Ask to join button and the waiting state;
      - for the host: Invite people (code, Copy link, share sheet); a privacy line.
  - **Other screens:** the ended, refused and disconnected screens are cards in the app layout.
  - **Call colours:** now the app's neutral dark (`#141416` / `#1d1d20`) instead of the bluish `#0b0b12`.
  - **API:** `GET /meetings/:code` includes `people` (who is in the call) only for the host and admitted guests. Anyone else with the link still sees only the count.
- **Validation:**
  - `apps/api`: meetings and OpenAPI tests 25 passed (the home test now also checks `people` on `GET /meetings/:code` for admitted and waiting users); lint passes.
  - `apps/web`: typecheck, lint and `pnpm test` (22) pass.
  - The first typecheck failed on stale generated route types for the old path in `.next-dev/types` and `.next/types`. Removing those two generated folders fixed it.
  - **Screenshots** (headless Chrome, fake camera, `https://10.7.1.208:8443`, 3 test accounts, deleted afterwards):
    - host lobby, dark and light, with an admitted friend in the call;
    - waiting guest (count only, then "Asking to join…");
    - in-call view;
    - "meeting has ended" card.
- **Known limitations:**
  - While in a call, the app shell still sits under the full-window call. Its keyboard shortcuts (such as ⌘K search) may still fire; not tested.
  - The phone layout of the lobby was not screenshotted.

### 2026-12-23 — Meetings home (`/meet`) redesign; room uses the app's teal accent

- **Type:** Feature / UI (web), API change
- **Status:**
  - Implemented and checked in headless Chrome through the LAN edge (dark, light, phone width, menu and both dialogs).
  - Branch `feat/meetings`, not committed.
- **Changes made in this task:**
  - **API:**
    - `GET /meetings` now returns `{ hosted, joined, recent }` instead of `{ meetings }`:
      - `joined`: live meetings you were admitted to;
      - `recent`: your meetings that ended in the last 30 days, up to 6.
    - Live entries include `people`: up to 6 people in the call, looked up from LiveKit.
    - New type `MeetingHome`; `MeetingDTO.people` is optional. OpenAPI updated.
  - **Web:** `components/meet/MeetingsHome.tsx` and `components/meet/MeetingDialogs.tsx` replace the old form page.
    - Hero with an illustrated call and the **New meeting** menu (instant / for later / set up and start).
    - Join box that turns a pasted link into its code.
    - **Happening now** cards: live first; status, flags, avatars, Invite, Open/Rejoin; host menu with lock, waiting room and end.
    - **Recent meetings** with Start again; How it works; privacy note.
    - Set-up dialog. Share sheet with Copy, the code, Share…, WhatsApp, Email, Copy invitation, Join now.
    - New helpers `timeAgo` and `instantTitle` in `lib/meetings.ts`.
  - **Room colours:** the meeting room's purple (`#7c6bff`) was replaced by the app's teal tokens (primary, speaking outline, active buttons, badges).
  - Docs: `docs/product/FEATURES.md`.
- **Validation:**
  - `apps/api`: meetings and OpenAPI tests 25 passed. New test: `joined` with people in the call; people still waiting do not see it; `recent` after ending.
  - `apps/api`: `pnpm typecheck` and `pnpm lint` pass.
  - `apps/web`: `pnpm test` 22 passed (new `timeAgo` and `instantTitle` test); typecheck and lint pass.
  - **Screenshots** (headless Chrome, `https://10.7.1.208:8443`; a second browser joined one meeting through LiveKit so its card showed who was in the call): 1440×900 dark and light, 400 px wide, New meeting menu, set-up dialog, share sheet.
    - First pass found three things, all fixed: the 🎉 overlapped the meeting code in the hero picture; two cards left an empty third column; empty meetings were listed before live ones.
  - The two test accounts were deleted afterwards.
  - Follow-up: the page was capped at 1240 px, which left the right side empty on wide screens. The cap is removed; only the hero picture is limited (640 px). Checked with a 1900 px wide screenshot, and the test account was deleted.
- **Known limitations / not tested:**
  - The meeting room after the colour change was not screenshotted; only colour tokens changed.
  - WhatsApp and Email open links built by the app; real sending was not tried. Share… appears only where the browser supports `navigator.share`.
  - "Recent" lists ended meetings from the host's own `Meeting` rows. No new data is stored, but ended meetings are now shown back to their host.

### 2026-12-22 — Meetings: private, invite-only video rooms (LiveKit)

- **Type:** Feature / Architecture (new media service) / Infrastructure
- **Status:**
  - Implemented. Tested end to end in headless Chrome (two separate browsers, fake devices), plus a 20-person load test on the SFU.
  - Branch `feat/studio-screen-share`, not committed.
- **Decision:** [ADR-0014](../decisions/0014-private-meeting-rooms-livekit.md).
  - A LiveKit SFU (`livekit/livekit-server:v1.14`) runs as its own service, separate from the broadcast pipeline (MediaMTX → transcoder → HLS), which is not touched.
  - Reason: HLS gives about 6 s of delay and is one-way. Calls need under a second and many-to-many media.
  - Alternatives in the ADR: MediaMTX WHEP only, mediasoup, a P2P mesh, hosted services.
  - No Egress is deployed, so nothing is recorded. Chat uses LiveKit data messages and is not stored.
- **Changes made in this task:**
  - **Database:**
    - `Meeting` and `MeetingParticipant` with their enums. Migration `20261222180000_meetings`.
    - Participant rows are deleted when a meeting ends.
  - **API** (`apps/api/src/modules/meetings/`), all routes require sign-in:
    - `/meetings`: start and list.
    - `/meetings/:code`: read; `PATCH` for waiting room, lock and guest screen sharing.
    - `/meetings/:code/join`: ask to join, which returns a LiveKit token once admitted (polled while waiting); `DELETE` withdraws the request.
    - `/requests`: list, admit, deny, admit all.
    - `/participants/:id/mute` and `/participants/:id/remove`.
    - `/end`.
  - **Webhook** `/internal/meetings/livekit`, signed by LiveKit:
    - `room_finished` ends the meeting.
    - `participant_joined` disconnects anyone not admitted, such as a cached token after removal.
  - **API rules:**
    - Codes look like `abc-defg-hij` (about 47 bits).
    - Up to 3 live meetings per host. 20 people per meeting; the host always gets in.
    - Meetings end after 24 h.
    - A waiting request drops off the host's list 20 s after its waiting screen stops asking.
    - The LiveKit server API sits behind a `MeetingRtc` interface, so tests use a fake.
  - **Config:** `LIVEKIT_API_URL`, `LIVEKIT_PUBLIC_URL` (empty means the same origin, through the edge `/rtc`), `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` (required in production).
  - **OpenAPI:** documents the new routes, a `Meetings` tag, and the `Meeting` and `MeetingPerson` schemas.
  - **Web:**
    - Sidebar entry **Meetings**.
    - `/meet`: start form (name, description, waiting room, guest screen sharing), join by link or code, your live meetings.
    - `/meet/[code]`: full window. Lobby with camera preview, mic level meter, device pickers, and Join / Ask to join. Waiting screen.
    - In the call:
      - grid, or a spotlight while someone presents;
      - pin, speaking outline, mic, camera and device menus;
      - screen share with sound, reactions;
      - People and Chat panels; ⌘/Ctrl+D and ⌘/Ctrl+E shortcuts.
    - Host controls: admit or deny (toast or panel), mute, remove, lock, toggle the waiting room and guest screen sharing, end for everyone.
    - Screens for removed, denied, locked, full, ended, left/rejoin and disconnected.
    - In a call, toasts sit above the control bar.
    - Login and signup honour `?next=` (same-site paths only), so invite links survive signing in.
    - New files: `components/meet/{MeetingRoom,PreJoin,Call}.tsx`, `lib/meetings.ts`. Styles in `styles/app.css`. The room is always dark.
    - Client settings: simulcast (180p/360p/720p), adaptive stream, dynacast, DTX/RED audio, 1080p15 screen share.
  - **Infrastructure:**
    - `docker-compose.yml`: `livekit` service (7880 signalling, 7881/tcp and 7882/udp media; webhook to the host API).
    - `docker-compose.prod.yml`: `livekit` service and API env. Caddy `/rtc*` → `livekit:7880`.
    - LAN mode: the overlay advertises `LAN_HOST`, `Caddyfile.lan` routes `/rtc*`, `lan.sh` sets `LIVEKIT_PUBLIC_URL=` and `down` restores LiveKit.
    - `.env.example` and `.env.production.example` updated.
  - **Dependencies:** `livekit-server-sdk` 2.21 (API); `livekit-client` 2.26 and `@livekit/components-react` 2.9 (web).
  - **Docs:**
    - ADR-0014.
    - `docs/product/FEATURES.md` (section 16a, plus follow-ups under "Not built yet").
    - `docs/deployment/DEPLOYMENT.md` (service and ports; table re-aligned by Prettier).
    - `docs/development/LAN_MODE.md`.
- **Validation:**
  - `apps/api`:
    - `pnpm test`: 200 passed, 0 failed, including the new `tests/meetings.test.ts` (20 tests: waiting room, deny, withdraw, stale requests, admit all, lock, no waiting room, screen-share permission pushed to connected guests, remove and rejoin refused, full, LiveKit down → 503, end, 24 h expiry, webhook signature, room_finished, unadmitted join kicked).
    - `pnpm typecheck` and `pnpm lint` pass.
  - `apps/web`:
    - `pnpm test`: 21 passed (new `tests/meetings.test.ts`: code parsing, LiveKit URL, grid columns, `next=` safety).
    - `pnpm typecheck`, `pnpm lint` and `pnpm build` pass. `/meet` is 153 kB and `/meet/[code]` 351 kB first load; LiveKit is loaded only on the room page.
  - **End to end** (`pnpm dev` stack: API 4001, web 3001, LiveKit 1.14.1 in Docker; two separate headless Chrome instances with fake camera and mic):
    - The host started a meeting from the form and joined.
    - The guest opened the link and asked to join. The host got the "wants to join" toast and clicked Admit; the guest was in the call 0.65–0.79 s later.
    - Both saw two playing tiles.
    - WebRTC stats on localhost: RTT 1 ms; video jitter buffer 7–9 ms; audio jitter buffer 30–43 ms; simulcast layers q/h/f = 320×180 / 640×360 / 1280×720 sent; 640×360 received at 19–20 fps.
    - Chat and a reaction reached the host.
    - The guest's screen share showed as the host's spotlight.
    - The host turned off guest screen sharing, and the guest's button became disabled.
    - Muting set the guest's mic to off. Removing showed "You were removed".
    - Ending for everyone showed "This meeting has ended" and closed the room.
  - **First run found two UI bugs, now fixed:** the chat toast covered the People and Chat buttons, and with two people the tiles stuck to the top instead of being centred.
  - **Load test** (`lk perf load-test`, LiveKit CLI 3.0.2, same machine, 40 s):
    - 20 video publishers (simulcast) and 20 subscribers on a 5×5 layout.
    - 400/400 tracks received, 0% packet loss, 4.2 Mbps average per subscriber (84 Mbps total).
    - With the default "speaker" layout: 120/400 tracks (6 each, as designed), 0% loss.
  - **Cleanup:** the test accounts (7) and the load-test room were removed from the dev database and LiveKit. `docker compose -f docker-compose.prod.yml config` reports only the missing required variables of the example file.
- **Notes:**
  - `prisma migrate dev` wanted to reset the dev database (drift unrelated to this change). The migration was generated with `prisma migrate diff` from the committed schema instead, then applied with `migrate deploy`. Nothing was reset.
  - A second `next dev` (port 3005) shares `.next-dev` with the running dev server and served the other server's chunks. Tests were moved to the existing dev stack.
- **Manual check by the creator (2026-12-23):** a real meeting with 5 people worked. The creator reported this; no browsers, networks or numbers were recorded.
- **Known limitations / not tested:**
  - Beyond the creator's 5-person check: Safari, Firefox, mobile and a production deploy not confirmed. Calls with more than 5 real people were not tested.
  - The latency figures are from localhost. Over the internet, expect about 100–300 ms depending on distance; this was not measured.
  - No TURN server: a participant whose network blocks UDP 7882 and TCP 7881 cannot connect. Media is decrypted at the SFU (no end-to-end encryption). Both are follow-ups in the ADR.
  - The load test used synthetic clients, not 20 browsers. Client CPU with 20 decoded videos was not measured.
  - Host transfer, raise hand and scheduled meetings are not built. If the host leaves, the meeting continues and the host can rejoin.
  - Reactions and chat are only seen by people connected at that moment (by design: nothing is stored).

### 2026-12-22 — Studio: camera stays on screen for viewers while sharing, also with the tab in the background

- **Type:** Bug fix / Feature (web)
- **Status:**
  - Implemented and tested end to end in real Chrome with fake devices, including 5½ minutes with the Studio tab hidden.
  - Branch `feat/studio-screen-share`, not committed. Follows the entry below.
- **Problem reported:**
  - While sharing the whole screen, viewers saw the camera only while the creator was on the Studio page. What they had seen was the local "Only you see this" thumbnail captured inside the screen; the broadcast itself carried the screen alone.
  - Also open from the entry below: possible HLS stalls on still slides, and one `corrupt decoded frame` at the switch.
- **Changes made in this task:**
  - New `apps/web/src/lib/compositor.ts` (`ScreenCompositor`, `canComposite`, layout helpers). It composes the screen (fit, never stretched) plus a rounded 16:9 camera box in the bottom-right into one 1280×720, 30 fps track.
    - Built to keep running in hidden tabs, as call apps do: no `<canvas>` in the page, no `requestAnimationFrame`, no `captureStream`.
    - `MediaStreamTrackProcessor` reads frames from clones of the camera and screen tracks.
    - A Web Worker timer is the clock (worker timers are not throttled in background tabs).
    - Frames are drawn on an `OffscreenCanvas` and written to a `MediaStreamTrackGenerator`.
    - A turned-off camera disappears from the picture instead of showing a black box.
    - Chromium only. Other browsers keep the previous behaviour (screen only, local camera thumbnail), and the note under the preview says so.
  - `apps/web/src/app/(platform)/studio/[id]/page.tsx`:
    - When `canComposite()`, sharing sends the composed track (`replaceTrack`, no reconnect), and the preview shows exactly what viewers get.
    - Stop sharing swaps the camera back before stopping the compositor.
  - New `apps/web/tests/compositor.test.ts` (layout maths and feature check).
  - `docs/product/FEATURES.md` updated.
  - No ADR: client-side only, no new service or dependency (ADR-0001's browser Studio).
- **Validation:**
  - `pnpm test` in apps/web: 17 passed, 0 failed (one expected value in the new test was wrong at first, 158 vs 159 px, and was corrected). `pnpm typecheck`, `pnpm lint` and prettier pass.
  - End to end, twice. Headful Chrome 1280×720 fake camera published with the bundled `whip.ts` and `compositor.ts` to MediaMTX through the local API (load-test account, removed afterwards). The "screen" was a 1440×900 canvas drawn once: a still slide, whose track produces almost no frames. A second tab was then brought to the front (`visibilityState` = `hidden`).
    - Sent video, sampled from `getStats`:
      - camera only: 17–20 fps;
      - composed and visible: 29–30 fps;
      - composed and hidden, every 30 s for 60 s (run 1) and 330 s (run 2, past Chrome's 5-minute intensive-throttling point): 30.3 fps every time, 1280×720;
      - visible again: 30.3 fps.
    - One connection throughout (`connecting`, `connected`), 0 stall callbacks.
    - Transcoder: no `corrupt decoded frame` or other errors in either run.
    - Run 1 recording: 53 segments of 2.000 s, no discontinuities. A frame from about 60 s in (tab hidden) shows the slide letterboxed with the moving camera in the bottom-right corner (checked by eye).
- **Known limitations / not tested:**
  - Confirmed working by the creator in a real browser with a real screen share and camera (2026-12-22, manual check, no numbers recorded). Not tested in Safari or Firefox (fallback path).
  - The camera box has a fixed position and size; drag, resize, crop and layouts are the next step.
  - Output is capped at 1280×720 (the ladder's top rung), so text from a 1080p or larger screen is downscaled for viewers. The transcoder keeps the frame rate it probed at the start (the fake camera's 20 fps in the test), so 30 fps composed video can be reduced to that.
  - If the creator shares the whole screen while the Studio tab is visible, the preview appears inside itself (a mirror effect), as in other studio tools.

### 2026-12-22 — Studio: share your screen (with mic and tab sound); transcoder keeps the picture's shape

- **Type:** Feature (web) / Bug fix (transcoder)
- **Status:**
  - Implemented and tested through the real pipeline with an automated browser. The switch itself was simulated: Chrome automation on this Mac refuses `getDisplayMedia` with `NotReadableError`, so the Share screen button has not been clicked by a person yet.
  - Branch `feat/studio-screen-share`, not committed.
  - The `streamline-transcoder` dev image was rebuilt so the ladder change is running.
- **Step 1 of the Studio plan.** Camera and screen together (canvas compositor, layouts, scenes, starting-soon) is the next step. Research notes:
  - Twitch's browser beta (Dec 2026) is camera + mic + screen share only.
  - Google Meet-style apps keep working in background tabs because WebRTC encodes outside JavaScript timers. So this step sends the screen track directly, with no canvas, and a hidden Studio tab cannot freeze the video.
- **Changes made in this task:**
  - `apps/web/src/lib/whip.ts`:
    - `WhipPublisher.replaceTrack()` swaps the audio or video being sent with `RTCRtpSender.replaceTrack`, which needs no renegotiation (WHIP has none).
    - New `isDisplayTrack()` helper.
    - The video-stall watchdog now checks the track actually being sent (it used to check the original camera track), and ignores screen tracks: browsers only produce frames when a shared screen changes, so a still slide would have triggered reconnect loops.
  - `apps/web/src/app/(platform)/studio/[id]/page.tsx`:
    - **Share screen** toggle in the preview bar, hidden without `getDisplayMedia`. Capture is capped at 1920×1080 and 30 fps, with `contentHint = 'detail'`. Chrome/Edge options: `selfBrowserSurface: 'exclude'`, `surfaceSwitching: 'include'`, `systemAudio: 'include'`.
    - The screen replaces the camera while live, or before going live. Reconnects send the current source.
    - Tab/system sound is mixed with the mic in an `AudioContext` (created inside the click).
    - The browser's Stop sharing bar, switching to OBS mode, and leaving the page all end sharing cleanly; the camera is swapped back before the screen track stops.
    - Preview shows the screen unmirrored with `object-fit: contain`, a camera thumbnail ("Only you see this"), and a note that viewers see the screen.
  - `apps/web/src/components/app/Icon.tsx`: `screen` and `screenOff` icons. `apps/web/src/styles/app.css`: share styles.
  - `services/media/transcoder/src/ladder.ts`:
    - Each rung is now a fixed 16:9 frame (`fitFilter`: scale to fit, pad, `setsar=1`; `rungWidth` gives 1280/854/640).
    - Before this, a mid-stream size change (camera 1280×720 → screen 1440×900) was **stretched** to the first size, because x264 cannot change resolution. Measured: all segments 1280×720 with the picture squeezed.
    - Side effect: non-16:9 sources (4:3 or portrait cameras, OBS canvases) now get black bars instead of a narrower video.
  - Tests: `services/media/transcoder/tests/ladder.test.ts` (filter and widths).
  - Docs: `docs/product/FEATURES.md`, `docs/development/ROADMAP.md`. No ADR: this implements ADR-0001's planned `getDisplayMedia` source. The ladder framing change refines ADR-0004 without a new component.
- **Validation:**
  - Transcoder `npm test`: 32 passed, 0 failed. Typecheck and lint pass. Web `pnpm typecheck` and `pnpm lint` pass.
  - FFmpeg 9.1 with a file that switches 1280×720 → 1440×900:
    - Old ladder: every segment 1280×720 with the 16:10 picture stretched.
    - New ladder: camera segments fill the frame. Screen segments `cropdetect` 1152×720 at x=64 (bars), 768×480 for 480p. Exit 0, 6/6 segments per rung.
  - End to end, run twice. Headless Chrome with a fake camera published through the bundled `whip.ts` to MediaMTX via the local API (load-test account, removed afterwards). After 25 s, `replaceTrack` swapped to a 1440×900 canvas plus a mic+oscillator mix; 30 s later it swapped back.
    - Publisher: one connection (`connecting`, `connected`), 0 stall callbacks. Frames encoded rose throughout; frame size 1280×720 → 1440×900 → 1280×720.
    - Transcoder: one FFmpeg process the whole time (no restart at either switch).
    - Recording: 34 segments of 2.000 s, no discontinuities. With the rebuilt image, the screen part is letterboxed (frame checked by eye).
- **Known limitations / not tested:**
  - Not tested with a real Share screen click, in Safari or Firefox, or for long sessions with the Studio tab in the background.
  - Frames from a still screen: unmeasured, because automation could not capture a screen. If a browser sends no frames for longer than a segment, HLS could stall even though the watchdog no longer reconnects.
  - FFmpeg logs one `corrupt decoded frame` at the moment of the switch (seen in both runs): possibly a brief glitch for viewers, not yet looked at.
  - Viewers see the screen or the camera, never both. Camera overlay needs the compositor step.
  - Safari and Firefox cannot capture screen or tab sound (browser limitation).

### 2026-12-22 — Private media links: signed replays, one live folder per broadcast, shorter links (audit S5, S6)

- **Type:** Security / Streaming (API, transcoder, nginx origin, web)
- **Status:** Implemented and tested end to end locally (nginx origin recreated, transcoder rebuilt); awaiting the user's review.
- **S5 — replays were unauthenticated:**
  - **Cause:** `/vod/<recordingId>/…` was proxied straight to object storage, so hidden or private replays stayed playable by anyone holding the URL.
  - **Fix:**
    - Replays are served only through `/vod/<expires>/<sig>/<recordingId>/…` (nginx `secure_link`, signature over `<expires>/vod/<recordingId>`), and the unsigned route is removed.
    - `RecordingDTO.playbackUrl` is signed by `signedVodPath`, and the API only returns it to viewers allowed to watch.
    - The replay page fetches a fresh link on 403/410 and continues at the same position.
- **S6 — a live link worked for the channel's next (private) broadcast for 6–7 hours:**
  - **Cause:** the signature covered the channel's folder (`/hls/<username>/`), which every broadcast shared.
  - **Fix:**
    - Each broadcast writes to its own folder, `<username>.<streamId>`. The transcoder resolves the stream id through the new `GET /internal/media/live/:username` (worker `resolveFolder`, backed off on failure).
    - Old folders of the channel are removed when a new one is prepared and on cleanup.
    - Signatures cover the per-broadcast folder.
    - Ladder state carries `streamId`, and the API ignores state from another broadcast.
    - Links are valid for 60–75 minutes (15-minute buckets), down from 6–7 hours.
  - **Decision record:** ADR-0009 amended (`docs/decisions/0009-signed-live-playback.md`).
- **Files:**
  - API: `apps/api/src/lib/mediaSign.ts`, `apps/api/src/modules/{recordings/recordings.service,streams/streams.service,media/media.auth,media/ladder.state}.ts`, `apps/api/src/openapi.ts`
  - API tests: `apps/api/tests/{media-sign,media,phase5}.test.ts`
  - Transcoder: `services/media/transcoder/src/{index,worker}.ts`, `tests/worker.test.ts`
  - Origin: `infrastructure/nginx/hls-origin.conf.template`
  - Web: `apps/web/src/app/(platform)/(viewer)/vod/[id]/page.tsx`
  - Docs: `docs/streaming/STREAMING.md`, `docs/architecture/{SYSTEM_FLOWS,SERVICES}.md`, `docs/decisions/0009-signed-live-playback.md`
- **Validation:**
  - **Tests:**
    - API 180, including the rewritten link tests: per-stream folder, 60–75 min, another stream's signature differs, replay signature namespaced. Also new: a leftover ladder of another broadcast is ignored; the internal live lookup returns 401/200/404.
    - Transcoder 31, including the folder being resolved before it is prepared and a failed lookup backing off without starting FFmpeg.
    - Realtime 21, auth 13, web 12.
  - **Checks:** typecheck, lint, build and format pass.
  - **Real stream against nginx:**
    - The live link used folder `<user>.<streamId>` and returned 200.
    - A tampered signature got 403, an expired link (valid signature, past time) 410, the old channel-folder format 404, and this stream's signature on another folder 403.
    - The viewer played at 720p.
  - **Replay:**
    - The signed master, playlist and segment returned 200.
    - The old unsigned URL got 404, a tampered link 403, an expired one 410, and a live-style signature on a replay path 403.
    - The replay page played at 720p.
  - **Through the Caddy LAN edge:** the signed replay master, playlist and segment returned 200, and a tampered link 403.
  - The test account and its recording (25 objects) were deleted.
- **Known limitations:**
  - Links issued before a replay is hidden, or before a live broadcast turns private, keep working until they expire (at most about 75 minutes).
  - Live thumbnail names are still per channel.
  - Expired-link refresh on the replay page was not exercised end to end; it would need an hour-long session.
- **Deploy:** recreate `hls-origin` and rebuild the transcoder at the same time as deploying the API. A new transcoder with the old origin, or the reverse, breaks live and replay links.

### 2026-12-22 — Live HLS continuity: a creator reconnect no longer wipes the live folder (audit S4)

- **Type:** Bug fix / Streaming (transcoder)
- **Status:** Implemented and tested locally, including a real reconnect; awaiting the user's review.
- **Cause:**
  - On every FFmpeg restart (a creator reconnect, or an FFmpeg crash), the worker's `prepareDir` ran `rm -rf` on the stream's live HLS folder.
  - Viewers lost the rewind (DVR) window, and their playlists restarted at `seg_00000` mid-stream.
  - A stopping FFmpeg also wrote `#EXT-X-ENDLIST`, telling players the stream was over.
- **Fix:**
  - `services/media/transcoder/src/worker.ts`: a new optional `canResume(username, renditions)`. A run that can resume keeps the folder (`prepareDir(username, keep)`), FFmpeg appends, the log says `resumed`, and the recorder is told the run is not fresh (`onRunning(…, fresh)`).
  - `src/index.ts`: `canResume` is true when the master lists exactly the same renditions and the newest rendition playlist was written in the last 30 s (`RESUME_WINDOW_MS`; the API ends a broadcast after a 15 s disconnect).
  - `src/ladder.ts`:
    - Live playlists always use `omit_endlist`.
    - Resumed runs add `append_list+discont_start`, which continues the numbering with a discontinuity at the join. This was verified first with FFmpeg 9.1 in the container on a two-rendition ladder.
  - `src/recorder.ts`:
    - Tracks the highest live segment number uploaded per rendition (`lastIndex`, saved with the batch 1 Redis state), so a continued playlist's older segments are not uploaded twice.
    - Fresh runs reset it.
    - A brand-new recording that inherits a kept folder marks the existing segments as handled, so the previous broadcast's tail is not pulled in.
- **Files:**
  - `services/media/transcoder/src/{worker,index,ladder,recorder}.ts`
  - `services/media/transcoder/tests/{worker,ladder,recorder}.test.ts`
  - `docs/streaming/STREAMING.md`
- **Validation:**
  - **New tests (5):**
    - Ladder: `omit_endlist` always, `append_list`/`discont_start` only when resuming.
    - Worker: keeps the folder, appends and reports `fresh: false` when `canResume` is true; wipes otherwise.
    - Recorder:
      - A continued run uploads only its new segments, with 1 discontinuity and a 10 s replay.
      - A restarted transcoder continuing a kept folder uploads nothing twice.
      - A new recording inheriting a folder skips the old segments.
  - **Suites:** transcoder 30, API 177, realtime 21. Typecheck, lint and Prettier pass.
  - **Real reconnect** (fake camera, transcoder image rebuilt; publisher kicked through the MediaMTX API after about 25 s, with a viewer watching):
    - The transcoder logged `ffmpeg exited` and then `resumed 720p/480p/360p`.
    - The live 480p playlist kept `seg_00000` and continued `seg_00014`, `…15`, `…16` with discontinuities and no ENDLIST.
    - The viewer showed "reconnecting", then resumed at 720p (currentTime 19.3 s before the drop, 23.2 s after).
    - The replay: 17 segments per rendition (`000000`–`000016`), exactly 1 discontinuity, 33.15 s, the same 17 segments as the live playlist, so no duplicates.
  - The test account and its recording (55 objects) were deleted.
- **Known limitations:**
  - A reconnect with a different source resolution (a different rendition set) still starts a fresh folder, so the rewind window resets.
  - The gap while the creator is actually disconnected (about 15–20 s) remains.
  - A resumed playlist also carries a discontinuity tag before its first segment (FFmpeg behaviour); players accept it.

### 2026-12-22 — Critical fixes, batch 2: audio-only streams and two publishers fighting

- **Type:** Bug fix / Streaming (API, web, database, auth package)
- **Status:** Implemented and tested locally; awaiting the user's review. Stacked on batch 1 (PR #27). Audit items S2, X1, X2, S3 and X4.
- **S2/X1/X2 — a stream arriving without video looked LIVE with nothing to watch:**
  - The media sync now reads each MediaMTX path's track list (`tracks`, e.g. `['Opus']`) and sets the new `streams.video_missing` (`StreamDTO.videoMissing`) while a live stream has no video track.
  - **Viewers** see "The creator's video isn't coming through" instead of a black player.
  - **Studio, browser mode:** a warning, and the camera is republished automatically (at most twice per broadcast).
  - **Studio, encoder mode:** an OBS-specific warning; the preview reads "Receiving audio only from your encoder" and the health badge says "Audio only — no video".
- **S3/X4 — two tabs, or a tab and OBS, kicked each other off forever:**
  - **Cause:** MediaMTX replaces the current publisher, and Studio's auto-reconnect reset its attempt counter on every successful connect.
  - **Fix: publish sessions.** `streams.publish_session` records who owns a broadcast: a browser session id, or `key` for an encoder.
  - `POST /streams/:id/go-live` takes `{ mode, resume, takeover }`:
    - A tab resumes its own session. Studio keeps it in `sessionStorage`, so reloads resume too.
    - A second tab gets `409 PUBLISHING_ELSEWHERE`, and Studio offers "Take over here".
    - A replaced tab gets `409 SESSION_REPLACED`.
  - Publish tokens carry the session, and `/internal/media/auth` refuses a replaced tab's token.
  - A stream key cannot knock a live browser broadcast off; on an idle broadcast it becomes the owner.
  - The owner (only) sees `publishSession` on `GET /streams/:id`. Studio stops a replaced tab after two mismatching polls, so it never fights. Chrome may otherwise keep "sending" for 30 s or more after the server closed it.
  - Studio now opens in "Streaming software" mode when an encoder owns the live broadcast; it used to show the webcam placeholder.
- **Shared contracts:**
  - **Migration:** `20261222120000_stream_media_health` adds `streams.video_missing` and `streams.publish_session`.
  - **Types:** `StreamDTO.videoMissing`, `StreamDTO.publishSession?` (owner only), `GoLiveResponse.publish.session`.
  - **Validation:** `goLiveSchema`.
  - **Auth package:** `signPublishToken` accepts a `session` claim.
  - **OpenAPI:** go-live body and the new 409 codes.
  - Old tokens without a session are still accepted.
- **Files:**
  - `packages/database/prisma/{schema.prisma,migrations/20261222120000_stream_media_health}`
  - `packages/{types,validation,auth}/src/index.ts`
  - `apps/api/src/modules/media/{mediamtx.client,media.sync,media.auth}.ts`, `apps/api/src/modules/streams/{streams.service,streams.controller}.ts`, `apps/api/src/openapi.ts`
  - `apps/api/tests/publish-sessions.test.ts` (new), `apps/api/tests/media.test.ts`
  - `apps/web/src/lib/api.ts`, `apps/web/src/app/(platform)/studio/[id]/page.tsx`, `apps/web/src/app/(platform)/(viewer)/watch/[id]/page.tsx`
  - `docs/streaming/STREAMING.md`, `docs/architecture/SYSTEM_FLOWS.md`
- **Validation:**
  - **New API tests** (7):
    - resume and same session;
    - second tab gets 409 and can take over; the replaced tab gets 409 and its old token is refused (401);
    - the owner sees `publishSession` and a guest does not;
    - a lost-session tab starts fresh when idle;
    - a key can't kick a live browser but owns an idle broadcast; encoder arming never conflicts;
    - ending clears the session;
    - audio-only tracks set `videoMissing`, and video clears it.
  - **Updated test:** `media.test.ts` — a tab token issued before the key took over is refused, and a fresh go-live works.
  - **Suites:**
    - API: 177 passed on two consecutive runs. One earlier run had 2 failures that did not reproduce in three later runs; the log was not kept, so the tests are unknown (possibly a flaky test).
    - Realtime 21, auth 13, transcoder 25, web 12.
  - **Checks:** typecheck, lint, build and format pass.
  - **Browser — two tabs (fake camera):**
    - Tab 2 pressing Reconnect got "You are already live from another tab or device. Take over here" while tab 1 kept broadcasting.
    - After "Take over here", tab 1 showed "You started broadcasting from another tab or device, so this one stopped."
    - MediaMTX had exactly 1 publisher at each 5 s sample over 30 s.
  - **Audio-only RTMP** (FFmpeg sine wave over the stream key):
    - The stream was LIVE with `videoMissing: true` and owner `key`.
    - The watch page showed the notice.
    - Studio opened in encoder mode with the OBS warning and "Receiving audio only from your encoder".
  - Test accounts and their 4 recordings (135 objects) were deleted.
- **Known limitations:**
  - The browser auto-fix for audio-only could not be exercised end to end, because a fake browser camera always delivers video. It is covered by the code path that reconnects normally.
  - If MediaMTX's API is unreachable during go-live, "someone is publishing" is assumed false and a new session is issued.
  - Audit item S4 (FFmpeg restarts wipe the live HLS folder) is next.

### 2026-12-22 — Critical fixes, batch 1: replay overwrite, rate-limit spoofing, suspended users in chat

- **Type:** Bug fix / Security (transcoder, API, realtime, web)
- **Status:** Implemented and tested locally; awaiting the user's review. These are the three most serious findings of the 2026-12-18 system audit (S1, F1, F2).
- **S1 — a transcoder restart mid-broadcast overwrote the start of the replay:**
  - **Cause:** the recorder kept its progress (next segment number, uploaded entries, variants) only in memory. After a restart (crash, deploy, `docker compose up --build`), `POST /internal/media/recordings/start` returns the same open recording, and numbering restarted at `000000.ts`, overwriting the first segments in object storage.
  - **Fix:** `services/media/transcoder/src/recorder.ts` saves each recording's progress through a new `RecorderStore`, which is Redis (`recording:<id>`, 3-day TTL) in `src/index.ts`.
    - Progress is saved whenever new segments or variants are uploaded.
    - A new recorder instance loads it, continues numbering after the stored segments, and marks a discontinuity.
    - The saved state is removed when the recording is finalised.
- **F1 — rate limits could be bypassed with a forged `X-Forwarded-For`:**
  - **Cause:** `apps/api/src/middleware/rateLimit.ts` used the first `X-Forwarded-For` entry, which the client controls.
  - **Fix:**
    - The limiter uses Express's `req.ip`.
    - `app.set('trust proxy', config.trustProxy)` sets which proxies may set the header, through a new `TRUST_PROXY` setting. The default is loopback, link-local and private networks, where the Caddy edge or a platform load balancer sits.
    - The sessions list now records the real client IP behind the edge rather than the proxy's.
  - **Docs:** `TRUST_PROXY` added to `.env.example`, `.env.production.example` and `docs/deployment/DEPLOYMENT.md`.
- **F2 — suspended users could keep chatting:**
  - **Cause:** the realtime service authenticated sockets only at connect and never checked suspension, and open sockets were never re-checked.
  - **Fix:**
    - `services/realtime/src/auth.ts` treats suspended accounts as guests, using the same expiry rule as the API.
    - The API publishes a new `user-suspended` chat-bus event on suspension (`packages/types` `ChatBusEvent`, `admin.service.ts`).
    - The realtime server disconnects that user's sockets.
    - The web chat client (`apps/web/src/lib/chat.ts`) reconnects once after a server-side close, so the user comes back as a read-only guest.
- **Files:**
  - `services/media/transcoder/src/{recorder,index}.ts`, `tests/recorder.test.ts`
  - `apps/api/src/{app.ts,config/env.ts,middleware/rateLimit.ts,modules/admin/admin.service.ts}`, `tests/client-ip.test.ts` (new), `tests/admin-console.test.ts`
  - `services/realtime/src/{auth,server}.ts`, `tests/chat.test.ts`
  - `packages/types/src/index.ts`
  - `apps/web/src/lib/chat.ts`
  - `.env.example`, `.env.production.example`, `docs/deployment/DEPLOYMENT.md`
- **Validation:**
  - **New tests:**
    - Transcoder: a fresh recorder continues `rec-1` at `000003.ts` with one discontinuity, finalises as one 10 s replay and clears the saved state. Before the fix, nothing would ever be written as `000003`/`000004`.
    - API `client-ip.test.ts`: 12 logins with rotating forged `X-Forwarded-For` give 10×401 then 429. Behind a trusted proxy the limiter keys on the real (right-most untrusted) client.
    - API `admin-console.test.ts`: suspension publishes `user-suspended`.
    - Realtime: an open socket is closed with `io server disconnect`; on reconnect the same token joins as a guest (`signedIn: false`, send → `UNAUTHENTICATED`); an expired temporary suspension restores chat.
  - **Suites:** API 170, realtime 21, auth 13, transcoder 25, web 12 — all pass.
  - **Checks:** `pnpm typecheck`, `lint` and `build` pass, and Prettier is clean on all changed files (the `.env` examples have no parser).
  - **Through the running LAN edge (Caddy):** 14 logins with forged `X-Forwarded-For` gave 10×401 then 429. The limiter key was the connecting address (`rl:/auth/login:172.22.0.1`), so Caddy replaced the forged header.
- **Known limitations:**
  - With the default `TRUST_PROXY`, a client that reaches the API port directly from a private network can still choose its IP. Production keeps the API port internal; narrow `TRUST_PROXY` to the edge address if needed.
  - On Docker Desktop all LAN-mode clients arrive through the Docker gateway (172.22.0.1) and share one rate-limit budget. This is a networking artefact, not present on Linux servers.
  - Recordings whose saved state expired (a transcoder down for more than 3 days mid-broadcast) still restart numbering.
  - Audit items S2–S13, F3–F4 and X1–X5 are not addressed here.

### 2026-12-18 — Built-in avatars, banners and thumbnails to pick from

- **Type:** Feature / UI (web)
- **Status:** Implemented and browser-tested locally; awaiting the user's review.
- **What changed:**
  - **Galleries of original built-in images,** opened with a "Choose …" button next to every upload control:
    - **16 profile pictures:** cute "mochi" characters with ears, faces and accessories. Settings → Account, "Choose an avatar".
    - **10 channel banners:** aurora, sunset dunes, night city, ocean, mountains, synthwave, confetti, pastel blobs, low poly, deep space. Settings → Channel, "Choose a banner".
    - **12 stream thumbnails:** Gaming, Music, Coding, Just chatting, Art & design, Study with me, Sports, Science, Talk show, Q&A, Starting soon, Chill stream. Stream create/edit form, "Choose a ready-made thumbnail". The one for the stream's category is preselected.
  - **How picking works:**
    - `apps/web/src/components/app/PresetPicker.tsx` is a modal radio-grid with round, wide or 16:9 tiles, a selected ring and check, and "Use this".
    - Picking fetches the preset and passes it on as a normal `File`, so it goes through the existing upload endpoints and server-side checks (magic bytes, size).
    - **No API, schema or storage changes.**
  - **Art pipeline:**
    - `apps/web/scripts/presets/generate.mjs` (`pnpm --filter @streamline/web presets`) draws every image as seeded SVG, using shapes, lucide icons (ISC licence) and the Outfit font (SIL OFL 1.1; `scripts/presets/OFL.txt`).
    - It renders them to WebP with headless Chrome through `puppeteer-core` (new web devDependency), writing `public/presets/**` and `src/lib/presets.ts`.
    - Original art was chosen over stock photos so the open-source repo carries no third-party photo licences.
    - The assets total about 650 KB: avatars 512², banners 2560×420, thumbnails 1280×720.
  - **Docs:** `docs/product/FEATURES.md` (profile photo, banner, stream thumbnail).
- **Validation:**
  - Contact sheets of all 38 images were reviewed. Two banners were fixed: the night-city moon and the synthwave sun stripes, which became a mask.
  - Headless Chrome against the user's running LAN dev stack (`https://10.7.1.208:8443`):
    - The avatar gallery showed 16 tiles; choosing Boba uploaded `/img/avatars/…webp` and closed the dialog.
    - Choosing Aurora set the banner.
    - On a new Gaming stream, the Gaming thumbnail was preselected and used; the saved stream has `hasCustomThumbnail: true`.
    - The channel page showed the chosen avatar and banner.
    - No page errors.
  - Web typecheck and lint passed, `next build` compiled, and `pnpm format:check` passed.
  - The test accounts and their 3 uploaded objects were deleted.
- **Incident during testing (fixed):**
  - The user's own LAN dev run was already serving port 3000. Starting a second `pnpm dev` and clearing `apps/web/.next-dev` broke that web server's assets, and stopping the second run also stopped the user's API and realtime children.
  - Both were restored without changing any files: the timestamps of the API and realtime entry files and of `next.config.mjs` were updated, so the user's own watchers restarted them.
  - Lesson: check for an existing dev run before starting one, and never delete `.next-dev` while one is running.
- **Known limitations:**
  - Re-running the generator needs a local Chrome (`CHROME_PATH`).
  - Picking a preset stores a copy per user. The images are small, so no shared-preset storage was added.

### 2026-12-17 — Live progress bar visible again, redesigned

- **Type:** Bug fix / UI (player)
- **Status:** Implemented and browser-tested locally; awaiting the user's review.
- **Symptom (user screenshot):** live streams had no progress or rewind bar, even with the controls showing.
- **Root cause (checked in the browser):** the bar was rendered (718×20 px), but its computed opacity was 0.
  - The rule that hides it while a player menu is open, `.media-skin:has(.media-menu-popup) .sl-dvr`, matched permanently, because the Video.js skin keeps its two (closed) menu popups in the DOM.
  - It also sat at `z-index: 3`, under the skin's control-backdrop gradient (`z-index: 10`), which made it look dull when it did show.
- **Changes:**
  - `apps/web/src/components/app/LiveDvr.tsx` (rewritten):
    - **YouTube-style bar:** red up to the playback position, a lighter rail to the live edge, a hover preview segment, and a tooltip ("−1:23" / "Live") while hovering or dragging, clamped inside the player.
    - **Interaction:** click or drag to rewind; releasing near the end, pressing End, or the LIVE button returns to live.
    - **Early streams:** shown from the first seconds of a stream. Under 10 s of rewind it is a full, non-draggable bar, where the old version hid itself below 30 s.
    - The separate "−time" pill was removed.
  - `apps/web/src/styles/app.css`:
    - The DVR block was rewritten: full width just above the control row, 4 px rail growing to 6 px on hover, a 12 px red handle, and `z-index: 12`.
    - The menu rule now matches only an open settings menu: `.media-button[aria-haspopup='menu'][aria-expanded='true']`.
- **Validation (headless Chrome, fake camera, local stack):**
  - 8 s into the stream: a full fixed bar, opacity 1.
  - 50 s in, hovering the video: the bar at live (fill about 99.6 %).
  - Hovering at 40 %: tooltip "−0:27".
  - Click: rewound to 19.6 s, fill 42 %, LIVE dot grey.
  - Settings menu open: bar opacity 0.
  - LIVE button: back to the edge (49 s of 54 s).
  - Screenshots were reviewed.
  - Web typecheck and lint passed, `next build` compiled, Prettier is clean.
  - Test accounts, their streams and their recordings (395 objects) were deleted.
- **Known limitations:**
  - No thumbnail preview on hover.
  - Only tested in Chrome. If a browser plays live HLS natively without a seekable window, the bar stays hidden.

### 2026-12-17 — LAN mode: one Mac serves StreamLine to other devices on the same Wi-Fi

- **Type:** Developer tooling / Infrastructure (local)
- **Status:**
  - The edge proxy was tested on this Mac.
  - Not yet tried from a second Mac.
  - `scripts/lan.sh dev` and the MediaMTX WebRTC override were not run end to end; see Limits.
- **Changes made in this task:**
  - `docker-compose.lan.yml` (new overlay):
    - New `lan-edge` service: Caddy on `streamline_network`, HTTPS on 8443, CA download on 8091.
    - Reads `PORT`, `API_PORT` and `REALTIME_PORT` from `.env`. On this Mac the API is on 4001, because 4000 is used by another project.
    - Sets `MTX_WEBRTCADDITIONALHOSTS=127.0.0.1,<LAN IP>` on `mediamtx`.
  - `infrastructure/caddy/Caddyfile.lan` (new):
    - Same routes as the production Caddyfile, with upstreams on the host. `/api/internal/*` is blocked.
    - Uses `tls internal` and `default_sni`, because IP clients send no SNI.
    - Serves only the CA's `root.crt` over plain HTTP.
  - `scripts/lan.sh` (new):
    - `up` detects the IP, starts the overlay and prints the address plus trust instructions; `down` reverts.
    - `dev` refuses to start if the dev ports are busy, then runs `pnpm turbo run dev --env-mode=loose` with LAN URLs. Strict mode would drop `NEXT_PUBLIC_*`, `API_PUBLIC_PATH` and `COOKIE_SECURE`.
    - `env` prints the exports. `.env` is untouched.
  - `docs/development/LAN_MODE.md` (new): setup for the server and client Macs, and limits.
  - No ADR: this reuses the Caddy edge pattern from ADR-0008 for local use only, and adds no new component to production.
- **Validation:**
  - `caddy validate` → "Valid configuration". `docker compose … config -q` OK. `sh -n scripts/lan.sh` OK.
  - Turbo 2.11.10 accepts `--env-mode=loose` (dry run).
  - Through `https://10.7.1.208:8443`, verified with the downloaded CA (`/CN=Caddy Local Authority - 2026 ECC Root`):
    - `/` 200; `/api/health` 200; `/api/streams` 200; `/socket.io` polling 200; `/api/internal/media/auth` 404.
    - A live stream's signed master, its 720p playlist and a 238 KB segment all returned 200.
    - Without the CA, curl rejects the certificate as expected.
    - Port 8091 returns 404 for `root.key`.
- **Limits / not done:**
  - `scripts/lan.sh up` recreates `mediamtx`. It was not run here because a browser stream was live. Only `lan-edge` was started (`--no-deps`), so the WebRTC host override is unverified.
  - `scripts/lan.sh dev` was not run, because the user's own `pnpm dev` was using the ports. Until it runs, the API still returns `localhost` playback URLs.
  - Docker Desktop on macOS hides client IPs: every LAN device reaches Caddy as `192.168.65.1`, so all devices share per-IP rate limits.
  - `lan-edge` is still running on this Mac. `scripts/lan.sh down` removes it.

### 2026-12-17 — Studio: keep 720p and recover when the browser stops sending video

- **Type:** Bug fix / Media (web publisher, MediaMTX config)
- **Status:**
  - Implemented and tested locally; awaiting the user's check with a real camera.
  - The `streamline-transcoder` image was rebuilt, picking up the PR #21 frame-rate fix that the running container had been missing. `streamline-mediamtx` was recreated with the new config.
- **Symptom (user):** Creator Studio showed 180p, and viewers saw no video.
- **Investigation (real logs and reproductions):**
  - **Two of three real go-live attempts reached MediaMTX audio-only.** At 06:04 and 06:15 UTC the log reads "stream is available and online, 1 track (Opus)", exactly 10 s (`webrtcTrackGatherTimeout`) after the peer connection was established. The video track never delivered a packet in time, so MediaMTX published audio only for the whole session.
  - **The transcoder then failed.** It logged "source has no video track" or "Could not find codec parameters … unspecified size". No HLS was produced, so viewers had nothing to play, while Studio still looked live.
  - **The one attempt that worked (06:05) arrived at 540p**, and 180p was seen later. These are the steps of the browser's resolution downscaling.
  - **Reproduced in Chrome with a camera-like source and the software H.264 encoder:**
    - The encoder sent 320×180, then 480×270, with `qualityLimitationReason: bandwidth` under the 2.5 Mbps cap, even though about 5.5 Mbps was available. The viewer played 180p.
    - With `degradationPreference: 'maintain-resolution'`, the same setup held 1280×720 at about 25 fps, and the viewer played 720p.
  - **Hardware encoder stall:** with Chrome's file-based fake camera, the VideoToolbox encoder stopped after the first frame (`framesEncoded` stayed at 1).
    - This could not be confirmed for real cameras.
    - A slow or stalled encoder start explains the late video.
- **Changes:**
  - `apps/web/src/lib/whip.ts`:
    - `configureVideoSender` sets `degradationPreference: 'maintain-resolution'`, keeping the 2.5 Mbps cap, and falls back gracefully where unsupported.
    - New video **watchdog**:
      - While connected with an enabled, live camera track, if `framesEncoded` doesn't advance for 8 s, it closes the stalled connection.
      - It then calls `onVideoStall` and reports `failed`, so the existing reconnect loop restarts the broadcast with a fresh encoder.
      - A camera the creator switched off is not a stall.
  - `apps/web/src/app/(platform)/studio/[id]/page.tsx`:
    - The reconnect banner says "Your browser stopped sending video." for watchdog reconnects.
    - When all attempts fail, the error points at the camera.
    - The flag resets once connected or when the stream ends (read through a ref, so the reconnect effect isn't re-triggered).
  - `infrastructure/mediamtx/mediamtx.yml`: `webrtcTrackGatherTimeout` raised from 10s to 20s, giving slow first video packets more time before an audio-only fallback.
- **Validation (headless Chrome against the local stack after the rebuild):**
  - **Healthy fake camera:**
    - `degradationPreference` = maintain-resolution; the stream stayed at 1280×720.
    - The transcoder started "720p/480p/360p (source 720p @ 20 fps)".
    - The viewer played 1280×720 for 45 s.
    - There was exactly one WebRTC session, so no false watchdog trigger.
  - **Stalling camera:**
    - The watchdog fired 8–10 s after encoding stopped, and the banner showed "Your browser stopped sending video. Reconnecting automatically (attempt 1 of 5)…".
    - Reconnects happened.
    - With a dead camera the server ended the stream after its 15 s grace, as designed. After the fix every WebRTC session was closed. Before it, the last connection stayed open publishing audio-only.
  - **Checks:** `pnpm build` (7/7), `typecheck` and `lint` (13/13) passed; Prettier is clean; web tests 12/12.
  - All temporary accounts, their streams and their recordings (134 + 149 objects across both investigations) were deleted.
- **Known limitations:**
  - The root cause on the user's real camera (camera start vs. encoder) is not proven; `chrome://webrtc-internals` during a real attempt would confirm it.
  - A reconnect cannot fix a camera whose track has stopped producing frames. The creator must use "Reconnect camera".
  - Server-side detection of audio-only streams (MediaMTX path tracks) was not added.

### 2026-12-16 — Accurate setup, contributing and architecture docs (+ root .env everywhere)

- **Type:** Documentation / Developer experience
- **Status:** Done locally; awaiting the user's review. No product behaviour changed.
- **Why:**
  - The README, CONTRIBUTING and several docs described the plan rather than the system: an unchecked roadmap, a four-developer team, "planned" services, an empty PR template, and a hypothetical stream lifecycle.
  - Following the README on a fresh clone failed.
- **Real setup bugs found by testing a fresh clone (`/tmp/sl-fresh`) and fixed:**
  1. The Prisma CLI only reads `packages/database/.env`, so `prisma migrate deploy` failed with `Environment variable not found: DATABASE_URL`.
     - Added `migrate:deploy` / `migrate:dev` scripts in `packages/database/package.json` (`node --env-file=../../.env …`).
     - Added root scripts `pnpm db:generate`, `pnpm db:migrate`, `pnpm db:migrate:dev` and `pnpm create-admin`.
     - CI is unchanged: it calls Prisma directly with `DATABASE_URL` set.
  2. The web app ignored the root `.env`: Next.js only reads `apps/web/.env*`, so a changed `NEXT_PUBLIC_API_URL` had no effect unless it was exported in the shell.
     - `apps/web/next.config.mjs` now calls `process.loadEnvFile(<root>/.env)`, which is optional and never overrides variables already set, so Docker builds and Vercel are unaffected.
     - The web tests got the same treatment (`apps/web/tests/setup-env.ts`, wired into `apps/web/package.json` `test`).
  3. `pnpm install` doesn't generate the Prisma client, and the apps need the shared packages built. The install docs now include `pnpm db:generate` and `pnpm build`.
  4. The web dev server always listens on 3000. The `PORT` in `.env` is only an API fallback; this is now documented in `.env.example` and REQUIREMENTS.
- **New docs:**
  - `docs/README.md`: index by goal.
  - `docs/getting-started/REQUIREMENTS.md`: software, hardware and every port with its variable.
  - `docs/getting-started/INSTALLATION.md`: step by step, the first admin, browser and OBS go-live checks, everyday commands, configuration.
  - `docs/getting-started/TROUBLESHOOTING.md`.
  - `docs/architecture/SERVICES.md`: every process and container, how they connect, dev and production ports, edge routes, volumes, placeholder folders.
- **Rewritten from the code:**
  - `README.md`: real features, a quick start that works, architecture, stack, status.
  - `CONTRIBUTING.md`: setup → understand → change → check → document → PR.
  - `.github/PULL_REQUEST_TEMPLATE.md`: previously a placeholder.
  - `docs/development/DEVELOPMENT.md`: layout, running parts, DB migrations, adding endpoints, test matrix, CI, styling, definition of done.
  - `docs/architecture/SYSTEM_FLOWS.md`: auth, go-live and lifecycle sync, transcoding/playback, viewer counts, chat, recordings, notifications, uploads.
  - `docs/streaming/STREAMING.md`: ingest, the real `OFFLINE→STARTING→LIVE→ENDED` lifecycle, the ladder table, playback, recordings, reliability.
- **Updated:**
  - `docs/architecture/ARCHITECTURE.md`: no team-size claim; reserved folders explained.
  - `docs/product/FEATURES.md`: the stale "Agreed but not built yet" list (all shipped) was replaced by "Not built yet" with the real remaining work.
  - `docs/development/ROADMAP.md`: an "After Phase 6" section and "Next".
- **Facts checked against the code:**
  - Next.js 14; Studio's "Webcam" / "Streaming software" labels; the OBS server and key format.
  - The heartbeat every 10 s with the count returned in the response; media sync every 2 s; chat flush every 300 ms.
  - The `RECORDING` / `READY` / `FAILED` statuses; "Recording ready" goes to the creator.
  - The ladder rungs and bitrates; CI steps; categories seeded by a migration; the `create-admin` CLI.
- **Validation:**
  - Fresh clone: `pnpm install`, `pnpm db:generate` and `pnpm build` (7/7) all passed.
  - Fresh clone, from a shell without `DATABASE_URL`: `pnpm db:migrate` (no pending migrations) and `pnpm create-admin … --super` both worked. Arguments pass through the root scripts.
  - Fresh clone's API, realtime and web on shifted ports (API 4100 set only in the root `.env`):
    - Health checks returned 200.
    - Puppeteer login on :3100 called only `localhost:4100`, and the admin saw the Admin console.
    - The temporary account was deleted.
  - The Docker stack could not be duplicated: container and volume names are fixed, so a second stack would reuse the existing data. It was verified on the running stack instead.
  - The existing dev environment was restarted with a clean environment (`env -i … pnpm dev`): API and web returned 200, and the web bundle uses `localhost:4001` from the root `.env`.
  - Tests from a clean environment:
    - Web: 12 passed. Before the setup file, 6 of 12 failed without exported variables.
    - API: 167 passed.
    - Realtime: 20 passed.
    - Auth: 13 passed.
    - Transcoder: 24 passed.
  - `pnpm build`, `typecheck` and `lint` passed (7/7, 13/13, 13/13). `pnpm format:check` passed.
  - The link and anchor checker found 0 problems across 38 Markdown files.
- **README visual redesign (same PR):**
  - New `assets/streamline-banner.svg` in the current theme (charcoal `#141416`, mint `#5fe0bf`, the real flowing-S logo) with a mock watch page.
  - The README now has a centred hero with status badges, a 3×3 feature grid, a three-step quick start with a URL table, a tech-stack badge row, collapsible details, and an emoji-marked docs table.
  - The stale `assets/architecture.svg` was removed. It showed analytics as a separate service and replays served directly from storage. It is replaced by two Mermaid diagrams (live video, application) that GitHub renders in light and dark mode.
  - The banner and both diagrams were rendered in headless Chrome (Mermaid 11, dark and light themes) and checked.
  - README links and anchors: 0 problems.
  - Follow-up at the user's request: removed every emoji from the README (section headings, feature cards, diagram labels, docs table) for a plainer, less generated look. In-page anchors were updated to match.
- **Known limitations:**
  - `docker-compose.yml` uses fixed container and volume names, so two checkouts can't run side by side.
  - The Prisma helper scripts need Node ≥ 20.6 (`--env-file`), and `process.loadEnvFile` needs ≥ 20.12. The docs recommend Node 24.
  - DEPLOYMENT.md and AZURE.md were not revised in this task.

### 2026-12-16 — Channel page v2 (banner, tabs, liked replays, stats)

- **Type:** Feature / UI (web, API, database)
- **Status:**
  - Implemented and tested locally; awaiting the user's review.
  - Migration `20261216160000_channel_banner` is applied to the local dev and test databases.
  - Before banners load in production, `prisma migrate deploy` must run, the `hls-origin` container must be recreated, and the transcoder rebuilt.
- **What changed:**
  - **Channel page** (`apps/web/src/app/(platform)/(viewer)/channel/[username]/page.tsx`, rewritten), modelled on YouTube, Twitch and Kick channel pages:
    - **Header:**
      - A banner, or a flat colour if none is uploaded.
      - The avatar shows a live ring and a LIVE tag while streaming.
      - A "StreamLine team" badge for staff.
      - A line with @username · followers · replays · views.
      - The bio is clamped to two lines (click to expand); up to 3 links show, with "+N more".
    - **Actions:**
      - Viewers: Follow, a bell toggle (`follows.notify`), Share, and a ⋯ menu with Report and Block.
      - The owner: Edit channel, Creator Studio and Go live.
    - **Tabs in `?tab=`:**
      - Home: a featured live stream or latest replay, Upcoming, Latest replays, and Most watched (only when there are more than 8 replays).
      - Replays: sort, search and "Show more".
      - Upcoming: only when streams are scheduled.
      - Liked.
      - About: description, top categories, links and a stats panel.
    - Data is loaded with TanStack Query and the channel query polls every 15 s.
  - **Liked replays (the user's request):**
    - New `GET /users/:username/likes`, which returns READY, published, non-private replays the user liked.
    - It is allowed for the owner, or for anyone once the owner turns on `preferences.privacy.showLikes`. That setting is off by default and controlled by the new Settings → Privacy → "Show liked replays on my channel" switch. Otherwise the route returns 403 `LIKES_PRIVATE`.
    - The owner always sees the Liked tab, with a note explaining who else can see it.
  - **Channel banner:**
    - New `users.banner_key` column.
    - `PUT /account/banner` takes PNG, JPEG or WebP up to 6 MB, checked by magic bytes; `DELETE /account/banner` removes it.
    - The replaced image is deleted from storage, and so is the banner when the account is deleted.
    - `SafeUser.bannerUrl` and `ChannelProfile.bannerUrl` were added.
    - Settings → Channel gained a "Banner" row with a preview, Upload/Change and Remove.
    - The `banners/*` prefix was added to the public bucket policy in both the API (`apps/api/src/lib/storage.ts`) and the transcoder (`services/media/transcoder/src/storage.ts`), and to the nginx `/img` route (`infrastructure/nginx/hls-origin.conf.template`).
  - **`ChannelProfile` additions:**
    - `stats` (public replays, total views, likes received, seconds streamed)
    - `topCategories` (up to 5, by number of public broadcasts)
    - `likesVisible`, `isStaff`, `notifyLive`
  - **`GET /recordings` additions:**
    - `sort=latest|popular|oldest`
    - `q`: case-insensitive title search
    - The category and title filters now combine. Previously, two `stream` keys would have overwritten each other.
    - `recordingInclude` and `toRecordingDTO` are exported for reuse.
  - **`RecordingCard`** now shows view counts, and gained a `hideCreator` option that channel pages use.
- **Files:**
  - `packages/database/prisma/schema.prisma`
  - `packages/database/prisma/migrations/20261216160000_channel_banner/migration.sql`
  - `packages/types/src/index.ts`
  - `packages/validation/src/index.ts`
  - `apps/api/src/lib/{user,storage}.ts`
  - `apps/api/src/modules/account/account.{routes,service}.ts`
  - `apps/api/src/modules/users/users.{routes,controller,service}.ts`
  - `apps/api/src/modules/recordings/recordings.service.ts`
  - `apps/api/src/openapi.ts`
  - `apps/api/tests/channel-page.test.ts` (new)
  - `apps/web/src/lib/api.ts`
  - `apps/web/src/components/app/ui.tsx`
  - `apps/web/src/components/settings/{ChannelSection,PrivacySection}.tsx`
  - `apps/web/src/app/(platform)/(viewer)/channel/[username]/page.tsx`
  - `apps/web/src/styles/app.css`
  - `services/media/transcoder/src/storage.ts` (bucket policy only)
  - `infrastructure/nginx/hls-origin.conf.template`
  - `docs/product/FEATURES.md`
  - `docs/deployment/AZURE.md`
- **Validation:**
  - Prettier check passed on the changed files.
  - `pnpm -r typecheck`, `pnpm -r lint` and `pnpm build` (7/7 tasks) passed.
  - Tests:
    - API: 167 passed, 0 failed, including 4 new channel-page tests (stats and categories, liked-replay privacy, sort and search, banner upload).
    - Realtime: 20 passed.
    - Auth: 13 passed.
    - Web: 12 passed.
    - Transcoder: 24 passed.
  - Puppeteer (`/tmp/uitest/ch.mjs`) checked:
    - Signed out: header and tabs, the Replays sort and empty search, the About stats, and that `?tab=liked` falls back to Home while likes are private.
    - Signed in: Follow shows the bell, Share and ⋯; your own Liked tab shows 2 cards and the note; banner upload and preview work; after the privacy switch is turned on, a signed-out visitor sees the Liked tab and the banner.
    - No page errors. Desktop and 390 px mobile screenshots were reviewed.
- **Known limitations:**
  - No banner cropping or positioning; images are cover-fitted.
  - Liked replays are limited to the 48 most recent, with no paging.
  - "Most watched" uses lifetime replay views.

### 2026-12-16 — Fix replays much shorter than the broadcast (bogus frame rate after reconnect)

- **Type:** Bug fix / Media (transcoder, recorder)
- **Status:** Unit-tested and FFmpeg-args smoke-tested locally. Not yet verified with a live OBS reconnect. The running `streamline-transcoder` container still has the old code until it is rebuilt.
- **Symptom:** A broadcast of about 10.5 minutes (recording `600cceac…`, 2026-12-14 16:13–16:23 UTC) produced a replay of 308 s. The 720p rung held only 126 s.
- **Investigation (real data):**
  - Transcoder logs show the source reconnected three times, alternating between 720p and 540p, which made four FFmpeg runs.
  - On runs 2 and 3, libx264 reported `MB rate … > level limit`. The values work out to exactly **90000 fps** for 480p, 720p and 360p, together with `More than 100000 frames duplicated`.
  - The ladder set no output frame rate, so FFmpeg used the RTP 90 kHz clock it guessed for the RTSP input. It duplicated thousands of frames per input second and fell far behind real time.
  - Runs 2 and 3 (about 4.8 min of broadcast) produced **one** segment between them. That footage was never encoded and cannot be recovered.
  - MinIO playlists confirm this: 480p/360p have 63 + 1 + 90 segments of 2.0 s each with two discontinuities, and 720p has 63 segments.
  - Secondary issue: when the source dropped to 540p, the 720p rung stopped. The replay master still listed 720p, which was only 126 s long, so a player picking 720p showed an even shorter replay.
- **Changes made in this task:**
  - `services/media/transcoder/src/probe.ts`:
    - Probes `avg_frame_rate` and `r_frame_rate`.
    - New `parseFrameRate` treats anything outside 1–120 fps (such as `90000/1` or `0/0`) as unknown.
  - `services/media/transcoder/src/ladder.ts`:
    - New `outputFrameRate`: the source rate capped at 60, or 30 when unknown.
    - `buildFfmpegArgs` always passes an explicit output `-r`.
  - `services/media/transcoder/src/worker.ts` and `src/index.ts`: pass the probed frame rate to `spawnLadder`, and log it.
  - `services/media/transcoder/src/recorder.ts`:
    - Re-reads the master playlist after each FFmpeg restart and collects variants from every run.
    - On finalize, rewrites `master.m3u8` and reports `renditions` using only rungs that cover the whole recording. New helpers: `completeRenditions` (at least 90 % of the longest rung, or within 10 s of it), `parseMasterVariants` and `buildMasterPlaylist`.
  - Tests: `tests/ladder.test.ts` (frame-rate guards, `-r` placement), `tests/recorder.test.ts` (720p→540p rung drop, final master), `tests/worker.test.ts` (probe mock).
- **Validation:**
  - `npm test` in `services/media/transcoder`: 24 passed, 0 failed.
  - `npm run typecheck` and `npm run lint` pass.
  - Ran the generated ladder args with FFmpeg 9.1 inside `streamline-transcoder` on a 10 s 60 fps synthetic file: exit 0, 2 s segments on all three rungs, output 30/1 fps.
- **Known limitations / follow-ups:**
  - Footage lost in past recordings cannot be restored. Recording `600cceac…` still has its old master playlist, which lists the 126 s 720p rung.
  - Each reconnect still restarts FFmpeg, so a 15–20 s gap per reconnect remains in the replay, matching the live gap.
  - The rung set still follows the current source height. A replay that switches between 720p and 540p sources is published without the 720p rung.

### 2026-12-16 — Home at "/", pre-launch landing removed

- **Type:** Frontend / Routing / Cleanup
- **Status:** Validated locally. Branch `feat/home-routing`.
- **Changes made in this task:**
  - The viewer home (live now, replays, categories) moved from `app/(platform)/(viewer)/discover/page.tsx` to `app/(platform)/(viewer)/page.tsx`, so `/` opens it with the sidebar. Guests see the Log in / Sign up card.
  - Removed the "coming soon" landing: `app/page.tsx`, `app/about/page.tsx`, the `Header`, `Footer`, `Hero` and `SpaceBackground` components, their CSS in `globals.css` (about 650 lines), the web waitlist client and `tests/waitlist.test.ts`. The API's `/waitlist` endpoint is unchanged.
  - Redirects: `/discover` → `/` (308), `/live` → `/`, `/about` → `/docs`.
  - Every `/discover` link points to `/`: login/signup landing, the error and 404 pages, Back to StreamLine in Studio/Admin/docs, the viewer logo, Home nav (exact match plus watch pages).
  - 404 page: "Go home" and "Explore streams".
  - Site title and description updated. `docs/product/FEATURES.md` updated.
- **Validation:**
  - Web typecheck and lint pass.
  - curl: `/` 200; `/discover` 308 → `/`; `/about` 308 → `/docs`; `/live` 307 → `/`.
  - Headless Chrome:
    - `/` shows Home (active) and the guest card, with no "coming soon" or waitlist text.
    - Signing in lands on `/`. The 404 buttons go to `/` and `/browse`. The login logo goes to `/`.
    - No page errors.

### 2026-12-16 — Settings redesign: account, security, notifications, playback, privacy, channel

- **Type:** Feature / Frontend / API / Auth
- **Status:** Validated locally, awaiting owner review. Branch `feat/settings`.
- **Research.** Compared YouTube, Twitch and Kick settings, then covered what applies to StreamLine:
  - profile with links; username change with a cooldown; email change with confirmation;
  - password and a per-device sessions list with sign-out;
  - per-type in-app/email notifications and per-channel bells;
  - theme, default quality, autoplay and shortcuts;
  - pause/clear history, blocked users, data export;
  - stream key; password-confirmed deletion.
  - Not built: 2FA, connected accounts, captions/language, channel banner.
- **Database** (migration `20261216140000_settings`):
  - `users.preferences` (JSON), `users.links` (JSON), `users.username_changed_at`.
  - `refresh_sessions.user_agent` and `ip`; `follows.notify`; table `user_blocks`.
  - `AuthTokenType.EMAIL_CHANGE` plus `auth_tokens.payload`.
- **Auth:**
  - Access tokens carry `sid` (the session family), so the API knows "this device".
  - Sessions store the user agent and IP, copied across refresh rotation.
  - `createSession(user, meta)`; the login, signup and password-change controllers pass request metadata.
- **API:**
  - Sessions: `GET /account/sessions`, `DELETE /account/sessions/:id`, `POST /account/sessions/revoke-others`.
  - Username and email: `PATCH /account/username` (30-day cooldown, not while live); `POST /account/email` (password) and `POST /auth/confirm-email-change`.
  - Preferences: `GET` / `PATCH /account/preferences` (strict schema, merged with defaults).
  - Blocks: `GET /account/blocks` and `PUT` / `DELETE /account/blocks/:username` (removes their follow; they get 403 if they try to follow).
  - Export: `GET /account/export` (JSON attachment).
  - Deletion: `DELETE /account` now **requires `{ password }`** and deletes the avatar, thumbnails and recording files.
  - Bells: `PATCH /users/:username/follow { notify }`.
  - Profile `links`. `ChannelProfile.links`; `SafeUser.links` and `usernameChangedAt`.
  - OpenAPI updated.
- **Preferences enforced:**
  - Go-live notifications only go to followers with the bell on and live in-app enabled; optional emails.
  - New-follower and replay-ready notices respect in-app/email.
  - Paused history skips `watch_history`.
- **Web:**
  - `/settings/[[...section]]` with `components/settings/*` (Account, Security, Notifications, Playback, Privacy, Channel).
  - Email-change confirmation on `/verify-email?change=`.
  - The player applies the default quality (closest hls.js level); `PlatformRoot` syncs quality and autoplay to `localStorage` on sign-in.
  - Chat hides blocked users and adds "Block @user" to the message menu.
  - The channel page shows the display name, bio and links.
- **Validation:**
  - API: 163 passed, 0 failed. `settings.test.ts` adds 10 tests: sessions and device sign-out, username cooldown, email change, preferences, bells/live preferences, blocks, paused history, links, export, deletion.
  - Web typecheck and lint pass.
  - Headless Chrome, with a second "iPhone" sign-in:
    - Links saved and shown on the channel.
    - Sessions listed "Chrome on macOS · This device", "Safari on iOS"; "Sign out all others" left 1.
    - Live email preference saved; the channel bell turned off in the database. Quality saved to `localStorage`.
    - Block listed the user.
    - All six sections plus mobile screenshot-checked. No page errors.
- **Known limitations:**
  - No 2FA.
  - Product-news emails aren't sent yet (only the preference exists).
  - Live-notification emails go out one by one (fine at this scale; a queue later).
  - IPs shown as localhost in dev.

### 2026-12-16 — Player settings menu polish

- **Type:** Frontend / UX
- **Status:** Validated locally. Branch `feat/vod-viewer`.
- **Problem.** The player's settings menu (Quality / Speed) had collapsed rows about 20 px tall with no padding, the highlighted row was a solid mint block with white text, and the settings button turned into a mint square.
  - Cause 1: the skin styles menus with zero-specificity `:where()` rules, which the global `* { padding: 0 }` reset in `globals.css` overrides.
  - Cause 2: our skin variables set `--media-accent-color` to mint.
- **Fix:**
  - `VideoPlayer` uses a subtle white wash (`rgba(255,255,255,.12)`) as the accent.
  - `app.css` restyles the player menus: frosted dark panel with a 14 px radius, 38 px rows with padding, icon sizing, muted values, a separator under the back row, a subtle highlight, mint for the selected option and its check, and a subtle state for open control buttons.
  - The live rewind bar hides while a menu is open.
- **Validation:** headless Chrome on a replay. Settings rows measure 38 px (Quality "Auto (720p)", Speed "1×"). The Quality submenu lists Auto/360p/480p/720p with Auto checked. Screenshots checked.

### 2026-12-16 — Live rewind (DVR) bar and a working "LIVE" jump

- **Type:** Feature / Media / Frontend
- **Status:** Validated locally, awaiting owner review. Branch `feat/vod-viewer`.
- **Problem.** Live streams had no timeline. The Video.js live skin shows only a LIVE button, and the transcoder kept just 6 × 2 s = 12 s in each live playlist, so there was nothing to rewind. The skin's LIVE button also didn't recognise the HLS window as rewindable, so pressing it did nothing.
- **Changes made in this task:**
  - **Transcoder** (`services/media/transcoder/src/config.ts`): new `LIVE_DVR_SECONDS` (default 1200). The ladder playlist size is derived from it (600 segments at 2 s); `LADDER_PLAYLIST_SIZE` still overrides it. The start-up log shows the window. Added to `.env.example`, both compose files and `docs/deployment/DEPLOYMENT.md` (with disk sizing).
  - **HLS origin** (nginx template): gzip for live playlists (hundreds of entries compress about 10×); live `.ts` cached 1 h (immutable).
  - **Player:**
    - New `components/app/LiveDvr.tsx`, rendered inside the live skin so it shows and hides with the controls.
    - A seek bar over the DVR window: the video's seekable range plus hls.js `liveSyncPosition` as the live edge. Drag or click to seek; "−m:ss" label and hover tooltip; ←/→ seek 10 s, End jumps to live; releasing near the end snaps to live.
    - It drives the skin's LIVE button: clicks jump to the edge, and the dot is red at the edge and grey when behind.
    - Hidden when the window is under 30 s (the single-quality passthrough).
    - hls.js live config: `liveSyncDurationCount: 3` and `liveMaxLatencyDurationCount: Infinity`, so it starts near the edge but doesn't snap forward after a rewind.
  - **Watch page:** the "behind" badge shows m:ss beyond 60 s.
  - **Docs:** Getting started gains "Rewind a live stream".
- **Validation:**
  - Web typecheck and lint pass. The transcoder container was rebuilt and logs a "600-segment live window".
  - Real RTMP test (ffmpeg test pattern, about 90 s live), headless Chrome:
    - The seekable window grew to 0–94 s.
    - Dragging to 30% seeked to 27.6 s (label "−0:59", badge "1:05 behind").
    - Controls stayed visible while on the bar.
    - LIVE jumped back to 89.7 s ("6.3s behind").
    - Screenshots checked. No page errors. Test user, stream and publisher removed.
- **Known limitations:**
  - Rewind needs the multi-quality ladder (not the passthrough fallback).
  - Disk on the HLS volume grows with the window × concurrent streams.
  - No preview thumbnails on the live bar.
  - Live chat keeps showing current messages while you're behind (as on YouTube).

### 2026-12-16 — Replay (VOD) viewer page redesign: chat replay, resume, likes, views, up next

- **Type:** Feature / Frontend / API
- **Status:** Validated locally, awaiting owner review. Branch `feat/vod-viewer`.
- **Research.** Features compared against YouTube, Twitch and Kick replay pages, then picked by what StreamLine's data supports:
  - chat replay synced to the video (Twitch);
  - resume where you left off and timestamp links (YouTube);
  - like and view counts, share at the current time;
  - theater mode; up next with autoplay and a countdown;
  - a rich description panel (views, date, category, language, tags, peak live viewers, qualities, keyboard shortcuts).
- **Player seek bar.** The Video.js neutral skin's time slider was about 2 px with a handle only on hover. It is now a 5 px track that grows to 8 px on hover or drag, with an always-visible mint handle, a visible buffered segment and a mint fill. `VideoPlayer` adds `onPause`, `onEnded`, `onTimeUpdate`, `startAt` and a `controlsRef` (seek / play / currentTime).
- **API:**
  - Migration `20261216120000_vod_viewer`: `recordings.view_count`, `watch_history.progress_seconds`, table `recording_likes`.
  - `RecordingDTO` gains `description`, `tags`, `language`, `viewCount`, `likeCount`, `peakViewers`.
  - `GET /recordings/:id` returns `{ recording, viewer: { liked, resumeAt } | null }`. `resumeAt` ignores the first 10 s and the last 15 s.
  - New routes:
    - `POST /recordings/:id/view`: counted once per user or IP every 6 h via Redis.
    - `PUT` / `DELETE /recordings/:id/like`.
    - `GET /recordings/:id/chat?from=&limit=`: chat replay with offsets relative to the recording start and channel roles; deleted and held messages excluded; paged by `nextFrom`.
  - `POST /recordings/:id/watch` accepts `progressSeconds`.
  - `GET /recordings` adds `category` and `exclude` filters.
  - OpenAPI updated.
- **Web — `/vod/[id]` rebuilt:**
  - Layout: player + info on the left; a sticky side panel with **Chat replay** and **Up next** tabs. Theater mode (remembered) puts a full-width player above both.
  - Channel row: avatar, follower count, Follow.
  - Actions: Like with a count (guests go to log in), Share dialog (copy, start at the current time, native share), Report, Theater.
  - Description card with show more/less.
  - **Chat replay** (`components/vod/ChatReplay.tsx`): loads in chunks around the playhead, reloads on big seeks, clickable timestamps seek, role badges, "Latest messages" jump.
  - **Up next:** more from the creator, then the same category, then the latest replays. Autoplay switch (remembered) with an 8 s countdown overlay (Cancel / Play now).
  - **Resume:** a toast with "Start over". `?t=` supports `90`, `1:30` and `1m30s`.
  - **Progress** is saved every 15 s, on pause and at the end. The first play counts a view and updates "Recently watched".
- **Docs:** Getting started gains a "Watching replays" section.
- **Tests:**
  - `vod-viewer.test.ts` (6): details and viewer state, view dedupe, likes, resume bounds, chat replay offsets/roles/exclusions/paging, related by category.
  - Two flaky account email tests now poll / filter by address instead of fixed sleeps and global outbox counts.
- **Validation:**
  - API: 153 passed, 0 failed, 3 consecutive runs. Web typecheck and lint pass.
  - Headless Chrome on a real 3:26 replay with seeded chat:
    - The seek handle has opacity 1 and a 5 px track.
    - At 10 s chat shows the 4 messages up to 0:09; clicking a timestamp seeks to about 1.7 s.
    - Like toggles to 1. The view count shows 1 view. Pausing at 100 s saved progress 100.
    - A reload resumed at about 100 s. `?t=1m10s` started at 70 s. Theater works. A guest sees 3 Up next items.
    - No page errors. The temporary user and its chat were deleted.
- **Known limitations:**
  - No seek-preview thumbnails (they need sprite generation in the transcoder).
  - No chapters, comments, "watch later" or clips yet.
  - Views are deduplicated per IP for guests (shared networks count once per 6 h).
  - Progress isn't saved on tab close (only every 15 s and on pause).

### 2026-12-15 — Account menu with Help & docs; personal "Recently watched" in the sidebar

- **Type:** Feature / UX / API
- **Status:** Validated locally, awaiting owner review. Branch `feat/admin-console`.
- **Changes made in this task:**
  - **Account menu.** The sidebar profile card (in all three shells) is now a menu button. It shows your name and email and offers: Your channel, Creator Studio, Settings, **Help & docs** and **Terms & privacy** (both open `/docs` in a new tab), and Sign out.
    - The row of Help/Terms/Privacy/Guidelines links under the sidebar was removed.
    - Guests get a single "Help & docs" link in the sign-up card.
    - `MenuItem` gains an `external` prop.
  - **Recently watched.**
    - The sidebar replays used to be the same latest platform replays for everyone. They are now each signed-in user's own history: empty for guests and new accounts, filled as replays are played.
    - Migration `20261215140000_watch_history`: table `watch_history` (user, recording, last watched; cascades on delete).
    - API: `GET /recordings/history?limit=` (only replays the user can still watch), `POST /recordings/:id/watch`, `DELETE /recordings/history`. Documented in OpenAPI.
    - Web: `VideoPlayer` gets an `onPlay` prop, using a capture-phase `play` listener. The VOD page records the first play.
- **Validation:**
  - API typecheck passes. `watch-history.test.ts` (4 tests) and the OpenAPI coverage test pass.
  - Headless Chrome:
    - A guest sees 0 sidebar replays and a docs link that opens a new tab.
    - A new account sees 0. After playing a replay, the history has 1 row and the sidebar shows it.
    - The profile menu lists all six items, and the docs items have `target=_blank`.
    - Screenshot checked. No page errors.
- **Known limitations:**
  - There is no UI yet for clearing watch history; the API exists.

### 2026-12-15 — Standalone docs site (/docs) + compact admin badge

- **Type:** Frontend / Docs / UX
- **Status:** Validated locally, awaiting owner review. Branch `feat/admin-console`.
- **Changes made in this task:**
  - **Docs site** at `/docs`, with its own layout and no app sidebar or header (`app/docs/layout.tsx`, `components/docs/*`):
    - **Top bar:** "Back to StreamLine", logo + "Docs", search over every page and section heading (⌘K or /, arrow keys + Enter), theme toggle.
    - **Left nav** grouped Get started / Safety / Legal; mobile drawer.
    - **Each page:** breadcrumb, title, last-updated date, a print button on legal pages, anchor links on headings, a sticky "On this page" list that tracks scrolling, previous/next, footer.
    - **Home** with doc cards.
  - **Pages:**
    - New guides: Getting started, Going live, Moderating your chat, Reports & appeals. Written from the real features (checked against the analytics fields).
    - The legal pages moved to `/docs/terms`, `/docs/guidelines`, `/docs/privacy` and `/docs/legal`; the content is now data in `components/docs/content/*`.
    - The old `/terms`, `/guidelines`, `/privacy` and `/legal` routes permanently redirect.
    - Unknown slugs return 404.
  - **App links:** links from the app (sidebar "Help & docs" / Terms / Privacy / Guidelines, sign-up, the suspended notice, Admin → Settings) open the docs in a new tab. The announcement link placeholder now suggests `/docs/guidelines`.
  - **Removed** the old legal pages inside the viewer shell and `components/legal/LegalDoc.tsx`.
  - **Admin badge:** the brand badge reads "Admin" with a crown and a "Super admin" tooltip for super admins, instead of the "Super admin" text that was cut off. `ShellFrame`'s `badge` prop accepts a React node.
- **Validation:**
  - Web typecheck and lint pass.
  - Headless Chrome:
    - `/terms` redirects to `/docs/terms`; no `.sl-side` app sidebar.
    - Searching "shield" finds "Shield Mode for raids", and Enter jumps to `/docs/moderating-chat#shield`.
    - `/docs/nope` returns 404. Mobile layout checked.
    - The badge's right edge (269 px) is inside the sidebar (288 px).
    - Screenshots checked. No page errors.

### 2026-12-15 — Admin console v2 (triage, platform reasons & appeals, settings, legal pages)

- **Type:** Feature / Admin / Trust & safety / Legal / API / Frontend / Docs
- **Status:** Validated locally, awaiting owner review. Branch `feat/admin-console`.
- **Decision:** [ADR-0013](../decisions/0013-admin-console-platform-actions.md). [`MODERATION.md`](../product/MODERATION.md) is updated: DSA Art. 11–12, 17, 20 and 21 move to ✓, Art. 14 to ◐.
- **Changes made in this task:**
  - **Database** (migration `20261215120000_admin_console`):
    - `users`: suspension fields (until, category, reason, by) and `terms_accepted_at`.
    - `reports`: `priority`, `assigned_to_id`, `resolution`, plus an index.
    - New tables `account_appeals` and `platform_settings`; notification type `PLATFORM_ACTION`.
  - **API:**
    - `/admin/dashboard`.
    - The reports queue: filters, pages, counts, claim/unclaim, priority, bulk, resolution notes, `/admin/messages/:id/delete`.
    - Users: filters, sort, pages; `/admin/users/:id` 360° view; `revoke-sessions`, `verify-email`.
    - Suspensions with a reason and duration that also resolve reports, plus email + notification. Force-end with a reason.
    - `/admin/appeals` (+ resolve). `/admin/settings` (super admins write).
    - `/admin/audit` with filters and cursor, and `/admin/audit/export` (CSV).
    - Public `/platform/status`. `/auth/suspension` and `/auth/suspension/appeal`.
    - Login returns 403 with the suspension details after a correct password.
    - Signup honours the sign-ups switch (invites bypass it) and records terms acceptance.
    - Maintenance middleware. Report priorities set from the reason and escalated when an account is reported repeatedly.
    - `lib/platform.ts` (`getPlatformSettings`, `isSuspended`, `primePlatformSettings` for tests).
    - OpenAPI documented.
  - **Realtime:** handles `message-deleted` from the API.
  - **Shared code:** `PLATFORM_REASON_CATEGORIES` and labels, `platformActionNotice()`, and the new DTOs; the new validation schemas.
  - **Web:**
    - New `AdminShell` with queue badges, quick search and the profile card.
    - Pages: Dashboard, Reports, Appeals (new), Users, User detail (new), Live streams, Settings (new), Audit log.
    - `components/admin/shared.tsx`, including `PlatformActionDialog`. `AdminConsole.tsx` removed.
    - `PlatformBanner` in every shell.
    - Legal pages `/terms`, `/guidelines`, `/privacy`, `/legal` (`components/legal/LegalDoc.tsx`) and sidebar legal links.
    - Sign-up: terms checkbox and a paused notice. Login: `SuspendedNotice` with the appeal.
  - **Tests:** the old tests were updated for the required reasons and the 403. The staff test now restores the super admins it demotes. The moderation suites poll for Redis events instead of fixed sleeps (they flaked under parallel load).
- **Validation:**
  - API: 143 passed, 0 failed, 4 consecutive runs after the test fixes. The new `admin-console.test.ts` adds 12 tests. Before the fixes there were intermittent failures from Redis event timing and from a parallel suite demoting super admins.
  - Web and API typecheck and lint pass.
  - Headless Chrome, as a temporary super admin with a reported live creator:
    - The dashboard, reports (urgent first, "2 open reports"), users, the user view and settings render.
    - Suspension through the UI (3 days, harassment, note) resolved the open reports.
    - The banner was published and showed on `/discover`; the Terms page rendered.
    - The suspended user saw the reason and end date at sign-in and filed an appeal, which shows in Appeals and the audit log. Sign-up shows the terms checkbox.
    - No page errors. Temporary accounts deleted; banner removed.
- **Known limitations:**
  - The legal pages are starting text that needs a lawyer.
  - Emails go through the configured SMTP (Mailpit in dev).
  - The appeal window (6 months) and "a different reviewer" are not enforced.
  - Maintenance mode doesn't pause socket chat.
  - The dashboard series uses raw SQL per table (fine at this scale).
  - The Live streams page was empty in the browser run because the dev media sync ends fake LIVE streams.
  - Illegal-content / CSAM / NCII intake, DMCA workflows, transparency reports and retention jobs are still to do.

### 2026-12-14 — Channel moderation suite (Studio Moderation redesign)

- **Type:** Feature / Moderation / Realtime / API / Frontend / Docs
- **Status:** Validated locally, awaiting owner review. Branch `feat/studio-recordings`, stacked on the Recordings commit.
- **Research:** [`docs/product/MODERATION.md`](../product/MODERATION.md) compares YouTube Live, Twitch and Kick, and maps the EU DSA, UK OSA, US (Section 230, DMCA, 18 U.S.C. §2258A, TAKE IT DOWN, COPPA), India IT Rules 2021, Australia OSA and GDPR to what StreamLine has. It is engineering research, not legal advice.
- **Decision:** [ADR-0012](../decisions/0012-channel-moderation-suite.md).
- **Changes made in this task:**
  - **Database** (migration `20261214120000_channel_moderation`):
    - New columns on `channel_chat_settings`: chat on/off, follow age, account age, verified email, unique chat, chat delay, AutoMod level, blocked/allowed terms, rules, Shield Mode plus snapshot.
    - `chat_messages`: `held`, `held_reason`, `reviewed_by_id`, `reviewed_at`. `channel_bans.category`. `notifications.body`.
    - New tables: `channel_vips`, `channel_warnings`, `channel_unban_requests`, `channel_user_notes`, `channel_mod_actions`.
    - Four new notification types.
  - **Realtime** (`services/realtime`):
    - AutoMod (`chat/automod.ts`, new dependency `obscenity`). Blocked terms with wildcards and look-alike folding.
    - VIPs. Account-age, verified-email, follow-age and unique-chat checks. Chat off. Chat delay.
    - Held messages go to the `mods:<streamId>` room; new events `mod:review`, `mod:warn` and `chat:ack-warning`.
    - Reasons on bans and timeouts. Moderation log rows and notification notices (`chat/audit.ts`).
    - First-time chatter flag; `channelUsername` in the join result.
  - **API** (`/moderation`):
    - `?channel=` context lets moderators act on channels they moderate.
    - New routes: `/channels`, `/overview`, `/shield`, `/vips`, `/warnings`, `/held` (approve/deny), `/unban-requests` (resolve), `/appeals/:username`, `/log`, `/users/:username` (card, notes), `/notes/:id`.
    - Bans now take a category and notify the user. All routes documented in OpenAPI.
  - **Shared code:**
    - `@streamline/types`: reason categories, `restrictionNotice()` and `formatModDuration()`, plus the new DTOs.
    - `@streamline/validation`: the new schemas.
  - **Web:**
    - Studio Moderation rebuilt with 7 tabs (`components/studio/moderation/*`) and a channel switcher for moderators.
    - `ModActionDialog`.
    - `ChatPanel`: held queue, warn/time out/ban with reasons, a rules agreement, a rules info dialog, VIP and first-message badges, restriction reasons, Request unban, warning acknowledgement, held notice.
    - `useChat`: new events and de-duplication.
    - Notifications show the notice body.
- **Files:** `packages/database/prisma/schema.prisma` and the migration; `packages/types/src/index.ts`; `packages/validation/src/index.ts`; `services/realtime/src/{server.ts,chat/service.ts,chat/permissions.ts,chat/limits.ts,chat/automod.ts,chat/audit.ts}`; `services/realtime/package.json`; `services/realtime/tests/chat.test.ts`; `apps/api/src/modules/moderation/*`, `apps/api/src/modules/notifications/notifications.service.ts`, `apps/api/src/openapi.ts`; `apps/api/tests/{moderation,channel-moderation}.test.ts`; `apps/web/src/app/(platform)/studio/moderation/page.tsx`; `apps/web/src/components/studio/moderation/*`; `apps/web/src/components/app/{ChatPanel,ModActionDialog}.tsx`; `apps/web/src/lib/{api,chat,notifications}.ts`; `apps/web/src/app/(platform)/(viewer)/notifications/page.tsx`; `apps/web/src/components/shell/PlatformRoot.tsx`; `apps/web/src/styles/app.css`; `docs/product/{MODERATION,FEATURES}.md`; `docs/decisions/0012-channel-moderation-suite.md`; `pnpm-lock.yaml`.
- **Validation:**
  - `turbo lint typecheck`: 20/20 tasks pass. Web typecheck and lint are clean. The production web build compiles (`/studio/moderation` 17 kB). Transcoder: 21 tests pass. Web: 18 tests pass.
  - API tests: 131 passed, 0 failed (twice in a row). The new `channel-moderation.test.ts` adds 10 tests.
    - One earlier run had 4 failures in the old `moderation.test.ts`: its Redis subscriber dropped ("ERR Can't execute 'info'"). It did not reproduce; treat it as a possible flake.
  - Realtime tests: 20 passed, 6 of them new: AutoMod hold and review, blocked terms and VIP bypass, account age / verified email / unique chat / chat off, delay and first-time flag, warning and acknowledgement, ban reason with notice and log.
  - Headless Chrome, with creator, moderator and viewer accounts:
    - Rules prompt, then the AutoMod hold notice, then the creator approves inline and the viewer sees the message. Blocked term rejected.
    - Ban from Studio with a reason: the viewer sees the reason and gets the notice; the appeal shows as pending.
    - The Unban requests, People (user card), Activity log and Review queue tabs render.
    - The moderator view shows the channel switcher and read-only settings.
    - Shield Mode on and off restores the previous settings.
    - Screenshots checked. No page errors. Temporary accounts deleted.
- **Known limitations:**
  - Platform-level legal duties are not built: legal pages, statements of reasons and appeals for admin suspensions, illegal-content and CSAM/NCII intake, DMCA, transparency reports, retention jobs. See MODERATION.md §4.
  - Blocked terms match whole words, so "v-buckswhat" slips past "free v-bucks"; creators can add `*`.
  - No ban-evasion detection, ML classifier, pinned messages or clear-chat.
  - Shield Mode overwrites edits made to its fields while it is on.
  - Moderators stay in the `mods:` room until they rejoin after being removed.
  - The light theme was not screenshot in this pass.

### 2026-12-14 — Studio Recordings page redesign

- **Type:** Frontend / UX
- **Status:** Validated, awaiting owner review. Branch `feat/studio-recordings`.
- **Changes made in this task** (`/studio/recordings`, on TanStack Query; no API changes):
  - **Summary cards:** Replays (and how many are recording now), Total length, Storage used, Visibility (N / M public, hidden count).
  - **Filter tabs with counts:** All / Public / Hidden / Processing / Failed. Plus **search** by title and **sort** (newest, oldest, longest, largest). A specific empty state per filter.
  - **Rows:**
    - Checkbox; thumbnail with a duration overlay; title, date and category; quality chips (720p/480p/360p).
    - Status pill (Ready / Recording / Failed); an inline **Public/Hidden switch** (toast); length; size.
    - **Watch** plus a ⋯ menu: Open replay page, Copy link, Stream analytics, Edit title & thumbnail (the stream's Edit details page) and Delete (with confirmation).
  - **Bulk actions:** select rows, or all selectable rows in the view, then **Make public / Hide / Delete** with a single confirmation for delete. Partial failures are reported. In-progress recordings can't be selected.
- **Validation:** web typecheck and lint pass. Headless Chrome with 5 seeded recordings (3 ready — 2 public and 1 hidden — plus 1 failed and 1 recording):
  - Stats read "3 · 1.8 h · 351.0 MB · 2 / 3 public"; tabs "All 5 | Public 2 | Hidden 1 | Processing 1 | Failed 1".
  - Selecting 2 and pressing Hide moved them (Public 0, Hidden 3). Searching "azure" leaves 1 row.
  - Screenshot checked. The temporary account was deleted.

### 2026-12-14 — Fix: deleting a chat message during a buffer flush

- **Type:** Bug fix / Realtime
- **Status:** Validated. Branch `feat/viewer-stream-details` (PR #14).
- **Problem:** `ChatBuffer.flush()` removes messages from memory before the database `createMany` commits. A `mod:delete` arriving in that window found the message in neither place and returned `NOT_FOUND`. This made the realtime test "lets moderators delete messages; viewers only their own" fail on PR #14's CI run (it passes locally); it could also happen in production under load.
- **Fix:** `services/realtime/src/chat/service.ts` `deleteMessage`: on a miss, wait for the in-flight flush (`buffer.flush()`) and look the message up again before reporting it missing.
- **Validation:** realtime typecheck and lint pass; the realtime suite passes 3/3 consecutive runs (14 tests each).

### 2026-12-14 — Stream manager v2: YouTube Live Control Room layout

- **Type:** Frontend / UX
- **Status:** Validated, awaiting owner review. Branch `feat/viewer-stream-details`.
- **Changes made in this task** (the owner found v1 too big and unbalanced; publishing logic unchanged):
  - **Compact header:** status, live timer and viewers on one line with the title. Small **Watch page / Edit** buttons and a normal-size **Go live** (40px, pulsing dot) / **End stream**. The large control-bar card was removed.
  - **Row 1, one card** (as in YouTube's control room):
    - A **smaller preview** (16:9, about half width) with a compact **Webcam / Streaming software** switch above it.
    - Beside it, **stream details**: title, description (3 lines), tags and an Edit link.
    - Below both, a full-width strip of 8 setting chips: category, visibility, language, audience, replay, paid promotion, scheduled, last live.
  - **Row 2: Stream health as the priority:** an overall rating pill and six tiles with icons and large values (3×2, or 6 across at 1700px and wider), plus quality chips.
  - **Encoder setup** card (server URL plus stream key generate/rotate/copy, with long keys truncated) appears **only in Streaming software mode**.
  - **Live chat:** a full-height sticky right column.
  - The v1 stream-manager CSS was replaced; shared helpers were kept.
- **Validation:** web typecheck and lint pass. Headless Chrome:
  - The 8 detail chips render. OBS mode shows the generated key.
  - **Go live through a real RTMP encoder:** the header showed "Live 0:00:05 · 0 watching", health read "Receiving video", the button became End stream, and ending returned it to Go live.
  - Screenshots checked (fixed unbalanced preview height, the overflowing key and truncated tile labels). The temporary account was deleted.

### 2026-12-14 — Stream manager redesign

- **Type:** Frontend / UX
- **Status:** Validated, awaiting owner review. Branch `feat/viewer-stream-details`.
- **Changes made in this task** (`/studio/[id]`; publishing, reconnect and OBS logic unchanged):
  - **Control bar:** thumbnail (hidden until the first live frame exists), status pill, a **live timer**, live viewers, title and key facts (category · visibility · language · 18+), with **Watch page**, **Edit details**, and a large **Go live** (red, pulsing dot) / **End stream** button.
  - **Preview panel:** the **Browser camera / OBS** switch moved into its header (disabled while broadcasting).
    - **Browser camera:** camera preview only (mic/camera toggles, an on-preview LIVE tag and Reconnect); no stream key shown.
    - **OBS:** numbered setup steps, server with copy, the **stream key** (generate / rotate with confirmation, shown once, copy) and recommended encoder settings.
  - **Stream health:** an overall rating pill (Excellent / Fair — low bitrate / Poor — packet loss / Receiving video / Waiting for OBS / not connected), six icon tiles (viewers, peak, bitrate, frame rate, resolution, packet loss) and viewer quality chips.
  - **Stream details:** a structured overview with the thumbnail (custom vs live frame), title, full description and tags, plus a two-column list: category, visibility, language, schedule, audience, paid promotion, replay, created, last live, peak viewers. **Edit details** opens the full form.
  - **Live chat** is first in the sticky right column at near-full viewport height, so no scrolling is needed. The separate stream-key card was removed; a small note points to OBS mode and Settings.
  - The inline settings form (and its categories/form state) was removed in favour of the Edit details page. The new classes avoid an old unused `.sl-details` rule.
- **Validation:**
  - Web typecheck and lint pass.
  - Headless Chrome, as the owner of a stream with full details:
    - The details list renders all 10 fields.
    - OBS mode → Generate key shows the server and key.
    - **Go live via a real RTMP encoder:** the control bar showed "Live 0:00:06", health read "Receiving video", the button became "End stream", and ending returned it to "Go live".
    - Screenshots checked. The temporary account was deleted.

### 2026-12-14 — Viewers see stream details: 18+ gate, paid promotion, language, upcoming

- **Type:** Feature / Frontend / Backend
- **Status:** Validated, awaiting owner review. Branch `feat/viewer-stream-details` (stacked on `feat/studio-dashboard`, PR #13).
- **Changes made in this task:**
  - **API:**
    - `ChannelProfile.upcoming`: the channel's **public** streams scheduled for the future (offline/ended), soonest first, up to 6 (`streamsService.listUpcoming`).
    - `RecordingDTO` now carries the stream's `isMature` and `paidPromotion`.
    - OpenAPI updated.
  - **Web — shared** `components/app/StreamNotices.tsx`:
    - `useAgeGate` + `AgeGate`: an "Age-restricted content" screen in place of the player. "I'm 18 or older — continue" is remembered per stream for the browser session; creators skip it.
    - `PaidPromotionChip`: inline, or as an overlay on the player.
    - `UpcomingState`: "Upcoming · Starts in 1d 1h", the full date and time, and a follow nudge; refreshes every 30 s.
    - `scheduleLabel`.
    - `lib/language.ts` turns language codes into names in the viewer's locale (`Intl.DisplayNames`).
  - **Watch page:**
    - The age gate comes first.
    - Scheduled offline streams show the upcoming state (until 15 minutes past the start time).
    - A paid-promotion overlay appears while live.
    - Info badges: Upcoming date (instead of the status), **18+**, **Includes paid promotion**, **language**, category and tags.
  - **Replay page:** age gate, paid-promotion overlay, and 18+ / paid-promotion badges.
  - **Channel page:** an **Upcoming streams** section of date cards linking to the watch page.
  - **Cards:** stream and recording cards show an **18+** badge.
- **Validation:**
  - API suite 121 passing (new: channel upcoming is public-only and ordered, carries `isMature`; recordings carry `isMature`/`paidPromotion`).
  - Web typecheck and lint pass.
  - Headless Chrome as a guest on an 18+, paid-promotion, Hindi stream scheduled for tomorrow:
    - The age gate is shown; after continuing, the upcoming state reads "Starts in 1d 1h · Tuesday 15 December · 02:25 · Follow the channel…".
    - Badges: "Upcoming · Tue 15 Dec, 02:25 | 18+ | Includes paid promotion | Hindi | #coding".
    - The gate is remembered after a reload. The channel page lists the upcoming stream.
    - Screenshots checked. The temporary account was deleted.
- **Known limitations:** the 18+ gate is a self-declaration (no date of birth is stored), the same for guests and signed-in users.

### 2026-12-13 — Studio Streams page completed: filters, search, sort, actions menu, edit details

- **Type:** Frontend / UX
- **Status:** Validated, awaiting owner review. Branch `feat/studio-dashboard`.
- **Changes made in this task:**
  - **Streams page** (`/studio/streams`, YouTube Studio "Content" style, on TanStack Query):
    - Header with counts ("5 streams · 2 scheduled · N live now") and **Create stream**.
    - **Filter tabs with counts:** All / Live (includes starting) / Scheduled / Drafts / Ended.
    - **Search** across title, tags and description.
    - **Sort:** newest (live first) / oldest / most viewers / title A–Z.
    - A specific empty state per filter, with a CTA.
  - **Row actions** (new `StreamActions`, used by the streams table and the dashboard list): a primary **Go live / Manage** button plus a ⋯ menu with **Edit details**, **Open watch page**, **Copy link** (toast), **Analytics** (ended streams) and **Delete** (with confirmation).
  - **Edit details** page (`/studio/streams/[id]/edit`):
    - The create form became a shared `components/studio/StreamDetailsForm.tsx` used for both creating and editing.
    - Edit mode prefills every field (including the current custom thumbnail, which can be replaced or removed) and saves with `PATCH`. The schedule is only sent when it changed.
    - Buttons: **Save changes** / **Open stream manager**.
    - This closes the earlier gap where the new fields couldn't be edited after creation.
  - The Studio top bar title reads "Edit stream" on that route.
- **Validation:** web typecheck and lint pass. Headless Chrome with 5 streams (2 ended, 2 scheduled, 1 draft):
  - Tab counts are correct, and the Scheduled, Drafts and Live filters work (Live shows its empty state).
  - Searching "gsoc" leaves 2 rows. The ⋯ menu shows the correct items.
  - Edit details opened prefilled; changing the title and turning on 18+ saved (API shows the new title, `isMature: true`, description kept) and returned to `/studio/streams`.
  - Screenshots checked. The temporary account was deleted.

### 2026-12-13 — Studio analytics: metric-tab chart, compact stats

- **Type:** Frontend / UX
- **Status:** Validated, awaiting owner review. Branch `feat/studio-dashboard`.
- **Changes made in this task** (`/studio/analytics`, now on TanStack Query):
  - **Main chart (YouTube Analytics style):** one full-width chart (300px) with **metric tabs** showing each period total: Watch time (area), Peak viewers, Chat messages, New followers (bars, each with its own colour and a caption). This replaces the tall half-empty watch-time card and the two small side charts, removing the dead space.
  - **Supporting stats** in a compact row with icons: Unique viewers (chatters), Avg watch time, Time live (broadcasts), Reconnects. They don't duplicate the tab totals.
  - **Header:** "Channel analytics", with a segmented range control (7 days / 30 days / All time).
  - **Streams in this period** table with right-aligned numbers and a Details button.
  - The charts accept a `height` prop.
- **Validation:** web typecheck and lint pass. Headless Chrome with an account seeded with 4 broadcasts of minute buckets:
  - Tabs read "Watch time 33.1 h · Peak viewers 21 · Chat messages 0 · New followers +0".
  - Switching to Peak viewers renders 4 bars.
  - Dark and light screenshots checked. The temporary account was deleted.

### 2026-12-13 — Studio dashboard: layout that scales with content

- **Type:** Frontend / UX
- **Status:** Validated, awaiting owner review. Branch `feat/studio-dashboard`.
- **Changes made in this task:**
  - **Layout:** two independent columns, so the gap between the cards is gone.
    - Left: **Latest stream** with **Your streams** directly below.
    - Right: **Upcoming** and **Last 30 days**, sticky on wide screens and stacked below 1200px.
  - **Bounded content:**
    - Upcoming shows at most 3 streams (soonest first), with "View all N scheduled".
    - The dashboard shows the 5 most relevant streams (live/starting first, then scheduled soonest first, then most recent), with "View all N" linking to the Streams page, which keeps the full table.
  - **Compact streams list** (new `StreamsList`): thumbnail, title, state pill, date ("Starts 14 Dec, 23:33" / "N watching" / date), peak, and actions. It replaces the wide table on the dashboard, where the table squeezed titles out and overflowed the panel.
  - **Upcoming empty state:** a compact row with an icon, "Nothing scheduled · Let followers know when to tune in", and a **Schedule** button, instead of a blank card.
- **Validation:** web typecheck and lint pass. Headless Chrome, two accounts:
  - **Light** (2 ended streams): the empty Upcoming card and 2 rows.
  - **Heavy** (9 streams, 5 scheduled): Upcoming 3 plus "View all 5 scheduled"; 5 rows plus "View all 9"; scheduled streams in date order.
  - Full-page screenshots checked. Temporary accounts were deleted.

### 2026-12-13 — Creator Studio dashboard and YouTube-style "Create stream"

- **Type:** Feature / Backend / Frontend / Data
- **Status:** Validated, awaiting owner review. Branch `feat/studio-dashboard`.
- **Changes made in this task:**
  - **Database:** migration `20261213210000_stream_details` adds to `streams`: `thumbnail_key` (custom thumbnail), `language` (BCP 47), `scheduled_for`, `is_mature` (18+), `record_replay` (default true) and `paid_promotion`.
  - **API:**
    - The create/update stream schemas accept `language`, `scheduledFor` (must be in the future and within a year: `INVALID_SCHEDULE`), `isMature`, `recordReplay` and `paidPromotion`.
    - `StreamDTO` exposes these plus `hasCustomThumbnail`. `thumbnailUrl` prefers the custom thumbnail, then the live frame.
    - New `PUT/DELETE /streams/:id/thumbnail` (owner only; raw PNG/JPEG/WebP up to 2 MB; key `thumbnails/custom-<id>-<ts>.<ext>`). The old object is deleted on replace, removal and stream deletion.
    - **Replays:** use the custom thumbnail when it exists. Recording does **not** start when `recordReplay` is false.
    - `imageType` moved to `lib/image.ts` (shared by avatars and thumbnails).
    - OpenAPI updated.
  - **Web — Create stream page** (`/studio/streams/new`), modelled on YouTube's create flow:
    - **Details:** title and description with counters; a **thumbnail upload** (click or drag-drop, preview, validation); category; stream language; tags as chips (Enter / comma / Backspace, max 10).
    - **Visibility:** cards (Public / Unlisted / Private) and a **Schedule for later** switch with date-time (local timezone shown).
    - **Audience:** 18+ restriction and paid-promotion switches.
    - **Replay:** a "Save a replay" switch, plus a pointer to Moderation for chat rules.
    - A sticky **live preview card** (thumbnail, title, facts) with **Create and go live** / **Save for later** (or **Schedule stream**).
  - **Web — Dashboard** (`/studio`):
    - Header: "Channel dashboard" with **Create stream**.
    - **Stats:** Broadcast status, Followers (+N in 30 days), Peak viewers, and **Watch time (30 days)** with unique viewers. This replaces the stream-key card; the stream key stays in Settings and the stream manager.
    - **Latest stream** panel (thumbnail, peak, watch time, chat, new followers; links to stream analytics and going live again), or a 3-step "Start your first stream" guide.
    - **Upcoming** scheduled streams.
    - **Last 30 days** summary.
    - **Your streams** table, YouTube-style: thumbnail, description snippet, Live / Starting / Scheduled / Draft / Ended state, visibility, date, peak, and actions (Go live / Manage, Stats, Delete).
    - The Quick links card was removed.
  - **Streams page:** the inline create form was replaced by the new **Create stream** page. The old `CreateStreamForm` component was removed.
  - **Studio sidebar and header:**
    - The bottom now has **Back to StreamLine** above the shared **profile card** with sign-out (`components/shell/ProfileCard.tsx`, also used by the viewer sidebar).
    - The header avatar menu was removed; staff get the subtle Admin console button, as in the viewer app.
  - **Fix:** a legacy global `dl/dt/dd` style from the old landing page leaked into the dashboard summary; it is now overridden inside the app.
- **Validation:**
  - API suite 120 passing (new `stream-details.test.ts`: all new fields, defaults, invalid schedule/language, thumbnail upload/serve/remove plus non-image and anonymous rejection, no recording when replays are off).
  - Web typecheck and lint pass.
  - Headless Chrome:
    - The dashboard shows the 4 stats, the latest stream, Upcoming ("16 DEC Weekly Q&A") and a 2-row streams table.
    - Filling the whole create form with a real PNG thumbnail and saving created the stream with every field persisted (unlisted, tags, category, language, paid promotion, replay, `hasCustomThumbnail`). The thumbnail served 200 `image/png` from the HLS origin.
    - Screenshots checked.
  - Temporary accounts were deleted.
- **Known limitations:**
  - The stream manager (`/studio/[id]`) still edits only title/category/tags/visibility/description; the new fields can be changed through the API but are not in its form yet.
  - Viewers don't yet see the 18+ warning, the paid-promotion disclosure, the language or the "Upcoming" schedule on watch and channel pages.

### 2026-12-13 — Following page: remove the category sections

- **Type:** Frontend / UX
- **Status:** Validated, awaiting owner review.
- **Changes made in this task:** removed the "Find more channels" rail card (category chips plus notification tip) and the "Explore more channels" category-tile section from the Following page, as the owner requested. Their unused CSS was deleted too. The header "All ▾" category menu stays. `CategoryTiles` is still used on Discover.
- **Validation:** web typecheck and lint pass. Headless Chrome full-page screenshot checked (account following 2 channels). The temporary account was deleted.

### 2026-12-13 — Following page: spacing, compact status pills, no empty areas

- **Type:** Frontend / UX
- **Status:** Validated, awaiting owner review.
- **Changes made in this task:**
  - **Spacing:**
    - More room below the top bar on every viewer page (`.sl-top` bottom padding 18 → 28px), so the All/Search row no longer crowds the page title.
    - Larger section gaps on Following (40px).
  - **Status messages:** the full-width "Nobody you follow is live" strip and the "no replays yet" strip are now compact inline pills (`.sl-status-pill`).
  - **No empty areas:**
    - The main column ends with **Explore more channels**, the category tiles.
    - The right column is a sticky stack: **Channels you follow**, then a **Find more channels** card (category chips plus a "you get a notification when a channel goes live" tip).
    - `CategoryTiles` moved to `components/app/CategoryTiles.tsx`, shared by Discover and Following.
- **Validation:** web typecheck and lint pass. Headless Chrome (account following 2 channels): viewport and full-page screenshots checked; no page errors. The temporary account was deleted.

### 2026-12-13 — Following page redesign

- **Type:** Frontend / UX
- **Status:** Validated, awaiting owner review.
- **Changes made in this task** (`app/(platform)/(viewer)/following/page.tsx`, rewritten on TanStack Query; no API changes):
  - **Two-column layout:** a main feed plus a sticky **right rail**. Below 1280px it stacks, with the rail on top.
  - **Rail — "Channels you follow":**
    - A stacked list with avatar, name, and either "● Live · title" or the date followed. Live channels come first, then alphabetical.
    - The header shows the count and how many are live.
    - A filter box appears when following more than 8.
    - A hover **unfollow** button with a toast.
  - **Main feed:**
    - A header ("Following · N channels · M live now").
    - **Live now:** stream cards, or a compact one-line status ("Nobody you follow is live right now. We'll notify you the moment they go live.") instead of the big empty banner.
    - **Latest from your channels:** replays from up to 12 followed creators, merged newest first (up to 12, 3 per row).
    - **Channels you might like:** creators with recent replays whom you don't follow (excluding yourself), as vertical cards with a one-click **Follow** that refreshes the page data.
  - **Empty states:**
    - New accounts see a "Build your feed" card plus suggestions.
    - Guests see a sign-in intro.
  - The header and sidebar are unchanged, as requested.
- **Validation:**
  - Web typecheck and lint pass.
  - Headless Chrome:
    - **New account:** 3 suggestions, empty rail; following from a suggestion updates the rail.
    - **Following 10:** "10 channels · 0 live now", 3 replays, rail of 10 with the filter ("shikhar" leaves 2 rows), unfollow shows the "Unfollowed shikhar" toast.
    - Screenshots checked (after fixing cramped suggestion cards and oversized replay cards).
  - Temporary accounts were deleted.

### 2026-12-13 — Sidebar shows only the 2 most recent replays

- **Type:** Frontend / UX
- **Status:** Validated. Branch `feat/ui-foundation` (PR #10).
- **Changes made in this task:** the "Recent replays" list in the viewer sidebar is capped at the 2 newest recordings (was 3). The Discover page's Recent replays grid is unchanged.
- **Validation:** web typecheck passes.

### 2026-12-13 — Collapsible Following list; subtle Admin console button

- **Type:** Frontend / UX
- **Status:** Validated, awaiting owner review. Branch `feat/ui-foundation` (PR #10).
- **Changes made in this task:**
  - **Following list in the viewer sidebar:**
    - The "Following" header is now a toggle button with a count and a chevron (`aria-expanded`).
    - The open/closed choice is remembered per device (`localStorage` key `sl-following-open`).
    - When collapsed, it still shows how many followed channels are live.
    - It shows up to 5 channels, with "Show N more / Show less".
  - **Header Admin console:** restyled from amber to a quiet outline button (muted text, hairline border, hover background) that matches the other header controls.
- **Validation:** web typecheck and lint pass. Headless Chrome with an account following 7 channels:
  - 5 shown with "Show 2 more"; expanding shows 7; collapsing shows 0.
  - After a reload it is still collapsed (`aria-expanded=false`).
  - Screenshots checked. The temporary account was deleted.

### 2026-12-13 — Viewer sidebar and header: no duplicated account links

- **Type:** Frontend / UX
- **Status:** Validated, awaiting owner review. Branch `feat/ui-foundation` (PR #10).
- **Changes made in this task** (owner's request):
  - **Sidebar:** Profile and Admin console were removed from the nav. The new order is:
    1. Home / Explore / Following.
    2. Followed channels.
    3. **Creator Studio** (mint "Create" tag).
    4. At the bottom: **Recent replays**, a gear **Settings** row, then a **profile card** (avatar, display name, @username → your channel) with a **sign-out** button on the right.
  - **Header (viewer app):**
    - The avatar dropdown was removed, since everything in it was duplicated in the sidebar.
    - Signed in: an amber **Admin console** badge (staff only; it collapses to the shield icon on phones), Go live, theme toggle, notifications.
    - Guests: Log in / Sign up.
- **Validation:** web typecheck and lint pass. Headless Chrome screenshots checked as a signed-in super admin (desktop and 420px phone). The temporary account was deleted.
- **Known limitations:** the Studio and Admin shells still use the avatar dropdown; they will be aligned when those pages are reviewed.

### 2026-12-13 — Theme v3 (owner's reference): neutral charcoal + mint, floating sidebar, banner hero, no gradients

- **Type:** Frontend / Design
- **Status:** Validated, awaiting owner review. Branch `feat/ui-foundation` (PR #10).
- **Changes made in this task** (follows the owner's reference screenshot and the "no gradient stuff" request):
  - **Theme tokens** (appended "Theme v3" layer in `styles/app.css`): neutral charcoal dark (`#141416` / `#1d1d20`) and a neutral light theme, with a single **mint** accent (`#5fe0bf` dark / `#0f9f7f` light).
    - Body font is now **Outfit** (`next/font`); Geist Mono stays for code.
    - **Removed every decorative gradient:** primary buttons (also the dark override), Creator Studio card, hero radial, category tiles, creator band, and the mesh placeholders behind thumbnails (now flat colours).
    - Kept: image scrims for text legibility and the skeleton shimmer.
  - **Layout:**
    - The sidebar is a floating rounded panel (28px). The main area has no frame.
    - Top bar: an "All ▾" category pill (Radix menu → `/browse?category=`), a wide pill search, round icon buttons and the avatar.
    - Pill buttons and inputs, 22px cards, 18px thumbnails, no shadows.
  - **Viewer sidebar:**
    - Home / Explore / Following, using large items with the accent colour for the active item and no pill.
    - Profile and Settings.
    - **Creator Studio** with a mint "Create" tag; **Admin console** with an amber "Super"/"Staff" tag (staff only).
    - Followed channels (only when following someone).
    - A **Recent replays** list at the bottom with thumbnails and round play buttons ("continue watching"-style).
    - Guests get a "Join StreamLine" box.
    - The categories list moved out of the sidebar into the top-bar menu and the Discover tiles.
  - **Discover hero:** a full-bleed image banner with glass chips (Live now · viewers, or Latest replay · duration), category/tag chips, a large title, creator, description, a **white "Watch now/replay" pill** and a glass secondary button. The text block grows with its content, so it doesn't overlap on phones.
  - **Category tiles:** horizontal, flat, with a tinted icon.
  - Studio and Admin pick up the same look automatically.
- **Validation:**
  - Web typecheck and lint pass; web tests pass.
  - Headless Chrome screenshots checked: dark and light Discover as a signed-in super admin (with follows), page bottom, a 420px phone (overlap fixed), and the Studio dashboard in the new theme.
  - Temporary accounts were deleted.

### 2026-12-13 — Discover page and viewer sidebar redesign

- **Type:** Frontend / UX
- **Status:** Validated, awaiting owner review. Branch `feat/ui-foundation` (PR #10).
- **Changes made in this task:**
  - **Viewer sidebar** (`components/shell/ViewerShell.tsx`):
    - Larger nav items (Discover, Following, Browse).
    - A **Categories** section with a coloured icon per category (`lib/categories.tsx`) and a live count. It fills the sidebar even with no follows.
    - **Followed channels** appear only once you follow someone (live first, up to 8).
    - **Bottom of the sidebar:**
      - A gradient-bordered **Creator Studio** card ("Go live, analytics, recordings").
      - **Admin console** for staff, with a Super/Staff badge.
      - A **profile row** (avatar, name, @username → your channel) with a **Settings gear**.
      - Guests see a "Stream on StreamLine" card plus Log in / Sign up.
    - **Header:** on desktop the avatar menu is hidden because the profile is in the sidebar. It stays on small screens.
  - **Discover page** (rewritten on TanStack Query; the live list is shared with the sidebar through one query key):
    - **Hero that never looks empty:** the most-watched **live** stream; otherwise the **latest replay** ("Nobody's live right now · catch up on the latest", with Watch replay / Go live yourself); otherwise a welcome hero.
    - **Live channels** grid, only when more than one stream is live.
    - **Browse by category**: a 4×2 tile grid with a tint per category and "N live now / Browse replays".
    - **Recent replays**.
    - A **creator call-to-action band** (Open Creator Studio / Start streaming).
    - The filter chips were replaced by the category tiles and the sidebar categories.
- **Validation:**
  - Web typecheck and lint pass.
  - Headless Chrome screenshots checked:
    - Guest (replay hero, sign-up card).
    - Signed-in super admin with 2 follows (followed channels, Creator Studio card, Admin console, profile + gear).
    - Light theme, and a 420px phone width.
    - A **real live RTMP stream** in Tech & Coding: live hero with the thumbnail, "Live now · Tech & Coding", the sidebar showing "Tech & Coding ● 1" and the tile "1 live now".
  - Temporary test accounts were deleted.

### 2026-12-13 — UI refactor (5/6): super admin, staff by email, audit log, categories, Admin console pages

- **Type:** Feature / Backend / Frontend / Data
- **Status:** Validated. Branch `feat/ui-foundation`.
- **Architectural decision:** [ADR-0011](../decisions/0011-super-admin-staff-roles.md).
- **Changes made in this task:**
  - **Database:** migration `20261213200000_super_admin_staff_audit`:
    - `user_role` enum gains `SUPER_ADMIN`.
    - New `staff_invites` table (email unique, role, inviter).
    - New `audit_logs` table (actor plus a snapshot of their name, action, target, details JSON; indexed by time).
  - **Shared:**
    - `@streamline/types`: `UserRole`, `StaffRole`, `isStaff()`, plus `StaffMember`, `StaffInviteDTO`, `StaffListResponse`, `AuditEntryDTO` and `AdminCategoryDTO`.
    - `@streamline/validation`: `staffInviteSchema`, `staffRoleSchema`, `categorySchema`.
  - **API:**
    - `requireAdmin` accepts both staff roles; new `requireSuperAdmin`.
    - `lib/audit.ts` is a best-effort audit writer, now used by every admin action.
    - New routes:
      - `/admin/staff` (GET/POST), `/admin/staff/:id` (PATCH role), `/admin/staff/invites/:id` (DELETE).
      - `/admin/audit` (super admin).
      - `/admin/categories` CRUD (admins; the slug is generated; duplicates return 409; delete uncategorises streams).
    - **Invites:** sent as a branded email. Signup applies a pending invite's role.
    - **Safety rules:**
      - The last super admin can't be demoted (`LAST_SUPER_ADMIN`).
      - Staff can't be suspended.
      - Suspended accounts can't be made staff.
    - The realtime service treats both staff roles as platform admins in chat.
    - The `create-admin` CLI takes `--super`.
    - OpenAPI updated.
  - **Web:**
    - The Admin console is split into pages: `/admin` (overview cards plus the reports queue), `/admin/reports`, `/admin/users`, `/admin/streams`, `/admin/categories`, and, for super admins, `/admin/staff` and `/admin/audit`.
    - A shared `AdminConsole` component replaces the old tabbed page.
    - New sidebar groups: Moderation and Platform.
    - The area badge reads "Super admin" or "Admin".
    - **Staff page:** team table with role badges and a Change role menu (make super admin / admin / remove, with confirmation); pending invites with Cancel; an "Add staff" dialog (email plus a role card).
    - **Categories page:** table with a create/edit dialog and delete confirmation.
    - **Audit log:** entries described in plain language ("shikhar invited x as admin").
    - The avatar menu shows "Admin console" for both staff roles. The users table shows a Super admin badge and hides Suspend for staff.
  - **Data (local, as the owner chose — option a):**
    - `itzshikharofficial@gmail.com` (`shikhar`) is now `SUPER_ADMIN`.
    - `admin@streamline.local` was deleted.
    - Orphaned recording files in MinIO (4 folders with no recording row) were removed with a one-off script.
  - **Maintenance:** with the owner's permission, `docker image prune -a` and `docker builder prune -a` removed only images no container uses, plus the build cache. Free disk went from 4.1 GB to 27 GB. No containers, volumes or project files were touched.
  - **Docs:** `DEPLOYMENT.md` now says to bootstrap the first super admin, then add staff in the UI.
- **Validation:**
  - API suite 116 passing (new `staff.test.ts`: super-admin-only routes, grant vs invite with the email sent, invite applied at signup, last-super-admin and staff-suspension guards, category CRUD, audit entries). Realtime 14 passing.
  - Web typecheck, lint and production build pass.
  - Headless Chrome as the super admin:
    - The menu shows Admin console; the sidebar lists all 7 sections with the "Super admin" badge.
    - Inviting an unknown email showed the toast and a pending invite; cancelling it worked.
    - Creating and deleting a category worked, with confirmation.
    - The audit log listed all four actions in plain language.
    - Screenshot checked. Test audit rows were cleaned up afterwards.
- **Known limitations:**
  - Platform settings (signups on/off, announcement banner, maintenance mode) are not built yet.
  - Invite emails don't expire.
  - The audit log shows the latest 200 entries with no filters.

### 2026-12-13 — UI refactor (4/6): Creator Studio — charts, confirm dialogs, toasts, skeletons

- **Type:** Frontend / UX
- **Status:** Validated. Branch `feat/ui-foundation`.
- **Changes made in this task:**
  - **Charts:** `components/app/charts.tsx` now uses Recharts (ADR-0010 updated).
    - The `LineChart`/`BarChart` API is unchanged.
    - New: responsive width, dashed grid, compact axis labels (1.2k) and themed tooltips with units ("viewer-minutes", "messages", "followers", "viewers").
    - Wired into Studio Analytics and stream analytics.
  - **Confirm dialogs:** new `ConfirmProvider` / `useConfirm()` (Promise-based, built on `Modal`), mounted in `PlatformRoot`.
    - Replaced every `window.confirm`, each with a clear title, consequence text and a red destructive button:
      - Delete stream and delete recording.
      - Regenerate stream key (Studio and Settings).
      - Admin suspend user (×2) and force-end stream.
  - **Toasts:** success messages are now sonner toasts instead of inline banners in the stream manager (connected, OBS ready, ended, settings saved, copied), Moderation, Settings and Admin. Errors stay inline.
  - **Skeletons:** new `PageSkeleton`. Studio pages (dashboard, streams, stream manager, analytics, recordings, moderation), Settings and Admin no longer show "Loading…".
- **Validation:**
  - Web typecheck, lint, tests and the production build pass.
  - Headless Chrome (admin account with real data):
    - Analytics renders 3 Recharts charts; hovering shows the "9 Dec · 0 viewer-minutes" tooltip.
    - Deleting a recording opens the confirm dialog; Cancel closes it and the recording stays.
    - Saving stream settings shows a "Settings saved." toast.
    - Screenshots checked. No page errors.
- **Known limitations:** Studio pages still fetch data manually rather than through TanStack Query.

### 2026-12-13 — UI refactor (3/6): viewer pages — Video.js player, skeletons, guest chat

- **Type:** Frontend / UX
- **Status:** Validated. Branch `feat/ui-foundation`.
- **Architectural decision:** [ADR-0010](../decisions/0010-ui-foundation-libraries.md), updated: the player uses Video.js 10. Vidstack was installed and then removed because it is deprecated.
- **Changes made in this task:**
  - **Player:** new `components/app/VideoPlayer.tsx`, using Video.js 10 (`@videojs/react` 10.9 and `@videojs/hlsjs-video`) with the neutral skin and our accent colour and font.
    - **Live:** the live preset, with a live-edge button, low-latency hls.js and muted autoplay.
    - **Replays:** the on-demand preset, with a timeline.
    - **Controls:** settings and quality, volume, cast, picture-in-picture, fullscreen, keyboard shortcuts and an error dialog.
    - It reports live latency and signals expired signed links (403/410) through the engine.
  - **Watch page:** the duplicated hand-rolled hls.js player and quality menu are gone; it now uses `VideoPlayer`.
    - The signed-link handling (a stable key plus reload on expiry) and the reconnect epoch are kept.
    - The overlay badges stay: live, viewers and seconds behind.
  - **Replay page:** uses `VideoPlayer`. `HlsPlayer.tsx` and the old quality-menu CSS were removed.
  - **Skeletons:**
    - New `PlayerSkeleton` (watch and VOD).
    - Card-grid skeletons on Discover, Browse and Following.
    - Channel and notifications skeletons.
  - **Guest chat:** "You're watching as a guest", with **Sign in to chat** and **Create account** buttons.
  - **Load the player on demand:** `next/dynamic` with `ssr: false`. First-load JS went from 486 kB to 188 kB on `/watch/[id]` and from 452 kB to 155 kB on `/vod/[id]`.
- **Validation:**
  - Web typecheck, lint, tests and the production build pass.
  - **Real RTMP stream through the transcoder:** played at 1280×720, with currentTime advancing. Badges showed "Live · 1 watching · 6.3s behind". 17 signed HLS responses, all 200, and no page errors.
  - **Skin controls present:** pause, Playing live, unmute, settings, cast, picture-in-picture, fullscreen.
  - **Replay `/vod/<id>`:** played with a 260 s duration, a timeline and controls.
  - Screenshot checked.
- **Known limitations:**
  - Viewer pages still poll manually rather than using TanStack Query.
  - Theater mode isn't built yet.
  - Safari's native HLS path doesn't get the expired-link reload.

### 2026-12-13 — UI refactor (2/6): separate viewer app, Creator Studio and Admin console

- **Type:** Frontend / UX
- **Status:** Validated. Branch `feat/ui-foundation`.
- **Changes made in this task:**
  - **Routes:**
    - Pages are now grouped under `app/(platform)`. Its layout (`PlatformRoot`) provides the session, the `.sl-app` scope, the portal target, toasts and the unread count.
    - **Viewer app** (`(platform)/(viewer)`): discover, following, browse, watch, channel, vod, notifications, settings, and the account pages.
    - **Creator Studio** (`/studio`):
      - `/studio`: dashboard (was `/dashboard`)
      - `/studio/streams`: stream list (was the `/studio` picker)
      - `/studio/[id]`: stream manager
      - `/studio/analytics[/id]`, `/studio/recordings`, `/studio/moderation`
    - **Admin console:** `/admin`.
    - Permanent redirects from `/dashboard`, `/analytics/*`, `/recordings` and `/moderation`.
    - The `@/` import alias was added in `tsconfig`.
  - **Shells** (`components/shell/`): `ShellFrame` (sidebar + top bar, mobile drawer with scrim), `ViewerShell`, `StudioShell` and `AdminShell`, plus shared parts:
    - `UserMenu`: Radix avatar dropdown with Your channel, Creator Studio, Admin console (admins only), Settings and Sign out.
    - `ThemeToggle`, `NotificationsBell` (unread badge), `GoLiveButton`.
  - **Viewer sidebar:**
    - Discover, Following and Browse only. Creator items moved to the Studio.
    - **Followed channels**: live ones first with a red ring, linking to the stream (TanStack Query, refreshed every minute).
    - Guests get a "Create account" prompt.
    - The top bar has search (⌘K or `/`), Go live, theme, bell and the avatar menu; guests see Log in and Sign up.
  - **Studio sidebar:** Dashboard, Streams (also active on the stream manager), Analytics, Recordings and Moderation, plus "View your channel" and "Back to StreamLine". Page titles appear in the top bar.
  - **Login and signup** now go to `/discover` (viewer-first) instead of the creator dashboard.
  - Updated Go-live links, the outdated "analytics in Phase 5" dashboard card, and `docs/product/FEATURES.md`.
  - `components/app/AppShell.tsx` was removed.
- **Validation:**
  - Web typecheck, lint, tests (18) and the production build pass.
  - Headless Chrome:
    - **Guest:** viewer nav plus the sign-up prompt, and Log in / Sign up.
    - **User:** login lands on `/discover`; the avatar menu shows Your channel, Creator Studio, Settings and Sign out; Creator Studio opens `/studio` with its own sidebar; `/analytics` redirects to `/studio/analytics`.
    - **Admin:** the menu adds "Admin console"; `/admin` renders in the Admin shell (6 overview cards); the stream manager shows the "Stream manager" title with Streams active.
    - Light theme checked. No page errors.
- **Known limitations:**
  - The Admin console has a single "Overview" page with tabs; the full sidebar (reports, users, staff, audit log) arrives in step 5.
  - Followed channels show at most 12 entries.

### 2026-12-13 — UI refactor (1/6): foundation — theme, fonts, icons, toasts, primitives

- **Type:** Frontend / Architecture
- **Status:** Validated. Branch `feat/ui-foundation`.
- **Architectural decision:** [ADR-0010](../decisions/0010-ui-foundation-libraries.md). We keep our own CSS (Option A) and add focused libraries.
- **Changes made in this task:**
  - **Libraries:** added `next-themes`, `geist`, `lucide-react`, `sonner`, `@tanstack/react-query`, and the Radix dropdown-menu, dialog and tooltip packages to `apps/web`.
  - **Providers:** `components/Providers.tsx` sets up the theme (dark by default; `data-theme` on `<html>`; same `sl-theme` storage key, so saved choices carry over), the Query client and the tooltip provider. It is wired into the root layout.
  - **Fonts:** Geist Sans and Geist Mono replace Inter in the app.
  - **Icons:** `Icon` now renders lucide icons behind the same `name` API, so no page changes were needed.
  - **Primitives:** new `components/app/primitives.tsx` with `Menu`/`MenuItem`, `Modal`, `Tip`, `Skeleton`/`CardSkeleton`/`CardGridSkeleton` and a re-exported `toast`. Overlays portal into the `.sl-app` root through `PortalContainer`.
  - **Migrated:**
    - The report dialog uses `Modal`: focus trap, Esc to close, labelled.
    - The chat message ⋯ menu uses `Menu`, with keyboard navigation.
    - Real-time notifications use sonner toasts with an "Open" action.
    - The old custom toast, modal and chat-menu CSS was removed.
  - **Theme toggle:** uses next-themes.
  - **Fixes:** removed `action="javascript:void(0)"` from the login and signup forms, which caused a React warning.
- **Validation:**
  - Web typecheck, lint, tests (18 passing) and the production build pass. Shared first-load JS is unchanged at 87.4 kB.
  - Headless Chrome:
    - Dark by default; the light toggle persists across a reload; Geist is applied; 17 lucide icons render; no console errors.
    - The report dialog opens styled inside the app and closes on Esc.
    - A real "started following you" notification appeared as a sonner toast with "Open".
- **Known limitations:** pages don't use TanStack Query yet; they migrate in the later steps.
- **Also in this branch:** `docs/deployment/AZURE.md` (tech stack and Azure requirements) and `docs/product/FEATURES.md` (every feature by page, used as the UI brief).

### 2026-12-13 — CI: fix a race creating the test database

- **Type:** CI / Testing
- **Status:** Validated. Branch `feat/launch-blockers` (PR #9).
- **Changes made in this task:** `apps/api/scripts/run-tests.mjs` and `services/realtime/scripts/run-tests.mjs` now retry `prisma migrate deploy` up to 3 times. Turbo runs both suites in parallel, and on a fresh CI database both runners tried to create `<db>_test` at the same time. The loser failed with `P2002 Unique constraint failed on the fields: (datname)`; that was the PR #9 CI failure.
- **Also:** CI now starts MinIO (`chainguard/minio`, bucket `streamline-media`) before the tests. The account test's avatar upload needs object storage and returned 500 in CI without it.
- **Validation:** after dropping `streamline_test` locally and running both suites at once, the API runner logged "migrate failed (attempt 1), retrying…" and then passed (110). Realtime passed (14).

### 2026-12-13 — Email verification prompt moved to Settings

- **Type:** UI
- **Status:** Validated. Branch `feat/launch-blockers`.
- **Changes made in this task:**
  - Removed the "Confirm your email" banner from the app shell, where it showed on every page. The prompt now lives in `components/app/VerifyBanner.tsx` and is shown only at the top of **Settings → Profile** while the email is unverified.
  - Removed the now-unused `api` import from `AppShell.tsx`.
  - No behaviour change: verification still doesn't gate any feature.
- **Validation:** web typecheck and lint pass. Headless Chrome with a new unverified account: no banner on `/dashboard`; the banner shows in the Settings Profile card (screenshot checked).

### 2026-12-13 — Launch blockers (6/6): structured logs, error monitoring, error pages

- **Type:** Observability / Reliability / Frontend
- **Status:** Validated. Branch `feat/launch-blockers`.
- **Changes made in this task:**
  - **API and realtime:** new `monitoring.ts` in each service (`apps/api/src/lib/`, `services/realtime/src/`):
    - Pino logger: JSON in production, single-line pretty output in development (`pino-pretty`, dev dependency), silent in tests. Cookie, authorization and set-cookie headers are redacted.
    - Optional Sentry (`@sentry/node`), enabled only when `SENTRY_DSN` is set. No tracing by default.
    - `reportError()` logs the error and sends it to Sentry. Unhandled rejections and uncaught exceptions are also captured, and Sentry is flushed on shutdown.
    - Every `console.*` call in both services (except the CLIs) now goes through the logger. Unexpected-error branches use `reportError`.
  - **API middleware** (`middleware/observability.ts`):
    - `pino-http` writes one log line per request, skipping health checks and heartbeats.
    - `X-Request-Id`: a well-formed incoming id is reused, otherwise one is generated. It is echoed in the response and exposed through CORS.
    - Unknown routes return a JSON 404 instead of the Express HTML page.
    - Malformed JSON returns 400 `INVALID_JSON`, and oversized bodies return 413.
    - The last-resort error handler returns a generic 500 that includes `requestId`.
    - The `x-powered-by` header is disabled.
  - **Web:**
    - `app/not-found.tsx`: a branded 404 inside the app shell.
    - `app/(app)/error.tsx`: an error boundary that keeps the shell and offers "Try again".
    - `app/global-error.tsx`.
  - **Config:** `LOG_LEVEL` and `SENTRY_DSN` added to the env examples and to `docker-compose.prod.yml`. `DEPLOYMENT.md` has a new "Logs and error monitoring" section.
- **Validation:**
  - Tests: API 110 passing (new `observability.test.ts`), realtime 14, web 18 (with `.env` loaded), transcoder 21.
  - Lint, typecheck and Prettier pass.
  - A fake Sentry ingest endpoint received the error envelope from `reportError` with `NODE_ENV=production`, and the JSON log line contained the stack.
  - Dev logs show `WARN: GET /nope 404 1ms`, and `/nope` returns `X-Request-Id`.
  - Headless Chrome showed the branded 404 page (screenshot checked).
- **Known limitations:**
  - The web app has no Sentry SDK yet; browser errors only reach the error boundary and the console.
  - The transcoder keeps its plain `console` logger.
  - Logs go to stdout only; there is no log shipping or retention.

### 2026-12-13 — Launch blockers (5/6): private streams — signed live playback

- **Type:** Security / Media
- **Status:** Validated. Branch `feat/launch-blockers`.
- **Architectural decision:** [ADR-0009](../decisions/0009-signed-live-playback.md).
- **Changes made in this task:**
  - **API:** `lib/mediaSign.ts` signs live playback links: `/hls/<expires>/<sig>/<user>/master.m3u8`, hour-aligned, valid for 6–7 hours. It also generates unguessable live thumbnail keys (`thumbnails/live-<user>-<hmac>.jpg`). The MediaMTX auth callback now handles `read`: RTSP is allowed (internal only), and HLS/WebRTC reads are refused while the channel's broadcast is PRIVATE (10 s cache). Private streams no longer advertise the unsigned passthrough. New `HLS_SIGNING_SECRET`, required in production.
  - **Media:** `infrastructure/nginx/hls-origin.conf` became `hls-origin.conf.template`, rendered by envsubst, with `secure_link` plus an internal rewrite; unsigned `/hls/<user>/…` now returns 404. In `mediamtx.yml`, `read` is no longer excluded from auth, and the unused internal read user was removed. The transcoder uploads live thumbnails under the HMAC key.
  - **Web:** the watch page player restarts on a stable key (the URL without its signature), so the hourly re-signing doesn't interrupt playback. A 403/410 reloads with the latest link.
  - **Config:** `HLS_SIGNING_SECRET` added to `.env`, `.env.example`, `.env.production.example`, both compose files, CI and `DEPLOYMENT.md`.
- **Validation:** API tests 107 passing (new `media-sign.test.ts`, plus read-auth tests in `media.test.ts`); transcoder tests 21 passing (thumbnail-key vector shared with the API). Checked against the live stack with a private RTMP stream:
  - Anonymous detail request: 404.
  - Signed master, variant and segment: 200.
  - Unsigned path: 404.
  - Bad signature, tampered expiry, and a signature reused on another channel: 403.
  - MediaMTX HLS passthrough: 401 while private, 200 after switching to public.
  - HMAC thumbnail: 200; the old guessable name: 404.
  - Headless Chrome played a public stream through signed links for 12 s across polling: 15 HLS responses, all 200, no reloads.
- **Known limitations:**
  - Anyone holding a signed link can share it until it expires.
  - Safari's native HLS doesn't get the 403-reload path.
  - The 10 s read cache means the passthrough can stay open for up to 10 s after a stream is switched to private.

### 2026-12-13 — Launch blockers (4/6): reports and admin dashboard

- **Type:** Feature / Trust & safety / Frontend
- **Status:** Validated. Branch `feat/launch-blockers`.
- **Changes made in this task:**
  - **API:** `POST /reports` (stream, chat message or user; reasons spam/harassment/hate/sexual/violence/self_harm/other; snapshot of the message or title; duplicate open reports collapse; no self-reports; 20/hour). `/admin/*` behind `requireAdmin` (`User.role = ADMIN`): overview counts, reports queue (open/resolved/dismissed, resolve/dismiss), user search, suspend (revokes sessions, ends live broadcasts, blocks sign-in; admins and self protected) / unsuspend, all live streams (any visibility), force-end. Suspended creators are refused by the publish-auth callback. `streamsService.listAllLive/forceEnd`. OpenAPI updated (`Admin` tag).
  - **Testing:** API and realtime test runners use `--test-force-exit` (a Redis/HTTP handle kept the admin test process alive after all tests passed); `apps/api/tests/admin.test.ts` (5 tests).
  - **Web:** `ReportDialog` (reason + details) from the watch page ("Report"), chat message menu ("Report message") and channel page; `/admin` page (overview cards, reports queue with end-stream / suspend-user / resolve / dismiss, users table with search and suspend/unsuspend, live streams with force-end); "Platform → Admin" in the sidebar only for admins. Channel header shows display name, bio and avatar. Fixed top-bar titles for admin/account pages.
- **Validation:** API suite 104 passing (≈4 s). Headless Chrome: viewer reported a live stream ("hate", with note) → admin saw it in the queue with context → "Suspend user" ended the live stream (status ENDED) and the creator's login returned `ACCOUNT_SUSPENDED`; Admin link visible for the admin only (screenshot checked).
- **Known limitations:** no email to reported/suspended users; reports of chat messages need the message to be persisted (batched every 300 ms).

### 2026-12-13 — Launch blockers (3/6): rate limits shared through Redis

- **Type:** Security / Scalability
- **Status:** Validated. Branch `feat/launch-blockers`.
- **Changes made in this task:** `apps/api/src/middleware/rateLimit.ts` now keeps counters in Redis (`rl:<route>:<ip>`, atomic INCR + expiry) so login, signup, password reset, follow, heartbeat and other limits hold across API instances and restarts; falls back to the previous in-process store when Redis is unavailable and in tests (each test file is its own process).
- **Validation:** `POST /auth/forgot-password` (limit 5 / 15 min) returned 200×5 then 429; the Redis key held count 6 with ~15 min TTL; after restarting the API the next request was still 429. API test suite passes.

### 2026-12-13 — Launch blockers (2/6): real stream and recording thumbnails

- **Type:** Feature / Media / Frontend
- **Status:** Validated. Branch `feat/launch-blockers`.
- **Changes made in this task:** `services/media/transcoder/src/thumbnails.ts` — every 30 s, for each running ladder, decode one frame of the newest lowest-rendition segment to a 640px JPEG and upload `thumbnails/<username>.jpg`; the first frame of each recording is also stored as `thumbnails/rec-<recordingId>.jpg`. `StreamDTO.thumbnailUrl` (LIVE only) and `RecordingDTO.thumbnailUrl`; recording deletion removes its cover. Web `ThumbImage` overlays the real image on cards (stream, recording, Discover featured, Recordings table) with a 30 s cache-buster for live and falls back to the gradient if missing. `MAIL_FROM` values are now quoted in env files (unquoted `<…>` broke shell `source .env`). Dropped the unused `streams.thumbnail_at` column from the (unmerged) launch-blockers migration.
- **Validation:** live RTMP feed → `/img/thumbnails/<user>.jpg` served (200, image/jpeg, ~15 KB, visually checked) within 50 s; recording finalised with a cover (`rec-<id>.jpg`, 200). Transcoder 20 and API tests pass.
- **Known limitations:** thumbnails exist only for streams with a ladder slot; the first ~30 s of a broadcast show the gradient.

### 2026-12-13 — Launch blockers (1/6): accounts — email, password reset, verification, sessions, profile

- **Type:** Feature / Security / Database / Frontend
- **Status:** Validated. Branch `feat/launch-blockers`.
- **Changes made in this task:**
  - **Database:** migration `20261213190000_launch_blockers` (all launch-blocker schema: `users.email_verified_at/display_name/bio/avatar_key/suspended_at`, `streams.thumbnail_at`, `auth_tokens`, `reports`).
  - **Email:** `apps/api/src/lib/mailer.ts` (nodemailer over `SMTP_URL`; logs when unset; test outbox when `NODE_ENV=test`), branded HTML emails; **Mailpit** added to `docker-compose.yml` (inbox http://localhost:8025); `SMTP_URL`/`MAIL_FROM` in `.env.example`, `.env.production.example`, prod compose.
  - **API:** `modules/account` — `POST /auth/forgot-password` (no account enumeration), `/auth/reset-password` (single-use 1 h token, revokes sessions), `/auth/verify-email` (48 h token), `/auth/resend-verification`, `/auth/change-password` (keeps this browser signed in, signs out others), `/auth/logout-all`, `PATCH /account/profile`, `PUT/DELETE /account/avatar` (PNG/JPEG/WebP by magic bytes, ≤2 MB, stored in MinIO), `DELETE /account`. Signup sends a verification email. Suspended accounts cannot sign in or use sessions. Shared `lib/user.ts` `toSafeUser` (SafeUser gains displayName, bio, avatarUrl, emailVerified, role). Channel profiles expose displayName/bio/avatarUrl. OpenAPI updated.
  - **Storage/infra:** one public-read bucket policy for `recordings/*`, `avatars/*`, `thumbnails/*` applied by both API (startup) and transcoder; HLS origin serves `/img/(avatars|thumbnails)/…`; Caddy routes `/img/*`.
  - **Web:** `/forgot-password`, `/reset-password`, `/verify-email` pages; unverified-email banner with resend; Settings rebuilt (avatar upload/remove, display name, bio, change password, sign out everywhere, delete account); real avatar images in `Avatar`; "Forgot password?" link on login.
- **Validation:** `apps/api/tests/account.test.ts` (7 tests) and OpenAPI coverage pass; curl end to end with Mailpit; headless Chrome: signup → banner → emailed link verifies → avatar upload shown in settings and sidebar → profile save → change password → forgot/reset via emailed link → login with new password; no page errors.
- **Known limitations:** deleting an account leaves its recording files and avatar in object storage (rows are removed); no email change flow yet.

### 2026-12-13 — Phase 6: CI, OpenAPI docs, production deployment, load testing

- **Type:** Infrastructure / DevOps / Documentation / Testing / Bug fixes
- **Status:** Validated (CI reproduced in a clean container; production stack smoke-tested end to end; load test run). Branch `feat/hardening-delivery`. Not deployed to a public server.
- **Reason:** Phase 6 of `docs/development/ROADMAP.md` and the PRD engineering deliverables.
- **Changes made in this task:**
  - **CI:** `.github/workflows/ci.yml` (Postgres + Redis services; install, migrate, build, typecheck, lint, format, tests incl. web tests against a started API).
  - **Turbo:** `turbo.json` declares runtime env (`globalPassThroughEnv`) and `NEXT_PUBLIC_*` build inputs; tests are never cached.
  - **OpenAPI:** `apps/api/src/openapi.ts` (all 47 operations, schemas, security), `GET /openapi.json`, `GET /docs` (Redoc); `apps/api/tests/openapi.test.ts` (route coverage both ways, schema refs, endpoints).
  - **Production:** `infrastructure/docker/Dockerfile` (targets api/realtime/migrate/web), `.dockerignore`, `infrastructure/caddy/Caddyfile`, `docker-compose.prod.yml`, `.env.production.example`; Next.js standalone output (`apps/web/next.config.mjs`).
  - **API:** refresh cookie path follows `API_PUBLIC_PATH`; heartbeat rate limit default 600/min and configurable (`HEARTBEAT_RATE_LIMIT`).
  - **Load tests:** new workspace package `tests/load` (`seed.ts`, `publishers.ts`, `chat.ts`, k6 `viewers.js` + `viewers.sh`); `pnpm-workspace.yaml` includes it.
  - **Docs:** `docs/deployment/DEPLOYMENT.md`, `docs/development/LOAD_TESTING.md`, `docs/decisions/0008-production-deployment-topology.md`, README (status, getting started), CONTRIBUTING (checks), DEVELOPMENT, ROADMAP.
- **Bugs found and fixed during validation:**
  - CI would have failed on GitHub: Turbo's strict env mode stripped `DATABASE_URL` etc. from test tasks (worked locally only because of `.env`).
  - Refresh cookie (`path=/auth`) would never be sent behind the `/api` prefix, breaking session refresh in production.
  - Edge: `/api/internal/*` was reachable (Caddy `respond` ordering); the web replay page `/vod/<id>` was routed to the media origin (404).
  - Docker build: Prisma engine cache EIO across layers (install/generate/build merged into one layer).
  - Heartbeat rate limit capped audiences behind one IP at ~20 viewers.
- **Architectural decisions:** `docs/decisions/0008-production-deployment-topology.md`.
- **Validation:**
  - Clean-container CI reproduction (node:24, fresh Postgres/Redis): install, migrate, build, typecheck, lint, format, tests (api 92, realtime 14, transcoder 20, auth 13) and web 18 against a started API: all passing. The workflow itself has not run on GitHub yet (runs when the PR is opened).
  - Local suites after all changes: api 92, realtime 14, transcoder 20, auth 13, web 18 passing; typecheck/lint/build/format passing (13 packages).
  - OpenAPI: Redocly lint "valid" (7 warnings: no license, a few public endpoints without 4xx).
  - Production stack (`docker-compose.prod.yml`, local smoke env on :8088): migrations ran; web, API, docs, Socket.IO through the edge; signup with refresh cookie at `/api/auth` and working refresh; internal routes 404 at the edge; RTMP stream LIVE with ladder via `/hls`; headless Chrome: login, browser WHIP publish through the edge to LIVE, viewer at 720p, chat delivered via Socket.IO, recording READY, replay at 720p via `/vod`.
  - Load test (see LOAD_TESTING.md): 6 streams, 300 HLS viewers, 200 chat users on one laptop: 9.1 GB at 55 MB/s, 1.16% failed requests (passthrough playlists/heartbeats), segment p95 2.05 s, chat 898/898 delivered (p95 355 ms), transcoder ~0.9 core per ladder.
- **Known limitations:** not deployed to a public host; multi-host load test not done; passthrough playlist failures under load not fully diagnosed; API/realtime images ~1.4 GB; changing `PUBLIC_URL` requires rebuilding the web image.
- **Operational note:** the development Mac ran out of disk space during the first image build (Docker Desktop storage went read-only); the owner freed space and restarted Docker. Building the images needs ~6-8 GB free.

### 2026-12-13 — Phase 5: recordings/VOD, creator analytics, notifications

- **Type:** Feature / Media / API / Database / Realtime / Frontend
- **Status:** Validated (automated tests, a real RTMP recording end to end, and a headless-Chrome run). Branch `feat/recordings-analytics-notifications`.
- **Reason:** Phase 5 of `docs/development/ROADMAP.md` (PRD 6.9-6.12).
- **Changes made in this task:**
  - **Database:** migration `20261213150000_add_recordings_metrics_notifications`: `recordings`, `stream_metric_buckets`, `notifications` (+ enums).
  - **Transcoder:** `src/recorder.ts` (segment upload, VOD playlists, discontinuities on restart, grace-period finalisation, API handshake), `src/storage.ts` (S3/MinIO via `@aws-sdk/client-s3`, bucket + read policy for `recordings/*`), worker `onRunning`/`onSweep` hooks, config for API/S3; 7 new tests (20 total).
  - **API:** `modules/recordings` (public/owner routes + internal start/complete in `media.auth.ts`), `lib/storage.ts` (delete objects), `modules/analytics` (overview + per-stream), `modules/notifications` (list/read; go-live fan-out with 30-min dedupe, new follower, recording ready; Redis push); media sync writes per-minute buckets and reconnect counts, triggers go-live notifications, fails stale recordings; viewer heartbeat feeds per-day HyperLogLogs; follow creates a notification only for new follows; 10 new tests (88 total).
  - **Realtime:** delivers `notification:new` from Redis `streamline:notifications` to user rooms; 1 new test (14 total).
  - **Infrastructure:** Nginx `/vod/` proxy to MinIO with cache rules; transcoder gets `API_INTERNAL_URL`, `MEDIA_AUTH_SECRET`, `S3_*`, `RECORDING_ENABLED`; `.env.example` updated.
  - **Shared packages:** recording, analytics and notification DTOs, `NOTIFICATIONS_CHANNEL`, `notification:new` event; schemas for recordings/analytics/complete.
  - **Web:** `/recordings` (status, publish toggle, watch, stats, delete), `/vod/[id]` replay page with `HlsPlayer` (quality menu), `/analytics` (KPIs, line/bar charts, streams table) and `/analytics/[id]`, real `/notifications`; sidebar unread badge and live toast (`lib/notifications.ts`); replays on Discover and channel pages; ended watch page links to the replay; dependency-free SVG charts sized to their container.
  - **Docs:** `docs/decisions/0007-recordings-analytics-notifications.md`, API/realtime/dev docs, roadmap.
- **Bugs found and fixed during validation:** Nginx rejected the `/vod/` regex (quantifier braces need quoting), crashing the origin; chart labels scaled with card width (now rendered at real pixel width); "1 chatters" pluralisation.
- **Architectural decisions:** `docs/decisions/0007-recordings-analytics-notifications.md`.
- **Validation:**
  - api 88, realtime 14, transcoder 20, web 18, auth 13: passing (web/api/realtime run directly after the known dev-API restart during `pnpm test`). `pnpm typecheck`, `pnpm lint`, `pnpm build`, `pnpm format:check`: passing.
  - Real recording: 40 s RTMP feed → segments for 720p/480p/360p in MinIO during the broadcast → finalised READY (32 s, 21.8 MB) after the grace periods → served via `/vod/` with `#EXT-X-ENDLIST`, immutable segment caching, `no-cache` playlists, 404 for paths outside `recordings/`; FFmpeg decoded the whole 720p replay without errors; creator received RECORDING_READY.
  - Headless Chrome: follower received the "is live" toast and badge; creator received the new-follower badge; after ending, the "recording ready" toast; Recordings listed it READY (0:44, 13.8 MB); replay played at 720p with the quality menu; ended watch page offered "Watch the replay"; analytics showed real totals and per-minute charts; notifications page and mark-all-read cleared the badge. No page errors.
  - One run reported 3 peak/unique viewers with 2 test tabs (steady for a full minute). Four reruns with sampling every 5 s showed exactly the expected keys; the third viewer was most likely a real browser on the same machine (the stream was featured on Discover). Not proven.
- **Known limitations:** replays miss the first few seconds and need a ladder slot; PRIVATE recordings are not URL-protected; go-live fan-out is synchronous; worker crash marks the in-progress recording FAILED; analytics days are UTC.

### 2026-12-13 — Fix chat saying "Log in to chat" for signed-in users

- **Type:** Bug fix / Frontend
- **Status:** Validated
- **Reason:** Reported by the owner: signed in, but sending a chat message returned "Log in to chat".
- **Root cause:** the web app shares one Socket.IO connection per tab, and the realtime service fixes a socket's identity at handshake. If a watch page had been opened while signed out, logging in through client-side navigation (no page reload) kept the anonymous socket. The same flaw would have kept the previous account after logging out and into a different one.
- **Changes made in this task:** `apps/web/src/lib/chat.ts`: remember which account the socket authenticated as (from the `getMe()` call made before every connect); `useChat` takes the session user id and reconnects whenever it differs; if a send still returns `UNAUTHENTICATED` while signed in, reconnect and retry once. `components/app/ChatPanel.tsx` passes the session user.
- **Validation:** reproduced first in headless Chrome (anonymous watch page, client-side login, send -> "Log in to chat"). After the fix: the message was sent as the signed-in user; then signing out and in as another account without a reload sent the next message under the new account. Web typecheck and lint passed.

### 2026-12-13 — Phase 4: live chat and community moderation

- **Type:** Feature / New service / API / Database / Frontend
- **Status:** Validated (automated tests and a three-user headless-Chrome run). Branch `feat/chat-moderation`.
- **Reason:** Phase 4 of `docs/development/ROADMAP.md` (PRD 6.6 real-time chat, 6.7 community moderation).
- **Changes made in this task:**
  - **Database:** migration `20261213120000_add_chat_and_moderation`: `chat_messages`, `channel_moderators`, `channel_bans` (timeouts and bans), `channel_chat_settings`.
  - **New service `services/realtime` (`@streamline/realtime`):** Socket.IO server (port 4002) with Redis adapter; cookie auth (`src/auth.ts`); origin check; `chat/service.ts` (join/history, send with all rules, delete, timeout/ban with hierarchy); `chat/buffer.ts` (batched `createMany` every 300 ms); `chat/limits.ts` (Redis rate limit and slow mode, link detection); `chat/permissions.ts` (roles, bans, followers, settings with 10 s caches); `bus.ts` (Redis pub/sub `streamline:chat-events`, local emission per instance); `scripts/run-tests.mjs`; 13 integration tests.
  - **API:** `modules/moderation/` (`GET/PATCH /moderation/settings`, moderators, bans), publishing chat events; 6 tests.
  - **Shared packages:** chat types and Socket.IO event maps, `CHAT_EVENTS_CHANNEL`/`ChatBusEvent`, moderation DTOs (`packages/types`); `chatMessageBodySchema`, `chatSettingsSchema`, `banRequestSchema` (`packages/validation`).
  - **Web:** `socket.io-client`; `lib/chat.ts` (`useChat`, shared socket, session refresh before connect); `components/app/ChatPanel.tsx` (badges, moderation menu, slow-mode countdown, restriction/closed/signed-out states, auto-scroll); chat on the watch page and in the Studio; real `/moderation` page (rules, moderators, bans/timeouts); sidebar no longer marks Moderation "soon"; toggle and chat styles.
  - **Config/docs:** `REALTIME_PORT`, `NEXT_PUBLIC_REALTIME_URL` in `.env.example`; `docs/decisions/0006-realtime-chat-service.md`; `docs/realtime/REALTIME.md` (protocol); `docs/development/DEVELOPMENT.md`; `docs/development/ROADMAP.md`.
- **Bugs found and fixed during validation:** slow-mode countdown briefly showed a stale value (15 s for a 10 s slow mode); new `.sl-chat-body` class collided with an old placeholder rule (message text centered on its own line); chat panel offset 20 px on the watch page (`position: relative` combined with `top: 20px`); the API moderation test read events published by the realtime test suite running in parallel (now filtered by channel).
- **Architectural decisions:** `docs/decisions/0006-realtime-chat-service.md`.
- **Validation:**
  - api 78 (6 new), realtime 13 (new), web 18, transcoder 13, auth 13: passing; 3 consecutive full `pnpm test` runs green. `pnpm typecheck`, `pnpm lint`, `pnpm build`, `pnpm format:check`: passing.
  - Headless Chrome (creator on a fake camera, signed-in viewer, anonymous viewer): anonymous viewer saw "Log in to chat"; messages reached everyone instantly with the CREATOR badge; enabling slow mode on the Moderation page updated the open chat header live and the viewer's send button counted down 10 s; a 1-minute timeout from the Studio's ⋯ menu removed the viewer's messages for everyone and showed "You are timed out"; the Moderation page listed the timeout and "Lift" restored chat immediately; adding the viewer as moderator gave their next message a MOD badge and moderation controls. No page errors. Test accounts deleted.
- **Known limitations:** viewer counts still use HTTP heartbeats; up to 300 ms of messages can be lost on a crash; socket auth relies on a shared cookie domain in production; no reporting or blocked-words list yet; permission caches may lag up to 10 s if a Redis event is missed.

### 2026-12-13 — Phase 3: viewer counts, follows and channels, trending discovery, reconnect experience

- **Type:** Feature / API / Database / Frontend / Testing
- **Status:** Validated (automated tests and a multi-user headless-Chrome run). Branch `feat/viewer-experience`.
- **Reason:** Phase 3 of `docs/development/ROADMAP.md`.
- **Changes made in this task:**
  - **Database:** migration `20261213090000_add_stream_peak_viewers` (`streams.peak_viewers`).
  - **API:** `modules/viewers/viewers.service.ts` (Redis sorted-set presence); `POST /streams/:id/viewers/heartbeat`; `modules/users/` (`GET /users/:username`, `PUT`/`DELETE /users/:username/follow`, `GET /users/me/following`); `GET /streams` gains `creator`, `following`, `sort` (LIVE sorted by viewers by default) and now uses optional auth; DTO gains `viewerCount`, `peakViewers`, `reconnecting`; media sync records peak viewers and clears viewers when a broadcast ends; `goLive` resets the peak; config `VIEWER_WINDOW_MS`.
  - **Shared packages:** new types (`ChannelProfile`, `FollowResult`, `FollowingEntry`, `ViewerHeartbeatResponse`) and schemas (`viewerHeartbeatSchema`, list query fields).
  - **Web:** `hooks/useViewerHeartbeat.ts`; `components/app/FollowButton.tsx`; new `/channel/[username]`; real `/following` page (replaces "coming soon"); watch page shows viewer count, follower count, Follow button, channel links, a reconnecting overlay, and rebuilds the player after a reconnect; Studio shows viewers/peak and retries WHIP automatically (5 attempts) with a banner; `lib/whip.ts` treats a connection stuck in `disconnected` for 5 s as failed; Discover features the most-watched stream; Browse "Trending now"; Overview cards show followers and peak viewers; sidebar user block links to your channel; stream cards show "N watching".
  - **Testing:** `apps/api/tests/viewers-follows.test.ts` (19 tests); `apps/api/scripts/run-tests.mjs` runs API tests against a dedicated `<db>_test` database; `syncStreams` gained an optional `streamIds` scope, used by all test calls.
  - **Docs:** `docs/decisions/0005-viewer-presence-and-follows.md`, `docs/api/STREAMS.md`, `docs/development/DEVELOPMENT.md` (tests section), `docs/development/ROADMAP.md`, `.env.example`.
- **Bugs found and fixed during validation:** API tests were intermittently failing because (a) the dev server's media sync loop shared the database and acted on test streams, and (b) two unscoped `syncStreams` calls in one test file ended another file's streams when files ran in parallel. Fixed with the test database and scoping; 6 consecutive full runs passed afterwards.
- **Architectural decisions:** `docs/decisions/0005-viewer-presence-and-follows.md`.
- **Validation:**
  - API 72 (19 new), web 18, transcoder 13, auth 13: passing. `pnpm typecheck`, `pnpm lint`, `pnpm build`, `pnpm format:check`: passing. (The first `pnpm test` run had web failures because rebuilding shared packages restarted the dev API mid-run; the web suite passed on rerun, see DEVELOPMENT.md.)
  - Headless Chrome, three users: creator streaming from a fake camera, two anonymous viewers plus one signed-in viewer showed "3 watching" on the watch page and Viewers 3 / Peak 3 in the Studio; follow from the watch page updated to "Following · 1 follower"; Following page and channel page reflected it; Discover featured the 3-viewer stream above an RTMP stream with 0 viewers; restarting the MediaMTX container mid-stream showed the viewer overlay and the Studio auto-reconnect banner, the stream stayed LIVE and the viewer's video resumed; ending kept Peak 3. No page errors. Test accounts deleted.
- **Known limitations:** viewer counts lag up to about 30 s when someone leaves; anonymous viewers count once per tab; heartbeats are rate limited but can be scripted; live listing ranking is in memory (500 cap); web tests still need a running dev API.

### 2026-12-13 — Fix app shell top bar gap and link underline on hover

- **Type:** Bug fix / Frontend
- **Status:** Validated
- **Changes made in this task:** `apps/web/src/styles/app.css`: the frame spacing moved from the shell's `margin` to `.sl-app` `padding` (the margin collapsed through `.sl-app`, exposing the dark page background as a black bar at the top); added `.sl-app a, .sl-app a:hover { text-decoration: none }` to override the global `a:hover` underline in `globals.css` (sidebar items, chips, cards).
- **Validation:** headless Chrome: `.sl-app` starts at y=0 with no gap below; no nav item, chip or link underlines on hover; screenshot checked. `pnpm format:check` and web lint passed.

### 2026-12-13 — Phase 2 complete: multi-quality FFmpeg ladder, and the approved v2 UI

- **Type:** Feature / Infrastructure / API / Frontend
- **Status:** Validated (automated tests and a full headless-Chrome run with a fake camera). Not yet tried with a real camera, Safari/Firefox, or real OBS.
- **Reason:** Deliver adaptive streaming (PRD 6.4) and implement the UI design approved in the v2 artifact.
- **Changes made in this task:**
  - **Transcoder (new package `@streamline/transcoder`, `services/media/transcoder/`):** `src/worker.ts` (one FFmpeg ladder per live path, cap, exponential backoff, cleanup, Redis state), `src/ladder.ts` (rendition choice without upscaling, FFmpeg arguments with aligned keyframes), `src/probe.ts`, `src/index.ts`, `src/config.ts`, `Dockerfile` (node:24-alpine + ffmpeg), 13 unit tests.
  - **Infrastructure:** `docker-compose.yml` adds `transcoder` and `hls-origin` (Nginx, port 8080) sharing volume `streamline_hls_data`; `infrastructure/nginx/hls-origin.conf`; MediaMTX gains internal RTSP (8554, not published) and `webrtcTrackGatherTimeout: 10s`; `.env.example` gains `HLS_ORIGIN_URL`, `HLS_ORIGIN_PORT`, `LADDER_MAX_JOBS`.
  - **API:** `ioredis` dependency; `src/lib/redis.ts` (optional, fail-fast connection); `src/modules/media/ladder.state.ts`; stream DTO gains `qualities` and `playbackUrl` switches between the ladder and the passthrough; Redis connected at startup.
  - **Web — design system and shell:** `src/styles/app.css` (scoped `.sl-app` tokens, light/dark), `src/styles/auth.css`, `components/app/` (`AppShell` with sidebar/top bar/search/theme toggle, `Icon`, `ui.tsx`, `streams.tsx`), `lib/session.tsx` (session context). Pages moved into the `(app)` route group: `/discover` (new; `/live` redirects here), `/browse` (categories, tags, search), `/watch/[id]` (hls.js quality menu, live-delay readout, chat placeholder), `/dashboard` (Overview with real data only), `/studio` (picker) and `/studio/[id]` (camera, Go live, real WebRTC stats), `/settings`; "coming soon" pages for Following, Analytics, Recordings, Moderation, Notifications. Login/signup restyled (CSS only; logic unchanged) and `AuthBrandingPanel` copy updated. Landing page `/` unchanged except its "Live now" link. `lib/whip.ts` gains `stats()`. Removed `AppNav`, `StreamStatusBadge`, `useRequireUser`, and the placeholder CSS block in `globals.css`.
  - **Docs:** `docs/decisions/0004-abr-ladder-transcoder.md`, `docs/api/STREAMS.md`, `docs/development/DEVELOPMENT.md` (service/port table), `docs/development/ROADMAP.md`.
  - **Repo config:** `.eslintrc.cjs` and `.prettierignore` ignore `**/poc/out/**` (MPEG-TS segments have a `.ts` extension); formatting-only trailing newline in `waitlist.routes.ts`.
- **Bugs found and fixed during validation:** worker restart race (backoff recorded after an `await`); stale files when FFmpeg exited before the path went offline; startup cleanup failing on the volume mount point; browser streams published audio-only (MediaMTX track gather timeout, see ADR-0004); several CSS specificity issues (button/link text colours, mobile menu button visible on desktop).
- **Architectural decisions:** `docs/decisions/0004-abr-ladder-transcoder.md`.
- **Validation:**
  - `pnpm test`: passed (api 53, transcoder 13, web 18, auth 13). `pnpm typecheck`, `pnpm lint`, `pnpm build`, `pnpm format:check`: passed. Dev server unaffected by the build.
  - Live, RTMP test feed: ladder started for a 720p source; master playlist listed 720p/480p/360p with 2 s segments; Redis state published; transcoder CPU about 72% of one core; stopping the transcoder switched `playbackUrl` to the passthrough and restarting it switched back; files removed after the stream ended.
  - Headless Chrome with a fake camera through the new UI: login, create stream, enable camera, Go live, stream `LIVE` with real stats (720p, about 20 fps); Discover featured it with "720p / 480p / 360p"; watch page played 720p on Auto, the quality menu listed all three rungs, choosing 360p changed the decoded height to 360; End worked; no page errors. Screens checked visually in light and dark and at mobile width.
- **Known limitations:**
  - Ladder viewers are about 5-7 s behind; the first seconds after going live use the passthrough.
  - Pages for unbuilt features are placeholders by design; no fake data is shown.
  - Thumbnails are generated gradients (no real thumbnails yet).
  - Admin pages from the artifact are not built (no admin API yet).
  - Pre-existing: login/signup forms still use `action="javascript:void(0);"` (console warning).

### 2026-12-13 — Phase 2 (part 2): web UI for streaming and browser (WHIP) publishing

- **Type:** Feature / Frontend / Infrastructure
- **Status:** Validated (automated browser run with a fake camera; not yet tried with a real camera by a person)
- **Reason:** Let the owner test the whole streaming flow from the browser instead of curl, and deliver Phase 2 step 5 (browser publishing).
- **Changes made in this task:**
  - **`apps/web/src/lib/whip.ts`:** WHIP publisher (RTCPeerConnection, send-only, non-trickle ICE, `Authorization: Bearer <publish token>`, DELETE on stop). Prefers H.264 because HLS cannot package VP8; caps video at 2.5 Mbps.
  - **`apps/web/src/app/studio/[id]/page.tsx`:** Creator Studio: camera/mic preview and toggles, Go live / End, reconnect, live status polling, stream settings form, stream key generation (shown once), OBS settings panel.
  - **`apps/web/src/app/dashboard/page.tsx`:** replaced the profile-only page with "My streams": create form (title, category, visibility), list with status, Open Studio / Watch / Delete.
  - **`apps/web/src/app/live/page.tsx`:** public "Live now" and recent broadcasts (refreshes every 10 s).
  - **`apps/web/src/app/watch/[id]/page.tsx`:** status badge, tags, app navigation.
  - **Shared:** `components/AppNav.tsx`, `components/StreamStatusBadge.tsx`, `hooks/useRequireUser.ts`; `lib/api.ts` gained streams/streamKey methods plus `patch`/`delete`; "Live now" link in the landing `Header.tsx`; placeholder styles appended to `globals.css`.
  - **MediaMTX:** TCP ICE fallback on 8189 (`webrtcLocalTCPAddress`, port mapped in `docker-compose.yml`).
  - **Tests:** `apps/web/tests/streams.test.ts` (4 tests against the live API, public endpoints only).
- **Architectural decisions:** none new (uses ADR-0003's publish token for WHIP).
- **Validation:**
  - `pnpm test`: passed (web 18, api 52, auth 13). `pnpm typecheck`, `pnpm lint`, `pnpm build`, `pnpm format:check`: passed. Build ran while `pnpm dev` was running with no dev-server errors.
  - End-to-end with real Chrome (puppeteer-core, `--use-fake-device-for-media-stream`): UI login, create stream on the dashboard, enable camera, Go live, WHIP `connected`, stream `LIVE`, listed on `/live`, watch page playing 1280x720 video (`currentTime` about 20 s, not paused), End made the stream `ENDED` and the watch page showed "This broadcast has ended." Test accounts deleted afterwards.
- **Known limitations:**
  - UI is functional placeholder styling; redesign deferred.
  - Not tested with a real camera, other browsers (Safari/Firefox), or across a real network (only localhost).
  - Pre-existing: login/signup forms use `action="javascript:void(0);"`, which triggers a React warning in the console (not changed here).
  - Closing the Studio tab while live ends the broadcast after the 15 s grace period (by design).

### 2026-12-13 — Fix intermittent "Cannot find module './NNN.js'" in the web dev server

- **Type:** Bug fix / Tooling
- **Status:** Validated
- **Reason:** The dev server at `localhost:3000` intermittently failed with `Error: Cannot find module './686.js'` (from `.next/server/webpack-runtime.js`) until restarted.
- **Root cause:** `next dev` and `next build` both wrote to `apps/web/.next`. Running `pnpm build` (which includes `next build`) while `pnpm dev` was running replaced the dev server's compiled chunks with production ones; `.next/BUILD_ID` was timestamped at the last build. This happened during earlier validation runs in this session.
- **Changes made in this task:**
  - **`apps/web/next.config.mjs`:** `distDir` is `.next-dev` for `next dev` and `.next` for builds.
  - **`.gitignore`, `.prettierignore`, `.eslintrc.cjs`:** ignore `.next-dev`.
  - **`apps/web/tsconfig.json`:** Next.js added `.next-dev/types/**/*.ts` to `include` automatically (then formatted).
  - Removed the stale mixed `apps/web/.next` folder and restarted the dev servers.
- **Validation:** Reproduced the trigger: ran `pnpm build` while `pnpm dev` was running. `/`, `/login`, `/signup`, `/dashboard`, `/watch/:id` all still returned 200 and the dev log had 0 "Cannot find module" errors. Web typecheck, lint, and `pnpm format:check` passed.
- **Known limitations:** None known. Old `.next` folders on other machines may need deleting once.

### 2026-12-12 — Phase 2 (part 1): authorised publishing, live lifecycle, playback

- **Type:** Feature / Infrastructure / API / Frontend
- **Status:** Validated for the RTMP/OBS-style path; browser (WHIP) publishing not built yet
- **Reason:** Phase 2 of `docs/development/ROADMAP.md`: make "creator goes live, viewer watches" work end to end.
- **Changes made in this task:**
  - **Database:** migration `20261212180000_add_stream_starting_state` (`STARTING` status, `streams.disconnected_at`).
  - **Media auth:** `apps/api/src/modules/media/media.auth.ts` implements MediaMTX's HTTP auth callback (`POST /internal/media/auth`, shared secret). Publish allowed only for the creator's own `live/<username>` path, with the stream key (RTMP) or a signed publish token (WHIP), and only while the stream is `STARTING`/`LIVE`. `packages/auth` gained `signPublishToken`/`verifyPublishToken`.
  - **Lifecycle:** `media.sync.ts` polls MediaMTX every 2 s: `STARTING→LIVE` when video arrives, 15 s reconnect grace, auto-end, `STARTING` timeout. `mediamtx.client.ts` talks to the MediaMTX control API (list paths, kick publisher). Started from `apps/api/src/index.ts`.
  - **Endpoints:** `POST /streams/:id/go-live`, `POST /streams/:id/end`; stream DTO now has `playbackUrl` (HLS) while `LIVE`.
  - **MediaMTX config:** `authMethod: http` for publishing; viewing stays public; secret injected via `MTX_AUTHHTTPADDRESS` in `docker-compose.yml`. New env: `MEDIA_AUTH_SECRET`, `STREAM_DISCONNECT_GRACE_MS`.
  - **Web:** `/watch/[id]` page (hls.js, polls status, low-latency mode); `api.streams.get`. Functional, unstyled; the UI redesign is deferred.
  - **Tooling/docs:** `scripts/media/test-publish.sh`, `docs/api/STREAMS.md` updated, `docs/decisions/0003-media-auth-and-stream-lifecycle.md`, roadmap status.
  - Formatting-only: added a missing trailing newline to `waitlist.routes.ts`.
- **Architectural decisions:** `docs/decisions/0003-media-auth-and-stream-lifecycle.md` (and ADR-0002).
- **Validation:**
  - `pnpm test`: passed (api 52 incl. 16 new in `media.test.ts`, auth 13, web 14). `pnpm typecheck`, `pnpm lint`, `pnpm build`, `pnpm format:check`: passed.
  - Live end-to-end against real MediaMTX + API with an FFmpeg RTMP feed: publish rejected before go-live and with a wrong key; with the right key the stream became `LIVE` and appeared in discovery; HLS manifest served by MediaMTX; `end` kicked the publisher and a reconnect was rejected; drop+reconnect inside the grace period stayed `LIVE`; a drop past the grace period ended the stream.
  - Watch page in headless Chrome showed the title, LIVE state and a `<video>` with a hls.js `blob:` source. **Actual picture/sound playback was not visually confirmed.**
- **Known limitations:**
  - Browser (WHIP) publishing and the Studio UI are not built; the WHIP path/token are issued but untested against a real browser.
  - Single quality only (MediaMTX HLS); FFmpeg ladder not wired in.
  - `PRIVATE` visibility does not protect the video URL.
  - Sync runs inside the API process (see ADR-0003 risks).

### 2026-12-12 — Phase 1: stream data model, media infrastructure, HLS proof of concept, Streams API

- **Type:** Feature / Database / Infrastructure / API
- **Status:** Validated (automated tests and manual checks; browser playback of the HLS proof still needs a human check)
- **Reason:** Start Phase 1 of `docs/development/ROADMAP.md` (backend and streaming first).
- **Changes made in this task:**
  - **Database:** `packages/database/prisma/schema.prisma` and migration `20261212170000_add_streams_follows_categories`: models `Stream`, `StreamKey` (one hashed key per user), `Follow`, `Category`; enums `stream_status`, `stream_visibility`; 8 seeded categories.
  - **Infrastructure:** `docker-compose.yml` now also runs MinIO (S3 API 9000, console 9001, bucket `streamline-media` created on start) and MediaMTX (RTMP 1935, HLS 8888, WebRTC/WHIP 8889 + UDP 8189, control API 127.0.0.1:9997). `infrastructure/mediamtx/mediamtx.yml` added. `.env.example` gained MinIO port variables.
  - **HLS proof of concept:** `services/media/transcoder/poc/` (`generate-hls.sh`, `player.html`, `README.md`): FFmpeg produces a 720p/480p/360p ladder with 2s segments, played with hls.js.
  - **API:** new `apps/api/src/modules/streams/` (service, controller, routes): `GET /categories`, `GET/POST /streams`, `GET /streams/me`, `GET/PATCH/DELETE /streams/:id`, `GET /stream-key`, `POST /stream-key/rotate`. Added `optionalAuth` middleware. Zod schemas in `packages/validation`, DTO types in `packages/types`. Documented in `docs/api/STREAMS.md`.
  - **Tests:** `apps/api/tests/streams.test.ts` (18 integration tests: auth, validation, ownership, private visibility, live-delete guard, key issue/rotate/hash-only storage).
- **Architectural decisions:** `docs/decisions/0002-stack-and-delivery-decisions.md`. New deviations discovered during this task (not yet in an ADR): (1) MinIO no longer publishes official Docker images, so the community `chainguard/minio` image is used for local dev; (2) FFmpeg runs through Docker because Homebrew on this machine is owned by another user and could not install it.
- **Validation:**
  - `pnpm test`: passed (web 14, auth 13, api 36 including 18 new).
  - `pnpm typecheck`, `pnpm lint`, `pnpm build`: passed. `pnpm format:check` passed after formatting two files.
  - `docker compose up -d`: postgres, redis, minio all healthy; MediaMTX running, control API answers on 127.0.0.1:9997.
  - HLS proof: `ffprobe` confirmed three H.264 renditions (1280x720, 854x480, 640x360), 30s each; headless Chrome loaded the master playlist and listed all 3 levels. Actual video playback was **not** verified automatically (headless Chrome did not advance playback).
- **Known limitations:**
  - MediaMTX publishing/reading is unauthenticated (local dev only). Stream-key validation arrives in Phase 2.
  - `Stream.status` cannot be changed through the API yet (Phase 2 media events).
  - MinIO image is community-built and unpinned (`latest`).
  - Follow API endpoints, viewer counts, and the web UI for streams are not built yet.

### 2026-12-12 — Record stack decisions (ADR-0002) and roadmap

- **Type:** Documentation / Architecture decision
- **Status:** Documented (no code changed)
- **Reason:** The PRD/stack document and the repository disagreed on several points (backend shape, auth, primary ingest, live delivery). Decisions were agreed with the project owner and need to be on record before streaming work starts.
- **Changes made in this task:**
  - **`docs/decisions/0002-stack-and-delivery-decisions.md`:** New ADR (see file for the 11 decisions).
  - **`docs/development/ROADMAP.md`:** New roadmap with phase breakdown and deferred items.
- **Architectural decisions:** `docs/decisions/0002-stack-and-delivery-decisions.md`
- **Validation:** Not applicable (documentation only).
- **Notes:** A throwaway HTML UI mockup was produced outside the repo (`/tmp/streamline-ui-v2.html`) and is not part of the codebase. The owner decided the current web UI stays as-is for now and will be redesigned after backend and streaming work.

### 2026-12-12 — Add user roles and create-admin CLI

- **Type:** Database / Auth tooling
- **Status:** Validated (manual)
- **Reason:** Investigation showed no admin account existed and the schema had no role concept. Needed an admin login for local development.
- **Changes made in this task:**
  - **`packages/database/prisma/schema.prisma`:** Added `UserRole` enum (`USER`, `ADMIN`; DB type `user_role`) and `User.role` (default `USER`).
  - **`packages/database/prisma/migrations/20261212160000_add_user_role/migration.sql`:** Non-destructive migration (create enum, add column with default). Applied with `prisma migrate deploy`; `prisma migrate diff` reported no drift.
  - **`apps/api/src/cli/create-admin.ts`:** New CLI that creates an ADMIN user, or promotes an existing user by email. Validates input with shared schemas, hashes with Argon2id, reads the password from a hidden prompt or `NEW_PASSWORD`.
  - **`apps/api/src/cli/prompt.ts`:** Extracted shared hidden-prompt helper, now used by `reset-password.ts`.
  - **`apps/api/package.json`:** Added `create-admin` script.
- **Usage:** `pnpm --filter @streamline/api create-admin <email> <username>`
- **Validation:** `@streamline/api` typecheck and lint passed. Manual: created `admin@streamline.local`, confirmed `role = ADMIN` in Postgres and a successful `POST /auth/login`. No automated tests added. No ADR written (small additive schema change).
- **Known limitations:** The role is not yet included in the JWT/API responses, and no admin-only routes or UI exist, so ADMIN currently has no extra privileges. RBAC enforcement is a future task.

### 2026-12-12 — Add operator password-reset CLI

- **Type:** Feature / Auth tooling
- **Status:** Validated (manual)
- **Reason:** No password-reset flow or email service exists; a locked-out local user could not recover access.
- **Changes made in this task:**
  - **`apps/api/src/cli/reset-password.ts`:** New CLI. Looks up a user by email or username, reads the new password from a hidden prompt (or `NEW_PASSWORD` env var; never from argv), validates with `passwordSchema`, hashes with `hashPassword` (Argon2id), updates `users.password_hash`, and revokes all active refresh sessions in one transaction.
  - **`apps/api/package.json`:** Added `reset-password` script.
- **Usage:** `pnpm --filter @streamline/api reset-password <email-or-username>`
- **Validation:** `typecheck` and `lint` for `@streamline/api` passed. Manual: reset the `shikhar` user with `NEW_PASSWORD`, then `POST /auth/login` returned success with the new password and 401 with a wrong one. No automated tests added.
- **Known limitations:** Requires shell and DB access (operator tool, not a user-facing forgot-password flow). The app has no admin role yet. This does not change that. The `shikhar` password was reset to a random value during validation.

### 2026-12-12 — Local environment bootstrap (install, Docker infra, migrations, dev servers)

- **Type:** Infrastructure / Fix
- **Status:** Validated (local only)
- **Changes made in this task:**
  - Created local `.env` from `.env.example` (gitignored); set `API_PORT=4001` and `NEXT_PUBLIC_API_URL=http://localhost:4001` because port 4000 was occupied by an unrelated local process.
  - Ran `pnpm install`, `docker compose up -d` (PostgreSQL 16 on 5434, Redis 7 on 6379, both healthy), `prisma generate`, `prisma migrate deploy` (2 migrations applied).
  - **`packages/database/package.json`, `pnpm-lock.yaml`:** Added missing `@types/node` devDependency; `@streamline/database` build previously failed with TS2580 (`process` not found).
  - Started `pnpm dev` (web on 3000, API on 4001).
- **Validation:**
  - `pnpm build`: failed before the fix, passed (6/6 tasks) after.
  - `GET http://localhost:4001/health` returned `status: ok`; `http://localhost:3000` returned 200; `POST /waitlist` returned success (test row deleted afterwards).
  - Tests, lint, typecheck: not run in this task.
- **Known limitations:** Port 4001 is a local-only override; the default remains 4000. MediaMTX/MinIO are not in `docker-compose.yml` yet.

### 2026-10-22 — Implement Streamline waitlist end-to-end (Database, API, and Homepage integration)

- **Type:** Feature / Database / API / Frontend
- **Status:** Validated
- **Reason:** Implement a production-grade, end-to-end waitlist collection feature directly within the existing architecture, including Prisma model and migration in `@streamline/database`, server-side validation and rate limiting in `apps/api`, and live reactive state handling in the homepage hero form in `apps/web`.
- **Changes made in this task:**
  - **`packages/database/prisma/schema.prisma`:** Created dedicated `WaitlistEntry` model with UUID `id`, `@unique` normalized `email`, `status` (default `'pending'`), `source` (default `'homepage'`), `createdAt` (`created_at`), and `updatedAt` (`updated_at`), mapped to table `waitlist_entries`.
  - **`packages/database/prisma/migrations/20261022073321_add_waitlist/migration.sql`:** Generated and applied non-destructive PostgreSQL migration creating the `waitlist_entries` table and unique constraint index on `email`. Verified no existing tables or data were altered.
  - **`packages/validation/src/index.ts`:** Added `waitlistSchema` and `WaitlistInput`, configuring `emailSchema` with `.trim().toLowerCase().email().max(255)` so surrounding whitespace is normalized before format validation.
  - **`packages/types/src/index.ts`:** Exported `WaitlistEntry` and `WaitlistResponse` contracts.
  - **`apps/api/src/modules/waitlist/`:** Implemented waitlist domain module:
    - `waitlist.service.ts`: Handles email normalization, initial existence lookup, Prisma persistence, and catches concurrent `P2002` unique-constraint conflicts, throwing `WaitlistConflictError`.
    - `waitlist.controller.ts`: Validates payload schema, responds with HTTP 201 on creation, maps conflict errors to HTTP 409 (`ALREADY_REGISTERED`), maps validation errors to HTTP 400 (`VALIDATION_ERROR`), and logs internal errors safely without leaking internals (HTTP 500).
    - `waitlist.routes.ts`: Protects submissions with IP-based rate limiting (20 requests per 15 min window) using existing `createRateLimiter`.
  - **`apps/api/src/app.ts`:** Mounted public endpoints at `/waitlist` and `/api/waitlist`.
  - **`apps/web/src/lib/api.ts`:** Added `api.waitlist.join({ email, source })` client method communicating with the backend API with CORS and CSRF credentials.
  - **`apps/web/src/components/Hero.tsx`:** Integrated live API submission and all 5 required user-facing states:
    - _State A (Success):_ Renders "You're on the list!" with "We'll let you know when Streamline is ready." upon confirmed database persistence.
    - _State B (Duplicate):_ Renders "You're already on the list." based on API HTTP 409 conflict response.
    - _State C (Server/Network Error):_ Renders "Something went wrong. Please try again." keeping the input populated and button re-enabled for retry.
    - _State D (Invalid email):_ Inline client-side validation message without submitting.
    - _State E (Loading):_ Button transitions to "Joining...", preventing duplicate clicks.
  - **`apps/web/src/app/globals.css`:** Added styling for waitlist status cards, icons, typography, and retry controls matching the `#050505` space aesthetic.
  - **Testing Suites:**
    - `apps/api/tests/waitlist.test.ts`: Created 6 integration tests verifying 201 creation, 409 duplicate rejection, case/whitespace normalization, 400 validation rejection, empty payload rejection, and `/api/waitlist` routing.
    - `apps/web/tests/waitlist.test.ts`: Created 6 frontend tests verifying client email validation, live API client submission, duplicate error handling (409), and server/network error fallback states.
- **Validation:**
  - `pnpm test`: All 42 tests passed across all 7 monorepo packages (13 in `@streamline/auth`, 18 in `@streamline/api`, 11 in `@streamline/web`).
  - `pnpm run typecheck`: Passed with 0 errors across all 7 packages.
  - `pnpm run lint`: Passed with 0 errors across all 7 packages.
  - `pnpm run format:check`: Passed; all files match Prettier code style.
  - `pnpm --filter @streamline/web build` & `pnpm --filter @streamline/api build`: Both production bundles compiled successfully.
  - Live Database Verification: Tested end-to-end HTTP POST to `http://localhost:4000/waitlist`, confirmed single row insert in PostgreSQL, verified duplicate attempt returned HTTP 409 with count remaining 1, and verified invalid input returned HTTP 400.
  - Auth Verification: Confirmed existing login and signup endpoints continue to operate normally.

### 2026-10-22 — Implement Streamline final development homepage and design system

- **Type:** Feature / Frontend / Design
- **Status:** Validated
- **Reason:** Implement the approved final development homepage design for Streamline directly inside the existing Next.js web application (`apps/web`), reproducing the full-screen cinematic space atmosphere, flowing-S dual-ribbon brand symbol, Inter typography, status badge, hero copy, waitlist area, and responsive layout without disturbing existing authentication routes or backend contracts.
- **Changes made in this task:**
  - **`apps/web/src/components/Logo.tsx`:** Created reusable vector SVG logo component with 180° mathematically symmetric flowing-S dual-ribbon symbol with cyan-to-teal linear gradient (`#00E5FF` -> `#10B981`) and crisp lowercase `streamline` Inter SemiBold wordmark. Supports `variant="icon"` and `variant="full"`.
  - **`apps/web/public/favicon.svg`:** Created SVG favicon source matching the flowing-S symbol.
  - **`apps/web/src/components/Header.tsx`:** Created responsive navigation header with brand link on the left, and `About` link, `Log in` link (`/login`), and `Sign up` white pill button (`/signup`) on the right, aligned on a common horizontal baseline.
  - **`apps/web/src/components/Footer.tsx`:** Created restrained footer with copyright notice `© 2026 Streamline. All rights reserved.` and tagline `Built for creators.`, aligned to page margins.
  - **`apps/web/src/components/SpaceBackground.tsx`:** Implemented deep-space visual atmosphere with near-black `#050505` background, subtle deterministic star field, two prominent diffraction-spike cross stars matching the reference design, and the photorealistic curved planetary Earth horizon with atmospheric cyan-blue glow (`#22D3EE`).
  - **`apps/web/public/horizon.png`:** Created clean, optimized, text-free planetary horizon asset derived from the reference design, with top edge blending into the space canvas.
  - **`apps/web/src/components/Hero.tsx`:** Implemented centered hero section featuring the `IN DEVELOPMENT` status pill with cyan glowing dot, bold responsive headline (`The future of streaming is being built.`), supporting copy, and accessible waitlist form with email input, `Get notified` button, client-side validation, and transparent preview notification (acknowledging that waitlist registrations will open with the Creator Beta release without fabricating backend database records or localStorage).
  - **`apps/web/src/app/about/page.tsx`:** Created clean About destination page detailing Streamline's browser ingest, adaptive HLS, and community architecture so the header `About` link resolves to a valid, themed route.
  - **`apps/web/src/app/page.tsx`:** Replaced preliminary development card placeholder with the final approved cinematic landing page composing `SpaceBackground`, `Header`, `Hero`, and `Footer`.
  - **`apps/web/src/app/globals.css`:** Implemented complete CSS design system tokens, responsive landing layout styles, star flares, horizon glows, waitlist pill styling, and `prefers-reduced-motion` compliance, while preserving all existing `.container`, `.card`, and form styles for authentication and dashboard pages.
  - **`apps/web/src/app/layout.tsx` & Auth Pages:** Integrated Next.js `Inter` font loading via `next/font/google`, moved `.container` scoping to `/login`, `/signup`, and `/dashboard` so the landing page renders edge-to-edge while auth and dashboard pages maintain their established layouts and styling.
- **Validation:**
  - `pnpm --filter @streamline/web typecheck`: Passed with 0 errors.
  - `pnpm --filter @streamline/web lint`: Passed with 0 errors.
  - `pnpm test`: All 31 tests passed across all 7 packages in the monorepo (`@streamline/auth`, `@streamline/api`, `@streamline/web`).
  - `pnpm --filter @streamline/web build`: Completed successfully with all 8 routes (`/`, `/about`, `/login`, `/signup`, `/dashboard`, etc.) statically generated and optimized.
  - Route HTTP Checks: Verified `curl http://localhost:3000/`, `/login`, `/signup`, and `/about` all return HTTP 200 OK.
  - Authentication Safety: Confirmed existing `/login`, `/signup`, and `/dashboard` pages and API contracts remain intact and fully functional.

### 2026-10-22 — Resolve PostgreSQL port collision with Postgres.app and repair Prisma connection

- **Type:** Bug Fix / Infrastructure / Database
- **Status:** Validated
- **Reason:** Resolve issue where Prisma and API login returned HTTP 500 (`P1003: Database streamline does not exist`) because macOS loopback connections on port 5433 were intercepted by local Postgres.app (v18.6) rather than reaching the Docker PostgreSQL (v16.15) container.
- **Root Cause Analysis:**
  1. The host Mac was running Postgres.app v18 (PID 93833) bound to `localhost:5433` (IPv4 and IPv6) and Homebrew PostgreSQL v17 (PID 961) on port 5432.
  2. Docker Compose was configured with `POSTGRES_PORT=5433`, bound to wildcard `0.0.0.0:5433`.
  3. Under macOS socket resolution, specific host binds to `localhost`/`127.0.0.1:5433` take precedence over wildcard binds. Consequently, all host connections from Prisma and the API to `localhost:5433` routed to Postgres.app (where the `streamline` database did not exist) instead of Docker's container.
- **Changes made in this task:**
  - **Configuration:** Updated `POSTGRES_PORT=5434` and `DATABASE_URL=postgresql://postgres:postgres@localhost:5434/streamline?schema=public` in `.env` and `.env.example`, eliminating port collision with Postgres.app and removing trailing whitespace.
  - **Docker Container:** Recreated the `streamline-postgres` container with port mapping `5434:5432` using `docker compose up -d postgres`. Preserved the named volume `streamline_postgres_data` without dropping data or recreating tables.
  - **Prisma:** Verified `prisma migrate status` reported `Database schema is up to date!` with `1 migration found in prisma/migrations`. Regenerated Prisma Client via `pnpm --filter @streamline/database run prisma:generate`.
  - **API Service:** Verified that `apps/api` automatically reloaded configuration, resolved the Docker database on port 5434, and successfully processed `POST /auth/login` (HTTP 200 OK) and `GET /auth/me`.
- **Validation:**
  - Host psql check: `PGPASSWORD=postgres psql -h 127.0.0.1 -p 5434 -U postgres -d streamline` confirmed `PostgreSQL 16.15` and `current_database: streamline`.
  - Prisma check: `pnpm --filter @streamline/database exec prisma migrate status` passed with 0 drift.
  - Test suite: `pnpm test -- --force` passed all 31 tests across all 7 packages (13 in `@streamline/auth`, 12 in `@streamline/api`, 6 in `@streamline/web`).
  - API Health & Login: `GET /health` returned 200 OK; `POST /auth/login` returned 200 OK with valid user data and `HttpOnly` cookies.
  - Monorepo hygiene: `pnpm run typecheck`, `pnpm run lint`, and `pnpm run format:check` all passed with 0 errors.

### 2026-10-21 — Fix signup submit handler, native form fallback, and stale dev bundle

- **Type:** Bug Fix / Testing / Frontend
- **Status:** Validated
- **Reason:** Resolve issue where submitting `/signup` cleared form fields without triggering an API request in Chrome DevTools Network.
- **Root Cause Analysis:**
  1. **Stale Client JS Chunks / Missing Hydration:** During prior milestone validation, running `next build` replaced `.next` with a production build while the long-running `next dev` server remained active. This caused the dev server to serve `404 Not Found` for client chunks (`app/signup/page.js`, `main-app.js`, `app-pages-internals.js`), preventing client-side React hydration from executing.
  2. **Native Form Submission Fallback:** Because React hydration never occurred, the form's `onSubmit` React handler was never bound to the DOM. Clicking `<button type="submit">Create Account</button>` executed native browser HTML form submission, causing a full page reload (`GET /signup`) that reset all input states without dispatching a network call to `http://localhost:4000/auth/signup`.
- **Changes made in this task:**
  - **`apps/web/src/app/signup/page.tsx` & `apps/web/src/app/login/page.tsx`:**
    - Added `action="javascript:void(0);"` to `<form>` elements to guarantee that even if JavaScript fails or is delayed, the browser will never execute a native GET page reload.
    - Added explicit `name` attributes (`name="email"`, `name="username"`, `name="password"`, `name="confirmPassword"`) to all inputs for accessibility and standard form semantics.
    - Added safe development-only diagnostic logging (`console.debug` and `console.error`) tracing submission start, client-side validation, API dispatch, and error handling without logging passwords or tokens.
    - Preserved form inputs on client validation failures and API errors.
  - **`apps/web/tests/signup.test.ts`:** Created 6 automated frontend unit and integration tests covering missing input validation, password length limits, password mismatch checks, valid input acceptance, live API client submission, and `ApiError` 409 duplicate handling.
  - **`apps/web/package.json`:** Added `test` script and `tsx` devDependency.
  - **Dev Server:** Restarted `next dev` server on port 3000 to resolve static chunk 404s and serve fresh development bundles. Verified `app/signup/page.js` chunk returns `200 OK`.
- **Validation:**
  - `pnpm --filter @streamline/web test`: 6/6 tests passed (validation logic + API submission).
  - `pnpm test`: 31 tests passed across all 7 packages (13 in `@streamline/auth`, 12 in `@streamline/api`, 6 in `@streamline/web`).
  - `pnpm run typecheck`: Passed across all 7 packages with 0 errors.
  - `pnpm run lint`: Passed across all 7 packages with 0 errors.
  - `pnpm run format:check`: Passed; all files match Prettier code style.
  - Static Chunk Check: Verified `curl -I http://localhost:3000/_next/static/chunks/app/signup/page.js` returns `HTTP/1.1 200 OK`.

### 2026-10-21 — Milestone 2: Secure JWT Authentication and Session Management

- **Type:** Security / Feature / Architecture
- **Status:** Validated
- **Reason:** Implement end-to-end first-party email-and-password authentication with cryptographic security, short-lived JWT access tokens, opaque refresh sessions stored hashed in PostgreSQL, atomic refresh token rotation, token family reuse detection, HttpOnly cookies, defense-in-depth CSRF mitigation, and authenticated frontend pages (`/signup`, `/login`, `/dashboard`).
- **Existing repository state:**
  - Milestone 1 established monorepo foundation, Docker Compose (PostgreSQL 16, Redis 7), Next.js frontend, and Express API.
  - No database models or migrations existed; no authentication, session management, or password hashing was present.
- **Changes made in this task:**
  - **`packages/validation` (`@streamline/validation`):** Created shared Zod validation schemas (`signupSchema`, `loginSchema`) and exported TypeScript types.
  - **`packages/database` (`@streamline/database`):** Created Prisma schema with `User` and `RefreshSession` models, defined migration `20261021133325_init_auth`, generated Prisma Client, and exported singleton `prisma`. Resolved macOS port conflict with host PostgreSQL by mapping Docker Compose PostgreSQL to host port `5433`.
  - **`packages/auth` (`@streamline/auth`):** Created Argon2id password hashing/verification, `jose` JWT signing/verification (`HS256`, strict validation of `sub`, `iss`, `aud`, `exp`, and `tokenPurpose === 'access'`), 64-byte opaque refresh token generation, and deterministic SHA-256 token hashing.
  - **`packages/types` (`@streamline/types`):** Added `SafeUser` and `AuthResponse` type definitions.
  - **`apps/api` (`@streamline/api`):**
    - `src/config/env.ts`: Centralized environment configuration with validation for JWT secrets, token lifetimes, origins, and cookie settings.
    - `src/middleware/auth.ts`: Implemented `requireAuth` middleware extracting tokens from HttpOnly cookies or Bearer headers, validating claims, and verifying active DB user records.
    - `src/middleware/csrf.ts`: Implemented defense-in-depth CSRF protection enforcing allowed `Origin`/`Referer` and custom `X-Requested-With` header verification.
    - `src/middleware/rateLimit.ts`: Implemented sliding-window rate limiters for sensitive auth routes.
    - `src/modules/auth`: Implemented `AuthService`, `AuthController`, and `createAuthRouter` for `POST /auth/signup`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, and `GET /auth/me`.
    - Implemented atomic refresh token rotation and token-family reuse detection (immediately revokes all active sessions in the family upon reuse of an already-rotated token).
  - **`apps/web` (`@streamline/web`):**
    - `src/lib/api.ts`: Implemented resilient client fetcher with `credentials: 'include'`, CSRF headers, and automatic token refresh interception on 401 without redirect loops.
    - Created accessible, responsive UI pages at `/signup`, `/login`, and `/dashboard` (loading actual user profile from `/auth/me` with working logout).
    - Updated home page with Milestone 2 status and navigation links.
  - **Tests (`packages/auth/src/index.test.ts` & `apps/api/tests/auth.test.ts`):** Added 25 automated unit and integration tests covering password hashing, JWT claims, token verification, rotation, reuse detection, logout, and CSRF defense.
  - **Documentation:** Created `docs/architecture/authentication.md` covering architecture, token design, security considerations, and developer runbooks.
- **Decisions and trade-offs:**
  - Selected opaque refresh tokens stored as SHA-256 hashes in PostgreSQL instead of JWT refresh tokens to maintain instant server-side revocation and family reuse detection.
  - Chose `HttpOnly`, `SameSite=Lax` cookies for browser credential transport to prevent token theft via XSS, paired with `X-Requested-With` headers and origin validation for CSRF defense.
  - Mapped Docker Compose PostgreSQL to port `5433` to prevent collision with native macOS PostgreSQL on port `5432`.
- **Validation:**
  - `pnpm test`: Ran unit tests (`@streamline/auth`, 13 tests) and integration tests (`@streamline/api`, 12 tests) via Turborepo; all 25 tests passed in 2.19s with 0 failures.
  - `pnpm run typecheck`: TypeScript compilation passed cleanly across all 7 workspace packages.
  - `pnpm run lint`: ESLint passed across all 7 workspace packages with 0 errors.
  - `pnpm run format:check`: Verified all repository files match Prettier code style.
  - `pnpm run build`: Verified successful production builds for `@streamline/web` (Next.js App Router static/dynamic pages) and `@streamline/api`.
  - Manual verification via `curl`: Verified signup, login, cookie issuance, token rotation, reuse detection triggering family revocation, logout cookie clearing, and protected `/auth/me`.
- **Limitations / Risks:**
  - Self-service password recovery, email verification, and MFA/TOTP are not yet implemented.
  - Distributed rate limiting via Redis is planned for high-throughput scaling; current rate limiting uses an in-memory sliding window.
- **Follow-up:**
  - Milestone 3: Stream ingestion foundation, Creator Studio WebRTC publishing, and MediaMTX integration.

### 2026-10-21 — Milestone 1: Monorepo foundation and local infrastructure

- **Type:** Infrastructure / Architecture / Feature
- **Status:** Validated
- **Reason:** Establish an executable, reproducible monorepo development foundation, independent minimal applications (`@streamline/web` and `@streamline/api`), shared configuration (`@streamline/config`) and type contracts (`@streamline/types`), root Docker Compose local infrastructure (PostgreSQL 16 and Redis 7 with healthchecks), and comprehensive developer documentation.
- **Existing repository state:**
  - Repository was an empty directory skeleton containing `.gitkeep` files in `apps/*`, `services/*`, and `packages/*`.
  - Root `package.json` had scripts pointing to `turbo`, but no dependencies, no `pnpm-lock.yaml`, no TypeScript configs, and no `docker-compose.yml`.
  - Applications could not run, build, typecheck, or lint.
- **Changes made in this task:**
  - Configured `@streamline/config` with base, Node, and Next.js `tsconfig` files.
  - Configured `@streamline/types` with shared `HealthResponse` and `ApiResponse` interfaces.
  - Built `@streamline/api` with Node.js, Express, TypeScript, and graceful shutdown exposing `GET /health` and `GET /`.
  - Built `@streamline/web` with Next.js 14 App Router, providing a clean, accessible development status page and client-side API health check capability.
  - Established root monorepo scripts (`build`, `dev`, `lint`, `typecheck`, `format`, `format:check`), root `.eslintrc.cjs`, `.prettierrc`, `.prettierignore`, and root `tsconfig.json`.
  - Generated and verified `pnpm-lock.yaml` with resolved dependencies.
  - Created root `docker-compose.yml` with PostgreSQL 16 Alpine and Redis 7 Alpine, explicit health checks, and persistent named volumes.
  - Updated `.env.example` with local defaults for applications, Docker Compose, PostgreSQL, and Redis.
  - Updated `docs/development/DEVELOPMENT.md` with full developer onboarding, infrastructure management, running, and check commands.
- **Decisions and trade-offs:**
  - Kept frontend UI minimal, clean, accessible, and focused on development status per project policy, deferring design polish until core platform functionality is established.
  - Chose lightweight Express + `tsx` for `@streamline/api` to provide predictable Node.js/TypeScript execution without framework bloat.
  - Omitted MediaMTX and MinIO from local Docker Compose for this milestone to keep infrastructure lean until streaming pipeline milestones.
- **Validation:**
  - `pnpm install`: Successfully resolved all 5 workspace projects, generated `pnpm-lock.yaml`.
  - `pnpm run build`: Turborepo built `@streamline/types`, `@streamline/api`, and `@streamline/web` (Next.js production build) successfully (3/3 tasks passed in 5.65s).
  - `pnpm run typecheck`: TypeScript compilation passed cleanly across all packages and apps (4/4 tasks passed in 852ms).
  - `pnpm run lint`: ESLint passed across all packages and apps with 0 errors (4/4 tasks passed in 1.52s).
  - `pnpm run format:check`: Prettier verified all repository files match code style.
  - API Health Check: Started `@streamline/api` and verified `curl -s -i http://localhost:4000/health` returned HTTP 200 OK with valid `HealthResponse` JSON payload.
  - Docker Compose: Executed `docker compose up -d`; verified both `streamline-postgres` and `streamline-redis` reached `(healthy)` status in `docker compose ps`. Verified PostgreSQL connectivity via `pg_isready` and Redis via `redis-cli ping` (returned `PONG`).
- **Limitations / Risks:**
  - Authentication, database migrations (Prisma schemas), and streaming pipeline components (WebRTC, MediaMTX, FFmpeg, HLS) are deliberately deferred to future milestones.
- **Follow-up:**
  - Milestone 2: Stream ingestion foundation and browser WebRTC Creator Studio publishing pipeline.

### 2026-10-20 — Establish permanent development change log and agent workflow rules

- **Type:** Documentation / Process
- **Status:** Implemented
- **Reason:** Establish a permanent, standardized development change log (`docs/development/CHANGELOG.md`) and enforce its mandatory maintenance via `AGENTS.md` so that future contributors and AI agents maintain an unbroken record of project evolution, technical decisions, validation results, and unresolved risks.
- **Changes:**
  - Created `docs/development/CHANGELOG.md` with guidelines, required entry format, and historical records.
  - Updated `AGENTS.md` with `Rule 4 — Mandatory change logging`, detailing the 8 mandatory agent responsibilities for reading and updating the change log.
  - Updated `README.md` documentation index to list `docs/development/CHANGELOG.md`.
- **Files affected:**
  - `docs/development/CHANGELOG.md`
  - `AGENTS.md`
  - `README.md`
- **Decisions and trade-offs:**
  - Mandated that change logging occur in the same task as the implementation rather than in deferred cleanup passes, minimizing documentation drift and loss of context.
- **Validation:**
  - `git status` confirmed tracked changes and new files.
  - `git diff` reviewed for cleanliness and formatting.
- **Limitations / Risks:**
  - Requires continuous adherence by all contributors and AI agents working on the codebase.
- **Follow-up:**
  - Ensure all upcoming Milestone 1 implementation tasks update this log systematically.

### 2026-10-20 — Milestone 0: Architecture alignment and repository audit

- **Type:** Architecture / Documentation / Infrastructure Audit
- **Status:** Validated
- **Reason:** Resolve architectural contradictions in the initial documentation that assumed OBS/RTMP as the primary creator workflow, align the system design around browser-based broadcasting via Creator Studio (`getUserMedia()`, planned `getDisplayMedia()`), define the role of WebRTC signaling versus media transport, establish an accepted architectural decision record (ADR), and audit monorepo readiness.
- **Existing repository state:**
  - Documentation across `README.md`, `ARCHITECTURE.md`, `SYSTEM_FLOWS.md`, `STREAMING.md`, and `assets/architecture.svg` incorrectly positioned OBS and RTMP as the mandatory core broadcasting pipeline.
  - WebRTC, browser media capture APIs, and the distinction between signaling and raw media transport were unmentioned.
  - Monorepo consisted of empty skeleton directories (`apps/*`, `services/*`, `packages/*`, `infrastructure/*`, `tests/*`, `scripts/*`) containing only `.gitkeep` files.
  - No child package manifests (`package.json`), no lockfile (`pnpm-lock.yaml`), no TypeScript configurations (`tsconfig.json`), and no local Docker Compose definitions existed.
  - Host environment has Node.js `v24.9.0` and pnpm `9.0.0`, but lacks `docker` and `ffmpeg` in `PATH`. Root scripts invoking `turbo` failed due to missing local dependencies.
- **Changes made in this task:**
  - Created `docs/decisions/0001-browser-based-creator-studio-publishing.md` (ADR-0001) accepting browser-based WebRTC publishing and HLS viewer delivery as the primary architectural direction.
  - Updated `README.md` (core streaming path, components table, technology stack, repository layout, Phase 2 roadmap) to establish browser Creator Studio as primary and OBS/RTMP as an optional secondary ingest path.
  - Updated `docs/architecture/ARCHITECTURE.md` to specify the primary media flow, explicit WebRTC signaling role (session negotiation only, not video stream), and updated component ownership.
  - Updated `docs/architecture/SYSTEM_FLOWS.md` with multi-stage Live Streaming flows (Capture, Signaling, WebRTC Publishing, Media Routing, ABR Transcoding, HLS Packaging, Playback) and optional external RTMP flow.
  - Updated `docs/streaming/STREAMING.md` with Phase 2 end-to-end pipeline specifications and reliability considerations.
  - Updated `assets/architecture.svg` to visualize the browser Creator Studio, WebRTC transport, signaling coordination, MediaMTX gateway, FFmpeg ABR transcoding, MinIO/S3 storage, and `hls.js` viewer.
  - Added `MEDIAMTX_WEBRTC_URL` to `.env.example`.
- **Proposed future changes:**
  - Milestone 1: Initialize workspace packages, configure TypeScript and Turbo, set up local Docker Compose (PostgreSQL, Redis, MinIO, MediaMTX), and build a standalone FFmpeg-to-HLS playback proof of concept.
  - Milestone 2: Build the live ingest pipeline with browser WebRTC publishing to MediaMTX via WHIP and FFmpeg ABR transcoding.
- **Files affected:**
  - `docs/decisions/0001-browser-based-creator-studio-publishing.md`
  - `README.md`
  - `docs/architecture/ARCHITECTURE.md`
  - `docs/architecture/SYSTEM_FLOWS.md`
  - `docs/streaming/STREAMING.md`
  - `assets/architecture.svg`
  - `.env.example`
- **Decisions and trade-offs:**
  - Selected WebRTC for creator publishing to ensure zero desktop software installation requirements for broadcasters, sub-second uplink latency, and built-in network adaptation.
  - Selected HLS for viewer delivery to leverage standard HTTP caching over CDNs for cost-effective distribution to tens of thousands of concurrent viewers, accepting a 2–6 second glass-to-glass latency trade-off.
  - Retained OBS and RTMP strictly as an optional external ingest route for power users or hardware encoders.
- **Validation:**
  - `git status` passed (verified all modified and untracked files).
  - `node -v` passed (`v24.9.0`).
  - `pnpm -v` passed (`9.0.0`).
  - `docker -v` failed (`command not found: docker` — Docker missing from host PATH).
  - `ffmpeg -version` failed (`command not found: ffmpeg` — FFmpeg missing from host PATH).
  - `pnpm run lint` failed (`sh: turbo: command not found` — `turbo` binary missing from `node_modules`).
  - `pnpm run test` not run (depends on `turbo run test`, blocked by missing dependencies).
  - `pnpm run build` not run (depends on `turbo run build`, blocked by missing dependencies and empty workspace apps).
- **Limitations / Risks:**
  - Containerized MediaMTX WebRTC (WHIP) networking and candidate port mapping in local Docker environments must be proven.
  - WebRTC audio/video codec compatibility (browser Opus/VP8/H.264 vs HLS AAC/H.264) and transcoding overhead must be evaluated.
  - Restrictive NAT environments will require STUN/TURN relays for creator uplink.
- **Follow-up:**
  - Proceed to Milestone 1: Monorepo workspace scaffolding, local infrastructure configuration, and standalone HLS playback validation.
