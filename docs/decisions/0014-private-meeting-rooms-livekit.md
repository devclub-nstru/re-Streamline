# ADR-0014: Private Meeting Rooms on a LiveKit SFU

## Status

Accepted

## Date

2026-12-22

## Context

Signed-in users want a small, private, Meet-style video room: start a meeting, share a link with friends, and talk with camera, microphone and screen share. It is a side feature, not part of broadcasting.

Requirements:

- **Real time.** A conversation needs a delay of well under a second. The broadcast path (WHIP → MediaMTX → FFmpeg → HLS) gives viewers about 6 s, because of HLS segmenting and player buffering. That cannot be tuned down to conversational latency.
- **Many to many.** Every participant sends and receives camera, microphone and screen. HLS is one-way, one-to-many.
- **15–20 people per room** with cameras on.
- **Invite only.** Only people with the link can ask to join, and the host can admit, refuse or remove them.
- **Private and ephemeral.** Nothing is recorded, transcribed, listed in discovery or counted in analytics. Room chat is not stored.
- **Isolated from streaming.** A problem in rooms must not affect broadcasts, and the other way round.

## Decision

1. **Add LiveKit server (open source, Apache-2.0) as a separate SFU**, the `livekit` service in Docker Compose. Each participant sends its media once, and the SFU forwards it to the others over WebRTC, with no transcoding. Simulcast and dynacast let small grid tiles receive low layers and pause video nobody is watching. That is what makes about 20 cameras in one room workable.
2. **The API owns meetings** (`apps/api/src/modules/meetings`): it creates meetings, decides who may join (waiting room, lock, removal, capacity), and issues short-lived LiveKit access tokens (`livekit-server-sdk`). LiveKit has no user database. A token is the only way into a room, and it is issued only to an admitted Streamline user.
3. **Host controls go through the LiveKit server API** from the API (remove a participant, mute a microphone, change screen-share permission, end the room). The decision is also stored in the database, so a removed person cannot get a new token.
4. **LiveKit webhooks** (`POST /internal/meetings/livekit`, signed with the LiveKit key) end the meeting when the room closes, and disconnect anyone who joins without being admitted, such as with a cached token after removal.
5. **No Egress, no Ingress.** LiveKit's recording and restreaming add-ons are not deployed, so the server only forwards live packets and writes no media to disk. Room chat uses LiveKit data messages, which pass through and are never stored. The streaming chat service (`services/realtime`) is not used.
6. **Minimal stored data.** `Meeting` (code, title, optional description, host, settings, status) and `MeetingParticipant` (who is waiting, admitted, refused or removed) exist only so that access control works. When a meeting ends, its participant rows are deleted.
7. **Web:** the `livekit-client` and `@livekit/components-react` hooks render the room with Streamline's own styles: `/meet` to create or join, `/meet/<code>` for the room itself.

## Media Flow

```text
Browser A ──WebRTC (SRTP, UDP 7882 / TCP 7881)──► LiveKit SFU ──► Browsers B, C, …
   ▲                                                  ▲
   └── join token (HTTPS) ── API /meetings ── server API + webhooks
```

The streaming path (MediaMTX, transcoder, HLS origin, recorder) is not involved at any point.

## Alternatives Considered

### MediaMTX only (WHIP publish + WHEP play per participant)

No new service, and `whip.ts` could be reused. But there is no room model, simulcast, active-speaker detection or per-subscriber bandwidth adaptation: everyone pulls everyone at full quality, which only holds up to about 4–6 people. It would also put call traffic on the broadcast media server, against the isolation requirement.

### mediasoup

A capable SFU library, but it is a library: signalling, rooms, reconnection, simulcast layer selection and the client would all have to be built and maintained here. That is far more code for the same result.

### Peer-to-peer mesh

There is no server cost, but every browser uploads its camera to every other browser. That falls apart past about 4 people and does not meet 15–20.

### Hosted services (LiveKit Cloud, Daily, Twilio)

These are less operational work, but they are paid third-party services and the media leaves the operator's infrastructure. That is a poor fit for a self-hosted open-source platform. LiveKit Cloud remains possible later without changing the code, since only the URL and keys differ.

## Consequences

### Positive

- Conversational latency (typically 100–300 ms) and rooms of about 20 people.
- Full isolation: separate container, ports and failure domain. Broadcasting code is unchanged.
- Nothing about a conversation is stored.

### Negative

- One more service to run, with its own UDP/TCP ports (7881 TCP, 7882 UDP) and its own key pair.
- Two new web dependencies (`livekit-client`, `@livekit/components-react`) and one API dependency (`livekit-server-sdk`).

### Risks

- **Strict NATs and firewalls.** Without TURN, a participant whose network blocks UDP 7882 falls back to TCP 7881. If that is blocked too, they cannot connect. LiveKit's embedded TURN (TLS on 443/5349) needs a domain and certificate and is a follow-up for production.
- **Media is decrypted at the SFU** (standard for SFUs). The operator's server could in principle read it. End-to-end encryption (LiveKit E2EE with insertable streams) is a follow-up.
- **Single node.** One LiveKit node caps total meeting capacity. LiveKit can scale out with Redis later.

## Affected Components

- `docker-compose.yml`, `docker-compose.prod.yml`, `docker-compose.lan.yml`, `infrastructure/caddy/Caddyfile`, `infrastructure/caddy/Caddyfile.lan` (`livekit` service, `/rtc` route)
- `packages/database` (`Meeting`, `MeetingParticipant`)
- `packages/types`, `packages/validation`
- `apps/api` (`modules/meetings`, config)
- `apps/web` (`/meet`, `/meet/[code]`, sidebar entry, login `next=` redirect)

## Follow-up

- TURN for production networks.
- Optional end-to-end encryption.
- Scheduled meetings and calendar invites, if wanted.
