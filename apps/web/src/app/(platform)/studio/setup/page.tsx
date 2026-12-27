'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  BookOpen,
  Cable,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  ListChecks,
  MonitorPlay,
  RefreshCw,
  Settings2,
  ShieldAlert,
  Wrench
} from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiError } from '@/lib/api';
import { useRequireSession } from '@/lib/session';
import { PageSkeleton, useConfirm } from '@/components/app/primitives';

const RTMP_BASE = process.env.NEXT_PUBLIC_MEDIA_RTMP_URL || 'rtmp://localhost:1935';
const SERVER_URL = `${RTMP_BASE}/live`;

/** Matches the transcoder ladder (ADR-0004): top rung 720p at 2.8 Mbps, 2 s segments. */
const ENCODER: [string, string, string?][] = [
  ['Service', 'Custom'],
  ['Video encoder', 'H.264', 'x264, or hardware: NVENC, Quick Sync, Apple VT'],
  ['Rate control', 'CBR'],
  ['Bitrate', '3,000–4,500 kbps', 'Viewers get up to 720p, plus 480p and 360p'],
  ['Keyframe interval', '2 seconds', 'Needed for smooth quality switching'],
  ['Resolution', '1280 × 720', '1920 × 1080 also works and is scaled down'],
  ['Frame rate', '30 fps', '60 fps is supported'],
  ['Audio', 'AAC, 128–160 kbps', '48 kHz, stereo']
];

const STEPS: [string, string][] = [
  ['Open the stream settings', 'In OBS, go to Settings → Stream and choose Service: Custom.'],
  ['Paste the server and key', 'Copy the server URL and your stream key from this page.'],
  ['Match the output settings', 'Use the recommended settings on the right, under Output.'],
  ['Go live', 'Open a stream in Studio, press Go live, then press Start Streaming in OBS.']
];

const TROUBLE: [string, string][] = [
  [
    '“Waiting for video to reach the server”',
    'Check that OBS is streaming, that the key is the current one, and that the server URL ends in /live.'
  ],
  [
    'The encoder disconnected',
    'Restart streaming in OBS within 15 seconds and the broadcast continues; after that it ends.'
  ],
  ['Viewers see a blurry picture', 'Raise the bitrate, or lower the resolution to 1280 × 720.'],
  [
    'Viewers hear sound but see nothing',
    'Make sure a video source (camera, display or window capture) is in the active scene.'
  ],
  ['Someone else knows your key', 'Create a new key below. The old one stops working at once.']
];

function CopyField({ label, value, secret }: { label: string; value: string; secret?: boolean }) {
  const [shown, setShown] = useState(!secret);
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error('Could not copy');
    }
  };
  return (
    <div className="sl-copyfield">
      <span className="sl-copyfield-label">{label}</span>
      <div className="sl-copyfield-box">
        <code>{shown ? value : '•'.repeat(Math.min(value.length, 28))}</code>
        {secret && (
          <button
            type="button"
            className="sl-icon-btn"
            onClick={() => setShown((v) => !v)}
            aria-label={shown ? `Hide ${label}` : `Show ${label}`}
          >
            {shown ? <EyeOff size={15} /> : <Eye size={15} />}
          </button>
        )}
        <button type="button" className="sl-btn sl-btn-sm" onClick={() => void copy()}>
          {copied ? <Check size={14} /> : <Copy size={14} />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  );
}

const fmt = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'short',
        year: 'numeric'
      })
    : '—';

