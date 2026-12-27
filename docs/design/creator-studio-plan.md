# Creator Studio redesign — research and plan

Status: in progress (UI redesign v4). Branch `Shikhar/UI-Redesign`.

## What exists today

Checked against the running stack with a real browser broadcast (fake camera, WHIP to MediaMTX,
720/480/360 ladder, recording saved).

| Page                          | Today                                                                                                                                                                                                                                                   |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard `/studio`           | Broadcast status, followers, peak viewers, 30-day watch time; latest stream with stats; upcoming list; 30-day summary; streams list.                                                                                                                    |
| Streams `/studio/streams`     | Filter tabs (All, Live, Scheduled, Drafts, Ended), search, sort, table with Go live/Manage and a ⋯ menu (edit, watch page, copy link, analytics, delete).                                                                                               |
| Create / edit stream          | Title, description, thumbnail (upload or 12 presets), category, language, tags, visibility, schedule, 18+, paid promotion, save replay; preview card.                                                                                                   |
| Stream manager `/studio/[id]` | Webcam or streaming software (OBS) source, camera preview and controls, screen share with camera overlay (Chrome/Edge), go live / end, stream details, health (viewers, peak, bitrate, fps, resolution, packet loss, qualities), stream key, live chat. |
| Analytics                     | 7d / 30d / all, watch time, peak, chat, followers with a chart per metric; unique viewers, average watch time, time live, reconnects; per-stream table. Detail page per stream with per-minute charts.                                                  |
| Recordings                    | Summary cards, filter tabs, search, sort, bulk publish/hide/delete, per-row publish toggle, watch, delete.                                                                                                                                              |
| Moderation                    | Overview with Shield Mode, review queue, chat settings, people, bans and timeouts, unban requests, activity log, channel switcher for moderators.                                                                                                       |

The backend also stores, but the Studio does not yet use well: follower and recording-ready
notifications (an activity feed), per-day series (sparklines and period comparisons), the
stream key metadata (prefix, created/rotated dates), and everything needed to copy a stream as
a template.

## Gaps compared with mainstream creator studios

Within today's API (no backend changes in this pass):

1. **Go-live readiness:** a checklist for the next stream (title, description, category,
   thumbnail, tags, stream key for OBS), with a link to fix each item.
2. **Live banner:** when a stream is live, a strip on every Studio page with time live,
   viewers and a link to the stream manager.
3. **Trends:** sparklines and "vs previous period" on the dashboard and analytics.
4. **Activity feed:** new followers, replays ready and unban requests, from notifications.
5. **Latest replay:** views, likes, length, publish state, with quick actions.
6. **Quick actions:** copy channel link, view channel, stream setup, moderation.
7. **Stream setup page** (`/studio/setup`): browser vs streaming software, server URL, stream
   key (create, rotate, copy, prefix and dates), recommended encoder settings that match the
   transcoder ladder (ADR-0004), and troubleshooting.
8. **Duplicate stream:** create a new stream from an existing one's details (title, description,
   category, tags, language, visibility, audience, replay).
9. **Analytics export:** download the selected range as CSV (days and streams).
10. **Consistent UI:** every Studio page on the design-system patterns (page header, sections
    with white cards, underline tabs, tables in cards).

Later (needs backend work or a larger build; not in this pass): camera + screen layouts and
"starting soon" scenes, clips and highlights, editing a replay's title, goals, polls, raids,
monetisation, per-hour "best time to stream", retention curves.

## Order of work

1. ✅ Shell (nav groups, Stream setup item, breadcrumb, live banner) and Dashboard.
2. ✅ Streams list (+ duplicate) and Stream setup page.
3. ✅ Create / edit stream form (restyle).
4. ✅ Stream manager (devices, mic meter, live session stats, viewer and bitrate charts, quick edit, chat controls).
5. ✅ Analytics (overview + detail, CSV export, trends vs previous period, insights, moments).
6. Recordings.
7. Moderation (all tabs).
