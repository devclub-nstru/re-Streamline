# ADR-0015: Meeting Accessories, Starting with Music (Free Music Everyone Hears)

## Status

Accepted

## Date

2026-12-23

## Context

Meetings (ADR-0014) cover talking, cameras and screens. People also want small shared extras in a call, starting with music: someone picks songs and everyone hears them together. More extras will follow (whiteboard, timer, polls, watching videos together), so they need one place in the call.

Constraints for music:

- **No sign-in, no setup.** Music should just play for everyone in the call. Nobody should need an account with a music service, and a deployment should not need keys.
- **Licensing.** Mainstream services (Spotify, Apple Music) need a sign-in and a paid account per listener, and forbid re-broadcasting their audio. The music has to come from a catalog whose artists allow free streaming in other apps.
- **Meetings keep nothing.** ADR-0014 says calls store no media, no chat and no transcripts. Music should not add server-side state either.

A first version used Spotify (each listener's own Premium account, synced). It was replaced before release because it needed a sign-in, Premium, and per-deployment Spotify app registration with a 25-user limit in development mode.

## Decision

1. **Accessories menu.** A 9-dot button in the call header opens a grid of accessories. Music is the first one; the others are shown as coming later. Accessories run inside the call page and use the call's LiveKit data channel. They have no server module of their own.
2. **Catalog: Audius.** [Audius](https://audius.co) is an open music platform whose public API (`https://api.audius.co/v1`) needs no key or account. Its artists publish full tracks for free streaming in third-party apps.
   - **Browsing:** mood tabs (Trending, Lo-fi, Chill, Electronic, House, Hip-hop, Jazz, Ambient) are filled from Audius trending, by genre.
   - **Search:** uses the API's search.
   - **Filtering:** only streamable, non-paywalled tracks of 30 s to 15 min are offered.
   - **Credit:** each track links to its Audius page, and the panel credits Audius.
3. **Everyone streams for themselves; nothing goes through the call.** Each browser plays the track with an ordinary `<audio>` element from Audius's stream endpoint. This keeps full quality and avoids the call's echo cancellation and noise suppression, which damage music. Each person also gets their own volume.
   - **On by default:** music plays for everyone, and anyone can turn it off for themselves ("Play music for me").
   - **Autoplay blocks:** when a browser blocks autoplay, the header chip and panel show "Tap to hear the music".
4. **Only track ids are shared.** Messages carry a track's id, title, artist and length. Each browser builds the stream URL from the id itself and looks up artwork and the Audius link from Audius. So a message can never point other people's browsers at an arbitrary URL or tracking image. Ids must match `^[A-Za-z0-9]{1,16}$`.
5. **One DJ owns the shared state.** The DJ is whoever starts the music. The host can take over at any time, and anyone can take over if the DJ has left.
   - **State:** the DJ's browser holds the current track, playing or paused, the position with a timestamp, and the queue with votes. It broadcasts the state on the LiveKit data channel topic `music` whenever it changes and every 5 s.
   - **Requests:** everyone else sends requests (add, vote, remove their own, play/pause, skip). The DJ applies them according to "who controls" (only the DJ, or everyone).
   - **Spoofing:** a state message is accepted only from the current DJ (and only if newer), or from someone taking over as above.
   - **Validation:** every message is checked before use, with length and count limits; the queue holds at most 30 songs.
6. **Sync.** Each browser works out the expected position from the DJ's timestamp, and seeks when more than 0.8 s off. It checks on every state change, when a song's metadata loads, and every 2 s.
7. **Lower music when people talk.** While someone else in the call is speaking (LiveKit's active speakers), the music drops to a quarter of the person's volume, with a short hold.

## Alternatives Considered

### Spotify, synced per listener

Built first, then replaced. It needs a sign-in and Premium per listener, a Spotify app per deployment, hand-added users in development mode, and the Web Playback SDK does not run in mobile browsers.

### YouTube, synced per listener

No sign-in and a huge catalog. But search needs an API key per deployment with a small daily quota, YouTube's terms require the player to stay visible, and ads desync listeners. It is still a good fit for a later "Watch together" accessory.

### The DJ streams audio into the call (tab or file sharing over LiveKit)

Any source works and sync is perfect. But the music goes through call audio processing at call bitrate, everyone shares one volume, and tab audio capture works only in Chromium. A possible later addition ("Play from my computer").

### Other free libraries (Jamendo, Free Music Archive)

Jamendo needs a client id per deployment, and Free Music Archive has no public streaming API. Audius needs nothing and has a large, active catalog.

### A server-side music module (API + Redis) holding the queue

Rejected for now. The DJ's browser already has an always-on channel to everyone, and keeping the state there means nothing is stored and the API is unchanged.

## Consequences

### Positive

- No sign-in, keys or configuration. Music works on every deployment and every browser, phones included.
- No new service, database table or API endpoint. Accessories are a web-only feature on top of the existing call.
- Each person controls their own volume and can mute the music, and talking lowers it automatically.

### Negative

- The catalog is independent artists, mostly electronic, lo-fi and hip-hop, not mainstream chart music.
- **Dependence on Audius:** the feature depends on Audius's public API and content nodes being up; the panel shows an error and a retry when they are not.
- **Privacy:** each listener's browser talks to Audius directly, so Audius and its content nodes see their IP address, as with any embedded media.
- **Sync** is approximate (device clocks and buffering), usually within a second.
- **DJ leaving:** if the DJ disconnects, playback continues from everyone's last state until someone takes over.

## Follow-up Actions

- Watch together (YouTube), whiteboard, timer and polls as further accessories.
- Optional: "Play from my computer" (stream a file or tab into the call).
- Optional: queue persistence while the meeting lasts (API + Redis), if DJ hand-over proves fragile.
