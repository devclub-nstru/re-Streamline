'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  Copy,
  DoorOpen,
  Keyboard,
  Lock,
  Mic,
  MicOff,
  MonitorUp,
  Pencil,
  RefreshCw,
  Share2,
  ShieldCheck,
  UserCheck,
  Users,
  Video,
  VideoOff,
  Volume2,
  X
} from 'lucide-react';
import { toast } from 'sonner';
import type { MeetingDTO, SafeUser } from '@streamline/types';
import type { UpdateMeetingInput } from '@streamline/validation';
import { api, ApiError } from '@/lib/api';
import { meetingLink } from '@/lib/meetings';
import { Avatar } from '@/components/app/ui';
import { Modal, Tip, useConfirm } from '@/components/app/primitives';
import { copyText, ShareDialog } from './MeetingDialogs';

const errText = (err: unknown, fallback: string) =>
  err instanceof ApiError ? err.message : fallback;

export interface MediaChoices {
  audio: boolean;
  video: boolean;
  audioDeviceId?: string;
  videoDeviceId?: string;
  audioOutputDeviceId?: string;
}

const KEY = 'sl-meet-choices';

export function loadChoices(): MediaChoices {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (v && typeof v.audio === 'boolean' && typeof v.video === 'boolean') return v;
  } catch {
    /* first visit */
  }
  return { audio: true, video: true };
}

export const saveChoices = (c: MediaChoices) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(c));
  } catch {
    /* private mode */
  }
};

function useDevices(kind: MediaDeviceKind, refresh: number) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => {
    let alive = true;
    const load = () =>
      navigator.mediaDevices
        ?.enumerateDevices()
        .then((all) => alive && setDevices(all.filter((d) => d.kind === kind && d.deviceId)))
        .catch(() => undefined);
    load();
    navigator.mediaDevices?.addEventListener('devicechange', load);
    return () => {
      alive = false;
      navigator.mediaDevices?.removeEventListener('devicechange', load);
    };
  }, [kind, refresh]);
  return devices;
}

type DeviceState = 'ok' | 'off' | 'starting' | 'problem';

const STATE_TEXT: Record<DeviceState, string> = {
  ok: 'Working',
  off: 'Off',
  starting: 'Starting…',
  problem: 'Not working'
};

function DeviceStatus({ state }: { state: DeviceState }) {
  return <span className={`sl-meet-dstate ${state}`}>{STATE_TEXT[state]}</span>;
}

/** Can this browser send audio to a chosen speaker? (Chrome/Edge yes, Safari/Firefox partly.) */
const canPickSpeaker = () =>
  typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype;

/** A short two-note chime on the chosen speaker. */
async function playTestSound(deviceId?: string) {
  const ctx = new AudioContext();
  const dest = ctx.createMediaStreamDestination();
  const gain = ctx.createGain();
  gain.connect(dest);
  const audio = new Audio();
  audio.srcObject = dest.stream;
  const sink = audio as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
  if (deviceId && sink.setSinkId) await sink.setSinkId(deviceId);
  await audio.play();
  const t = ctx.currentTime;
  [
    [660, 0],
    [880, 0.22]
  ].forEach(([freq, at]) => {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq;
    osc.connect(gain);
    osc.start(t + at);
    osc.stop(t + at + 0.3);
  });
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.3, t + 0.03);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
  setTimeout(() => {
    audio.pause();
    void ctx.close();
  }, 800);
}