export default function StreamSetupPage() {
  const { user } = useRequireSession();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const keyQ = useQuery({ queryKey: ['stream-key'], queryFn: api.streamKey.get, enabled: !!user });
  const streamsQ = useQuery({
    queryKey: ['streams', 'mine'],
    queryFn: api.streams.mine,
    enabled: !!user
  });
  const [issued, setIssued] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!user || keyQ.isLoading) return <PageSkeleton cards={2} />;
  const info = keyQ.data;
  // Where "Go live" should take you: the live stream, the next one, or a new one.
  const target =
    streamsQ.data?.find((s) => s.status === 'LIVE' || s.status === 'STARTING') ??
    streamsQ.data?.find((s) => s.status === 'OFFLINE');
  const goLiveHref = target ? `/studio/${target.id}` : '/studio/streams/new';

  const rotate = async () => {
    if (
      info?.exists &&
      !(await confirm({
        title: 'Create a new stream key?',
        description:
          'The current key stops working at once. If OBS is streaming with it, the broadcast stops until you paste the new key.',
        confirmLabel: 'Create new key',
        danger: true
      }))
    )
      return;
    setBusy(true);
    try {
      const res = await api.streamKey.rotate();
      setIssued(res.key);
      qc.setQueryData(['stream-key'], {
        exists: res.exists,
        prefix: res.prefix,
        createdAt: res.createdAt,
        rotatedAt: res.rotatedAt
      });
      toast.success(info?.exists ? 'New stream key created' : 'Stream key created');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not create a key');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sl-studio-page">
      <header className="sl-ph">
        <div className="sl-ph-text">
          <h1 className="sl-ph-title">Stream setup</h1>
          <p>
            Go live straight from your browser, or connect OBS and other streaming software with
            your server URL and stream key.
          </p>
        </div>
        <div className="sl-ph-actions">
          <Link href="/docs/going-live" className="sl-btn">
            <BookOpen size={15} /> Going live guide
          </Link>
          <Link href={goLiveHref} className="sl-btn sl-btn-live">
            <MonitorPlay size={15} /> {target ? 'Open stream manager' : 'Create a stream'}
          </Link>
        </div>
      </header>

      <section className="sl-sec" aria-labelledby="setup-how">
        <h2 className="sl-sec-head" id="setup-how">
          <Cable size={16} /> Choose how you go live
        </h2>
        <div className="sl-sec-body sl-cols-2">
          <div className="sl-method">
            <span className="sl-opt-ic">
              <MonitorPlay size={18} />
            </span>
            <b>From your browser</b>
            <small>
              Nothing to install. Camera, microphone and screen sharing, with your camera shown in
              the corner while you share (Chrome and Edge).
            </small>
            <ul>
              <li>
                <Check size={14} /> Best for getting started and quick streams
              </li>
              <li>
                <Check size={14} /> No stream key needed
              </li>
            </ul>
            <Link href={goLiveHref} className="sl-btn sl-btn-sm">
              Open stream manager <ArrowRight size={14} />
            </Link>
          </div>
          <div className="sl-method">
            <span className="sl-opt-ic">
              <Settings2 size={18} />
            </span>
            <b>Streaming software</b>
            <small>
              OBS, Streamlabs, vMix or a hardware encoder. Scenes, overlays, several cameras and
              finer control over quality.
            </small>
            <ul>
              <li>
                <Check size={14} /> Best for produced shows and games
              </li>
              <li>
                <Check size={14} /> Uses the server URL and stream key below
              </li>
            </ul>
            <a href="#setup-key" className="sl-btn sl-btn-sm">
              Server and stream key <ArrowRight size={14} />
            </a>
          </div>
        </div>
      </section>

      <div className="sl-studio-grid">
        <div className="sl-studio-main">
          <section className="sl-sec" aria-labelledby="setup-key" id="setup-key">
            <h2 className="sl-sec-head" id="setup-key-h">
              <KeyRound size={16} /> Server and stream key
            </h2>
            <div className="sl-sec-card sl-keycard">
              <CopyField label="Server URL" value={SERVER_URL} />
              {issued ? (
                <div className="sl-keynew" role="status">
                  <b>
                    <ShieldAlert size={15} /> Copy your new key now
                  </b>
                  <span>
                    For your security it is shown only once. If you lose it, create another one.
                  </span>
                  <CopyField
                    label="Stream key (paste this into OBS)"
                    value={`${user.username}?user=publisher&pass=${issued}`}
                    secret
                  />
                </div>
              ) : info?.exists ? (
                <div className="sl-copyfield">
                  <span className="sl-copyfield-label">Stream key</span>
                  <div className="sl-copyfield-box">
                    <code>
                      {info.prefix}
                      {'•'.repeat(16)}
                    </code>
                    <span className="sl-keyhint">Hidden for your security</span>
                  </div>
                </div>
              ) : (
                <div className="sl-sec-empty">
                  <span className="sl-sec-empty-ic">
                    <KeyRound size={18} />
                  </span>
                  <b>No stream key yet</b>
                  <span>Create one to stream with OBS or other software.</span>
                </div>
              )}
              <div className="sl-keyfoot">
                <span>
                  {info?.exists
                    ? `Created ${fmt(info.createdAt)}${info.rotatedAt ? ` · last changed ${fmt(info.rotatedAt)}` : ''}`
                    : 'Treat your key like a password: anyone with it can stream to your channel.'}
                </span>
                <button
                  type="button"
                  className={`sl-btn sl-btn-sm ${info?.exists ? '' : 'sl-btn-primary'}`}
                  onClick={() => void rotate()}
                  disabled={busy}
                >
                  {info?.exists ? <RefreshCw size={14} /> : <KeyRound size={14} />}
                  {info?.exists ? 'Create new key' : 'Create stream key'}
                </button>
              </div>
            </div>
          </section>

          <section className="sl-sec" aria-labelledby="setup-steps">
            <h2 className="sl-sec-head" id="setup-steps">
              <ListChecks size={16} /> Connect OBS in four steps
            </h2>
            <div className="sl-sec-card">
              <ol className="sl-numsteps">
                {STEPS.map(([title, text], i) => (
                  <li key={title}>
                    <span className="sl-numsteps-n">{i + 1}</span>
                    <span>
                      <b>{title}</b>
                      <small>{text}</small>
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          </section>
        </div>

        <aside className="sl-studio-side">
          <section className="sl-sec" aria-labelledby="setup-enc">
            <h2 className="sl-sec-head" id="setup-enc">
              <Settings2 size={16} /> Recommended settings
            </h2>
            <div className="sl-sec-card">
              <dl className="sl-kv">
                {ENCODER.map(([k, v, hint]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>
                      <b>{v}</b>
                      {hint && <small>{hint}</small>}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          </section>

          <section className="sl-sec" aria-labelledby="setup-trouble">
            <h2 className="sl-sec-head" id="setup-trouble">
              <Wrench size={16} /> Troubleshooting
            </h2>
            <div className="sl-sec-card">
              <ul className="sl-faq">
                {TROUBLE.map(([q, a]) => (
                  <li key={q}>
                    <details>
                      <summary>{q}</summary>
                      <p>{a}</p>
                    </details>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
