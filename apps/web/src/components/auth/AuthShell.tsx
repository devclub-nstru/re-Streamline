'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import type { RecordingDTO, StreamDTO } from '@streamline/types';
import { api } from '@/lib/api';
import { StreamlineSymbol } from '@/components/Logo';

type Tile =
  | { kind: 'live'; id: string; title: string; who: string; img: string | null; viewers: number }
  | { kind: 'replay'; id: string; title: string; who: string; img: string | null; length: string };

const FALLBACK = [
  'Late-night coding',
  'Lo-fi study session',
  'Friday Q&A',
  'Speed painting',
  'Indie game dev',
  'Morning run',
  'Chess with chat',
  'Synth jam',
  'Building a bot'
];
const SHADES = ['#262a2e', '#2a2630', '#26302b', '#302b26', '#262a33', '#30262b'];

const clock = (s: number) => {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h
    ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
    : `${m}:${String(sec).padStart(2, '0')}`;
};

/** Real public broadcasts for the wall: live streams first, then the most watched replays. */
function useWall() {
  const live = useQuery({
    queryKey: ['auth-wall', 'live'],
    queryFn: () => api.streams.list({ status: 'LIVE', sort: 'viewers', limit: 12 }),
    staleTime: 60_000,
    retry: false
  });
  const replays = useQuery({
    queryKey: ['auth-wall', 'replays'],
    queryFn: () => api.recordings.list({ sort: 'popular', limit: 24 }),
    staleTime: 60_000,
    retry: false
  });
  const tiles: Tile[] = [
    ...(live.data?.streams ?? []).map((s: StreamDTO): Tile => ({
      kind: 'live',
      id: s.id,
      title: s.title,
      who: s.creator.username,
      img: s.thumbnailUrl,
      viewers: s.viewerCount
    })),
    ...(replays.data?.recordings ?? []).map((r: RecordingDTO): Tile => ({
      kind: 'replay',
      id: r.id,
      title: r.title,
      who: r.creator.username,
      img: r.thumbnailUrl,
      length: clock(r.durationSeconds)
    }))
  ];
  // Too few real broadcasts (new install): pad with quiet placeholders.
  for (let i = 0; tiles.length < 9; i++) {
    tiles.push({
      kind: 'replay',
      id: `placeholder-${i}`,
      title: FALLBACK[i % FALLBACK.length],
      who: 'streamline',
      img: null,
      length: clock(600 + i * 437)
    });
  }
  return {
    tiles,
    liveCount: live.data?.streams.length ?? 0,
    replayCount: replays.data?.total ?? 0
  };
}

function Monitor({ t, i }: { t: Tile; i: number }) {
  return (
    <div
      className={`sl-auth-tile${t.kind === 'live' ? ' live' : ''}`}
      style={{ background: SHADES[i % SHADES.length] }}
    >
      {t.img && (
        <img
          src={t.img}
          alt=""
          loading="lazy"
          onError={(e) => (e.currentTarget.style.display = 'none')}
        />
      )}
      {!t.img && <span className="sl-auth-tile-title">{t.title}</span>}
      <span className="sl-auth-tally">{t.kind === 'live' ? 'Live' : t.length}</span>
      <span className="sl-auth-tile-who">
        @{t.who}
        {t.kind === 'live' && <i> · {t.viewers} watching</i>}
      </span>
    </div>
  );
}

/**
 * The sign-in / sign-up frame: a tilted, slowly moving multiview of real broadcasts on the
 * left, the form on the right. `overlay` floats on the wall (the signup channel preview).
 */
export function AuthShell({
  children,
  switchPrompt,
  overlay,
  headline = 'Go live from a browser tab.'
}: {
  children: ReactNode;
  switchPrompt?: ReactNode;
  overlay?: ReactNode;
  headline?: string;
}) {
  const { tiles, liveCount, replayCount } = useWall();
  // Three columns, each a repeated strip so the loop has no seam.
  const cols = [0, 1, 2].map((c) => tiles.filter((_, i) => i % 3 === c));

  return (
    <main className="sl-auth">
      <section className="sl-auth-wall" aria-hidden="true">
        <div className="sl-auth-grid">
          {cols.map((col, c) => (
            <div key={c} className={`sl-auth-col c${c}`}>
              {[...col, ...col].map((t, i) => (
                <Monitor key={`${t.id}-${i}`} t={t} i={i + c} />
              ))}
            </div>
          ))}
        </div>
        <div className="sl-auth-shade" />
        {overlay && <div className="sl-auth-overlay">{overlay}</div>}
        <div className="sl-auth-copy">
          <h2>{headline}</h2>
          <p>
            Watch, chat and broadcast without installing anything. Every stream becomes a replay.
          </p>
          <div className="sl-auth-stats">
            <span className={liveCount ? 'on' : ''}>
              <i /> {liveCount ? `${liveCount} live now` : 'Nobody live right now'}
            </span>
            {replayCount > 0 && <span>{replayCount.toLocaleString()} replays to catch up on</span>}
          </div>
        </div>
      </section>

      <section className="sl-auth-panel">
        <header className="sl-auth-top">
          <Link href="/" className="sl-auth-brand" aria-label="StreamLine home">
            <StreamlineSymbol size={26} />
            <span>streamline</span>
          </Link>
          {switchPrompt && <div className="sl-auth-switch">{switchPrompt}</div>}
        </header>
        <div className="sl-auth-body">{children}</div>
        <footer className="sl-auth-foot">
          <Link href="/docs/terms">Terms</Link>
          <Link href="/docs/privacy">Privacy</Link>
          <Link href="/docs">Help</Link>
          <Link href="/">Browse without an account</Link>
        </footer>
      </section>
    </main>
  );
}

/** Alert line used by the auth forms. */
export function AuthAlert({
  kind = 'error',
  children
}: {
  kind?: 'error' | 'ok';
  children: ReactNode;
}) {
  return (
    <div className={`sl-auth-alert ${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      {children}
    </div>
  );
}
