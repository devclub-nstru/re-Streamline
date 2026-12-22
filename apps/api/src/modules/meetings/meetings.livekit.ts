import {
  AccessToken,
  RoomServiceClient,
  ServerError,
  TrackSource,
  TrackType,
  WebhookReceiver,
  type WebhookEvent
} from 'livekit-server-sdk';
import { config } from '../../config/env.js';

/** Seconds LiveKit keeps a room that nobody has joined yet / after the last person left. */
const EMPTY_TIMEOUT_S = 300;
const DEPARTURE_TIMEOUT_S = 120;
/** A join token only has to last until the browser connects; LiveKit refreshes it afterwards. */
const TOKEN_TTL = '15m';

export interface RtcIdentity {
  id: string;
  name: string;
  /** Shown on the tile (JSON in LiveKit participant metadata). */
  metadata: { username: string; avatarUrl: string | null; host: boolean };
}

/**
 * Everything the meetings module asks of the SFU (ADR-0014). Behind an interface so tests can
 * run without a LiveKit server.
 */
export interface MeetingRtc {
  ensureRoom(room: string, maxParticipants: number): Promise<void>;
  token(room: string, who: RtcIdentity, canShareScreen: boolean): Promise<string>;
  /** Identities connected to the room now ([] when the room does not exist). */
  participants(room: string): Promise<string[]>;
  remove(room: string, identity: string): Promise<void>;
  muteMicrophone(room: string, identity: string): Promise<boolean>;
  setScreenShare(room: string, identity: string, allowed: boolean): Promise<void>;
  close(room: string): Promise<void>;
  receiveWebhook(body: string, auth: string | undefined): Promise<WebhookEvent>;
}

const sources = (canShareScreen: boolean) =>
  canShareScreen
    ? [
        TrackSource.CAMERA,
        TrackSource.MICROPHONE,
        TrackSource.SCREEN_SHARE,
        TrackSource.SCREEN_SHARE_AUDIO
      ]
    : [TrackSource.CAMERA, TrackSource.MICROPHONE];

/** "not found" from the server API: the room or participant is already gone. */
const isGone = (err: unknown) =>
  err instanceof ServerError && (err.status === 404 || err.code === 'not_found');

const ignoreGone = (err: unknown) => {
  if (!isGone(err)) throw err;
};

export function createLiveKitRtc(): MeetingRtc {
  const { apiUrl, apiKey, apiSecret } = config.livekit;
  const rooms = new RoomServiceClient(apiUrl, apiKey, apiSecret);
  const webhooks = new WebhookReceiver(apiKey, apiSecret);

  return {
    async ensureRoom(room, maxParticipants) {
      // Idempotent: returns the existing room when there is one.
      await rooms.createRoom({
        name: room,
        emptyTimeout: EMPTY_TIMEOUT_S,
        departureTimeout: DEPARTURE_TIMEOUT_S,
        maxParticipants
      });
    },

    async token(room, who, canShareScreen) {
      const at = new AccessToken(apiKey, apiSecret, {
        identity: who.id,
        name: who.name,
        metadata: JSON.stringify(who.metadata),
        ttl: TOKEN_TTL
      });
      at.addGrant({
        room,
        roomJoin: true,
        roomCreate: false,
        canSubscribe: true,
        canPublish: true,
        canPublishData: true,
        canPublishSources: sources(canShareScreen),
        canUpdateOwnMetadata: false
      });
      return at.toJwt();
    },

    async participants(room) {
      try {
        return (await rooms.listParticipants(room)).map((p) => p.identity);
      } catch (err) {
        ignoreGone(err);
        return [];
      }
    },

    async remove(room, identity) {
      await rooms.removeParticipant(room, identity).catch(ignoreGone);
    },

    async muteMicrophone(room, identity) {
      let info;
      try {
        info = await rooms.getParticipant(room, identity);
      } catch (err) {
        ignoreGone(err);
        return false;
      }
      const mics = info.tracks.filter(
        (t) => t.type === TrackType.AUDIO && t.source === TrackSource.MICROPHONE && !t.muted
      );
      for (const t of mics) await rooms.mutePublishedTrack(room, identity, t.sid, true);
      return mics.length > 0;
    },

    async setScreenShare(room, identity, allowed) {
      await rooms
        .updateParticipant(room, identity, {
          permission: {
            canSubscribe: true,
            canPublish: true,
            canPublishData: true,
            canPublishSources: sources(allowed),
            canUpdateMetadata: false
          }
        })
        .catch(ignoreGone);
    },

    async close(room) {
      await rooms.deleteRoom(room).catch(ignoreGone);
    },

    receiveWebhook(body, auth) {
      return webhooks.receive(body, auth);
    }
  };
}

let rtc: MeetingRtc | null = null;
export const meetingRtc = (): MeetingRtc => (rtc ??= createLiveKitRtc());
/** Tests: swap in a fake SFU. */
export const setMeetingRtc = (next: MeetingRtc | null) => {
  rtc = next;
};