function Setting({
  label,
  hint,
  checked,
  disabled,
  onChange
}: {
  label: string;
  hint: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="sl-meet-setting">
      <span>
        <b>{label}</b>
        <small>{hint}</small>
      </span>
      <input
        type="checkbox"
        className="sl-switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}

function EditDialog({
  meeting,
  open,
  onOpenChange,
  onSave
}: {
  meeting: MeetingDTO;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSave: (patch: UpdateMeetingInput) => Promise<boolean>;
}) {
  const [title, setTitle] = useState(meeting.title);
  const [description, setDescription] = useState(meeting.description ?? '');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setTitle(meeting.title);
    setDescription(meeting.description ?? '');
  }, [open, meeting.title, meeting.description]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    const ok = await onSave({ title: title.trim(), description: description.trim() || null });
    setBusy(false);
    if (ok) onOpenChange(false);
  };
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Edit meeting"
      description="People see these when they open your link."
      width={500}
    >
      <form className="sl-mh-form" onSubmit={submit} noValidate>
        <div className="sl-field">
          <label htmlFor="meet-edit-title">Meeting name</label>
          <input
            id="meet-edit-title"
            className="sl-input"
            value={title}
            maxLength={80}
            onChange={(e) => setTitle(e.target.value)}
            autoFocus
          />
        </div>
        <div className="sl-field">
          <label htmlFor="meet-edit-desc">What it is about</label>
          <textarea
            id="meet-edit-desc"
            className="sl-input"
            rows={3}
            value={description}
            maxLength={500}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
        <div className="sl-mh-dialog-actions">
          <button type="button" className="sl-btn" onClick={() => onOpenChange(false)}>
            Cancel
          </button>
          <button type="submit" className="sl-btn sl-btn-primary" disabled={busy || !title.trim()}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Host only: people asking to join, answered before the host is in the call. */
function Requests({ code }: { code: string }) {
  const qc = useQueryClient();
  const key = ['meeting', code, 'requests'];
  const { data: requests = [] } = useQuery({
    queryKey: key,
    queryFn: () => api.meetings.requests(code),
    refetchInterval: 3000
  });
  if (requests.length === 0) return null;
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  const answer = async (userId: string, admit: boolean) => {
    try {
      await api.meetings.answer(code, userId, admit);
    } catch (err) {
      toast.error(errText(err, 'Could not answer'));
    }
    void refresh();
  };
  return (
    <section className="sl-meet-asking" aria-label="Asking to join">
      <div className="sl-meet-asking-head">
        <b>
          <span className="sl-meet-asking-dot" /> {requests.length} asking to join
        </b>
        {requests.length > 1 && (
          <button
            type="button"
            className="sl-linkish"
            onClick={async () => {
              try {
                await api.meetings.admitAll(code);
              } catch (err) {
                toast.error(errText(err, 'Could not admit everyone'));
              }
              void refresh();
            }}
          >
            Admit all
          </button>
        )}
      </div>
      {requests.map((r) => (
        <div key={r.user.id} className="sl-meet-asking-row">
          <Avatar name={r.user.username} src={r.user.avatarUrl} size={30} />
          <span className="sl-meet-asking-name">
            <b>{r.user.displayName || r.user.username}</b>
            <small>@{r.user.username}</small>
          </span>
          <button
            type="button"
            className="sl-btn sl-btn-sm sl-btn-quiet"
            onClick={() => void answer(r.user.id, false)}
          >
            Deny
          </button>
          <button
            type="button"
            className="sl-btn sl-btn-sm sl-btn-primary"
            onClick={() => void answer(r.user.id, true)}
          >
            Admit
          </button>
        </div>
      ))}
    </section>
  );
}

/**
 * The "green room" before joining: camera, microphone and speaker check, who is in the call,
 * and, for the host, the meeting's settings, requests and invite link.
 * The preview tracks are stopped before the call publishes its own.
 */
export function PreJoin({
  meeting,
  user,
  choices,
  onChoices,
  action
}: {
  meeting: MeetingDTO;
  user: SafeUser;
  choices: MediaChoices;
  onChoices: (c: MediaChoices) => void;
  /** Join / ask-to-join button and status line. */
  action: ReactNode;
}) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const [live, setLive] = useState({ audio: false, video: false });
  const [retry, setRetry] = useState(0);
  // Device labels are only readable once permission was granted: reload the lists then.
  const [granted, setGranted] = useState(0);
  const mics = useDevices('audioinput', granted);
  const cams = useDevices('videoinput', granted);
  const speakers = useDevices('audiooutput', granted);
  const [speakerOk, setSpeakerOk] = useState(false);
  useEffect(() => setSpeakerOk(canPickSpeaker()), []);

  const [sharing, setSharing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState<keyof UpdateMeetingInput | null>(null);

  useEffect(() => {
    if (!choices.audio && !choices.video) return;
    let stream: MediaStream | null = null;
    let raf = 0;
    let ctx: AudioContext | null = null;
    let cancelled = false;
    setLive({ audio: false, video: false });
    navigator.mediaDevices
      .getUserMedia({
        audio: choices.audio
          ? choices.audioDeviceId
            ? { deviceId: { exact: choices.audioDeviceId } }
            : true
          : false,
        video: choices.video
          ? {
              width: 1280,
              height: 720,
              ...(choices.videoDeviceId ? { deviceId: { exact: choices.videoDeviceId } } : {})
            }
          : false
      })
      .then((s) => {
        if (cancelled) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        setError(null);
        setGranted((g) => g + 1);
        setLive({ audio: s.getAudioTracks().length > 0, video: s.getVideoTracks().length > 0 });
        if (videoRef.current) videoRef.current.srcObject = s.getVideoTracks().length ? s : null;
        if (s.getAudioTracks().length) {
          // Microphone level meter, so people can see the right mic is picked.
          ctx = new AudioContext();
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 512;
          ctx.createMediaStreamSource(s).connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);
          const tick = () => {
            analyser.getByteTimeDomainData(data);
            let peak = 0;
            for (const v of data) peak = Math.max(peak, Math.abs(v - 128));
            setLevel(Math.min(1, peak / 64));
            raf = requestAnimationFrame(tick);
          };
          tick();
        }
      })
      .catch((err: Error) => {
        if (cancelled) return;
        setError(
          err.name === 'NotAllowedError'
            ? 'The browser blocked your camera or microphone. Allow access from the icon in the address bar, then try again.'
            : err.name === 'NotFoundError' || err.name === 'OverconstrainedError'
              ? 'That camera or microphone was not found. Pick another one, or turn it off.'
              : 'Your camera or microphone could not be started. It may be in use by another app.'
        );
      });
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      ctx?.close().catch(() => undefined);
      stream?.getTracks().forEach((t) => t.stop());
      setLevel(0);
    };
  }, [choices.audio, choices.video, choices.audioDeviceId, choices.videoDeviceId, retry]);

  const set = (patch: Partial<MediaChoices>) => onChoices({ ...choices, ...patch });

  // Same shortcuts as in the call: ⌘/Ctrl+D microphone, ⌘/Ctrl+E camera.
  const choicesRef = useRef(choices);
  choicesRef.current = choices;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      const k = e.key.toLowerCase();
      if (k !== 'd' && k !== 'e') return;
      e.preventDefault();
      const c = choicesRef.current;
      onChoices(k === 'd' ? { ...c, audio: !c.audio } : { ...c, video: !c.video });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onChoices]);

  const state = (on: boolean, working: boolean): DeviceState =>
    !on ? 'off' : working ? 'ok' : error ? 'problem' : 'starting';
  const micState = state(choices.audio, live.audio);
  const camState = state(choices.video, live.video);

  const update = async (patch: UpdateMeetingInput, done?: string): Promise<boolean> => {
    const field = Object.keys(patch)[0] as keyof UpdateMeetingInput;
    setSaving(field);
    try {
      const next = await api.meetings.update(meeting.code, patch);
      qc.setQueryData(['meeting', meeting.code], { ...meeting, ...next, people: meeting.people });
      if (done) toast.success(done);
      return true;
    } catch (err) {
      toast.error(errText(err, 'Could not change the meeting'));
      return false;
    } finally {
      setSaving(null);
    }
  };
  const end = async () => {
    const ok = await confirm({
      title: 'End this meeting?',
      description: 'Everyone in it is disconnected and the link stops working.',
      confirmLabel: 'End meeting',
      danger: true
    });
    if (!ok) return;
    try {
      await api.meetings.end(meeting.code);
      void qc.invalidateQueries({ queryKey: ['meeting', meeting.code] });
      void qc.invalidateQueries({ queryKey: ['meetings', 'home'] });
    } catch (err) {
      toast.error(errText(err, 'Could not end the meeting'));
    }
  };

  const name = user.displayName || user.username;
  const people = (meeting.people ?? []).filter((p) => p.id !== user.id);
  const host = meeting.host.displayName || meeting.host.username;
  const link = meetingLink(meeting.code);
  const who =
    meeting.inCall === 0
      ? 'Nobody is in the call yet'
      : people.length > 0
        ? people.length === 1
          ? `${people[0].displayName || people[0].username} is in the call`
          : `${people[0].displayName || people[0].username} and ${meeting.inCall - 1} ${
              meeting.inCall - 1 === 1 ? 'other' : 'others'
            } are in the call`
        : `${meeting.inCall} ${meeting.inCall === 1 ? 'person is' : 'people are'} in the call`;
  const joiningWith = [
    choices.audio ? 'microphone on' : 'microphone off',
    choices.video ? 'camera on' : 'camera off'
  ].join(' · ');

  return (
    <div className="sl-meet-prejoin">
      <section className="sl-meet-stage-card" aria-label="Camera and microphone check">
        <div className="sl-meet-preview">
          {choices.video ? (
            <video ref={videoRef} autoPlay playsInline muted className="sl-meet-mirror" />
          ) : (
            <div className="sl-meet-preview-off">
              <Avatar name={user.username} src={user.avatarUrl} size={96} />
              <span>Camera is off</span>
            </div>
          )}
          <span className="sl-meet-preview-name">
            {choices.audio ? <Mic size={13} /> : <MicOff size={13} />}
            {name}
          </span>
          {choices.audio && (
            <span className="sl-meet-preview-level" aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <i
                  key={i}
                  style={{
                    transform: `scaleY(${Math.min(1, 0.45 + level * (i === 1 ? 1.4 : 1))})`
                  }}
                />
              ))}
            </span>
          )}
          <div className="sl-meet-preview-bar">
            <Tip label={choices.audio ? 'Turn off microphone (⌘D)' : 'Turn on microphone (⌘D)'}>
              <button
                type="button"
                className={`sl-meet-ctl ${choices.audio ? '' : 'off'}`}
                onClick={() => set({ audio: !choices.audio })}
                aria-pressed={choices.audio}
                aria-label={choices.audio ? 'Turn off microphone' : 'Turn on microphone'}
              >
                {choices.audio ? <Mic size={20} /> : <MicOff size={20} />}
              </button>
            </Tip>
            <Tip label={choices.video ? 'Turn off camera (⌘E)' : 'Turn on camera (⌘E)'}>
              <button
                type="button"
                className={`sl-meet-ctl ${choices.video ? '' : 'off'}`}
                onClick={() => set({ video: !choices.video })}
                aria-pressed={choices.video}
                aria-label={choices.video ? 'Turn off camera' : 'Turn on camera'}
              >
                {choices.video ? <Video size={20} /> : <VideoOff size={20} />}
              </button>
            </Tip>
          </div>
        </div>

        {error && (
          <div className="sl-meet-warn" role="alert">
            <span>{error}</span>
            <button
              type="button"
              className="sl-btn sl-btn-sm"
              onClick={() => setRetry((r) => r + 1)}
            >
              <RefreshCw size={14} /> Try again
            </button>
          </div>
        )}

        <div className="sl-meet-check-head">
          <b>Check your setup</b>
          <span>
            <Keyboard size={13} /> ⌘D microphone · ⌘E camera
          </span>
        </div>
        <div className={`sl-meet-devices ${speakerOk && speakers.length > 0 ? 'three' : ''}`}>
          <label className="sl-meet-device">
            <span className="sl-meet-device-head">
              <Mic size={14} /> Microphone
              <DeviceStatus state={micState} />
            </span>
            <select
              className="sl-input"
              value={choices.audioDeviceId ?? ''}
              onChange={(e) => set({ audioDeviceId: e.target.value || undefined })}
              disabled={mics.length === 0}
            >
              <option value="">System default</option>
              {mics.map((d, i) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `Microphone ${i + 1}`}
                </option>
              ))}
            </select>
            <span className="sl-meet-level" aria-label="Microphone level">
              {Array.from({ length: 16 }, (_, i) => (
                <i key={i} className={choices.audio && level * 16 > i + 0.5 ? 'on' : ''} />
              ))}
            </span>
          </label>
          <label className="sl-meet-device">
            <span className="sl-meet-device-head">
              <Video size={14} /> Camera
              <DeviceStatus state={camState} />
            </span>
            <select
              className="sl-input"
              value={choices.videoDeviceId ?? ''}
              onChange={(e) => set({ videoDeviceId: e.target.value || undefined })}
              disabled={cams.length === 0}
            >
              <option value="">System default</option>
              {cams.map((d, i) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `Camera ${i + 1}`}
                </option>
              ))}
            </select>
            <span className="sl-meet-device-foot">
              {choices.video
                ? 'Your preview is mirrored; others see you the right way round'
                : 'Others see your picture'}
            </span>
          </label>
          {speakerOk && speakers.length > 0 && (
            <div className="sl-meet-device">
              <label className="sl-meet-device-head" htmlFor="meet-speaker">
                <Volume2 size={14} /> Speaker
              </label>
              <select
                id="meet-speaker"
                className="sl-input"
                value={choices.audioOutputDeviceId ?? ''}
                onChange={(e) => set({ audioOutputDeviceId: e.target.value || undefined })}
              >
                <option value="">System default</option>
                {speakers.map((d, i) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label || `Speaker ${i + 1}`}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="sl-meet-test"
                onClick={() =>
                  void playTestSound(choices.audioOutputDeviceId).catch(() =>
                    toast.error('Could not play the test sound')
                  )
                }
              >
                <Volume2 size={13} /> Play test sound
              </button>
            </div>
          )}
        </div>
      </section>

      <aside className="sl-meet-side-card">
        <div className="sl-meet-side-top">
          <span className="sl-mh-kicker">
            <ShieldCheck size={14} /> Private meeting
          </span>
          {meeting.isHost && (
            <Tip label="Edit name and description">
              <button
                type="button"
                className="sl-icon-btn"
                onClick={() => setEditing(true)}
                aria-label="Edit meeting"
              >
                <Pencil size={16} />
              </button>
            </Tip>
          )}
        </div>
        <div className="sl-meet-side-title">
          <h1>{meeting.title}</h1>
          <p className="sl-meet-host">
            <Avatar name={meeting.host.username} src={meeting.host.avatarUrl} size={22} />
            {meeting.isHost ? 'You are the host' : `Hosted by ${host}`}
          </p>
          {meeting.description && <p className="sl-meet-desc">{meeting.description}</p>}
        </div>

        <div className={`sl-meet-who ${meeting.inCall > 0 ? 'live' : ''}`}>
          {people.length > 0 ? (
            <span className="sl-mh-stack">
              {people.slice(0, 4).map((p) => (
                <Avatar key={p.id} name={p.username} src={p.avatarUrl} size={30} />
              ))}
              {people.length > 4 && <span className="sl-mh-more">+{meeting.inCall - 4}</span>}
            </span>
          ) : (
            <span className="sl-meet-who-ic">
              <Users size={16} />
            </span>
          )}
          <span>
            <b>{who}</b>
            <small>{meeting.inCall > 0 ? 'Live now' : 'Be the first to join'}</small>
          </span>
        </div>

        {!meeting.isHost && (
          <ul className="sl-meet-facts">
            <li>
              {meeting.waitingRoom ? <UserCheck size={14} /> : <DoorOpen size={14} />}
              {meeting.waitingRoom ? 'The host lets you in' : 'You join straight away'}
            </li>
            <li>
              <MonitorUp size={14} />
              {meeting.guestsCanShareScreen ? 'You can present' : 'Only the host presents'}
            </li>
            {meeting.locked && (
              <li>
                <Lock size={14} /> Locked
              </li>
            )}
          </ul>
        )}

        <div className="sl-meet-action">
          {action}
          <p className="sl-meet-joining-with">You will join with {joiningWith}</p>
        </div>

        {meeting.isHost && <Requests code={meeting.code} />}

        {meeting.isHost && (
          <section className="sl-meet-side-section" aria-label="Invite people">
            <span className="sl-meet-side-label">Invite people</span>
            <div className="sl-meet-invite-row">
              <input
                className="sl-input"
                value={link}
                readOnly
                onFocus={(e) => e.currentTarget.select()}
                aria-label="Invite link"
              />
              <button
                type="button"
                className="sl-btn sl-btn-sm"
                onClick={async () => {
                  if (await copyText(link)) {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1600);
                  }
                }}
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
                {copied ? 'Copied' : 'Copy'}
              </button>
              <Tip label="More ways to share">
                <button
                  type="button"
                  className="sl-icon-btn"
                  onClick={() => setSharing(true)}
                  aria-label="More ways to share"
                >
                  <Share2 size={16} />
                </button>
              </Tip>
            </div>
            <span className="sl-meet-code-line">
              Code <code>{meeting.code}</code>
            </span>
          </section>
        )}

        {meeting.isHost && (
          <section className="sl-meet-side-section" aria-label="Meeting settings">
            <span className="sl-meet-side-label">Settings</span>
            <Setting
              label="Waiting room"
              hint="People ask to join and you let them in"
              checked={meeting.waitingRoom}
              disabled={saving === 'waitingRoom'}
              onChange={(v) =>
                void update({ waitingRoom: v }, v ? 'Waiting room on' : 'Waiting room off')
              }
            />
            <Setting
              label="Lock meeting"
              hint="Nobody new can join or ask"
              checked={meeting.locked}
              disabled={saving === 'locked'}
              onChange={(v) =>
                void update({ locked: v }, v ? 'Meeting locked' : 'Meeting unlocked')
              }
            />
            <Setting
              label="Everyone can present"
              hint="Off: only you share your screen"
              checked={meeting.guestsCanShareScreen}
              disabled={saving === 'guestsCanShareScreen'}
              onChange={(v) => void update({ guestsCanShareScreen: v })}
            />
            <button type="button" className="sl-meet-end" onClick={() => void end()}>
              <X size={14} /> End meeting for everyone
            </button>
          </section>
        )}

        <p className="sl-meet-note">
          <ShieldCheck size={14} /> Nothing is recorded. Chat disappears when the call ends.
        </p>
      </aside>

      <ShareDialog
        meeting={sharing ? meeting : null}
        onOpenChange={(v) => !v && setSharing(false)}
      />
      {meeting.isHost && (
        <EditDialog
          meeting={meeting}
          open={editing}
          onOpenChange={setEditing}
          onSave={(patch) => update(patch, 'Meeting updated')}
        />
      )}
    </div>
  );
}
