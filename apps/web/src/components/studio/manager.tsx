'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  MessageSquare,
  MessageSquareOff,
  Save,
  ShieldCheck,
  Timer,
  UserCheck
} from 'lucide-react';
import { toast } from 'sonner';
import type { ChannelModSettings, StreamDTO } from '@streamline/types';
import { api, ApiError } from '@/lib/api';
import { Menu, MenuItem, MenuLabel, Tip } from '@/components/app/primitives';

const errText = (err: unknown, fallback: string) =>
  err instanceof ApiError ? err.message : fallback;

/** Live microphone level (0–1) from an audio track; its own state, so the page does not re-render. */
export function MicMeter({ track, muted }: { track: MediaStreamTrack | null; muted: boolean }) {
  const [level, setLevel] = useState(0);
  useEffect(() => {
    if (!track || muted || typeof AudioContext === 'undefined') {
      setLevel(0);
      return;
    }
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    ctx.createMediaStreamSource(new MediaStream([track])).connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);
    let raf = 0;
    let last = 0;
    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      if (t - last < 80) return;
      last = t;
      analyser.getByteTimeDomainData(data);
      let peak = 0;
      for (const v of data) peak = Math.max(peak, Math.abs(v - 128));
      setLevel(Math.min(1, peak / 64));
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      void ctx.close();
    };
  }, [track, muted]);
  return (
    <span className={`sl-mgr-meter ${muted ? 'muted' : ''}`} aria-label="Microphone level">
      {Array.from({ length: 12 }, (_, i) => (
        <i key={i} className={level * 12 > i + 0.4 ? 'on' : ''} />
      ))}
    </span>
  );
}

/** Cameras or microphones, refreshed when devices change or permission is granted. */
export function useDeviceList(kind: MediaDeviceKind, refresh: unknown) {
  const [list, setList] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => {
    let alive = true;
    const load = () =>
      navigator.mediaDevices
        ?.enumerateDevices()
        .then((all) => alive && setList(all.filter((d) => d.kind === kind && d.deviceId)))
        .catch(() => undefined);
    load();
    navigator.mediaDevices?.addEventListener('devicechange', load);
    return () => {
      alive = false;
      navigator.mediaDevices?.removeEventListener('devicechange', load);
    };
  }, [kind, refresh]);
  return list;
}

/** Keeps the last `max` values of something that changes over time (for small live charts). */
export function useHistory(value: number | null | undefined, active: boolean, max: number) {
  const [values, setValues] = useState<number[]>([]);
  const prev = useRef<number | null>(null);
  useEffect(() => {
    if (!active) {
      prev.current = null;
      return;
    }
    if (value == null) return;
    prev.current = value;
    setValues((v) => [...v.slice(-(max - 1)), value]);
  }, [value, active, max]);
  useEffect(() => {
    if (!active) setValues([]);
  }, [active]);
  return values;
}

