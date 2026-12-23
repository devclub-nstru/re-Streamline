'use client';

import { useEffect, useState, type FormEvent } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { Participant } from 'livekit-client';
import {
  ChevronUp,
  Clock,
  ExternalLink,
  Grid3x3,
  ListMusic,
  Music2,
  NotebookPen,
  Pause,
  PenTool,
  Play,
  Plus,
  Search,
  SkipForward,
  Square,
  Trash2,
  Tv,
  Volume2,
  Vote,
  X
} from 'lucide-react';
import { toast } from 'sonner';
import { Avatar } from '@/components/app/ui';
import { Menu, Skeleton, Tip } from '@/components/app/primitives';
import { formatTime, positionAt, sortedQueue } from '@/lib/music';
import {
  MOODS,
  browse,
  searchTracks,
  trackInfo,
  type FoundTrack,
  type MoodKey,
  type TrackInfo
} from '@/lib/audius';
import type { MeetingMusic } from './useMeetingMusic';

/* ---------------- accessories menu (9 dots) ---------------- */

const SOON = [
  { name: 'Whiteboard', text: 'Draw together', icon: <PenTool size={20} /> },
  { name: 'Timer', text: 'Shared countdown', icon: <Clock size={20} /> },
  { name: 'Polls', text: 'Quick votes', icon: <Vote size={20} /> },
  { name: 'Watch together', text: 'Synced videos', icon: <Tv size={20} /> },
  { name: 'Notes', text: 'One shared page', icon: <NotebookPen size={20} /> }
];

export function AccessoriesMenu({
  onMusic,
  musicOn
}: {
  onMusic: () => void;
  /** Music is playing in this call. */
  musicOn: boolean;
}) {
  return (
    <Menu
      align="end"
      width={380}
      trigger={
        <button type="button" className="sl-meet-acc-btn" aria-label="Accessories">
          <Grid3x3 size={19} />
          {musicOn && <i className="sl-meet-acc-dot" aria-hidden="true" />}
        </button>
      }
    >
      <div className="sl-meet-acc">
        <div className="sl-meet-acc-head">
          <b>Accessories</b>
          <span>Add something to this call</span>
        </div>
        <div className="sl-meet-acc-grid">
          <DropdownMenu.Item asChild onSelect={onMusic}>
            <button type="button" className="sl-meet-acc-tile on">
              <span className="sl-meet-acc-new">New</span>
              <span className="sl-meet-acc-ic music">
                <Music2 size={22} />
              </span>
              <b>Music</b>
              <small>Free music, everyone hears it</small>
            </button>
          </DropdownMenu.Item>
          {SOON.map((s) => (
            <div key={s.name} className="sl-meet-acc-tile soon" aria-disabled="true">
              <span className="sl-meet-acc-ic">{s.icon}</span>
              <b>{s.name}</b>
              <small>{s.text} · soon</small>
            </div>
          ))}
        </div>
        <p className="sl-meet-acc-note">
          Everyone sees when an accessory is used. Like the call, nothing from it is recorded or
          kept.
        </p>
      </div>
    </Menu>
  );
}

/* ---------------- track info (artwork, link), looked up in this browser ---------------- */

const infoKey = (id: string) => ['audius-track', id];

function useTrackInfo(id: string) {
  return useQuery<TrackInfo>({
    queryKey: infoKey(id),
    queryFn: () => trackInfo(id),
    staleTime: Infinity,
    gcTime: 30 * 60_000,
    retry: 1
  }).data;
}

/** Results already carry artwork: keep it so lists don't look each track up again. */
function prime(qc: QueryClient, found: FoundTrack[]) {
  for (const f of found) qc.setQueryData(infoKey(f.track.id), f.info);
  return found;
}

function Art({ id, size }: { id: string; size: number }) {
  const art = useTrackInfo(id)?.artwork;
  const [failed, setFailed] = useState<string | null>(null);
  return art && failed !== art ? (
    <img
      src={art}
      alt=""
      width={size}
      height={size}
      className="sl-meet-art"
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={() => setFailed(art)}
    />
  ) : (
    <span className="sl-meet-art empty" style={{ width: size, height: size }}>
      <Music2 size={Math.round(size / 2.4)} />
    </span>
  );
}

/* ---------------- header chip ---------------- */

