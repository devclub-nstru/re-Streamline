# ADR-0015: Admin controls: replay takedowns, meeting oversight, account controls, staff notes and feature switches

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

ADR-0013 gave staff reports, suspensions, ending live streams, appeals and platform settings.
Several gaps remained:

- **Replays.** Staff could not act on a replay at all. The only switch was the creator's own
  `published` flag, which the creator can turn back on.
- **Meetings.** Staff had no view of meetings and no way to end one.
- **Account actions short of suspension.** Staff could not clear a single rule-breaking field
  (avatar, banner, display name, bio, links), revoke a leaked stream key, send a password
  reset or delete an account.
- **Shared context.** There was nowhere to write down why an account is being watched.
- **Platform switches.** Maintenance mode was the only lever. It blocks almost every write,
  while incidents usually affect one feature (ingest overloaded, storage full, meeting abuse).

## Decision

- **Replay takedowns are a separate staff flag, not `published`.**
  - `recordings` gets `taken_down_at / takedown_category / takedown_reason / taken_down_by_id`.
  - A taken-down replay is hidden from everyone but its creator: `canView`, public lists,
    channel stats and liked lists all exclude it.
  - `PATCH /recordings/:id {published: true}` returns `403 TAKEN_DOWN`.
  - Staff state a category, as with suspensions, and the creator is emailed and notified
    (`platformActionNotice` kinds `replay_takedown` and `replay_restored`).
  - Restoring clears the flag.
  - Super admins can delete a replay and its files permanently.
  - The replay's `RecordingDTO` carries `takedown`, so Studio and the replay page can explain
    it to the creator.
- **Meetings oversight shows metadata only.**
  - `GET /admin/meetings` returns title, host, lock and waiting-room state, and seat counts.
  - It never returns the invite code, chat or media.
  - `POST /admin/meetings/:id/end` closes the room (`meetingsService.forceEnd`) and tells the
    host why.
- **Account controls:**
  - **Reset profile fields:** clears the chosen fields, deletes any stored images, and tells the
    user which fields and why (`profile_reset`).
  - **Revoke stream key:** deletes the `stream_keys` row.
  - **Send password reset:** reuses `accountService.forgotPassword`.
  - **Delete account (super admins only):** typed-username confirmation. It reuses the
    self-service purge, now `purgeAccount()`. The audit entry keeps the username and email.
  - **Who can act on whom:**
    - Admins cannot use these controls on other staff accounts.
    - Super admins can, but deletion is refused for staff (remove the role first).
- **Staff notes:**
  - A new `admin_notes` table (user, author, body).
  - Only staff can read notes. The author or a super admin can delete one.
  - Adding a note is audited without its text.
- **Feature switches and limits** are new `platform_settings` columns, each enforced at the point
  where the feature starts. Staff are exempt from all of them.

  | Setting                                        | Effect when changed                                                      | Where it is enforced                                                                     |
  | ---------------------------------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
  | `streaming_enabled` = off                      | Refuses new broadcasts. Armed (starting or live) streams may reconnect.  | `streamsService.goLive`                                                                  |
  | `require_verified_email_to_live` = on          | Unverified accounts cannot go live.                                      | `streamsService.goLive`                                                                  |
  | `replays_enabled` = off                        | New broadcasts are not recorded.                                         | `recordingsService.startForUser`, which already returns "no recording" to the transcoder |
  | `meetings_enabled` = off                       | No new meetings and no new joins. Calls already running are not cut off. | `meetingsService.create` and `join`                                                      |
  | `max_live_meetings_per_host` (1–10, default 3) | Replaces the hard-coded limit.                                           | `meetingsService.create`                                                                 |

  The switches are exposed publicly in `GET /platform/status` as `features`.

## Alternatives considered

- **Reuse `published = false` for takedowns.** The creator could undo it, and there would be no
  record of the reason.
- **Delete replays instead of taking them down.** That is irreversible and loses evidence an
  appeal or a legal request may need. Permanent deletion is kept as a separate super-admin
  action.
- **Show meeting invite codes to staff.** That would let staff join private calls. Ending a
  meeting covers the abuse case without that access.
- **Express maintenance middleware per feature.** Enforcing in the services keeps the checks
  next to the logic they guard and keeps watching and chat unaffected.

## Consequences

- One additive migration (`20261223120000_admin_controls`); deploys need `prisma migrate deploy`.
- New audit actions:
  - `recording.takedown|restore|delete`
  - `meeting.end`
  - `user.profile_reset|stream_key_revoke|password_reset|note|delete`
- New admin endpoints are documented in OpenAPI and covered by
  `apps/api/tests/admin-controls.test.ts`.
- New console pages: Replays (`/admin/recordings`) and Meetings (`/admin/meetings`). Settings gains
  a Features & limits tab, and the user page gains Account controls and Staff notes.
