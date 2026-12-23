/**
 * Meeting music (ADR-0015): the free Audius catalog (https://audius.co), through its public API.
 * No keys and no sign-in. Each browser streams from Audius itself; nothing goes through our servers.
 */
import type { MusicTrack } from './music';

const API = 'https://api.audius.co/v1';
/** Audius asks apps to name themselves on every call. */
const APP = 'StreamLine';

/** Mood tabs for browsing, each backed by Audius trending (optionally by genre). */
export const MOODS = [
  { key: 'trending', label: 'Trending', genre: null, time: 'week' },
  { key: 'lofi', label: 'Lo-fi', genre: 'Lo-Fi', time: 'month' },
  { key: 'chill', label: 'Chill', genre: 'Chill', time: 'month' },
  { key: 'electronic', label: 'Electronic', genre: 'Electronic', time: 'week' },
  { key: 'house', label: 'House', genre: 'House', time: 'week' },
  { key: 'hiphop', label: 'Hip-hop', genre: 'Hip-Hop/Rap', time: 'week' },
  { key: 'jazz', label: 'Jazz', genre: 'Jazz', time: 'month' },
  { key: 'ambient', label: 'Ambient', genre: 'Ambient', time: 'month' }
] as const;
export type MoodKey = (typeof MOODS)[number]['key'];

/** What a browser shows for a track besides the shared fields: looked up locally, never sent. */
export interface TrackInfo {
  artwork: string | null;
  /** Link to the song on audius.co (credit to the artist). */
  link: string | null;
}

export interface FoundTrack {
  track: MusicTrack;
  info: TrackInfo;
}

interface ApiTrack {
  id: string;
  title: string;
  duration: number;
  permalink?: string;
  is_streamable?: boolean;
  is_stream_gated?: boolean;
  is_delete?: boolean;
  artwork?: Record<string, unknown> | null;
  user: { name: string; handle?: string };
}

const https = (v: unknown): string | null =>
  typeof v === 'string' && v.startsWith('https://') && v.length < 500 ? v : null;

export function infoOf(t: ApiTrack): TrackInfo {
  return {
    artwork: https(t.artwork?.['480x480']) ?? https(t.artwork?.['150x150']),
    link:
      typeof t.permalink === 'string' && t.permalink.startsWith('/')
        ? `https://audius.co${t.permalink}`
        : null
  };
}

/** Songs that can be played in full here: streamable, not paywalled, 30 s to 10 min (no long DJ mixes). */
export function playable(t: ApiTrack): boolean {
  return (
    !!t &&
    /^[A-Za-z0-9]{1,16}$/.test(t.id) &&
    t.is_streamable !== false &&
    !t.is_stream_gated &&
    !t.is_delete &&
    t.duration >= 30 &&
    t.duration <= 10 * 60
  );
}

export function toFound(t: ApiTrack): FoundTrack {
  return {
    track: {
      id: t.id,
      name: (t.title || 'Untitled').slice(0, 200),
      artists: (t.user?.name || t.user?.handle || 'Unknown artist').slice(0, 300),
      durationMs: Math.round(t.duration * 1000)
    },
    info: infoOf(t)
  };
}

async function get<T>(path: string, params: Record<string, string> = {}): Promise<T> {
  const q = new URLSearchParams({ ...params, app_name: APP });
  const res = await fetch(`${API}${path}?${q}`);
  if (!res.ok) throw new Error(`Audius did not respond (${res.status})`);
  return ((await res.json()) as { data: T }).data;
}

const list = (tracks: ApiTrack[] | null, max = 20) =>
  (tracks ?? []).filter(playable).slice(0, max).map(toFound);

export async function browse(mood: MoodKey): Promise<FoundTrack[]> {
  const m = MOODS.find((x) => x.key === mood) ?? MOODS[0];
  const params: Record<string, string> = { time: m.time, limit: '40' };
  if (m.genre) params.genre = m.genre;
  return list(await get<ApiTrack[]>('/tracks/trending', params));
}

export async function searchTracks(query: string): Promise<FoundTrack[]> {
  return list(await get<ApiTrack[]>('/tracks/search', { query: query.slice(0, 100) }), 12);
}

export async function trackInfo(id: string): Promise<TrackInfo> {
  return infoOf(await get<ApiTrack>(`/tracks/${encodeURIComponent(id)}`));
}

/** The audio for a track. Built from the id only. */
export const streamUrl = (id: string) =>
  `${API}/tracks/${encodeURIComponent(id)}/stream?app_name=${APP}`;