export function NowPlayingChip({ music, onOpen }: { music: MeetingMusic; onOpen: () => void }) {
  const t = music.state.track;
  if (!t) return null;
  return (
    <button
      type="button"
      className={`sl-meet-np ${music.blocked ? 'blocked' : ''}`}
      onClick={() => {
        if (music.blocked) music.unblock();
        onOpen();
      }}
      aria-label={music.blocked ? `Tap to hear the music: ${t.name}` : `Music: ${t.name}`}
    >
      <Art id={t.id} size={30} />
      <span className="sl-meet-np-text">
        <b>{music.blocked ? 'Tap to hear the music' : t.name}</b>
        <small>
          {music.blocked
            ? t.name
            : `${t.artists}${music.listeners > 0 ? ` · ${music.listeners} listening` : ''}`}
        </small>
      </span>
      {music.blocked ? (
        <Volume2 size={16} className="sl-meet-np-tap" />
      ) : (
        music.state.playing &&
        music.mode === 'on' && (
          <span className="sl-meet-eq" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </span>
        )
      )}
    </button>
  );
}

/* ---------------- panel ---------------- */

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

function TrackRow({
  found,
  music,
  playing
}: {
  found: FoundTrack;
  music: MeetingMusic;
  playing: boolean;
}) {
  const t = found.track;
  return (
    <li className={playing ? 'playing' : ''}>
      <Art id={t.id} size={36} />
      <span className="sl-meet-q-text">
        <b>{t.name}</b>
        <small>
          {t.artists} · {formatTime(t.durationMs)}
        </small>
      </span>
      {playing ? (
        <span className="sl-meet-row-now">Playing</span>
      ) : (
        <Tip label={music.state.track ? 'Add to the queue' : 'Play for everyone'}>
          <button
            type="button"
            className="sl-icon-btn"
            aria-label={`Add ${t.name}`}
            onClick={() => {
              const first = !music.state.track;
              music.dispatch({ a: 'add', track: t });
              if (first) music.unblock();
              toast.success(first ? `Playing “${t.name}”` : `Added “${t.name}”`);
            }}
          >
            {music.state.track ? <Plus size={16} /> : <Play size={15} />}
          </button>
        </Tip>
      )}
    </li>
  );
}

