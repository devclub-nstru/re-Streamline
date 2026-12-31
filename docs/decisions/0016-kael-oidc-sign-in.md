# ADR-0016: Sign in with Kael (OpenID Connect)

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

StreamLine handled its own credentials: email and password (Argon2id). A sign-in created a
short-lived HS256 access JWT plus a rotating, hashed refresh token (`refresh_sessions`). The
project now uses **Kael** (`https://kael.devclubxnst.com`, issuer
`https://api.kael.devclubxnst.com`) as its identity provider. Kael is an OpenID Connect
provider with these properties:

- Clients are confidential: `client_secret` is required on `/oidc/token`.
- Every flow uses PKCE S256, `state` and `nonce`.
- ID tokens are RS256, signed with keys published at the JWKS endpoint.
- Refresh tokens are single-use and rotate.
- Back-channel logout is available.

Other parts of the system depend on StreamLine's own access token:

- The realtime chat service.
- The media publish/auth flows.
- The `requireAuth`/`optionalAuth` middleware.
- The Settings → Security session list.
- The token-family reuse detection.

## Decision

Kael replaces the password form as the way users sign in. StreamLine keeps issuing its own
session after Kael has proved who the user is.

1. **The API is the OIDC client (BFF).** `GET /auth/kael/login` creates the PKCE verifier,
   `state` and `nonce`. It stores them in HttpOnly, `SameSite=Lax` cookies scoped to
   `/auth/kael` that last 10 minutes, then redirects to `/oidc/authorize`.
   `GET /auth/kael/callback` then:
   - checks `state` before any token request;
   - exchanges the code on the server (form-encoded, `client_secret_post`);
   - verifies the ID token against Kael's JWKS (RS256, `typ: JWT`, issuer, audience, nonce).
     The client secret never reaches the browser.
2. **Account linking** (`kael.service.ts`), in this order:
   1. By `users.kael_sub` (Kael's immutable `sub`).
   2. By `email` with `email_verified === true`, which links an existing password account.
      If that account is already linked to a different `sub`, sign-in is refused.
   3. Otherwise a new account is created. It respects paused sign-ups and staff invites, gets
      a unique username derived from the email, has no password (`password_hash` is now
      nullable), is marked verified, and records terms acceptance. The sign-in screen states
      that continuing accepts the Terms.
3. **Session:** after linking, the existing `authService.createSession` issues the usual
   access JWT and refresh cookies. Nothing downstream changes. Kael's own access and refresh
   tokens are not stored.
4. **Suspended accounts** get no session. The callback sets a 30-minute signed suspension
   ticket cookie (HS256, purpose `suspension`). With it, `GET /auth/kael/suspension` and
   `POST /auth/kael/suspension/appeal` keep the statement-of-reasons and appeal flow working
   without a password.
5. **Web:** `/login` and `/signup` show a single "Continue with Kael" button that links to
   `${API_URL}/auth/kael/login?next=…`. Callback failures come back as `/login?error=<code>`
   and are shown inline.

## Alternatives Considered

### Use Kael tokens directly as StreamLine's session

Rejected for now. Realtime, media auth, the session list and reuse detection all expect
StreamLine's HS256 token and `refresh_sessions`. Switching every verifier to Kael's
`at+jwt` and its refresh rotation would be a much larger change. It would also tie every
request's availability to Kael's rate limits.

### Do the OIDC flow in Next.js route handlers

Rejected. StreamLine's session cookies are set by the API, and the API already owns
`/auth/*`. A Next.js handler would need to call back into the API to mint a session.

### Remove the password endpoints at the same time

Deferred. The password endpoints are still used by the API test suite, the `create-admin`
and `reset-password` CLIs, and Settings (change password, change email, delete account).
The web sign-in UI no longer uses them.

## Consequences

### Positive

- One identity across DevClub apps. StreamLine no longer handles password sign-ins from the UI.
- Downstream auth (realtime, media, sessions, reuse detection) is unchanged.
- Existing users keep their accounts: they are linked by verified email on first Kael sign-in.

### Negative

- Kael-only accounts have no password. Settings actions that ask for a password (change
  email, delete account, change password) cannot be completed by them yet.
- Signing out of StreamLine does not end the Kael session. The next "Continue with Kael"
  may sign in without a prompt.

### Risks

- Sign-in depends on Kael being available. Callback failures redirect with `kael_error`.
- The redirect URI must exactly match the one registered on the Kael client. In production
  it is `${PUBLIC_URL}/api/auth/kael/callback`.

## Affected Components

- `packages/database`: `users.kael_sub` (unique) added; `users.password_hash` made nullable.
- `packages/auth`: PKCE, ID token verification, suspension ticket.
- `apps/api`: `modules/auth/kael.*`, config `kael`, OpenAPI.
- `apps/web`: login and signup pages, `KaelSignIn`, `SuspendedNotice`.
- Deployment: `.env*.example`, `docker-compose.prod.yml`.

## Follow-up

- Make Settings work without a password for Kael-only accounts, e.g. re-authenticate through
  Kael (`prompt=login`) instead of asking for a password.
- RP-initiated logout (`/oidc/logout` with `id_token_hint`) and a back-channel logout webhook
  that revokes `refresh_sessions` by Kael `sid`.
- Decide when to disable `/auth/login` and `/auth/signup` and the password reset pages.
