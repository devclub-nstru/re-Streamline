import crypto from 'node:crypto';
import { config } from '../config/env.js';

/**
 * Playback links stay valid for 60–75 minutes and change at most every 15 minutes (so
 * caches and players see the same URL for a while). Players fetch a fresh link on 403/410.
 */
const BUCKET_S = 15 * 60;
const VALID_BUCKETS = 5;

const expiresAt = (nowMs: number) =>
  (Math.floor(nowMs / 1000 / BUCKET_S) + VALID_BUCKETS) * BUCKET_S;

const md5 = (value: string) => crypto.createHash('md5').update(value).digest('base64url');

/**
 * Live HLS folder of one broadcast: `<username>.<streamId>`. The transcoder writes each
 * stream into its own folder, so a link signed for one stream can never show another
 * (e.g. a later private broadcast of the same channel).
 */
export const liveFolder = (username: string, streamId: string) => `${username}.${streamId}`;

/**
 * Signs a stream's live HLS folder for the origin's nginx `secure_link`:
 * `/hls/<expires>/<sig>/<folder>/master.m3u8`. The signature covers the whole folder, so the
 * relative variant playlists and segments inherit it.
 * sig = base64url(md5("<expires>/<folder> <secret>")).
 */
export function signedLivePath(username: string, streamId: string, nowMs = Date.now()): string {
  const folder = liveFolder(username, streamId);
  const expires = expiresAt(nowMs);
  const sig = md5(`${expires}/${folder} ${config.media.hlsSigningSecret}`);
  return `/hls/${expires}/${sig}/${folder}`;
}

/**
 * Signs a replay for the origin: `/vod/<expires>/<sig>/<recordingId>/master.m3u8`. Only issued
 * to viewers allowed to watch it, so hidden/private replays stop working once links expire.
 * sig = base64url(md5("<expires>/vod/<recordingId> <secret>")) — the `vod/` prefix keeps live
 * and replay signatures apart.
 */
export function signedVodPath(recordingId: string, nowMs = Date.now()): string {
  const expires = expiresAt(nowMs);
  const sig = md5(`${expires}/vod/${recordingId} ${config.media.hlsSigningSecret}`);
  return `/vod/${expires}/${sig}/${recordingId}`;
}

/**
 * Object key of a channel's live thumbnail. It includes an HMAC so the URL cannot be
 * guessed from the username (private streams must not leak preview frames). The
 * transcoder computes the same key (services/media/transcoder/src/thumbnails.ts).
 */
export function liveThumbnailKey(username: string): string {
  const mac = crypto
    .createHmac('sha256', config.media.hlsSigningSecret)
    .update(`thumb:${username}`)
    .digest('hex')
    .slice(0, 20);
  return `thumbnails/live-${username}-${mac}.jpg`;
}
