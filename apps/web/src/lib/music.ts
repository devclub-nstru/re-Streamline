/**
 * Meeting music (ADR-0015): the shared "listen together" state and the messages that keep
 * everyone in sync over the call's data channel. Pure functions, no browser APIs.
 *
 * The DJ's browser owns the state and broadcasts it; everyone else sends requests.
 * Every incoming message is untrusted and goes through `parseMusicMessage` first.
 */

export const MUSIC_TOPIC = 'music';
export const MAX_QUEUE = 30;
/** Listeners re-sync when they are further off than this. */
export const DRIFT_MS = 800;

/**
 * A song from the Audius catalog. Only the id decides what plays: each browser builds the
 * stream and artwork URLs itself from the id, so a message can never point anyone at another URL.
 */
export interface MusicTrack {
  /** Audius track id, e.g. "PV4kWWN". */
  id: string;
  name: string;
  artists: string;
  durationMs: number;
}

export interface QueueItem {
  key: string;
  track: MusicTrack;
  /** Identity (user id) of whoever added it. */
  by: string;
  /** Identities that voted it up. */
  votes: string[];
}

export type MusicControl = 'dj' | 'everyone';

export interface MusicState {
  /** Increases with every change; listeners ignore older states. */
  v: number;
  dj: string | null;
  control: MusicControl;
  track: MusicTrack | null;
  playing: boolean;
  /** Position at `at` (the DJ's clock, ms since epoch). */
  positionMs: number;
  at: number;
  queue: QueueItem[];
}

/** How someone in the call is listening. */
export type ListenMode = 'on' | 'off';

export type MusicRequest =
  | { a: 'add'; track: MusicTrack }
  | { a: 'vote'; key: string }
  | { a: 'remove'; key: string }
  | { a: 'playNow'; key: string }
  | { a: 'play' }
  | { a: 'pause' }
  | { a: 'next' }
  | { a: 'seek'; positionMs: number }
  | { a: 'control'; control: MusicControl }
  | { a: 'stop' };

export type MusicMessage =
  | { t: 'state'; s: MusicState }
  | { t: 'req'; r: MusicRequest }
  | { t: 'hello' }
  | { t: 'status'; mode: ListenMode };

export const emptyMusic = (): MusicState => ({
  v: 0,
  dj: null,
  control: 'dj',
  track: null,
  playing: false,
  positionMs: 0,
  at: 0,
  queue: []
});

/* ---------------- validation ---------------- */

const TRACK_ID = /^[A-Za-z0-9]{1,16}$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number): string | null =>
  typeof v === 'string' && v.length > 0 && v.length <= max ? v : null;
const num = (v: unknown, min: number, max: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null;

export function parseTrack(v: unknown): MusicTrack | null {
  if (!isObj(v)) return null;
  const id = str(v.id, 16);
  const name = str(v.name, 200);
  const artists = str(v.artists, 300);
  const durationMs = num(v.durationMs, 1, 6 * 3600_000);
  if (!id || !TRACK_ID.test(id) || !name || !artists || durationMs === null) return null;
  return { id, name, artists, durationMs };
}

function parseQueueItem(v: unknown): QueueItem | null {
  if (!isObj(v)) return null;
  const key = str(v.key, 64);
  const by = str(v.by, 64);
  const track = parseTrack(v.track);
  if (!key || !ID.test(key) || !by || !ID.test(by) || !track || !Array.isArray(v.votes)) {
    return null;
  }
  const votes = v.votes.filter((x): x is string => typeof x === 'string' && ID.test(x));
  if (votes.length !== v.votes.length || votes.length > 50) return null;
  return { key, track, by, votes: [...new Set(votes)] };
}

export function parseState(v: unknown): MusicState | null {
  if (!isObj(v)) return null;
  const ver = num(v.v, 0, Number.MAX_SAFE_INTEGER);
  const dj = v.dj === null ? null : str(v.dj, 64);
  const control = v.control === 'dj' || v.control === 'everyone' ? v.control : null;
  const track = v.track === null ? null : parseTrack(v.track);
  const positionMs = num(v.positionMs, 0, 6 * 3600_000);
  const at = num(v.at, 0, Number.MAX_SAFE_INTEGER);
  if (
    ver === null ||
    (v.dj !== null && (!dj || !ID.test(dj))) ||
    !control ||
    (v.track !== null && !track) ||
    typeof v.playing !== 'boolean' ||
    positionMs === null ||
    at === null ||
    !Array.isArray(v.queue) ||
    v.queue.length > MAX_QUEUE
  ) {
    return null;
  }
  const queue = v.queue.map(parseQueueItem);
  if (queue.some((q) => !q)) return null;
  return {
    v: ver,
    dj,
    control,
    track,
    playing: v.playing,
    positionMs,
    at,
    queue: queue as QueueItem[]
  };
}

function parseRequest(v: unknown): MusicRequest | null {
  if (!isObj(v)) return null;
  switch (v.a) {
    case 'add': {
      const track = parseTrack(v.track);
      return track ? { a: 'add', track } : null;
    }
    case 'vote':
    case 'remove':
    case 'playNow': {
      const key = str(v.key, 64);
      return key && ID.test(key) ? { a: v.a, key } : null;
    }
    case 'play':
    case 'pause':
    case 'next':
    case 'stop':
      return { a: v.a };
    case 'seek': {
      const positionMs = num(v.positionMs, 0, 6 * 3600_000);
      return positionMs === null ? null : { a: 'seek', positionMs };
    }
    case 'control':
      return v.control === 'dj' || v.control === 'everyone'
        ? { a: 'control', control: v.control }
        : null;
    default:
      return null;
  }
}

/** Untrusted bytes from the data channel → a message, or null. */
export function parseMusicMessage(text: string): MusicMessage | null {
  if (text.length > 60_000) return null;
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObj(v)) return null;
  switch (v.t) {
    case 'state': {
      const s = parseState(v.s);
      return s ? { t: 'state', s } : null;
    }
    case 'req': {
      const r = parseRequest(v.r);
      return r ? { t: 'req', r } : null;
    }
    case 'hello':
      return { t: 'hello' };
    case 'status':
      return v.mode === 'off' || v.mode === 'on' ? { t: 'status', mode: v.mode } : null;
    default:
      return null;
  }
}

