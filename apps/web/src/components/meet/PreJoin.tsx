'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  AudioLines,
  Check,
  Copy,
  DoorOpen,
  FlipHorizontal2,
  Gauge,
  Keyboard,
  Link2,
  Lock,
  Mic,
  MicOff,
  MonitorUp,
  Pencil,
  Play,
  RefreshCw,
  Settings2,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  UserCheck,
  Users,
  Video,
  VideoOff,
  Volume2,
  Wifi,
  WifiOff,
  X
} from 'lucide-react';
import { toast } from 'sonner';
import type { MeetingDTO, SafeUser } from '@streamline/types';
import type { UpdateMeetingInput } from '@streamline/validation';
import { api, ApiError, API_URL } from '@/lib/api';
import { meetingLink, timeAgo } from '@/lib/meetings';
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
  /** Sound processing; all on unless turned off in the lobby. */
  noiseSuppression?: boolean;
  echoCancellation?: boolean;
  autoGainControl?: boolean;
  /** 'sd' sends 360p to save data; default 720p. */
  quality?: 'hd' | 'sd';
  /** Mirror your own picture (only you see this). Default on. */
  mirror?: boolean;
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

/** getUserMedia / LiveKit audio processing flags from the lobby choices. */
export const audioProcessing = (c: MediaChoices) => ({
  noiseSuppression: c.noiseSuppression !== false,
  echoCancellation: c.echoCancellation !== false,
  autoGainControl: c.autoGainControl !== false
});

/** Camera capture size from the lobby choices. */
export const captureResolution = (c: MediaChoices) =>
  c.quality === 'sd' ? { width: 640, height: 360 } : { width: 1280, height: 720 };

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
  return (
    <span className={`sl-lobby-state ${state}`}>
      <i />
      {STATE_TEXT[state]}
    </span>
  );
}

/** Can this browser send audio to a chosen speaker? (Chrome/Edge yes, Safari/Firefox partly.) */
const canPickSpeaker = () =>
  typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype;

type SinkAudio = HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };

