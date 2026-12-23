'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Clock,
  Copy,
  EllipsisVertical,
  History,
  Keyboard,
  Link2,
  Lock,
  LockOpen,
  Radio,
  RotateCcw,
  Settings2,
  Share2,
  UserCheck,
  Video,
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
    <form className="sl-joinbox" onSubmit={submit} noValidate>
      <span className={`sl-joinbox-field ${error ? 'error' : ''}`}>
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
            className="sl-joinbox-clear"
            onClick={() => setValue('')}
            aria-label="Clear"
          >
            <X size={14} />
          </button>
        )}
      </span>
      <button
        type="submit"
        className={`sl-btn ${code ? 'sl-btn-primary' : ''}`}
        disabled={!value.trim()}
      >
        Join
      </button>
      {error && (
        <p className="sl-joinbox-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

/* ---------------- meeting cards ---------------- */

function People({ people, total }: { people: MeetingPerson[]; total: number }) {
  if (total === 0) return <span className="sl-mcard-nobody">Nobody in the call yet</span>;
  const shown = people.slice(0, 4);
  const more = total - shown.length;
  return (
    <span
      className="sl-mcard-people"
      title={people.map((p) => p.displayName || p.username).join(', ')}
    >
      <span className="sl-mcard-stack">
        {shown.map((p) => (
          <Avatar key={p.id} name={p.username} src={p.avatarUrl} size={26} />
        ))}
        {more > 0 && <span className="sl-mcard-more">+{more}</span>}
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
    <article className={`sl-mcard ${live ? 'live' : ''}`}>
      <header className="sl-mcard-top">
        <span className={`sl-mcard-status ${live ? 'live' : ''}`}>
          <i />
          {live ? 'Live now' : 'Open'}
        </span>
        <span className="sl-mcard-flags">
          {m.locked && (
            <span className="sl-mcard-flag" title="Locked: nobody new can join">
              <Lock size={12} /> Locked
            </span>
          )}
          {m.waitingRoom && !m.locked && (
            <span className="sl-mcard-flag" title="People ask to join">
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
              className="sl-icon-btn sl-mcard-menu"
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

      <div className="sl-mcard-body">
        <h3>{m.title}</h3>
        {m.description && <p className="sl-mcard-desc">{m.description}</p>}
        <p className="sl-mcard-meta">
          {m.isHost ? 'You are the host' : `Hosted by ${m.host.displayName || m.host.username}`}
          <span aria-hidden="true">·</span>
          <Clock size={12} /> Started {timeAgo(m.createdAt)}
        </p>
      </div>

      <footer className="sl-mcard-foot">
        <People people={m.people ?? []} total={m.inCall} />
        <span className="sl-mcard-actions">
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
    <li className="sl-rowlist-item">
      <span className="sl-rowlist-ic">
        <Video size={16} />
      </span>
      <span className="sl-rowlist-body">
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

  const startInstant = () =>
    void create(
      { title: instantTitle(name), waitingRoom: true, guestsCanShareScreen: true },
      'instant'
    );

  return (
    <div className="sl-meet">
      <header className="sl-ph">
        <div className="sl-ph-text">
          <div className="sl-ph-crumb">Meetings</div>
          <h1 className="sl-ph-title">Meetings</h1>
          <p>
            Private video calls for up to 20 people. Only people you let in can join, and nothing is
            recorded.
          </p>
        </div>
        <div className="sl-ph-actions">
          <JoinBox />
        </div>
      </header>

      <section className="sl-sec" aria-labelledby="mt-start">
        <h2 className="sl-sec-head" id="mt-start">
          <Video size={16} /> Start a meeting
        </h2>
        <div className="sl-sec-body sl-cols-3">
          <button
            type="button"
            className="sl-opt primary"
            onClick={startInstant}
            disabled={busy !== null}
          >
            <span className="sl-opt-ic">
              <Zap size={18} />
            </span>
            <span className="sl-opt-text">
              <b>{busy === 'instant' ? 'Starting…' : 'Start an instant meeting'}</b>
              <small>Join right away with the usual settings</small>
            </span>
            <ArrowRight size={16} className="sl-opt-go" />
          </button>
          <button
            type="button"
            className="sl-opt"
            onClick={() => setCustomize({ open: true, initial: { title: instantTitle(name) } })}
            disabled={busy !== null}
          >
            <span className="sl-opt-ic">
              <Link2 size={18} />
            </span>
            <span className="sl-opt-text">
              <b>Create a meeting for later</b>
              <small>Get a link to share now, join when you like</small>
            </span>
            <ArrowRight size={16} className="sl-opt-go" />
          </button>
          <button
            type="button"
            className="sl-opt"
            onClick={() => setCustomize({ open: true })}
            disabled={busy !== null}
          >
            <span className="sl-opt-ic">
              <Settings2 size={18} />
            </span>
            <span className="sl-opt-text">
              <b>Set up and start</b>
              <small>Name, description, waiting room, presenting</small>
            </span>
            <ArrowRight size={16} className="sl-opt-go" />
          </button>
        </div>
      </section>

      {isLoading ? (
        <section className="sl-sec" aria-label="Loading meetings">
          <div className="sl-sec-body sl-cols-2">
            <Skeleton height={176} radius={12} />
            <Skeleton height={176} radius={12} />
          </div>
        </section>
      ) : now.length > 0 ? (
        <section className="sl-sec" aria-labelledby="mt-now">
          <h2 className="sl-sec-head" id="mt-now">
            <Radio size={16} /> Happening now
            <span className="sl-sec-count">{now.length}</span>
          </h2>
          <div className="sl-sec-body sl-cols-2">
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

      <section className="sl-sec" aria-labelledby="mt-recent">
        <h2 className="sl-sec-head" id="mt-recent">
          <History size={16} /> Recent meetings
        </h2>
        <div className="sl-sec-body">
          <div className="sl-sec-card">
            {recent.length > 0 ? (
              <ul className="sl-rowlist">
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
              <div className="sl-sec-empty">
                <span className="sl-sec-empty-ic">
                  <Clock size={18} />
                </span>
                <b>No meetings yet</b>
                <span>
                  Meetings you host show up here, so you can start them again with the same
                  settings.
                </span>
              </div>
            )}
          </div>
        </div>
      </section>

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