/* ---------------- state ---------------- */

/** Where the track should be now, by the DJ's clock. */
export function positionAt(s: MusicState, now: number): number {
  if (!s.track) return 0;
  const p = s.playing ? s.positionMs + Math.max(0, now - s.at) : s.positionMs;
  return Math.min(Math.max(0, p), s.track.durationMs);
}

/** Most votes first; ties keep the order they were added in. */
export function sortedQueue(queue: QueueItem[]): QueueItem[] {
  return queue
    .map((q, i) => ({ q, i }))
    .sort((a, b) => b.q.votes.length - a.q.votes.length || a.i - b.i)
    .map((x) => x.q);
}

const bump = (s: MusicState, now: number, patch: Partial<MusicState>): MusicState => ({
  ...s,
  ...patch,
  v: s.v + 1,
  at: now
});

/** Start a queued item now, taking it out of the queue. */
function startItem(s: MusicState, key: string, now: number): MusicState {
  const item = s.queue.find((q) => q.key === key);
  if (!item) return s;
  return bump(s, now, {
    track: item.track,
    playing: true,
    positionMs: 0,
    queue: s.queue.filter((q) => q.key !== key)
  });
}

/** The DJ starts music (or takes over): they become the DJ, keeping the queue. */
export function takeOver(s: MusicState, me: string, now: number): MusicState {
  return bump(s, now, { dj: me, positionMs: positionAt(s, now) });
}

/** A request applied by the DJ. Returns the same object when it is not allowed or changes nothing. */
export function applyRequest(
  s: MusicState,
  req: MusicRequest,
  from: string,
  now: number,
  makeKey: () => string
): MusicState {
  const controls = from === s.dj || s.control === 'everyone';
  switch (req.a) {
    case 'add': {
      if (s.queue.length >= MAX_QUEUE) return s;
      if (!s.track) {
        return bump(s, now, { track: req.track, playing: true, positionMs: 0 });
      }
      return bump(s, now, {
        positionMs: positionAt(s, now),
        queue: [...s.queue, { key: makeKey(), track: req.track, by: from, votes: [] }]
      });
    }
    case 'vote': {
      const item = s.queue.find((q) => q.key === req.key);
      if (!item) return s;
      const votes = item.votes.includes(from)
        ? item.votes.filter((x) => x !== from)
        : [...item.votes, from];
      return bump(s, now, {
        positionMs: positionAt(s, now),
        queue: s.queue.map((q) => (q.key === req.key ? { ...q, votes } : q))
      });
    }
    case 'remove': {
      const item = s.queue.find((q) => q.key === req.key);
      if (!item || (item.by !== from && from !== s.dj)) return s;
      return bump(s, now, {
        positionMs: positionAt(s, now),
        queue: s.queue.filter((q) => q.key !== req.key)
      });
    }
    case 'playNow':
      return controls ? startItem({ ...s }, req.key, now) : s;
    case 'play':
      if (!controls || !s.track || s.playing) return s;
      return bump(s, now, { playing: true, positionMs: positionAt(s, now) });
    case 'pause':
      if (!controls || !s.playing) return s;
      return bump(s, now, { playing: false, positionMs: positionAt(s, now) });
    case 'seek':
      if (!controls || !s.track) return s;
      return bump(s, now, { positionMs: Math.min(req.positionMs, s.track.durationMs) });
    case 'next': {
      if (!controls) return s;
      const next = sortedQueue(s.queue)[0];
      if (next) return startItem(s, next.key, now);
      return s.track ? bump(s, now, { track: null, playing: false, positionMs: 0 }) : s;
    }
    case 'control':
      return from === s.dj && s.control !== req.control
        ? bump(s, now, { control: req.control, positionMs: positionAt(s, now) })
        : s;
    case 'stop':
      return from === s.dj ? { ...emptyMusic(), v: s.v + 1, at: now } : s;
  }
}

/** When the current track has finished, the DJ moves on to the next one in the queue. */
export function advanceIfEnded(s: MusicState, now: number): MusicState {
  if (!s.track || !s.playing || positionAt(s, now) < s.track.durationMs) return s;
  const next = sortedQueue(s.queue)[0];
  if (next) return startItem(s, next.key, now);
  return bump(s, now, { playing: false, positionMs: s.track.durationMs });
}

/**
 * Whether to accept a state broadcast. Only the DJ speaks for the music, except that someone
 * may take over when there is no DJ or the DJ has left the call, and the host may always.
 */
export function acceptState(
  current: MusicState,
  incoming: MusicState,
  from: string,
  opts: { djPresent: boolean; fromHost: boolean }
): boolean {
  // A state names its sender as DJ, except "stop", which clears it.
  if (incoming.dj !== null && incoming.dj !== from) return false;
  if (incoming.dj === null && current.dj !== from && !opts.fromHost) return false;
  if (current.dj === from) return incoming.v > current.v;
  return current.dj === null || !opts.djPresent || opts.fromHost;
}

export const formatTime = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