/** A short two-note chime on the chosen speaker. */
async function playTestSound(deviceId?: string) {
  const ctx = new AudioContext();
  const dest = ctx.createMediaStreamDestination();
  const gain = ctx.createGain();
  gain.connect(dest);
  const audio = new Audio() as SinkAudio;
  audio.srcObject = dest.stream;
  if (deviceId && audio.setSinkId) await audio.setSinkId(deviceId);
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

type ConnState = 'checking' | 'good' | 'fair' | 'poor' | 'offline';

const CONN_TEXT: Record<ConnState, { title: string; hint: string }> = {
  checking: { title: 'Checking…', hint: 'Measuring how fast the server answers' },
  good: { title: 'Good connection', hint: 'Video and sound should be smooth' },
  fair: { title: 'Fair connection', hint: 'If video stutters, switch to standard quality' },
  poor: {
    title: 'Slow connection',
    hint: 'Standard quality or camera off will help'
  },
  offline: { title: 'Cannot reach the server', hint: 'Check your internet connection' }
};

/** Round-trip time to the API: the median of four small requests. */
function useConnectionCheck() {
  const [run, setRun] = useState(0);
  const [result, setResult] = useState<{ state: ConnState; rtt?: number }>({
    state: 'checking'
  });
  useEffect(() => {
    let alive = true;
    setResult({ state: 'checking' });
    void (async () => {
      const times: number[] = [];
      for (let i = 0; i < 4; i++) {
        const t = performance.now();
        try {
          await fetch(`${API_URL}/health`, { cache: 'no-store' });
          times.push(performance.now() - t);
        } catch {
          /* counted as missing */
        }
      }
      if (!alive) return;
      if (times.length === 0) return setResult({ state: 'offline' });
      times.sort((a, b) => a - b);
      const rtt = Math.round(times[Math.floor(times.length / 2)]);
      setResult({ state: rtt < 150 ? 'good' : rtt < 400 ? 'fair' : 'poor', rtt });
    })();
    return () => {
      alive = false;
    };
  }, [run]);
  return { ...result, recheck: () => setRun((r) => r + 1) };
}

function SwitchRow({
  icon,
  label,
  hint,
  checked,
  disabled,
  onChange
}: {
  icon?: ReactNode;
  label: string;
  hint: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="sl-lobby-switch">
      {icon && <span className="sl-lobby-switch-ic">{icon}</span>}
      <span className="sl-lobby-switch-text">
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
    <section className="sl-sec sl-lobby-asking" aria-labelledby="lobby-asking">
      <h2 className="sl-sec-head" id="lobby-asking">
        <span className="sl-lobby-asking-dot" /> Asking to join
        <span className="sl-sec-count">{requests.length}</span>
        {requests.length > 1 && (
          <button
            type="button"
            className="sl-btn sl-btn-sm sl-lobby-admit-all"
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
      </h2>
      <div className="sl-sec-card">
        {requests.map((r) => (
          <div key={r.user.id} className="sl-rowlist-item">
            <Avatar name={r.user.username} src={r.user.avatarUrl} size={32} />
            <span className="sl-rowlist-body">
              <b>{r.user.displayName || r.user.username}</b>
              <small>@{r.user.username}</small>
            </span>
            <button
              type="button"
              className="sl-btn sl-btn-sm"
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
      </div>
    </section>
  );
}

/**
 * The "green room" before joining: camera, microphone, speaker and connection check, sound
 * and video options, who is in the call, and, for the host, requests, the invite link and the
 * meeting's settings. The preview tracks are stopped before the call publishes its own.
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
  const streamRef = useRef<MediaStream | null>(null);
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
  const conn = useConnectionCheck();

  const [sharing, setSharing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState<'link' | 'invite' | null>(null);
  const [saving, setSaving] = useState<keyof UpdateMeetingInput | null>(null);
  const [micTest, setMicTest] = useState<'idle' | 'recording' | 'playing'>('idle');
  const [light, setLight] = useState<'ok' | 'dark' | null>(null);

  const processing = audioProcessing(choices);
  const size = captureResolution(choices);
  const hd = choices.quality !== 'sd';
  const mirror = choices.mirror !== false;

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
          ? {
              ...processing,
              ...(choices.audioDeviceId ? { deviceId: { exact: choices.audioDeviceId } } : {})
            }
          : false,
        video: choices.video
          ? {
              ...size,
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
        streamRef.current = s;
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
      if (streamRef.current === stream) streamRef.current = null;
      setLevel(0);
    };
    // processing and size are derived from the choices listed here.
  }, [
    choices.audio,
    choices.video,
    choices.audioDeviceId,
    choices.videoDeviceId,
    choices.quality,
    choices.noiseSuppression,
    choices.echoCancellation,
    choices.autoGainControl,
    retry
  ]);

  // Lighting check: the average brightness of a tiny copy of the preview.
  useEffect(() => {
    if (!live.video || !choices.video) {
      setLight(null);
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = 32;
    canvas.height = 18;
    const g = canvas.getContext('2d', { willReadFrequently: true });
    const t = setInterval(() => {
      const v = videoRef.current;
      if (!g || !v || v.readyState < 2) return;
      g.drawImage(v, 0, 0, 32, 18);
      const d = g.getImageData(0, 0, 32, 18).data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4)
        sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      setLight(sum / (d.length / 4) < 55 ? 'dark' : 'ok');
    }, 1500);
    return () => clearInterval(t);
  }, [live.video, choices.video]);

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

  /** Record four seconds from the microphone and play it back on the chosen speaker. */
  const testMic = () => {
    const track = streamRef.current?.getAudioTracks()[0];
    if (!track || typeof MediaRecorder === 'undefined') {
      toast.error('Turn on your microphone to test it');
      return;
    }
    const rec = new MediaRecorder(new MediaStream([track]));
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    rec.onstop = async () => {
      const url = URL.createObjectURL(new Blob(chunks, { type: rec.mimeType }));
      const audio = new Audio(url) as SinkAudio;
      const out = choicesRef.current.audioOutputDeviceId;
      if (out && audio.setSinkId) await audio.setSinkId(out).catch(() => undefined);
      const done = () => {
        setMicTest('idle');
        URL.revokeObjectURL(url);
      };
      audio.onended = done;
      setMicTest('playing');
      audio.play().catch(done);
    };
    rec.start();
    setMicTest('recording');
    setTimeout(() => rec.state !== 'inactive' && rec.stop(), 4000);
  };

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
  const invitation = `Join my StreamLine meeting: ${meeting.title}\n${link}\nMeeting code: ${meeting.code}`;
  const copy = async (what: 'link' | 'invite') => {
    if (
      await copyText(
        what === 'link' ? link : invitation,
        what === 'link' ? undefined : 'Invitation copied'
      )
    ) {
      setCopied(what);
      setTimeout(() => setCopied(null), 1600);
    }
  };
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

  return (
    <div className="sl-lobby">
      <header className="sl-ph">
        <div className="sl-ph-text">
          <nav className="sl-ph-crumb" aria-label="Breadcrumb">
            <Link href="/meet">
              <ArrowLeft size={15} /> Meetings
            </Link>
            <span aria-hidden="true">/</span>
            <span className="sl-ph-crumb-here">{meeting.title}</span>
          </nav>
          <h1 className="sl-ph-title">{meeting.title}</h1>
          <p className="sl-lobby-meta">
            <Avatar name={meeting.host.username} src={meeting.host.avatarUrl} size={22} />
            <span>{meeting.isHost ? 'You are the host' : `Hosted by ${host}`}</span>
            <span aria-hidden="true">·</span>
            <span>Created {timeAgo(meeting.createdAt)}</span>
            {meeting.locked && (
              <span className="sl-lobby-pill">
                <Lock size={12} /> Locked
              </span>
            )}
          </p>
          {meeting.description && <p className="sl-lobby-desc">{meeting.description}</p>}
        </div>
        <div className="sl-ph-actions">
          {meeting.isHost && (
            <button type="button" className="sl-btn" onClick={() => setEditing(true)}>
              <Pencil size={15} /> Edit
            </button>
          )}
          <button type="button" className="sl-btn" onClick={() => void copy('link')}>
            {copied === 'link' ? <Check size={15} /> : <Link2 size={15} />}
            {copied === 'link' ? 'Copied' : 'Copy link'}
          </button>
        </div>
      </header>

      <div className="sl-lobby-grid">
        <div className="sl-lobby-main">
          <section className="sl-lobby-stage" aria-label="Camera preview">
            {choices.video ? (
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className={mirror ? 'sl-meet-mirror' : undefined}
              />
            ) : (
              <div className="sl-lobby-stage-off">
                <Avatar name={user.username} src={user.avatarUrl} size={96} />
                <span>Camera is off</span>
              </div>
            )}
            <div className="sl-lobby-stage-top">
              <span className="sl-lobby-tag">
                {choices.audio ? <Mic size={13} /> : <MicOff size={13} />}
                {name}
                {choices.audio && (
                  <span className="sl-lobby-tag-level" aria-hidden="true">
                    {[0, 1, 2].map((i) => (
                      <i
                        key={i}
                        style={{
                          transform: `scaleY(${Math.min(1, 0.35 + level * (i === 1 ? 1.5 : 1.1))})`
                        }}
                      />
                    ))}
                  </span>
                )}
              </span>
              {choices.video && <span className="sl-lobby-tag">{hd ? 'HD 720p' : '360p'}</span>}
            </div>
            <div className="sl-lobby-stage-bar">
              <Tip label={choices.audio ? 'Turn off microphone (⌘D)' : 'Turn on microphone (⌘D)'}>
                <button
                  type="button"
                  className={`sl-lobby-ctl ${choices.audio ? '' : 'off'}`}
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
                  className={`sl-lobby-ctl ${choices.video ? '' : 'off'}`}
                  onClick={() => set({ video: !choices.video })}
                  aria-pressed={choices.video}
                  aria-label={choices.video ? 'Turn off camera' : 'Turn on camera'}
                >
                  {choices.video ? <Video size={20} /> : <VideoOff size={20} />}
                </button>
              </Tip>
            </div>
          </section>

          {error && (
            <div className="sl-lobby-alert" role="alert">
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

          <section className="sl-sec" aria-labelledby="lobby-check">
            <h2 className="sl-sec-head" id="lobby-check">
              <SlidersHorizontal size={16} /> Check your setup
              <span className="sl-lobby-keys">
                <Keyboard size={14} /> ⌘D microphone · ⌘E camera
              </span>
            </h2>
            <div className="sl-sec-body sl-cols-2">
              <div className="sl-lobby-device">
                <div className="sl-lobby-device-head">
                  <Mic size={15} />
                  <label htmlFor="lobby-mic">Microphone</label>
                  <DeviceStatus state={micState} />
                </div>
                <select
                  id="lobby-mic"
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
                <span className="sl-lobby-meter" aria-label="Microphone level">
                  {Array.from({ length: 24 }, (_, i) => (
                    <i key={i} className={choices.audio && level * 24 > i + 0.5 ? 'on' : ''} />
                  ))}
                </span>
                <div className="sl-lobby-device-foot">
                  <span>
                    {micTest === 'recording'
                      ? 'Recording… say something'
                      : micTest === 'playing'
                        ? 'Playing it back'
                        : 'Hear how you sound'}
                  </span>
                  <button
                    type="button"
                    className="sl-btn sl-btn-sm"
                    onClick={testMic}
                    disabled={micTest !== 'idle' || !live.audio}
                  >
                    {micTest === 'idle' ? (
                      <AudioLines size={14} />
                    ) : (
                      <span className="sl-lobby-rec" />
                    )}
                    {micTest === 'idle'
                      ? 'Test microphone'
                      : micTest === 'recording'
                        ? 'Recording'
                        : 'Playing'}
                  </button>
                </div>
              </div>

              <div className="sl-lobby-device">
                <div className="sl-lobby-device-head">
                  <Video size={15} />
                  <label htmlFor="lobby-cam">Camera</label>
                  <DeviceStatus state={camState} />
                </div>
                <select
                  id="lobby-cam"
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
                <div className="sl-lobby-seg" role="group" aria-label="Video quality">
                  <button
                    type="button"
                    className={hd ? 'on' : ''}
                    aria-pressed={hd}
                    onClick={() => set({ quality: 'hd' })}
                  >
                    HD 720p
                  </button>
                  <button
                    type="button"
                    className={!hd ? 'on' : ''}
                    aria-pressed={!hd}
                    onClick={() => set({ quality: 'sd' })}
                  >
                    Standard 360p
                  </button>
                </div>
                <div className="sl-lobby-device-foot">
                  <span className={light === 'dark' ? 'warn' : ''}>
                    <Sun size={14} />
                    {!choices.video
                      ? 'Turn on your camera to check the lighting'
                      : light === 'dark'
                        ? 'Your picture looks dark. Face a window or a lamp.'
                        : light === 'ok'
                          ? 'Lighting looks good'
                          : 'Checking the lighting…'}
                  </span>
                </div>
              </div>

              <div className="sl-lobby-device">
                <div className="sl-lobby-device-head">
                  <Volume2 size={15} />
                  <label htmlFor="lobby-speaker">Speaker</label>
                </div>
                {speakerOk && speakers.length > 0 ? (
                  <select
                    id="lobby-speaker"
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
                ) : (
                  <p className="sl-lobby-device-note">
                    This browser plays sound on your system speaker. Change it in your
                    computer&apos;s sound settings.
                  </p>
                )}
                <div className="sl-lobby-device-foot">
                  <span>Can you hear it?</span>
                  <button
                    type="button"
                    className="sl-btn sl-btn-sm"
                    onClick={() =>
                      void playTestSound(speakerOk ? choices.audioOutputDeviceId : undefined).catch(
                        () => toast.error('Could not play the test sound')
                      )
                    }
                  >
                    <Play size={13} /> Play test sound
                  </button>
                </div>
              </div>

              <div className="sl-lobby-device">
                <div className="sl-lobby-device-head">
                  {conn.state === 'offline' ? <WifiOff size={15} /> : <Wifi size={15} />}
                  <span>Connection</span>
                  <span
                    className={`sl-lobby-state ${conn.state === 'good' ? 'ok' : conn.state === 'checking' ? 'starting' : 'problem'}`}
                  >
                    <i />
                    {conn.state === 'checking'
                      ? 'Checking'
                      : conn.state === 'good'
                        ? 'Good'
                        : conn.state === 'fair'
                          ? 'Fair'
                          : conn.state === 'poor'
                            ? 'Slow'
                            : 'Offline'}
                  </span>
                </div>
                <div className="sl-lobby-conn">
                  <Gauge size={20} />
                  <span>
                    <b>{CONN_TEXT[conn.state].title}</b>
                    <small>
                      {conn.rtt !== undefined ? `Server answers in ${conn.rtt} ms. ` : ''}
                      {CONN_TEXT[conn.state].hint}
                    </small>
                  </span>
                </div>
                <div className="sl-lobby-device-foot">
                  <span>Changed networks?</span>
                  <button
                    type="button"
                    className="sl-btn sl-btn-sm"
                    onClick={conn.recheck}
                    disabled={conn.state === 'checking'}
                  >
                    <RefreshCw size={13} /> Check again
                  </button>
                </div>
              </div>
            </div>
          </section>

          <section className="sl-sec" aria-labelledby="lobby-sound">
            <h2 className="sl-sec-head" id="lobby-sound">
              <Settings2 size={16} /> Sound and video
            </h2>
            <div className="sl-sec-body">
              <div className="sl-sec-card">
                <SwitchRow
                  label="Noise suppression"
                  hint="Filters out typing, fans and other background noise"
                  checked={processing.noiseSuppression}
                  onChange={(v) => set({ noiseSuppression: v })}
                />
                <SwitchRow
                  label="Echo cancellation"
                  hint="Stops others hearing themselves through your speakers"
                  checked={processing.echoCancellation}
                  onChange={(v) => set({ echoCancellation: v })}
                />
                <SwitchRow
                  label="Automatic volume"
                  hint="Keeps your voice at a steady level when you move"
                  checked={processing.autoGainControl}
                  onChange={(v) => set({ autoGainControl: v })}
                />
                <SwitchRow
                  icon={<FlipHorizontal2 size={16} />}
                  label="Mirror my video"
                  hint="Only changes how you see yourself; others see you the right way round"
                  checked={mirror}
                  onChange={(v) => set({ mirror: v })}
                />
              </div>
            </div>
          </section>
        </div>

        <aside className="sl-lobby-side">
          <section className="sl-sec" aria-label="Join the meeting">
            <div className="sl-sec-card sl-lobby-join">
              <div className={`sl-lobby-who ${meeting.inCall > 0 ? 'live' : ''}`}>
                {people.length > 0 ? (
                  <span className="sl-mcard-stack">
                    {people.slice(0, 4).map((p) => (
                      <Avatar key={p.id} name={p.username} src={p.avatarUrl} size={30} />
                    ))}
                    {people.length > 4 && (
                      <span className="sl-mcard-more">+{meeting.inCall - 4}</span>
                    )}
                  </span>
                ) : (
                  <span className="sl-rowlist-ic">
                    <Users size={16} />
                  </span>
                )}
                <span>
                  <b>{who}</b>
                  <small>{meeting.inCall > 0 ? 'Live now' : 'Be the first to join'}</small>
                </span>
              </div>

              {!meeting.isHost && (
                <ul className="sl-lobby-facts">
                  <li>
                    {meeting.waitingRoom ? <UserCheck size={15} /> : <DoorOpen size={15} />}
                    {meeting.waitingRoom ? 'The host lets you in' : 'You join straight away'}
                  </li>
                  <li>
                    <MonitorUp size={15} />
                    {meeting.guestsCanShareScreen ? 'You can present' : 'Only the host presents'}
                  </li>
                  {meeting.locked && (
                    <li>
                      <Lock size={15} /> Locked
                    </li>
                  )}
                </ul>
              )}

              <div className="sl-lobby-action">{action}</div>

              <div className="sl-lobby-with">
                <span>You will join with</span>
                <button
                  type="button"
                  className={`sl-lobby-chip ${choices.audio ? 'on' : ''}`}
                  onClick={() => set({ audio: !choices.audio })}
                  aria-pressed={choices.audio}
                >
                  {choices.audio ? <Mic size={13} /> : <MicOff size={13} />}
                  {choices.audio ? 'Mic on' : 'Mic off'}
                </button>
                <button
                  type="button"
                  className={`sl-lobby-chip ${choices.video ? 'on' : ''}`}
                  onClick={() => set({ video: !choices.video })}
                  aria-pressed={choices.video}
                >
                  {choices.video ? <Video size={13} /> : <VideoOff size={13} />}
                  {choices.video ? 'Camera on' : 'Camera off'}
                </button>
              </div>
            </div>
          </section>

          {meeting.isHost && <Requests code={meeting.code} />}

          {meeting.isHost && (
            <section className="sl-sec" aria-labelledby="lobby-invite">
              <h2 className="sl-sec-head" id="lobby-invite">
                <Link2 size={16} /> Invite people
              </h2>
              <div className="sl-sec-card sl-lobby-invite">
                <div className="sl-lobby-link">
                  <input
                    value={link}
                    readOnly
                    onFocus={(e) => e.currentTarget.select()}
                    aria-label="Invite link"
                  />
                  <button
                    type="button"
                    className="sl-btn sl-btn-sm"
                    onClick={() => void copy('link')}
                  >
                    {copied === 'link' ? <Check size={14} /> : <Copy size={14} />}
                    {copied === 'link' ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <div className="sl-lobby-invite-foot">
                  <span>
                    Code <code>{meeting.code}</code>
                  </span>
                  <span className="sl-lobby-invite-btns">
                    <button
                      type="button"
                      className="sl-btn sl-btn-sm"
                      onClick={() => void copy('invite')}
                    >
                      {copied === 'invite' ? <Check size={14} /> : <Copy size={14} />}
                      {copied === 'invite' ? 'Copied' : 'Copy invitation'}
                    </button>
                    <Tip label="More ways to share">
                      <button
                        type="button"
                        className="sl-btn sl-btn-sm"
                        onClick={() => setSharing(true)}
                        aria-label="More ways to share"
                      >
                        <Share2 size={14} />
                      </button>
                    </Tip>
                  </span>
                </div>
              </div>
            </section>
          )}

          {meeting.isHost && (
            <section className="sl-sec" aria-labelledby="lobby-settings">
              <h2 className="sl-sec-head" id="lobby-settings">
                <ShieldCheck size={16} /> Meeting settings
              </h2>
              <div className="sl-sec-card">
                <SwitchRow
                  label="Waiting room"
                  hint="People ask to join and you let them in"
                  checked={meeting.waitingRoom}
                  disabled={saving === 'waitingRoom'}
                  onChange={(v) =>
                    void update({ waitingRoom: v }, v ? 'Waiting room on' : 'Waiting room off')
                  }
                />
                <SwitchRow
                  label="Lock meeting"
                  hint="Nobody new can join or ask"
                  checked={meeting.locked}
                  disabled={saving === 'locked'}
                  onChange={(v) =>
                    void update({ locked: v }, v ? 'Meeting locked' : 'Meeting unlocked')
                  }
                />
                <SwitchRow
                  label="Everyone can present"
                  hint="Off: only you share your screen"
                  checked={meeting.guestsCanShareScreen}
                  disabled={saving === 'guestsCanShareScreen'}
                  onChange={(v) => void update({ guestsCanShareScreen: v })}
                />
                <div className="sl-lobby-end">
                  <span>
                    <b>End meeting for everyone</b>
                    <small>Disconnects everyone and the link stops working</small>
                  </span>
                  <button
                    type="button"
                    className="sl-btn sl-btn-sm sl-lobby-danger"
                    onClick={() => void end()}
                  >
                    <X size={14} /> End
                  </button>
                </div>
              </div>
            </section>
          )}

          <p className="sl-lobby-note">
            <ShieldCheck size={14} /> Nothing is recorded. Chat disappears when the call ends.
          </p>
        </aside>
      </div>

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
