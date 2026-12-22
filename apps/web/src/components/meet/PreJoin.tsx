'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Mic, MicOff, Video, VideoOff } from 'lucide-react';
import type { MeetingDTO, SafeUser } from '@streamline/types';
import { Avatar } from '@/components/app/ui';

export interface MediaChoices {
  audio: boolean;
  video: boolean;
  audioDeviceId?: string;
  videoDeviceId?: string;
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

/**
 * Camera/microphone preview before joining, like the "green room" of other meeting apps.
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
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  // Device labels are only readable once permission was granted: reload the lists then.
  const [granted, setGranted] = useState(0);
  const mics = useDevices('audioinput', granted);
  const cams = useDevices('videoinput', granted);

  useEffect(() => {
    if (!choices.audio && !choices.video) return;
    let stream: MediaStream | null = null;
    let raf = 0;
    let ctx: AudioContext | null = null;
    let cancelled = false;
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
            ? 'The browser blocked your camera or microphone. Allow access in the address bar, or join with them off.'
            : err.name === 'NotFoundError' || err.name === 'OverconstrainedError'
              ? 'That camera or microphone was not found. Pick another one, or join with it off.'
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
  }, [choices.audio, choices.video, choices.audioDeviceId, choices.videoDeviceId]);

  const set = (patch: Partial<MediaChoices>) => onChoices({ ...choices, ...patch });
  const name = user.displayName || user.username;

  return (
    <div className="sl-meet-prejoin">
      <div className="sl-meet-preview">
        {choices.video ? (
          <video ref={videoRef} autoPlay playsInline muted className="sl-meet-mirror" />
        ) : (
          <div className="sl-meet-preview-off">
            <Avatar name={user.username} src={user.avatarUrl} size={96} />
            <span>Camera is off</span>
          </div>
        )}
        <span className="sl-meet-preview-name">{name}</span>
        {choices.audio && (
          <span className="sl-meet-level" aria-hidden="true">
            <i style={{ transform: `scaleX(${Math.max(0.04, level)})` }} />
          </span>
        )}
        <div className="sl-meet-preview-bar">
          <button
            type="button"
            className={`sl-meet-ctl ${choices.audio ? '' : 'off'}`}
            onClick={() => set({ audio: !choices.audio })}
            aria-pressed={choices.audio}
            aria-label={choices.audio ? 'Turn off microphone' : 'Turn on microphone'}
          >
            {choices.audio ? <Mic size={20} /> : <MicOff size={20} />}
          </button>
          <button
            type="button"
            className={`sl-meet-ctl ${choices.video ? '' : 'off'}`}
            onClick={() => set({ video: !choices.video })}
            aria-pressed={choices.video}
            aria-label={choices.video ? 'Turn off camera' : 'Turn on camera'}
          >
            {choices.video ? <Video size={20} /> : <VideoOff size={20} />}
          </button>
        </div>
      </div>

      <div className="sl-meet-prejoin-side">
        <div>
          <span className="sl-meet-kicker">
            Hosted by {meeting.host.displayName || meeting.host.username}
          </span>
          <h1>{meeting.title}</h1>
          {meeting.description && <p className="sl-meet-desc">{meeting.description}</p>}
          <p className="sl-meet-incall">
            {meeting.inCall === 0
              ? 'Nobody is in the call yet'
              : `${meeting.inCall} ${meeting.inCall === 1 ? 'person is' : 'people are'} in the call`}
          </p>
        </div>

        {(mics.length > 0 || cams.length > 0) && (
          <div className="sl-meet-devices">
            {mics.length > 0 && (
              <label>
                <span>Microphone</span>
                <select
                  className="sl-input"
                  value={choices.audioDeviceId ?? ''}
                  onChange={(e) => set({ audioDeviceId: e.target.value || undefined })}
                >
                  <option value="">System default</option>
                  {mics.map((d, i) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label || `Microphone ${i + 1}`}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {cams.length > 0 && (
              <label>
                <span>Camera</span>
                <select
                  className="sl-input"
                  value={choices.videoDeviceId ?? ''}
                  onChange={(e) => set({ videoDeviceId: e.target.value || undefined })}
                >
                  <option value="">System default</option>
                  {cams.map((d, i) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label || `Camera ${i + 1}`}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}

        {error && (
          <p className="sl-meet-warn" role="alert">
            {error}
          </p>
        )}
        {action}
      </div>
    </div>
  );
}
