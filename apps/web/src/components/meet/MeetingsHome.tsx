'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  ChevronDown,
  Clock,
  Copy,
  DoorOpen,
  EllipsisVertical,
  Keyboard,
  Link2,
  Lock,
  LockOpen,
  Mic,
  MonitorUp,
  Plus,
  RotateCcw,
  Settings2,
  Share2,
  ShieldCheck,
  Smile,
  UserCheck,
  Users,
  Video,
  VideoOff,
  X,
  Zap
} from 'lucide-react';
import { toast } from 'sonner';
import type { MeetingDTO, MeetingPerson, SafeUser } from '@streamline/types';
import type { CreateMeetingInput } from '@streamline/validation';
import { api, ApiError } from '@/lib/api';
import { instantTitle, meetingLink, parseMeetingCode, timeAgo } from '@/lib/meetings';
import { Avatar } from '@/components/app/ui';
import {
  Menu,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  Skeleton,
  useConfirm
} from '@/components/app/primitives';
import { CustomizeDialog, ShareDialog, copyText, type CreateMode } from './MeetingDialogs';

const errText = (err: unknown, fallback: string) =>
  err instanceof ApiError ? err.message : fallback;

const HOME_KEY = ['meetings', 'home'] as const;

/* ---------------- hero ---------------- */

