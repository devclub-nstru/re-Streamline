'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Check, Copy, Link2, Mail, MessageCircle, Share2, Video } from 'lucide-react';
import { toast } from 'sonner';
import type { MeetingDTO } from '@streamline/types';
import type { CreateMeetingInput } from '@streamline/validation';
import { Modal } from '@/components/app/primitives';
import { meetingLink } from '@/lib/meetings';

/* ---------------- Customize: name, description and settings ---------------- */

export type CreateMode = 'start' | 'later';

export function CustomizeDialog({
  open,
  onOpenChange,
  initial,
  busy,
  onCreate
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  /** Pre-filled values ("Start again"); empty for a new meeting. */
  initial?: Partial<CreateMeetingInput>;
  busy: CreateMode | null;
  onCreate: (input: CreateMeetingInput, mode: CreateMode) => Promise<string | null>;
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [waitingRoom, setWaitingRoom] = useState(true);
  const [guestsCanShareScreen, setGuestsCanShareScreen] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTitle(initial?.title ?? '');
    setDescription(initial?.description ?? '');
    setWaitingRoom(initial?.waitingRoom ?? true);
    setGuestsCanShareScreen(initial?.guestsCanShareScreen ?? true);
    setError(null);
  }, [open, initial]);

  const submit = async (mode: CreateMode, e?: FormEvent) => {
    e?.preventDefault();
    if (!title.trim()) {
      setError('Give your meeting a name.');
      return;
    }
    const err = await onCreate(
      {
        title: title.trim(),
        description: description.trim() || undefined,
        waitingRoom,
        guestsCanShareScreen
      },
      mode
    );
    if (err) setError(err);
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Set up a meeting"
      description="People see the name and description when they open your link."
      width={540}
    >
      <form className="sl-mh-form" onSubmit={(e) => submit('start', e)} noValidate>
        <div className="sl-field">
          <label htmlFor="mh-title">Meeting name</label>
          <span className="sl-counter">{title.length}/80</span>
          <input
            id="mh-title"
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
          <label htmlFor="mh-desc">
            What it is about<span className="sl-req">Optional</span>
          </label>
          <span className="sl-counter">{description.length}/500</span>
          <textarea
            id="mh-desc"
            className="sl-input"
            rows={3}
            value={description}
            maxLength={500}
            placeholder="Bring snacks. We start with Codenames."
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>

        <div className="sl-mh-options">
          <Option
            checked={waitingRoom}
            onChange={setWaitingRoom}
            title="Waiting room"
            text="People ask to join and you let them in."
          />
          <Option
            checked={guestsCanShareScreen}
            onChange={setGuestsCanShareScreen}
            title="Everyone can present"
            text="Guests may share their screen, not only you."
          />
        </div>
        <p className="sl-field-hint">You can change both during the meeting.</p>

        {error && (
          <p className="sl-field-error" role="alert">
            {error}
          </p>
        )}
        <div className="sl-mh-dialog-actions">
          <button
            type="button"
            className="sl-btn"
            disabled={busy !== null}
            onClick={() => submit('later')}
          >
            <Link2 size={16} />
            {busy === 'later' ? 'Creating…' : 'Create link for later'}
          </button>
          <button type="submit" className="sl-btn sl-btn-primary" disabled={busy !== null}>
            <Video size={16} />
            {busy === 'start' ? 'Starting…' : 'Start now'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function Option({
  checked,
  onChange,
  title,
  text
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  title: string;
  text: string;
}) {
  return (
    <label className={`sl-mh-option ${checked ? 'on' : ''}`}>
      <span>
        <b>{title}</b>
        <small>{text}</small>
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

/* ---------------- Share: link, code and ways to send it ---------------- */

export async function copyText(text: string, done = 'Invite link copied') {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(done);
    return true;
  } catch {
    toast.error('Could not copy. Select the link and copy it yourself.');
    return false;
  }
}

export function inviteText(m: Pick<MeetingDTO, 'title' | 'code'>) {
  return `Join my meeting “${m.title}” on StreamLine: ${meetingLink(m.code)}`;
}

export function ShareDialog({
  meeting,
  onOpenChange,
  onJoin
}: {
  meeting: MeetingDTO | null;
  onOpenChange: (v: boolean) => void;
  onJoin?: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [canShare, setCanShare] = useState(false);
  useEffect(() => {
    setCopied(false);
    setCanShare(typeof navigator !== 'undefined' && typeof navigator.share === 'function');
  }, [meeting?.code]);
  if (!meeting) return null;
  const link = meetingLink(meeting.code);
  const text = inviteText(meeting);

  const copy = async () => {
    if (await copyText(link)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };
  const share = () =>
    navigator
      .share({ title: meeting.title, text: `Join my meeting “${meeting.title}”`, url: link })
      .catch(() => undefined);

  return (
    <Modal
      open={!!meeting}
      onOpenChange={onOpenChange}
      title="Your meeting is ready"
      description="Send this link to the people you want in the call. Only people with the link can ask to join."
      width={480}
    >
      <div className="sl-mh-share">
        <div className="sl-mh-share-title">
          <b>{meeting.title}</b>
          <span>
            Code <code>{meeting.code}</code>
          </span>
        </div>
        <div className="sl-mh-linkbox">
          <input
            className="sl-input"
            readOnly
            value={link}
            onFocus={(e) => e.currentTarget.select()}
            aria-label="Invite link"
          />
          <button type="button" className="sl-btn sl-btn-primary" onClick={copy}>
            {copied ? <Check size={16} /> : <Copy size={16} />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
        <div className="sl-mh-share-ways">
          {canShare && (
            <button type="button" className="sl-mh-way" onClick={share}>
              <Share2 size={18} />
              Share…
            </button>
          )}
          <a
            className="sl-mh-way"
            href={`https://wa.me/?text=${encodeURIComponent(text)}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            <MessageCircle size={18} />
            WhatsApp
          </a>
          <a
            className="sl-mh-way"
            href={`mailto:?subject=${encodeURIComponent(meeting.title)}&body=${encodeURIComponent(text)}`}
          >
            <Mail size={18} />
            Email
          </a>
          <button
            type="button"
            className="sl-mh-way"
            onClick={() => copyText(text, 'Invitation copied')}
          >
            <Copy size={18} />
            Copy invitation
          </button>
        </div>
        {meeting.waitingRoom && (
          <p className="sl-field-hint">
            Waiting room is on: you will be asked to let each person in.
          </p>
        )}
        <div className="sl-mh-dialog-actions">
          <button type="button" className="sl-btn" onClick={() => onOpenChange(false)}>
            Done
          </button>
          {onJoin && (
            <button type="button" className="sl-btn sl-btn-primary" onClick={onJoin}>
              <Video size={16} />
              Join now
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