/** Title and category, editable without leaving the stream manager (also while live). */
export function QuickEdit({
  stream,
  onSaved
}: {
  stream: StreamDTO;
  onSaved: (s: StreamDTO) => void;
}) {
  const [title, setTitle] = useState(stream.title);
  const [categoryId, setCategoryId] = useState(stream.category?.id ?? '');
  const [busy, setBusy] = useState(false);
  const { data: categories = [] } = useQuery({
    queryKey: ['categories'],
    queryFn: api.streams.categories,
    staleTime: 300_000
  });
  // A save elsewhere (or the poll) changed the stream: follow it unless editing.
  const dirty = title.trim() !== stream.title || categoryId !== (stream.category?.id ?? '');
  useEffect(() => {
    if (busy) return;
    setTitle(stream.title);
    setCategoryId(stream.category?.id ?? '');
    // Only when the saved values change.
  }, [stream.title, stream.category?.id]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !dirty) return;
    setBusy(true);
    try {
      const s = await api.streams.update(stream.id, {
        title: title.trim(),
        categoryId: categoryId || null
      });
      onSaved(s);
      toast.success('Stream updated');
    } catch (err) {
      toast.error(errText(err, 'Could not save'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="sl-mgr-quick" onSubmit={submit}>
      <label className="sl-mgr-quick-title">
        <span>Title</span>
        <input
          className="sl-input"
          value={title}
          maxLength={100}
          onChange={(e) => setTitle(e.target.value)}
          aria-label="Stream title"
        />
      </label>
      <label className="sl-mgr-quick-cat">
        <span>Category</span>
        <select
          className="sl-input"
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          aria-label="Category"
        >
          <option value="">None</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <button
        type="submit"
        className="sl-btn sl-btn-primary"
        disabled={busy || !dirty || !title.trim()}
      >
        <Save size={15} />
        {busy ? 'Saving…' : 'Save'}
      </button>
    </form>
  );
}

const SLOW = [0, 3, 10, 30, 60];

/** The chat settings creators change most during a stream, as one row above the chat. */
export function ChatControls() {
  const qc = useQueryClient();
  const { data: s } = useQuery({
    queryKey: ['moderation', 'settings'],
    queryFn: () => api.moderation.settings()
  });
  const [saving, setSaving] = useState<string | null>(null);
  if (!s) return <div className="sl-mgr-chatctl" aria-hidden="true" />;
  const save = async (
    what: string,
    patch: Partial<ChannelModSettings>,
    done: string,
    shield?: boolean
  ) => {
    setSaving(what);
    try {
      const next =
        shield === undefined
          ? await api.moderation.updateSettings(patch)
          : await api.moderation.setShield(shield);
      qc.setQueryData(['moderation', 'settings'], next);
      toast.success(done);
    } catch (err) {
      toast.error(errText(err, 'Could not change the chat setting'));
    } finally {
      setSaving(null);
    }
  };
  const slowOptions = SLOW.includes(s.slowModeSeconds) ? SLOW : [...SLOW, s.slowModeSeconds];
  return (
    <div className="sl-mgr-chatctl" role="group" aria-label="Chat controls">
      <Tip label={s.chatEnabled ? 'Turn chat off for everyone' : 'Turn chat back on'}>
        <button
          type="button"
          className={!s.chatEnabled ? 'on warn' : ''}
          aria-pressed={!s.chatEnabled}
          disabled={saving === 'chat'}
          onClick={() =>
            void save(
              'chat',
              { chatEnabled: !s.chatEnabled },
              s.chatEnabled ? 'Chat turned off' : 'Chat turned on'
            )
          }
        >
          {s.chatEnabled ? <MessageSquare size={16} /> : <MessageSquareOff size={16} />}
          <span>
            <b>Chat</b>
            <small>{s.chatEnabled ? 'On' : 'Off'}</small>
          </span>
        </button>
      </Tip>
      <Menu
        align="start"
        width={200}
        trigger={
          <button
            type="button"
            className={s.slowModeSeconds ? 'on' : ''}
            disabled={saving === 'slow'}
            aria-label="Slow mode"
          >
            <Timer size={16} />
            <span>
              <b>Slow mode</b>
              <small>{s.slowModeSeconds ? `${s.slowModeSeconds} s` : 'Off'}</small>
            </span>
          </button>
        }
      >
        <MenuLabel>One message every…</MenuLabel>
        {slowOptions.map((v) => (
          <MenuItem
            key={v}
            icon={v === s.slowModeSeconds ? <Check size={15} /> : <span style={{ width: 15 }} />}
            onSelect={() =>
              void save(
                'slow',
                { slowModeSeconds: v },
                v ? `Slow mode: one message every ${v} s` : 'Slow mode off'
              )
            }
          >
            {v ? `${v} seconds` : 'Off'}
          </MenuItem>
        ))}
      </Menu>
      <Tip label={s.followersOnly ? 'Let everyone chat' : 'Only followers can chat'}>
        <button
          type="button"
          className={s.followersOnly ? 'on' : ''}
          aria-pressed={s.followersOnly}
          disabled={saving === 'followers'}
          onClick={() =>
            void save(
              'followers',
              { followersOnly: !s.followersOnly },
              s.followersOnly ? 'Everyone can chat' : 'Followers-only chat'
            )
          }
        >
          <UserCheck size={16} />
          <span>
            <b>Followers</b>
            <small>{s.followersOnly ? 'Only' : 'Everyone'}</small>
          </span>
        </button>
      </Tip>
      <Tip label="Applies your strictest chat settings at once, for raids and spam">
        <button
          type="button"
          className={s.shieldMode ? 'on warn' : ''}
          aria-pressed={s.shieldMode}
          disabled={saving === 'shield'}
          onClick={() =>
            void save(
              'shield',
              {},
              s.shieldMode ? 'Shield Mode off' : 'Shield Mode on: your strictest settings apply',
              !s.shieldMode
            )
          }
        >
          <ShieldCheck size={16} />
          <span>
            <b>Shield</b>
            <small>{s.shieldMode ? 'On' : 'Off'}</small>
          </span>
        </button>
      </Tip>
    </div>
  );
}