function JoinBox() {
  const router = useRouter();
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const code = parseMeetingCode(value);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!code) {
      setError('Enter a code like abc-defg-hij, or paste an invite link.');
      return;
    }
    router.push(`/meet/${code}`);
  };
  return (
    <form className="sl-mh-join" onSubmit={submit} noValidate>
      <span className={`sl-mh-join-field ${error ? 'error' : ''}`}>
        <Keyboard size={18} />
        <input
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setError(null);
          }}
          onPaste={(e) => {
            // A pasted invite link becomes its code right away.
            const pasted = parseMeetingCode(e.clipboardData.getData('text'));
            if (pasted) {
              e.preventDefault();
              setValue(pasted);
              setError(null);
            }
          }}
          placeholder="Enter a code or link"
          aria-label="Meeting code or invite link"
          aria-invalid={!!error}
          spellCheck={false}
          autoComplete="off"
        />
        {value && (
          <button
            type="button"
            className="sl-mh-join-clear"
            onClick={() => setValue('')}
            aria-label="Clear"
          >
            <X size={14} />
          </button>
        )}
      </span>
      <button
        type="submit"
        className={`sl-mh-join-btn ${code ? 'ready' : ''}`}
        disabled={!value.trim()}
      >
        Join
      </button>
      {error && (
        <p className="sl-mh-join-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

/** A small, decorative call: what a meeting looks like. */
function HeroArt({ user }: { user: SafeUser }) {
  const tiles = [
    { name: user.username, src: user.avatarUrl, cls: 't1', speaking: true },
    { name: 'Alex', src: null, cls: 't2' },
    { name: 'Sam', src: null, cls: 't3', muted: true },
    { name: 'Riya', src: null, cls: 't4' }
  ];
  return (
    <div className="sl-mh-art" aria-hidden="true">
      <div className="sl-mh-art-window">
        <div className="sl-mh-art-top">
          <span className="sl-mh-art-live">
            <i /> 4 in the call
          </span>
          <span className="sl-mh-art-code">kqd-mzrw-tpa</span>
        </div>
        <div className="sl-mh-art-grid">
          {tiles.map((t) => (
            <div key={t.cls} className={`sl-mh-art-tile ${t.cls} ${t.speaking ? 'speaking' : ''}`}>
              <Avatar name={t.name} src={t.src} size={44} />
              <span className="sl-mh-art-name">
                {t.muted ? <VideoOff size={10} /> : <Mic size={10} />}
                {t.name}
              </span>
            </div>
          ))}
        </div>
        <div className="sl-mh-art-bar">
          <span>
            <Mic size={12} />
          </span>
          <span>
            <Video size={12} />
          </span>
          <span>
            <MonitorUp size={12} />
          </span>
          <span>
            <Smile size={12} />
          </span>
          <span className="end" />
        </div>
      </div>
      <span className="sl-mh-art-float f1">🎉</span>
      <span className="sl-mh-art-float f2">👋</span>
      <span className="sl-mh-art-chip">
        <ShieldCheck size={14} /> Only people you let in
      </span>
    </div>
  );
}

/* ---------------- meeting cards ---------------- */

function People({ people, total }: { people: MeetingPerson[]; total: number }) {
  if (total === 0) return <span className="sl-mh-empty-call">Nobody in the call yet</span>;
  const shown = people.slice(0, 4);
  const more = total - shown.length;
  return (
    <span
      className="sl-mh-people"
      title={people.map((p) => p.displayName || p.username).join(', ')}
    >
      <span className="sl-mh-stack">
        {shown.map((p) => (
          <Avatar key={p.id} name={p.username} src={p.avatarUrl} size={26} />
        ))}
        {more > 0 && <span className="sl-mh-more">+{more}</span>}
      </span>
      <span>{total} in the call</span>
    </span>
  );
}

function MeetingCard({
  m,
  onShare,
  onChanged
}: {
  m: MeetingDTO;
  onShare: (m: MeetingDTO) => void;
  onChanged: () => void;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const live = m.inCall > 0;

  const update = async (
    patch: Partial<Pick<MeetingDTO, 'locked' | 'waitingRoom'>>,
    done: string
  ) => {
    try {
      await api.meetings.update(m.code, patch);
      toast.success(done);
      onChanged();
    } catch (err) {
      toast.error(errText(err, 'Could not change the meeting'));
    }
  };
  const end = async () => {
    const ok = await confirm({
      title: `End “${m.title}”?`,
      description: 'Everyone in the call is disconnected and the link stops working.',
      confirmLabel: 'End meeting',
      danger: true
    });
    if (!ok) return;
    try {
      await api.meetings.end(m.code);
      toast.success('Meeting ended');
      onChanged();
    } catch (err) {
      toast.error(errText(err, 'Could not end the meeting'));
    }
  };

  return (
    <article className={`sl-mh-card ${live ? 'live' : ''}`}>
      <header className="sl-mh-card-top">
        <span className={`sl-mh-status ${live ? 'live' : ''}`}>
          <i />
          {live ? 'Live now' : 'Open'}
        </span>
        <span className="sl-mh-card-flags">
          {m.locked && (
            <span className="sl-mh-flag" title="Locked: nobody new can join">
              <Lock size={12} /> Locked
            </span>
          )}
          {m.waitingRoom && !m.locked && (
            <span className="sl-mh-flag" title="People ask to join">
              <UserCheck size={12} /> Waiting room
            </span>
          )}
        </span>
        <Menu
          align="end"
          width={230}
          trigger={
            <button
              type="button"
              className="sl-icon-btn sl-mh-card-menu"
              aria-label={`Options for ${m.title}`}
            >
              <EllipsisVertical size={17} />
            </button>
          }
        >
          <MenuItem icon={<Copy size={15} />} onSelect={() => copyText(meetingLink(m.code))}>
            Copy invite link
          </MenuItem>
          <MenuItem icon={<Share2 size={15} />} onSelect={() => onShare(m)}>
            Share…
          </MenuItem>
          {m.isHost && (
            <>
              <MenuSeparator />
              <MenuLabel>Host</MenuLabel>
              <MenuItem
                icon={m.locked ? <LockOpen size={15} /> : <Lock size={15} />}
                onSelect={() =>
                  update({ locked: !m.locked }, m.locked ? 'Meeting unlocked' : 'Meeting locked')
                }
              >
                {m.locked ? 'Unlock meeting' : 'Lock meeting'}
              </MenuItem>
              <MenuItem
                icon={<UserCheck size={15} />}
                onSelect={() =>
                  update(
                    { waitingRoom: !m.waitingRoom },
                    m.waitingRoom ? 'Waiting room off' : 'Waiting room on'
                  )
                }
              >
                {m.waitingRoom ? 'Turn off waiting room' : 'Turn on waiting room'}
              </MenuItem>
              <MenuSeparator />
              <MenuItem icon={<X size={15} />} onSelect={end} danger>
                End meeting
              </MenuItem>
            </>
          )}
        </Menu>
      </header>

      <div className="sl-mh-card-body">
        <h3>{m.title}</h3>
        {m.description && <p className="sl-mh-card-desc">{m.description}</p>}
        <p className="sl-mh-card-meta">
          {m.isHost ? 'You are the host' : `Hosted by ${m.host.displayName || m.host.username}`}
          <span aria-hidden="true">·</span>
          <Clock size={12} /> Started {timeAgo(m.createdAt)}
        </p>
      </div>

      <footer className="sl-mh-card-foot">
        <People people={m.people ?? []} total={m.inCall} />
        <span className="sl-mh-card-actions">
          <button type="button" className="sl-btn sl-btn-sm" onClick={() => onShare(m)}>
            <Share2 size={14} /> Invite
          </button>
          <button
            type="button"
            className="sl-btn sl-btn-sm sl-btn-primary"
            onClick={() => router.push(`/meet/${m.code}`)}
          >
            {m.isHost ? 'Open' : 'Rejoin'} <ArrowRight size={14} />
          </button>
        </span>
      </footer>
    </article>
  );
}

function RecentRow({ m, onAgain, busy }: { m: MeetingDTO; onAgain: () => void; busy: boolean }) {
  return (
    <li className="sl-mh-recent-row">
      <span className="sl-mh-recent-ic">
        <Video size={16} />
      </span>
      <span className="sl-mh-recent-body">
        <b>{m.title}</b>
        <small>
          Ended {timeAgo(m.endedAt ?? m.createdAt)}
          {m.waitingRoom ? ' · Waiting room' : ''}
          {!m.guestsCanShareScreen ? ' · Only you present' : ''}
        </small>
      </span>
      <button type="button" className="sl-btn sl-btn-sm" onClick={onAgain} disabled={busy}>
        <RotateCcw size={14} /> Start again
      </button>
    </li>
  );
}

/* ---------------- page ---------------- */

const STEPS = [
  {
    icon: <Plus size={18} />,
    title: 'Start a meeting',
    text: 'One click, or set a name and options first.'
  },
  {
    icon: <Link2 size={18} />,
    title: 'Send the link',
    text: 'Copy it, or share it on WhatsApp or by email.'
  },
  {
    icon: <DoorOpen size={18} />,
    title: 'Let people in',
    text: 'They ask to join and you admit them.'
  }
];

export function MeetingsHome({ user }: { user: SafeUser }) {
  const router = useRouter();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: HOME_KEY,
    queryFn: api.meetings.home,
    refetchInterval: 15_000
  });
  const refresh = () => qc.invalidateQueries({ queryKey: HOME_KEY });

  const [busy, setBusy] = useState<CreateMode | 'instant' | null>(null);
  const [customize, setCustomize] = useState<{
    open: boolean;
    initial?: Partial<CreateMeetingInput>;
  }>({
    open: false
  });
  const [share, setShare] = useState<{ meeting: MeetingDTO; offerJoin: boolean } | null>(null);

  const name = user.displayName || user.username;

  const create = async (
    input: CreateMeetingInput,
    mode: CreateMode | 'instant'
  ): Promise<string | null> => {
    setBusy(mode);
    try {
      const m = await api.meetings.create(input);
      refresh();
      if (mode === 'later') {
        setCustomize({ open: false });
        setShare({ meeting: m, offerJoin: true });
        setBusy(null);
      } else {
        router.push(`/meet/${m.code}`);
      }
      return null;
    } catch (err) {
      setBusy(null);
      const msg = errText(err, 'Could not create the meeting');
      if (mode === 'instant') toast.error(msg);
      return msg;
    }
  };

  const hosted = data?.hosted ?? [];
  const joined = data?.joined ?? [];
  const recent = useMemo(() => {
    // One row per name: "Start again" for the same meeting twice is noise.
    const seen = new Set<string>();
    return (data?.recent ?? []).filter((m) => {
      const k = m.title.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [data?.recent]);
  // Calls with people in them first, then the newest.
  const now = [...hosted, ...joined].sort(
    (a, b) => Number(b.inCall > 0) - Number(a.inCall > 0) || b.createdAt.localeCompare(a.createdAt)
  );

  return (
    <div className="sl-mh">
      <section className="sl-mh-hero">
        <div className="sl-mh-hero-text">
          <span className="sl-mh-kicker">
            <ShieldCheck size={14} /> Private · Invite only · Never recorded
          </span>
          <h1>Video calls with your people</h1>
          <p>
            Start a call in one click, send the link, and you are together: cameras, microphones and
            screens, in real time.
          </p>

          <div className="sl-mh-cta">
            <Menu
              align="start"
              width={290}
              trigger={
                <button
                  type="button"
                  className="sl-btn sl-btn-primary sl-btn-lg sl-mh-new"
                  disabled={busy !== null}
                >
                  <Video size={18} />
                  {busy === 'instant' ? 'Starting…' : 'New meeting'}
                  <ChevronDown size={16} />
                </button>
              }
            >
              <MenuItem
                icon={<Zap size={16} />}
                onSelect={() =>
                  void create(
                    { title: instantTitle(name), waitingRoom: true, guestsCanShareScreen: true },
                    'instant'
                  )
                }
              >
                <span className="sl-mh-menu-text">
                  <b>Start an instant meeting</b>
                  <small>Join right away with the usual settings</small>
                </span>
              </MenuItem>
              <MenuItem
                icon={<Link2 size={16} />}
                onSelect={() =>
                  setCustomize({ open: true, initial: { title: instantTitle(name) } })
                }
              >
                <span className="sl-mh-menu-text">
                  <b>Create a meeting for later</b>
                  <small>Get a link to share now, join when you like</small>
                </span>
              </MenuItem>
              <MenuItem
                icon={<Settings2 size={16} />}
                onSelect={() => setCustomize({ open: true })}
              >
                <span className="sl-mh-menu-text">
                  <b>Set up and start</b>
                  <small>Name, description, waiting room, presenting</small>
                </span>
              </MenuItem>
            </Menu>
            <JoinBox />
          </div>
          <ul className="sl-mh-points">
            <li>
              <Users size={14} /> Up to 20 people
            </li>
            <li>
              <MonitorUp size={14} /> Screen sharing with sound
            </li>
            <li>
              <VideoOff size={14} /> Chat is never saved
            </li>
          </ul>
        </div>
        <HeroArt user={user} />
      </section>

      {isLoading ? (
        <section className="sl-mh-section">
          <div className="sl-mh-cards">
            <Skeleton height={190} radius={20} />
            <Skeleton height={190} radius={20} />
          </div>
        </section>
      ) : now.length > 0 ? (
        <section className="sl-mh-section" aria-labelledby="mh-now">
          <div className="sl-mh-section-head">
            <h2 id="mh-now">Happening now</h2>
            <span>{now.length === 1 ? '1 meeting' : `${now.length} meetings`}</span>
          </div>
          <div className="sl-mh-cards" data-count={now.length}>
            {now.map((m) => (
              <MeetingCard
                key={m.id}
                m={m}
                onShare={(meeting) => setShare({ meeting, offerJoin: false })}
                onChanged={refresh}
              />
            ))}
          </div>
        </section>
      ) : null}

      <div className="sl-mh-lower">
        <section className="sl-mh-panel" aria-labelledby="mh-recent">
          <div className="sl-mh-section-head">
            <h2 id="mh-recent">Recent meetings</h2>
          </div>
          {recent.length > 0 ? (
            <ul className="sl-mh-recent">
              {recent.map((m) => (
                <RecentRow
                  key={m.id}
                  m={m}
                  busy={busy !== null}
                  onAgain={() => {
                    void create(
                      {
                        title: m.title,
                        description: m.description ?? undefined,
                        waitingRoom: m.waitingRoom,
                        guestsCanShareScreen: m.guestsCanShareScreen
                      },
                      'instant'
                    );
                  }}
                />
              ))}
            </ul>
          ) : (
            <div className="sl-mh-none">
              <span className="sl-mh-none-ic">
                <Clock size={20} />
              </span>
              <b>No meetings yet</b>
              <span>
                Meetings you host show up here, so you can start them again with the same settings.
              </span>
            </div>
          )}
        </section>

        <section className="sl-mh-panel" aria-labelledby="mh-how">
          <div className="sl-mh-section-head">
            <h2 id="mh-how">How it works</h2>
          </div>
          <ol className="sl-mh-steps">
            {STEPS.map((s, i) => (
              <li key={s.title}>
                <span className="sl-mh-step-ic">{s.icon}</span>
                <span>
                  <b>
                    {i + 1}. {s.title}
                  </b>
                  <small>{s.text}</small>
                </span>
              </li>
            ))}
          </ol>
          <div className="sl-mh-privacy">
            <ShieldCheck size={18} />
            <span>
              Video only passes through this platform&apos;s own meeting server. Nothing is
              recorded, transcribed or listed, and meetings never appear on your channel.
            </span>
          </div>
        </section>
      </div>

      <CustomizeDialog
        open={customize.open}
        initial={customize.initial}
        onOpenChange={(open) => setCustomize((c) => ({ ...c, open }))}
        busy={busy === 'start' || busy === 'later' ? busy : null}
        onCreate={(input, mode) => create(input, mode)}
      />
      <ShareDialog
        meeting={share?.meeting ?? null}
        onOpenChange={(open) => !open && setShare(null)}
        onJoin={share?.offerJoin ? () => router.push(`/meet/${share.meeting.code}`) : undefined}
      />
    </div>
  );
}
