'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Link2, Lock, LogIn, ShieldCheck, Users, Video, VideoOff } from 'lucide-react';
import { toast } from 'sonner';
import type { MeetingDTO } from '@streamline/types';
import { api, ApiError } from '@/lib/api';
import { useRequireSession } from '@/lib/session';
import { meetingLink, parseMeetingCode } from '@/lib/meetings';
import { PageSkeleton, useConfirm } from '@/components/app/primitives';

function Toggle({
  checked,
  onChange,
  label,
  hint
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint: string;
}) {
  return (
    <label className="sl-toggle-row">
      <span>
        <b>{label}</b>
        <small>{hint}</small>
      </span>
      <input
        type="checkbox"
        className="sl-switch"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}

const copyLink = async (code: string) => {
  try {
    await navigator.clipboard.writeText(meetingLink(code));
    toast.success('Invite link copied');
  } catch {
    toast.error('Could not copy. Select the link and copy it yourself.');
  }
};

function StartMeeting() {
  const router = useRouter();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [waitingRoom, setWaitingRoom] = useState(true);
  const [guestsCanShareScreen, setGuestsCanShareScreen] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Give your meeting a name.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const m = await api.meetings.create({
        title: title.trim(),
        description: description.trim() || undefined,
        waitingRoom,
        guestsCanShareScreen
      });
      router.push(`/meet/${m.code}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not start the meeting.');
      setBusy(false);
    }
  };

  return (
    <form className="sl-form-card sl-meet-start" onSubmit={submit} noValidate>
      <div>
        <h2>Start a meeting</h2>
        <p className="sl-field-hint">
          You get a link to share. Only people with the link can ask to join.
        </p>
      </div>
      <div className="sl-field">
        <label htmlFor="meet-title">
          Meeting name<span className="sl-req">Required</span>
        </label>
        <span className="sl-counter">{title.length}/80</span>
        <input
          id="meet-title"
          className="sl-input"
          value={title}
          maxLength={80}
          placeholder="Friday game night"
          onChange={(e) => {
            setTitle(e.target.value);
            setError(null);
          }}
          autoFocus
        />
      </div>
      <div className="sl-field">
        <label htmlFor="meet-desc">
          What it is about<span className="sl-req">Optional</span>
        </label>
        <span className="sl-counter">{description.length}/500</span>
        <textarea
          id="meet-desc"
          className="sl-input"
          rows={3}
          value={description}
          maxLength={500}
          placeholder="Shown to people when they open the link"
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>
      <div>
        <Toggle
          checked={waitingRoom}
          onChange={setWaitingRoom}
          label="Waiting room"
          hint="People ask to join and you let them in. Off: anyone with the link joins directly."
        />
        <Toggle
          checked={guestsCanShareScreen}
          onChange={setGuestsCanShareScreen}
          label="Everyone can share their screen"
          hint="Off: only you can share. You can change both during the meeting."
        />
      </div>
      {error && (
        <p className="sl-field-error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="sl-btn sl-btn-primary sl-btn-lg" disabled={busy}>
        <Video size={18} />
        {busy ? 'Starting…' : 'Start meeting'}
      </button>
    </form>
  );
}

function JoinMeeting() {
  const router = useRouter();
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const code = parseMeetingCode(value);
    if (!code) {
      setError('Paste an invite link or a code like abc-defg-hij.');
      return;
    }
    router.push(`/meet/${code}`);
  };
  return (
    <form className="sl-form-card" onSubmit={submit} noValidate>
      <h2>Join a meeting</h2>
      <div className="sl-meet-join-row">
        <span className="sl-meet-join-input">
          <Link2 size={16} />
          <input
            className="sl-input"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setError(null);
            }}
            placeholder="Invite link or code"
            aria-label="Invite link or meeting code"
          />
        </span>
        <button type="submit" className="sl-btn" disabled={!value.trim()}>
          <LogIn size={16} /> Join
        </button>
      </div>
      {error && (
        <p className="sl-field-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

function HostedMeeting({ m }: { m: MeetingDTO }) {
  const router = useRouter();
  const qc = useQueryClient();
  const confirm = useConfirm();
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
      qc.invalidateQueries({ queryKey: ['meetings', 'hosted'] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not end the meeting');
    }
  };
  return (
    <li className="sl-meet-item">
      <span className="sl-meet-item-ic">
        <Video size={18} />
      </span>
      <span className="sl-meet-item-body">
        <b>{m.title}</b>
        <small>
          <code>{m.code}</code> ·{' '}
          {m.inCall === 0 ? 'Nobody in the call' : `${m.inCall} in the call`}
          {m.locked && (
            <>
              {' '}
              · <Lock size={12} /> Locked
            </>
          )}
        </small>
      </span>
      <span className="sl-meet-item-actions">
        <button type="button" className="sl-btn sl-btn-sm" onClick={() => copyLink(m.code)}>
          <Copy size={14} /> Copy link
        </button>
        <button
          type="button"
          className="sl-btn sl-btn-sm sl-btn-primary"
          onClick={() => router.push(`/meet/${m.code}`)}
        >
          Open
        </button>
        <button type="button" className="sl-btn sl-btn-sm sl-btn-quiet" onClick={end}>
          End
        </button>
      </span>
    </li>
  );
}

export default function MeetingsPage() {
  const { user } = useRequireSession();
  const { data: hosted } = useQuery({
    queryKey: ['meetings', 'hosted'],
    queryFn: api.meetings.listHosted,
    enabled: !!user,
    refetchInterval: 15_000
  });
  if (!user) return <PageSkeleton cards={0} />;

  return (
    <div className="sl-meet-home">
      <header className="sl-meet-hero">
        <span className="sl-meet-hero-ic">
          <Users size={24} />
        </span>
        <div>
          <h1>Meetings</h1>
          <p>
            Private video calls with friends: cameras, microphones and screen sharing, in real time.
          </p>
        </div>
      </header>

      <div className="sl-meet-grid">
        <StartMeeting />
        <div className="sl-meet-side">
          <JoinMeeting />
          {hosted && hosted.length > 0 && (
            <section className="sl-form-card">
              <h2>Your live meetings</h2>
              <ul className="sl-meet-list">
                {hosted.map((m) => (
                  <HostedMeeting key={m.id} m={m} />
                ))}
              </ul>
            </section>
          )}
          <ul className="sl-meet-facts">
            <li>
              <ShieldCheck size={16} /> Invite only. You let people in, and can remove them.
            </li>
            <li>
              <VideoOff size={16} /> Never recorded or transcribed. Chat disappears when you leave.
            </li>
            <li>
              <Users size={16} /> Up to 20 people, separate from your streams.
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}