/** Find songs: mood tabs from Audius trending, or search. */
function AddSongs({ music }: { music: MeetingMusic }) {
  const qc = useQueryClient();
  const [mood, setMood] = useState<MoodKey>('trending');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');

  const browsing = useQuery({
    queryKey: ['audius-browse', mood],
    queryFn: async () => prime(qc, await browse(mood)),
    staleTime: 10 * 60_000,
    enabled: !query
  });
  const searching = useQuery({
    queryKey: ['audius-search', query],
    queryFn: async () => prime(qc, await searchTracks(query)),
    staleTime: 5 * 60_000,
    enabled: !!query
  });
  const active = query ? searching : browsing;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setQuery(q.trim());
  };

  return (
    <section className="sl-meet-music-sec">
      <b className="sl-meet-music-h">
        <Plus size={15} /> Add songs
      </b>
      <form className="sl-meet-search" onSubmit={submit} role="search">
        <Search size={15} />
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            if (!e.target.value) setQuery('');
          }}
          placeholder="Search songs, artists, moods"
          aria-label="Search music"
        />
        {query && (
          <button
            type="button"
            className="sl-meet-search-clear"
            aria-label="Clear search"
            onClick={() => {
              setQ('');
              setQuery('');
            }}
          >
            <X size={14} />
          </button>
        )}
      </form>
      {!query && (
        <div className="sl-meet-moods" role="tablist" aria-label="Moods">
          {MOODS.map((m) => (
            <button
              key={m.key}
              type="button"
              role="tab"
              aria-selected={mood === m.key}
              className={`sl-meet-mood ${mood === m.key ? 'on' : ''}`}
              onClick={() => setMood(m.key)}
            >
              {m.label}
            </button>
          ))}
        </div>
      )}
      {active.isPending ? (
        <div className="sl-meet-results-skel">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} style={{ height: 44, borderRadius: 10 }} />
          ))}
        </div>
      ) : active.isError ? (
        <p className="sl-meet-music-warn">
          Could not reach the music library.{' '}
          <button type="button" className="sl-linkish" onClick={() => void active.refetch()}>
            Try again
          </button>
        </p>
      ) : (
        <ul className="sl-meet-results">
          {active.data.length === 0 && <li className="sl-meet-music-fine">No songs found.</li>}
          {active.data.map((f) => (
            <TrackRow
              key={f.track.id}
              found={f}
              music={music}
              playing={music.state.track?.id === f.track.id}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function ForMe({ music }: { music: MeetingMusic }) {
  return (
    <section className="sl-meet-music-sec">
      <label className="sl-meet-setting">
        <span>
          <b>Play music for me</b>
          <small>
            {music.mode === 'on'
              ? 'You hear what the call is playing'
              : 'Muted for you. Others still hear it.'}
          </small>
        </span>
        <input
          type="checkbox"
          className="sl-switch"
          checked={music.mode === 'on'}
          onChange={(e) => (e.target.checked ? music.unblock() : music.setPrefs({ listen: false }))}
        />
      </label>
      {music.mode === 'on' && (
        <>
          <label className="sl-meet-music-vol">
            <span>My volume</span>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(music.prefs.volume * 100)}
              onChange={(e) => music.setPrefs({ volume: Number(e.target.value) / 100 })}
              aria-label="My music volume"
            />
          </label>
          <label className="sl-meet-setting">
            <span>
              <b>Lower music when people talk</b>
              <small>
                {music.ducked
                  ? 'Lowered now: someone is talking'
                  : 'Fades to a quarter while someone speaks'}
              </small>
            </span>
            <input
              type="checkbox"
              className="sl-switch"
              checked={music.prefs.duck}
              onChange={(e) => music.setPrefs({ duck: e.target.checked })}
            />
          </label>
        </>
      )}
    </section>
  );
}

function NowLink({ id }: { id: string }) {
  const link = useTrackInfo(id)?.link;
  if (!link) return <span className="sl-icon-btn" aria-hidden="true" />;
  return (
    <a
      className="sl-icon-btn"
      href={link}
      target="_blank"
      rel="noreferrer noopener"
      aria-label="Open on Audius"
      title="Open on Audius"
    >
      <ExternalLink size={16} />
    </a>
  );
}

export function MusicPanel({
  music,
  participants,
  isHost
}: {
  music: MeetingMusic;
  participants: Participant[];
  isHost: boolean;
}) {
  const s = music.state;
  const now = useNow(!!s.track && s.playing);
  const nameOf = (id: string | null) => {
    if (!id) return 'Someone';
    if (id === music.me) return 'You';
    const p = participants.find((x) => x.identity === id);
    return p?.name || 'Someone who left';
  };
  const avatarOf = (id: string) => {
    const p = participants.find((x) => x.identity === id);
    try {
      return JSON.parse(p?.metadata || '{}').avatarUrl ?? null;
    } catch {
      return null;
    }
  };

  const pos = positionAt(s, now);
  const queue = sortedQueue(s.queue);
  const listeners = Object.entries(music.statuses)
    .filter(([id, m]) => m === 'on' && participants.some((p) => p.identity === id))
    .map(([id]) => id);
  if (music.mode === 'on') listeners.unshift(music.me);

  return (
    <div className="sl-meet-panel-body sl-meet-music">
      {s.track ? (
        <section className="sl-meet-music-now">
          <div className="sl-meet-music-track">
            <Art id={s.track.id} size={64} />
            <span className="sl-meet-q-text">
              <small className="sl-meet-music-kicker">
                {music.isDj
                  ? 'Now playing · you are the DJ'
                  : `Now playing · ${nameOf(s.dj)} is the DJ`}
              </small>
              <b>{s.track.name}</b>
              <small>{s.track.artists}</small>
            </span>
          </div>
          <div
            className="sl-meet-music-progress"
            aria-label={`${formatTime(pos)} of ${formatTime(s.track.durationMs)}`}
          >
            <span>
              <i style={{ width: `${(pos / s.track.durationMs) * 100}%` }} />
            </span>
            <small>
              <span>{formatTime(pos)}</span>
              <span>{formatTime(s.track.durationMs)}</span>
            </small>
          </div>
          <div className="sl-meet-music-ctl">
            <NowLink id={s.track.id} />
            <button
              type="button"
              className="sl-meet-music-play"
              disabled={!music.canControl}
              onClick={() => music.dispatch({ a: s.playing ? 'pause' : 'play' })}
              aria-label={s.playing ? 'Pause for everyone' : 'Play for everyone'}
            >
              {s.playing ? <Pause size={20} /> : <Play size={20} />}
            </button>
            <button
              type="button"
              className="sl-icon-btn"
              disabled={!music.canControl}
              onClick={() => music.dispatch({ a: 'next' })}
              aria-label="Next song"
              title="Next song"
            >
              <SkipForward size={17} />
            </button>
          </div>
          {music.blocked && (
            <button type="button" className="sl-meet-tap" onClick={music.unblock}>
              <Volume2 size={16} /> Tap to hear the music
            </button>
          )}
          {music.loading && !music.blocked && (
            <p className="sl-meet-music-fine">Loading the song…</p>
          )}
          {music.playerError && <p className="sl-meet-music-warn">{music.playerError}</p>}
          {!music.canControl && (
            <p className="sl-meet-music-fine">
              Only the DJ controls playback. You can add and vote for songs.
            </p>
          )}
        </section>
      ) : (
        <section className="sl-meet-music-sec sl-meet-music-empty">
          <span className="sl-meet-music-empty-ic">
            <Music2 size={22} />
          </span>
          <b>Nothing is playing</b>
          <small>
            Pick a song below and everyone hears it. No account needed. Whoever starts the music is
            the DJ.
          </small>
        </section>
      )}

      {s.dj && !music.isDj && (!music.djPresent || isHost) && (
        <button type="button" className="sl-btn sl-btn-sm" onClick={music.takeOverDj}>
          {music.djPresent ? 'Take over as DJ' : 'The DJ left · take over'}
        </button>
      )}

      {s.track && listeners.length > 0 && (
        <div className="sl-meet-who live">
          <span className="sl-mh-stack">
            {listeners.slice(0, 5).map((id) => (
              <Avatar key={id} name={nameOf(id)} src={avatarOf(id)} size={26} />
            ))}
          </span>
          <span>
            <b>
              {listeners.length} of {participants.length} listening
            </b>
            <small>{listeners.map(nameOf).slice(0, 3).join(', ')}</small>
          </span>
        </div>
      )}

      {s.track && (
        <section className="sl-meet-music-sec">
          <div className="sl-meet-music-row">
            <b className="sl-meet-music-h">
              <ListMusic size={15} /> Up next
            </b>
            <small className="sl-meet-music-fine">Votes move songs up</small>
          </div>
          {queue.length === 0 ? (
            <p className="sl-meet-music-fine">The queue is empty. Add songs below.</p>
          ) : (
            <ul className="sl-meet-queue">
              {queue.map((q) => {
                const voted = q.votes.includes(music.me);
                return (
                  <li key={q.key}>
                    <Art id={q.track.id} size={36} />
                    <span className="sl-meet-q-text">
                      <b>{q.track.name}</b>
                      <small>
                        {q.track.artists} · added by {nameOf(q.by)}
                      </small>
                    </span>
                    <button
                      type="button"
                      className={`sl-meet-vote ${voted ? 'on' : ''}`}
                      aria-pressed={voted}
                      aria-label={voted ? 'Remove your vote' : 'Vote up'}
                      onClick={() => music.dispatch({ a: 'vote', key: q.key })}
                    >
                      <ChevronUp size={14} /> {q.votes.length}
                    </button>
                    {music.canControl && (
                      <Tip label="Play now">
                        <button
                          type="button"
                          className="sl-icon-btn"
                          aria-label={`Play ${q.track.name} now`}
                          onClick={() => music.dispatch({ a: 'playNow', key: q.key })}
                        >
                          <Play size={14} />
                        </button>
                      </Tip>
                    )}
                    {(q.by === music.me || music.isDj) && (
                      <Tip label="Remove">
                        <button
                          type="button"
                          className="sl-icon-btn"
                          aria-label={`Remove ${q.track.name}`}
                          onClick={() => music.dispatch({ a: 'remove', key: q.key })}
                        >
                          <Trash2 size={14} />
                        </button>
                      </Tip>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      <AddSongs music={music} />

      <ForMe music={music} />

      {music.isDj && (
        <label className="sl-meet-music-vol">
          <span>Who controls</span>
          <select
            className="sl-input"
            value={s.control}
            onChange={(e) =>
              music.dispatch({
                a: 'control',
                control: e.target.value === 'everyone' ? 'everyone' : 'dj'
              })
            }
          >
            <option value="dj">Only me (DJ)</option>
            <option value="everyone">Everyone</option>
          </select>
        </label>
      )}

      {music.isDj && s.track && (
        <button type="button" className="sl-meet-end" onClick={() => music.dispatch({ a: 'stop' })}>
          <Square size={13} /> Stop the music for everyone
        </button>
      )}

      <p className="sl-meet-music-credit">
        Free music from independent artists on{' '}
        <a href="https://audius.co" target="_blank" rel="noreferrer noopener">
          Audius
        </a>
        . Everyone streams it from Audius; nothing passes through StreamLine.
      </p>
    </div>
  );
}
