/** Helpers for private meeting rooms (ADR-0014). */

const CODE = /\b([a-z]{3}-[a-z]{4}-[a-z]{3})\b/;

/** A meeting code from what someone pasted: the code itself or a full invite link. */
export function parseMeetingCode(input: string): string | null {
  const text = input.trim().toLowerCase();
  if (!text) return null;
  const m = text.match(CODE);
  if (m) return m[1];
  // Codes typed without dashes: "kqdmzrwtpa".
  const bare = text.replace(/[^a-z]/g, '');
  return /^[a-z]{10}$/.test(bare)
    ? `${bare.slice(0, 3)}-${bare.slice(3, 7)}-${bare.slice(7)}`
    : null;
}

/** The invite link people share. */
export const meetingLink = (code: string, origin = window.location.origin) =>
  `${origin}/meet/${code}`;

/**
 * LiveKit's WebSocket URL. The API sends an empty URL when LiveKit sits behind the same edge
 * as the web app (production, LAN mode): then it is this page's origin (wss on https).
 */
export function liveKitUrl(
  serverUrl: string,
  location: Pick<Location, 'protocol' | 'host'>
): string {
  if (serverUrl) return serverUrl;
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`;
}

/** Columns for a call grid of n tiles, so tiles stay as large as possible. */
export function gridColumns(n: number, wide: boolean): number {
  if (n <= 1) return 1;
  if (!wide) return n <= 2 ? 1 : 2;
  if (n <= 4) return 2;
  if (n <= 9) return 3;
  if (n <= 16) return 4;
  return 5;
}

/** Safe `next=` target after signing in: only paths on this site. */
export function safeNext(next: string | null | undefined): string | null {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\'))
    return null;
  return next;
}

/** "just now", "12 min ago", "3 h ago", "yesterday", "4 days ago", then a date. */
export function timeAgo(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d === 1) return 'yesterday';
  if (d < 7) return `${d} days ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

/** Default name of a one-click meeting. */
export const instantTitle = (name: string) => `${name}'s meeting`;
