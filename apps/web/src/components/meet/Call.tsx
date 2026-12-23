'use client';

import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode
} from 'react';
import {
  RoomAudioRenderer,
  StartAudio,
  VideoTrack,
  isTrackReference,
  useChat,
  useConnectionQualityIndicator,
  useConnectionState,
  useDataChannel,
  useIsMuted,
  useIsSpeaking,
  useLocalParticipant,
  useLocalParticipantPermissions,
  useMediaDeviceSelect,
  useParticipants,
  useRoomContext,
  useSpeakingParticipants,
  useTracks,
  type TrackReferenceOrPlaceholder
} from '@livekit/components-react';
import {
  ConnectionQuality,
  ConnectionState,
  RoomEvent,
  Track,
  type Participant
} from 'livekit-client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  ChevronUp,
  Clock,
  Copy,
  Crown,
  EllipsisVertical,
  Expand,
  Hand,
  Info,
  Keyboard,
  LayoutGrid,
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  Minimize,
  MonitorUp,
  MonitorX,
  PhoneOff,
  Pin,
  PinOff,
  SendHorizontal,
  Settings,
  Share2,
  ShieldCheck,
  Smile,
  Sparkles,
  UserMinus,
  UserRoundX,
  Users,
  Video,
  VideoOff,
  X
} from 'lucide-react';
import { toast } from 'sonner';
import type { MeetingDTO, MeetingJoinRequestDTO } from '@streamline/types';
import { api, ApiError } from '@/lib/api';
import { gridColumns, meetingLink } from '@/lib/meetings';
import { Avatar } from '@/components/app/ui';
import { StreamlineSymbol } from '@/components/Logo';
import { ShareDialog, copyText } from './MeetingDialogs';
import { loadChoices, saveChoices } from './PreJoin';
import {
  Menu,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  Modal,
  Tip,
  useConfirm
} from '@/components/app/primitives';

/* ---------------- helpers ---------------- */

interface PersonMeta {
  username: string;
  avatarUrl: string | null;
  host: boolean;
}

function metaOf(p: Participant): PersonMeta {
  try {
    const m = JSON.parse(p.metadata || '{}');
    return {
      username: typeof m.username === 'string' ? m.username : p.identity,
      avatarUrl: typeof m.avatarUrl === 'string' ? m.avatarUrl : null,
      host: m.host === true
    };
  } catch {
    return { username: p.identity, avatarUrl: null, host: false };
  }
}

const nameOf = (p: Participant) => p.name || metaOf(p).username;

const errText = (err: unknown, fallback: string) =>
  err instanceof ApiError ? err.message : fallback;

/** TrackSource.SCREEN_SHARE in the LiveKit protocol. An empty list allows every source. */
const SOURCE_SCREEN_SHARE = 3;

const isTyping = (e: KeyboardEvent) =>
  /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement)?.tagName ?? '') ||
  (e.target as HTMLElement)?.isContentEditable;

function useElapsed(since: string) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.floor((now - new Date(since).getTime()) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

function useWide() {
  const [wide, setWide] = useState(true);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 760px)');
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return wide;
}

function useFullscreen() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const sync = () => setOn(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  const toggle = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => undefined);
  };
  return { on, toggle };
}

/* ---------------- reactions (data messages, never stored) ---------------- */

const REACTIONS = ['👍', '👏', '😂', '❤️', '🎉', '😮'];

interface FloatingReaction {
  id: number;
  emoji: string;
  name: string;
  left: number;
}

function useReactions() {
  const [items, setItems] = useState<FloatingReaction[]>([]);
  const seq = useRef(0);
  const show = useCallback((emoji: string, name: string) => {
    const id = ++seq.current;
    setItems((list) => [...list.slice(-20), { id, emoji, name, left: 8 + Math.random() * 30 }]);
    setTimeout(() => setItems((list) => list.filter((r) => r.id !== id)), 3200);
  }, []);
  const decoder = useMemo(() => new TextDecoder(), []);
  const { send } = useDataChannel('reactions', (msg) => {
    const emoji = decoder.decode(msg.payload);
    if (REACTIONS.includes(emoji)) show(emoji, msg.from ? nameOf(msg.from) : 'Someone');
  });
  const react = useCallback(
    (emoji: string) => {
      show(emoji, 'You');
      void send(new TextEncoder().encode(emoji), { reliable: false });
    },
    [send, show]
  );
  return { items, react };
}

/* ---------------- raised hands (data messages, never stored) ---------------- */

type Hands = Map<string, number>;

/**
 * Raise and lower hands over the "hand" data topic: "1" raised, "0" lowered, "lower" sent
 * by the host to one person. People who join later get the current state from each person
 * with a raised hand.
 */
function useHands() {
  const room = useRoomContext();
  const [hands, setHands] = useState<Hands>(() => new Map());
  const handsRef = useRef(hands);
  handsRef.current = hands;
  const mine = useRef(false);
  const decoder = useMemo(() => new TextDecoder(), []);
  const encode = (s: string) => new TextEncoder().encode(s);

  const setFor = useCallback((identity: string, up: boolean) => {
    setHands((m) => {
      if (up === m.has(identity)) return m;
      const next = new Map(m);
      if (up) next.set(identity, Date.now());
      else next.delete(identity);
      return next;
    });
  }, []);

  const { send } = useDataChannel('hand', (msg) => {
    const text = decoder.decode(msg.payload);
    if (text === 'lower') {
      if (!mine.current) return;
      mine.current = false;
      setFor(room.localParticipant.identity, false);
      void send(encode('0'), { reliable: true });
      toast('The host lowered your hand');
      return;
    }
    const from = msg.from;
    if (!from) return;
    if (text === '1' && !handsRef.current.has(from.identity))
      toast(`${nameOf(from)} raised their hand`);
    setFor(from.identity, text === '1');
  });

  // Late joiners learn about hands that are already up; leavers drop theirs.
  useEffect(() => {
    const joined = (p: Participant) => {
      if (mine.current)
        void send(encode('1'), { reliable: true, destinationIdentities: [p.identity] });
    };
    const left = (p: Participant) => setFor(p.identity, false);
    room.on(RoomEvent.ParticipantConnected, joined);
    room.on(RoomEvent.ParticipantDisconnected, left);
    return () => {
      room.off(RoomEvent.ParticipantConnected, joined);
      room.off(RoomEvent.ParticipantDisconnected, left);
    };
  }, [room, send, setFor]);

  const toggleMine = useCallback(() => {
    const up = !mine.current;
    mine.current = up;
    setFor(room.localParticipant.identity, up);
    void send(encode(up ? '1' : '0'), { reliable: true });
  }, [room, send, setFor]);

  const lowerFor = useCallback(
    (identity: string) => {
      if (identity === room.localParticipant.identity) {
        if (mine.current) toggleMine();
        return;
      }
      setFor(identity, false);
      void send(encode('lower'), { reliable: true, destinationIdentities: [identity] });
    },
    [room, send, setFor, toggleMine]
  );

  return {
    hands,
    mineUp: hands.has(room.localParticipant.identity),
    toggleMine,
    lowerFor
  };
}

/* ---------------- small pieces ---------------- */

function QualityBars({ participant }: { participant: Participant }) {
  const { quality } = useConnectionQualityIndicator({ participant });
  const level =
    quality === ConnectionQuality.Excellent
      ? 3
      : quality === ConnectionQuality.Good
        ? 2
        : quality === ConnectionQuality.Poor
          ? 1
          : quality === ConnectionQuality.Lost
            ? 0
            : -1;
  if (level < 0) return null;
  const label = ['Connection lost', 'Poor connection', 'Good connection', 'Excellent connection'][
    level
  ];
  return (
    <span className={`sl-call-quality q${level}`} title={label} aria-label={label}>
      <i />
      <i />
      <i />
    </span>
  );
}

function linkify(text: string): ReactNode[] {
  return text.split(/(https?:\/\/[^\s]+)/g).map((part, i) =>
    /^https?:\/\//.test(part) ? (
      <a key={i} href={part} target="_blank" rel="noopener noreferrer">
        {part}
      </a>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    )
  );
}

/* ---------------- tiles ---------------- */

function Tile({
  trackRef,
  meeting,
  pinned,
  onPin,
  hostActions,
  hand,
  mirrorSelf,
  onLowerHand
}: {
  trackRef: TrackReferenceOrPlaceholder;
  meeting: MeetingDTO;
  pinned: boolean;
  onPin: () => void;
  hostActions: boolean;
  hand: boolean;
  mirrorSelf: boolean;
  onLowerHand: (identity: string) => void;
}) {
  const p = trackRef.participant;
  const meta = metaOf(p);
  const speaking = useIsSpeaking(p);
  const micMuted = useIsMuted({ participant: p, source: Track.Source.Microphone });
  const screen = trackRef.source === Track.Source.ScreenShare;
  const videoMuted = useIsMuted(trackRef);
  const showVideo = isTrackReference(trackRef) && !videoMuted;
  const name = nameOf(p);
  const isMe = p.isLocal;

  return (
    <div
      className={`sl-call-tile ${speaking && !screen ? 'speaking' : ''} ${screen ? 'screen' : ''} ${hand && !screen ? 'hand' : ''}`}
    >
      {showVideo ? (
        <VideoTrack
          trackRef={trackRef}
          className={isMe && !screen && mirrorSelf ? 'sl-meet-mirror' : undefined}
        />
      ) : (
        <div className="sl-call-tile-off">
          <Avatar name={meta.username} src={meta.avatarUrl} size={72} />
        </div>
      )}
      <div className="sl-call-tile-top">
        {hand && !screen ? (
          <span className="sl-call-hand-badge">
            <Hand size={13} /> Hand raised
          </span>
        ) : (
          <span />
        )}
        {!screen && <QualityBars participant={p} />}
      </div>
      <span className="sl-call-tile-name">
        {!screen && (micMuted ? <MicOff size={13} className="muted" /> : <Mic size={13} />)}
        {screen && <MonitorUp size={13} />}
        {meta.host && !screen && <Crown size={12} className="host" aria-label="Host" />}
        {screen ? `${isMe ? 'You are' : `${name} is`} presenting` : isMe ? `${name} (you)` : name}
      </span>
      <div className="sl-call-tile-tools">
        <Tip label={pinned ? 'Unpin' : 'Pin to the main view'}>
          <button
            type="button"
            className="sl-call-tile-btn"
            onClick={onPin}
            aria-label={pinned ? 'Unpin' : `Pin ${name}`}
          >
            {pinned ? <PinOff size={15} /> : <Pin size={15} />}
          </button>
        </Tip>
        {hostActions && !isMe && !screen && (
          <HostMenu meeting={meeting} participant={p} hand={hand} onLowerHand={onLowerHand} />
        )}
      </div>
    </div>
  );
}

function HostMenu({
  meeting,
  participant,
  hand,
  onLowerHand
}: {
  meeting: MeetingDTO;
  participant: Participant;
  hand: boolean;
  onLowerHand: (identity: string) => void;
}) {
  const confirm = useConfirm();
  const name = nameOf(participant);
  const mute = async () => {
    try {
      const muted = await api.meetings.mute(meeting.code, participant.identity);
      toast(muted ? `${name} is muted` : `${name}'s microphone was already off`);
    } catch (err) {
      toast.error(errText(err, 'Could not mute'));
    }
  };
  const remove = async () => {
    const ok = await confirm({
      title: `Remove ${name}?`,
      description: 'They are disconnected and cannot join this meeting again.',
      confirmLabel: 'Remove',
      danger: true
    });
    if (!ok) return;
    try {
      await api.meetings.remove(meeting.code, participant.identity);
      toast(`${name} was removed`);
    } catch (err) {
      toast.error(errText(err, 'Could not remove'));
    }
  };
  return (
    <Menu
      align="end"
      width={210}
      trigger={
        <button type="button" className="sl-call-tile-btn" aria-label={`Actions for ${name}`}>
          <EllipsisVertical size={15} />
        </button>
      }
    >
      <MenuLabel>{name}</MenuLabel>
      <MenuItem icon={<MicOff size={15} />} onSelect={mute}>
        Mute microphone
      </MenuItem>
      {hand && (
        <MenuItem icon={<Hand size={15} />} onSelect={() => onLowerHand(participant.identity)}>
          Lower hand
        </MenuItem>
      )}
      <MenuSeparator />
      <MenuItem icon={<UserMinus size={15} />} onSelect={remove} danger>
        Remove from meeting
      </MenuItem>
    </Menu>
  );
}

/* ---------------- stage ---------------- */

export type Layout = 'auto' | 'grid' | 'speaker';

interface ViewOptions {
  layout: Layout;
  hideSelf: boolean;
  videoOnly: boolean;
  mirrorSelf: boolean;
}

function Stage({
  meeting,
  isHost,
  view,
  hands,
  onLowerHand
}: {
  meeting: MeetingDTO;
  isHost: boolean;
  view: ViewOptions;
  hands: Hands;
  onLowerHand: (identity: string) => void;
}) {
  const wide = useWide();
  const [pinnedKey, setPinnedKey] = useState<string | null>(null);
  // Grid tiles stay 16:9: size them from the space available.
  const boxRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) =>
      setBox({ w: e.contentRect.width, h: e.contentRect.height })
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const tracks = useTracks(
    [
      { source: Track.Source.Camera, withPlaceholder: true },
      { source: Track.Source.ScreenShare, withPlaceholder: false }
    ],
    { onlySubscribed: false }
  );
  const keyOf = (t: TrackReferenceOrPlaceholder) => `${t.participant.identity}:${t.source}`;

  // Speaker view follows whoever spoke last (other people first), and stays on them.
  const speakingNow = useSpeakingParticipants();
  const [lastSpeaker, setLastSpeaker] = useState<string | null>(null);
  useEffect(() => {
    const pick = speakingNow.find((p) => !p.isLocal) ?? speakingNow[0];
    if (pick) setLastSpeaker(pick.identity);
  }, [speakingNow]);

  const screens = tracks.filter((t) => t.source === Track.Source.ScreenShare);
  let cameras = tracks.filter((t) => t.source === Track.Source.Camera);
  if (view.hideSelf && cameras.length > 1) cameras = cameras.filter((t) => !t.participant.isLocal);
  if (view.videoOnly) {
    const withVideo = cameras.filter((t) => isTrackReference(t) && !t.publication.isMuted);
    if (withVideo.length > 0) cameras = withVideo;
  }
  const visible = [...screens, ...cameras];

  const pinned = pinnedKey ? visible.find((t) => keyOf(t) === pinnedKey) : undefined;
  const speakerTile =
    cameras.find((t) => t.participant.identity === lastSpeaker) ??
    cameras.find((t) => !t.participant.isLocal) ??
    cameras[0];
  const focus =
    pinned ??
    (view.layout === 'grid'
      ? undefined
      : (screens[0] ??
        (view.layout === 'speaker' && cameras.length > 1 ? speakerTile : undefined)));
  const rest = focus ? visible.filter((t) => keyOf(t) !== keyOf(focus)) : visible;

  const tile = (t: TrackReferenceOrPlaceholder) => (
    <Tile
      key={keyOf(t)}
      trackRef={t}
      meeting={meeting}
      pinned={pinnedKey === keyOf(t)}
      onPin={() => setPinnedKey((k) => (k === keyOf(t) ? null : keyOf(t)))}
      hostActions={isHost}
      hand={hands.has(t.participant.identity)}
      mirrorSelf={view.mirrorSelf}
      onLowerHand={onLowerHand}
    />
  );

  const cols = gridColumns(rest.length, wide);
  const rows = Math.max(1, Math.ceil(rest.length / cols));
  const GAP = 10;
  const tileW = Math.max(
    0,
    Math.floor(
      Math.min((box.w - GAP * (cols - 1)) / cols, ((box.h - GAP * (rows - 1)) / rows) * (16 / 9))
    )
  );
  return (
    <div className="sl-call-stage-box" ref={boxRef}>
      {focus ? (
        <div className="sl-call-stage spotlight">
          <div className="sl-call-focus">{tile(focus)}</div>
          {rest.length > 0 && <div className="sl-call-strip">{rest.map(tile)}</div>}
        </div>
      ) : (
        <div
          className="sl-call-stage grid"
          style={{ gridTemplateColumns: `repeat(${cols}, ${tileW || 1}px)` }}
          data-count={rest.length}
        >
          {rest.map(tile)}
        </div>
      )}
    </div>
  );
}

/* ---------------- side panel ---------------- */

type Panel = 'people' | 'chat' | 'info' | null;

function SwitchRow({
  label,
  hint,
  checked,
  onChange
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="sl-lobby-switch">
      <span className="sl-lobby-switch-text">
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

function PeoplePanel({
  meeting,
  isHost,
  requests,
  hands,
  onLowerHand,
  onMeeting
}: {
  meeting: MeetingDTO;
  isHost: boolean;
  requests: MeetingJoinRequestDTO[];
  hands: Hands;
  onLowerHand: (identity: string) => void;
  onMeeting: (m: MeetingDTO) => void;
}) {
  const participants = useParticipants();
  const qc = useQueryClient();
  const [filter, setFilter] = useState('');
  const refreshRequests = () =>
    qc.invalidateQueries({ queryKey: ['meeting', meeting.code, 'requests'] });

  const answer = async (userId: string, admit: boolean) => {
    try {
      await api.meetings.answer(meeting.code, userId, admit);
    } catch (err) {
      toast.error(errText(err, 'Could not answer'));
    }
    refreshRequests();
  };
  const admitAll = async () => {
    try {
      await api.meetings.admitAll(meeting.code);
    } catch (err) {
      toast.error(errText(err, 'Could not admit'));
    }
    refreshRequests();
  };
  const setting = async (
    patch: Partial<Pick<MeetingDTO, 'waitingRoom' | 'locked' | 'guestsCanShareScreen'>>
  ) => {
    try {
      onMeeting(await api.meetings.update(meeting.code, patch));
    } catch (err) {
      toast.error(errText(err, 'Could not change the setting'));
    }
  };
  const muteEveryone = async () => {
    const targets = participants.filter((p) => !p.isLocal && p.isMicrophoneEnabled);
    if (targets.length === 0) {
      toast('Everyone is already muted');
      return;
    }
    const results = await Promise.allSettled(
      targets.map((p) => api.meetings.mute(meeting.code, p.identity))
    );
    const failed = results.filter((r) => r.status === 'rejected').length;
    if (failed) toast.error(`Could not mute ${failed} ${failed === 1 ? 'person' : 'people'}`);
    else toast(`Muted ${targets.length} ${targets.length === 1 ? 'person' : 'people'}`);
  };

  // Raised hands first (in the order they went up), then the host, then everyone else.
  const q = filter.trim().toLowerCase();
  const sorted = [...participants]
    .filter((p) => !q || nameOf(p).toLowerCase().includes(q) || metaOf(p).username.includes(q))
    .sort((a, b) => {
      const ha = hands.get(a.identity) ?? Infinity;
      const hb = hands.get(b.identity) ?? Infinity;
      if (ha !== hb) return ha - hb;
      return Number(metaOf(b).host) - Number(metaOf(a).host);
    });
  const raisedCount = participants.filter((p) => hands.has(p.identity)).length;

  return (
    <div className="sl-call-panel-body">
      {isHost && requests.length > 0 && (
        <section className="sl-sec">
          <h3 className="sl-sec-head">
            <span className="sl-lobby-asking-dot" /> Waiting to join
            <span className="sl-sec-count">{requests.length}</span>
            {requests.length > 1 && (
              <button
                type="button"
                className="sl-btn sl-btn-sm sl-lobby-admit-all"
                onClick={admitAll}
              >
                Admit all
              </button>
            )}
          </h3>
          <div className="sl-sec-card">
            {requests.map((r) => (
              <div key={r.user.id} className="sl-rowlist-item">
                <Avatar name={r.user.username} src={r.user.avatarUrl} size={30} />
                <span className="sl-rowlist-body">
                  <b>{r.user.displayName || r.user.username}</b>
                  <small>@{r.user.username}</small>
                </span>
                <button
                  type="button"
                  className="sl-btn sl-btn-sm"
                  onClick={() => answer(r.user.id, false)}
                >
                  Deny
                </button>
                <button
                  type="button"
                  className="sl-btn sl-btn-sm sl-btn-primary"
                  onClick={() => answer(r.user.id, true)}
                >
                  Admit
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="sl-sec">
        <h3 className="sl-sec-head">
          <Users size={16} /> In the call
          <span className="sl-sec-count">{participants.length}</span>
          {raisedCount > 0 && (
            <span className="sl-call-raised-count">
              <Hand size={13} /> {raisedCount}
            </span>
          )}
        </h3>
        {participants.length > 5 && (
          <label className="sl-call-filter">
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Find someone"
              aria-label="Find someone in the call"
            />
          </label>
        )}
        <div className="sl-sec-card">
          {sorted.map((p) => (
            <PersonRow
              key={p.identity}
              p={p}
              meeting={meeting}
              isHost={isHost}
              hand={hands.has(p.identity)}
              onLowerHand={onLowerHand}
            />
          ))}
          {sorted.length === 0 && <p className="sl-call-empty">Nobody matches “{filter}”</p>}
        </div>
        {isHost && participants.length > 1 && (
          <div className="sl-call-host-actions">
            <button type="button" className="sl-btn sl-btn-sm" onClick={() => void muteEveryone()}>
              <MicOff size={14} /> Mute everyone
            </button>
            {raisedCount > 0 && (
              <button
                type="button"
                className="sl-btn sl-btn-sm"
                onClick={() =>
                  participants.forEach((p) => hands.has(p.identity) && onLowerHand(p.identity))
                }
              >
                <Hand size={14} /> Lower all hands
              </button>
            )}
          </div>
        )}
      </section>

      {isHost && (
        <section className="sl-sec">
          <h3 className="sl-sec-head">
            <ShieldCheck size={16} /> Host controls
          </h3>
          <div className="sl-sec-card">
            <SwitchRow
              label="Waiting room"
              hint="New people ask to join"
              checked={meeting.waitingRoom}
              onChange={(v) => setting({ waitingRoom: v })}
            />
            <SwitchRow
              label="Lock meeting"
              hint="Nobody new can join or ask"
              checked={meeting.locked}
              onChange={(v) => setting({ locked: v })}
            />
            <SwitchRow
              label="Everyone can present"
              hint="Off: only you can share your screen"
              checked={meeting.guestsCanShareScreen}
              onChange={(v) => setting({ guestsCanShareScreen: v })}
            />
          </div>
        </section>
      )}
    </div>
  );
}

function PersonRow({
  p,
  meeting,
  isHost,
  hand,
  onLowerHand
}: {
  p: Participant;
  meeting: MeetingDTO;
  isHost: boolean;
  hand: boolean;
  onLowerHand: (identity: string) => void;
}) {
  const meta = metaOf(p);
  const micMuted = useIsMuted({ participant: p, source: Track.Source.Microphone });
  const camMuted = useIsMuted({ participant: p, source: Track.Source.Camera });
  const speaking = useIsSpeaking(p);
  return (
    <div className={`sl-rowlist-item sl-call-person ${speaking ? 'speaking' : ''}`}>
      <Avatar name={meta.username} src={meta.avatarUrl} size={30} />
      <span className="sl-rowlist-body">
        <b>
          {nameOf(p)}
          {p.isLocal && ' (you)'}
        </b>
        <small>{meta.host ? 'Host' : `@${meta.username}`}</small>
      </span>
      <span className="sl-call-person-state">
        {hand && (
          <span className="sl-call-hand-mini" title="Hand raised">
            <Hand size={14} />
          </span>
        )}
        {camMuted ? <VideoOff size={15} className="muted" /> : <Video size={15} />}
        {micMuted ? <MicOff size={15} className="muted" /> : <Mic size={15} />}
      </span>
      {isHost && !p.isLocal && (
        <HostMenu meeting={meeting} participant={p} hand={hand} onLowerHand={onLowerHand} />
      )}
    </div>
  );
}

function ChatPanel({ chat }: { chat: ReturnType<typeof useChat> }) {
  const [text, setText] = useState('');
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [chat.chatMessages.length]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const msg = text.trim();
    if (!msg) return;
    setText('');
    try {
      await chat.send(msg);
    } catch {
      toast.error('Message not sent');
      setText(msg);
    }
  };
  return (
    <div className="sl-call-chat">
      <div className="sl-call-chat-list" ref={list}>
        <p className="sl-call-chat-note">
          <ShieldCheck size={14} /> Only people in the call now see these messages. They are not
          saved.
        </p>
        {chat.chatMessages.length === 0 && (
          <div className="sl-sec-empty">
            <span className="sl-sec-empty-ic">
              <MessageSquare size={18} />
            </span>
            <b>No messages yet</b>
            <span>Say hello, or share a link with everyone.</span>
          </div>
        )}
        {chat.chatMessages.map((m, i) => {
          const me = !!m.from?.isLocal;
          const prev = chat.chatMessages[i - 1];
          // Messages from the same person within 3 minutes share one header.
          const grouped =
            !!prev &&
            prev.from?.identity === m.from?.identity &&
            m.timestamp - prev.timestamp < 180_000;
          const meta = m.from ? metaOf(m.from) : null;
          return (
            <div key={m.id} className={`sl-call-msg ${me ? 'me' : ''} ${grouped ? 'grouped' : ''}`}>
              {!grouped && (
                <span className="sl-call-msg-head">
                  {!me && meta && <Avatar name={meta.username} src={meta.avatarUrl} size={20} />}
                  <b>{me ? 'You' : m.from ? nameOf(m.from) : 'Someone'}</b>
                  <time>
                    {new Date(m.timestamp).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit'
                    })}
                  </time>
                </span>
              )}
              <span className="sl-call-msg-text">{linkify(m.message)}</span>
            </div>
          );
        })}
      </div>
      <form className="sl-call-chat-input" onSubmit={submit}>
        <input
          value={text}
          maxLength={1000}
          onChange={(e) => setText(e.target.value)}
          placeholder="Send a message to everyone"
          aria-label="Message"
        />
        <button
          type="submit"
          className="sl-btn sl-btn-sm sl-btn-primary"
          disabled={!text.trim() || chat.isSending}
          aria-label="Send"
        >
          <SendHorizontal size={15} />
        </button>
      </form>
    </div>
  );
}

function InfoPanel({
  meeting,
  elapsed,
  onShare
}: {
  meeting: MeetingDTO;
  elapsed: string;
  onShare: () => void;
}) {
  const { localParticipant } = useLocalParticipant();
  const link = meetingLink(meeting.code);
  const host = meeting.isHost ? 'You' : meeting.host.displayName || meeting.host.username;
  return (
    <div className="sl-call-panel-body">
      <section className="sl-sec">
        <h3 className="sl-sec-head">
          <Info size={16} /> About this meeting
        </h3>
        <div className="sl-sec-card sl-call-info">
          <b className="sl-call-info-title">{meeting.title}</b>
          {meeting.description && <p>{meeting.description}</p>}
          <dl>
            <div>
              <dt>Host</dt>
              <dd>{host}</dd>
            </div>
            <div>
              <dt>Running for</dt>
              <dd>{elapsed}</dd>
            </div>
            <div>
              <dt>Joining</dt>
              <dd>{meeting.waitingRoom ? 'The host lets people in' : 'Anyone with the link'}</dd>
            </div>
            <div>
              <dt>Presenting</dt>
              <dd>{meeting.guestsCanShareScreen ? 'Everyone can present' : 'Only the host'}</dd>
            </div>
            <div>
              <dt>Your connection</dt>
              <dd>
                <QualityBars participant={localParticipant} />
              </dd>
            </div>
          </dl>
        </div>
      </section>
      <section className="sl-sec">
        <h3 className="sl-sec-head">
          <Share2 size={16} /> Invite people
        </h3>
        <div className="sl-sec-card sl-lobby-invite">
          <div className="sl-lobby-link">
            <input
              value={link}
              readOnly
              onFocus={(e) => e.currentTarget.select()}
              aria-label="Invite link"
            />
            <button type="button" className="sl-btn sl-btn-sm" onClick={() => void copyText(link)}>
              <Copy size={14} /> Copy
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
                onClick={() =>
                  void copyText(
                    `Join my StreamLine meeting: ${meeting.title}\n${link}\nMeeting code: ${meeting.code}`,
                    'Invitation copied'
                  )
                }
              >
                <Copy size={14} /> Copy invitation
              </button>
              <Tip label="More ways to share">
                <button
                  type="button"
                  className="sl-btn sl-btn-sm"
                  onClick={onShare}
                  aria-label="More ways to share"
                >
                  <Share2 size={14} />
                </button>
              </Tip>
            </span>
          </div>
        </div>
      </section>
      <p className="sl-lobby-note">
        <ShieldCheck size={14} /> Nothing is recorded. Chat disappears when the call ends.
      </p>
    </div>
  );
}

/* ---------------- dialogs ---------------- */

function DeviceField({ kind, label }: { kind: MediaDeviceKind; label: string }) {
  const room = useRoomContext();
  const { devices, activeDeviceId, setActiveMediaDevice } = useMediaDeviceSelect({ kind, room });
  const id = `call-dev-${kind}`;
  return (
    <div className="sl-field">
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        className="sl-input"
        value={activeDeviceId}
        disabled={devices.length === 0}
        onChange={(e) =>
          setActiveMediaDevice(e.target.value).catch(() => toast.error('Could not switch device'))
        }
      >
        {devices.length === 0 && <option value="">Not available in this browser</option>}
        {devices.map((d, i) => (
          <option key={d.deviceId} value={d.deviceId}>
            {d.label || `${label} ${i + 1}`}
          </option>
        ))}
      </select>
    </div>
  );
}

function SettingsDialog({
  open,
  onOpenChange,
  view,
  onView
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  view: ViewOptions;
  onView: (patch: Partial<ViewOptions>) => void;
}) {
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Settings"
      description="Devices and how the call looks for you."
      width={500}
    >
      <div className="sl-call-settings">
        <DeviceField kind="audioinput" label="Microphone" />
        <DeviceField kind="videoinput" label="Camera" />
        <DeviceField kind="audiooutput" label="Speaker" />
        <div className="sl-sec-card">
          <SwitchRow
            label="Mirror my video"
            hint="Only changes how you see yourself"
            checked={view.mirrorSelf}
            onChange={(v) => onView({ mirrorSelf: v })}
          />
          <SwitchRow
            label="Hide my own tile"
            hint="Others still see you"
            checked={view.hideSelf}
            onChange={(v) => onView({ hideSelf: v })}
          />
          <SwitchRow
            label="Only show people with video"
            hint="Hide tiles of people whose camera is off"
            checked={view.videoOnly}
            onChange={(v) => onView({ videoOnly: v })}
          />
        </div>
      </div>
    </Modal>
  );
}

const SHORTCUTS: [string, string][] = [
  ['⌘ D', 'Turn microphone on or off'],
  ['⌘ E', 'Turn camera on or off'],
  ['⌘ ⇧ H', 'Raise or lower your hand'],
  ['⌘ ⇧ C', 'Open or close chat'],
  ['⌘ ⇧ P', 'Open or close people'],
  ['?', 'Show these shortcuts']
];

function ShortcutsDialog({
  open,
  onOpenChange
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Keyboard shortcuts"
      description="On Windows and Linux, use Ctrl instead of ⌘."
      width={460}
    >
      <ul className="sl-call-keys">
        {SHORTCUTS.map(([k, what]) => (
          <li key={k}>
            <span>{what}</span>
            <kbd>{k}</kbd>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

/* ---------------- controls ---------------- */

function DeviceMenu({ kind, label }: { kind: MediaDeviceKind; label: string }) {
  const room = useRoomContext();
  const { devices, activeDeviceId, setActiveMediaDevice } = useMediaDeviceSelect({ kind, room });
  if (devices.length === 0) return null;
  return (
    <Menu
      align="center"
      width={280}
      trigger={
        <button type="button" className="sl-call-ctl-more" aria-label={`Choose ${label}`}>
          <ChevronUp size={14} />
        </button>
      }
    >
      <MenuLabel>{label}</MenuLabel>
      {devices.map((d, i) => (
        <MenuItem
          key={d.deviceId}
          icon={
            d.deviceId === activeDeviceId ? <Check size={15} /> : <span style={{ width: 15 }} />
          }
          onSelect={() =>
            setActiveMediaDevice(d.deviceId).catch(() => toast.error('Could not switch device'))
          }
        >
          {d.label || `${label} ${i + 1}`}
        </MenuItem>
      ))}
    </Menu>
  );
}

const LAYOUTS: { id: Layout; label: string; hint: string }[] = [
  { id: 'auto', label: 'Auto', hint: 'Grid, and the screen when someone presents' },
  { id: 'grid', label: 'Grid', hint: 'Everyone the same size' },
  { id: 'speaker', label: 'Speaker', hint: 'Whoever is talking, large' }
];

function Controls({
  meeting,
  isHost,
  panel,
  setPanel,
  unread,
  waiting,
  handUp,
  onHand,
  view,
  onView,
  fullscreen,
  onFullscreen,
  onSettings,
  onShortcuts,
  onReact,
  onLeave,
  onEndForAll
}: {
  meeting: MeetingDTO;
  isHost: boolean;
  panel: Panel;
  setPanel: (p: Panel) => void;
  unread: number;
  waiting: number;
  handUp: boolean;
  onHand: () => void;
  view: ViewOptions;
  onView: (patch: Partial<ViewOptions>) => void;
  fullscreen: boolean;
  onFullscreen: () => void;
  onSettings: () => void;
  onShortcuts: () => void;
  onReact: (emoji: string) => void;
  onLeave: () => void;
  onEndForAll: () => void;
}) {
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled, isScreenShareEnabled } =
    useLocalParticipant();
  const perms = useLocalParticipantPermissions();
  const canShare =
    isHost ||
    !perms ||
    perms.canPublishSources.length === 0 ||
    perms.canPublishSources.includes(SOURCE_SCREEN_SHARE);
  const [busy, setBusy] = useState<string | null>(null);
  const [clock, setClock] = useState('');
  useEffect(() => {
    const tick = () =>
      setClock(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    tick();
    const t = setInterval(tick, 15_000);
    return () => clearInterval(t);
  }, []);

  // The host turned off guest screen sharing: stop presenting.
  useEffect(() => {
    if (!canShare && isScreenShareEnabled) {
      void localParticipant.setScreenShareEnabled(false);
      toast('The host turned off screen sharing for guests');
    }
  }, [canShare, isScreenShareEnabled, localParticipant]);

  const run = async (what: string, fn: () => Promise<unknown>, failure: string) => {
    setBusy(what);
    try {
      await fn();
    } catch (err) {
      // Closing the browser's screen picker is not an error.
      if (!(err instanceof Error && err.name === 'NotAllowedError' && what === 'screen')) {
        toast.error(failure);
      }
    } finally {
      setBusy(null);
    }
  };
  const canScreenShare =
    typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia;

  return (
    <div className="sl-call-dock" role="toolbar" aria-label="Call controls">
      <div className="sl-call-dock-side">
        <span className="sl-call-clock">
          <Clock size={14} /> {clock}
        </span>
        <span className="sl-call-dock-title">{meeting.title}</span>
      </div>

      <div className="sl-call-dock-center">
        <span className="sl-call-split">
          <Tip label={isMicrophoneEnabled ? 'Turn off microphone (⌘D)' : 'Turn on microphone (⌘D)'}>
            <button
              type="button"
              className={`sl-call-ctl ${isMicrophoneEnabled ? '' : 'off'}`}
              disabled={busy === 'mic'}
              aria-pressed={isMicrophoneEnabled}
              aria-label={isMicrophoneEnabled ? 'Turn off microphone' : 'Turn on microphone'}
              onClick={() =>
                run(
                  'mic',
                  () => localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled),
                  'Could not start your microphone'
                )
              }
            >
              {isMicrophoneEnabled ? <Mic size={20} /> : <MicOff size={20} />}
            </button>
          </Tip>
          <DeviceMenu kind="audioinput" label="Microphone" />
        </span>
        <span className="sl-call-split">
          <Tip label={isCameraEnabled ? 'Turn off camera (⌘E)' : 'Turn on camera (⌘E)'}>
            <button
              type="button"
              className={`sl-call-ctl ${isCameraEnabled ? '' : 'off'}`}
              disabled={busy === 'cam'}
              aria-pressed={isCameraEnabled}
              aria-label={isCameraEnabled ? 'Turn off camera' : 'Turn on camera'}
              onClick={() =>
                run(
                  'cam',
                  () => localParticipant.setCameraEnabled(!isCameraEnabled),
                  'Could not start your camera'
                )
              }
            >
              {isCameraEnabled ? <Video size={20} /> : <VideoOff size={20} />}
            </button>
          </Tip>
          <DeviceMenu kind="videoinput" label="Camera" />
        </span>
        {canScreenShare && (
          <Tip
            label={
              !canShare
                ? 'The host has turned off screen sharing'
                : isScreenShareEnabled
                  ? 'Stop presenting'
                  : 'Share your screen'
            }
          >
            <button
              type="button"
              className={`sl-call-ctl ${isScreenShareEnabled ? 'active' : ''}`}
              disabled={!canShare || busy === 'screen'}
              aria-pressed={isScreenShareEnabled}
              aria-label={isScreenShareEnabled ? 'Stop presenting' : 'Share your screen'}
              onClick={() =>
                run(
                  'screen',
                  () =>
                    localParticipant.setScreenShareEnabled(!isScreenShareEnabled, {
                      audio: true,
                      selfBrowserSurface: 'exclude',
                      surfaceSwitching: 'include'
                    }),
                  'Could not share your screen'
                )
              }
            >
              {isScreenShareEnabled ? <MonitorX size={20} /> : <MonitorUp size={20} />}
            </button>
          </Tip>
        )}
        <Tip label={handUp ? 'Lower your hand (⌘⇧H)' : 'Raise your hand (⌘⇧H)'}>
          <button
            type="button"
            className={`sl-call-ctl ${handUp ? 'hand' : ''}`}
            onClick={onHand}
            aria-pressed={handUp}
            aria-label={handUp ? 'Lower your hand' : 'Raise your hand'}
          >
            <Hand size={20} />
          </button>
        </Tip>
        <Menu
          align="center"
          width={268}
          trigger={
            <button type="button" className="sl-call-ctl" aria-label="Send a reaction">
              <Smile size={20} />
            </button>
          }
        >
          <div className="sl-meet-reaction-pick">
            {REACTIONS.map((e) => (
              <button key={e} type="button" onClick={() => onReact(e)} aria-label={`React ${e}`}>
                {e}
              </button>
            ))}
          </div>
        </Menu>
        <Menu
          align="center"
          width={280}
          trigger={
            <button type="button" className="sl-call-ctl" aria-label="More options">
              <EllipsisVertical size={20} />
            </button>
          }
        >
          <MenuLabel>Layout</MenuLabel>
          {LAYOUTS.map((l) => (
            <MenuItem
              key={l.id}
              icon={view.layout === l.id ? <Check size={15} /> : <span style={{ width: 15 }} />}
              onSelect={() => onView({ layout: l.id })}
            >
              <span className="sl-call-menu-text">
                <b>{l.label}</b>
                <small>{l.hint}</small>
              </span>
            </MenuItem>
          ))}
          <MenuSeparator />
          <MenuItem
            icon={view.hideSelf ? <Check size={15} /> : <UserRoundX size={15} />}
            onSelect={() => onView({ hideSelf: !view.hideSelf })}
          >
            Hide my own tile
          </MenuItem>
          <MenuItem
            icon={view.videoOnly ? <Check size={15} /> : <LayoutGrid size={15} />}
            onSelect={() => onView({ videoOnly: !view.videoOnly })}
          >
            Only show people with video
          </MenuItem>
          <MenuItem
            icon={fullscreen ? <Minimize size={15} /> : <Expand size={15} />}
            onSelect={onFullscreen}
          >
            {fullscreen ? 'Exit full screen' : 'Full screen'}
          </MenuItem>
          <MenuSeparator />
          <MenuItem icon={<Settings size={15} />} onSelect={onSettings}>
            Settings
          </MenuItem>
          <MenuItem icon={<Keyboard size={15} />} onSelect={onShortcuts}>
            Keyboard shortcuts
          </MenuItem>
        </Menu>
        {isHost ? (
          <Menu
            align="center"
            width={240}
            trigger={
              <button type="button" className="sl-call-leave" aria-label="Leave or end">
                <PhoneOff size={18} />
                <span>Leave</span>
              </button>
            }
          >
            <MenuItem icon={<PhoneOff size={15} />} onSelect={onLeave}>
              Leave the call
            </MenuItem>
            <MenuSeparator />
            <MenuItem icon={<X size={15} />} onSelect={onEndForAll} danger>
              End the meeting for everyone
            </MenuItem>
          </Menu>
        ) : (
          <button
            type="button"
            className="sl-call-leave"
            onClick={onLeave}
            aria-label="Leave the call"
          >
            <PhoneOff size={18} />
            <span>Leave</span>
          </button>
        )}
      </div>

      <div className="sl-call-dock-side right">
        <Tip label="Meeting details">
          <button
            type="button"
            className={`sl-call-ctl flat ${panel === 'info' ? 'on' : ''}`}
            onClick={() => setPanel(panel === 'info' ? null : 'info')}
            aria-label="Meeting details"
          >
            <Info size={20} />
          </button>
        </Tip>
        <Tip label="People (⌘⇧P)">
          <button
            type="button"
            className={`sl-call-ctl flat ${panel === 'people' ? 'on' : ''}`}
            onClick={() => setPanel(panel === 'people' ? null : 'people')}
            aria-label="People"
          >
            <Users size={20} />
            {waiting > 0 && <span className="sl-call-badge">{waiting}</span>}
          </button>
        </Tip>
        <Tip label="Chat (⌘⇧C)">
          <button
            type="button"
            className={`sl-call-ctl flat ${panel === 'chat' ? 'on' : ''}`}
            onClick={() => setPanel(panel === 'chat' ? null : 'chat')}
            aria-label="Chat"
          >
            <MessageSquare size={20} />
            {unread > 0 && <span className="sl-call-badge">{unread}</span>}
          </button>
        </Tip>
      </div>
    </div>
  );
}

/* ---------------- the call ---------------- */

const PANEL_TITLE: Record<Exclude<Panel, null>, string> = {
  people: 'People',
  chat: 'Chat',
  info: 'Meeting details'
};

/**
 * Inside <LiveKitRoom>: everything people see during the call. Media, chat, reactions and
 * raised hands go through LiveKit only; nothing here is stored (ADR-0014).
 */
export function CallView({
  meeting: initial,
  onLeave
}: {
  meeting: MeetingDTO;
  /** After the local user left (or ended the meeting). */
  onLeave: (ended: boolean) => void;
}) {
  const room = useRoomContext();
  const confirm = useConfirm();
  const [meeting, setMeeting] = useState(initial);
  const isHost = meeting.isHost;
  const state = useConnectionState();
  const elapsed = useElapsed(meeting.createdAt);
  const [sharing, setSharing] = useState(false);
  const participants = useParticipants();
  const [panel, setPanel] = useState<Panel>(null);
  const { items: reactions, react } = useReactions();
  const { hands, mineUp, toggleMine, lowerFor } = useHands();
  const { localParticipant } = useLocalParticipant();
  const full = useFullscreen();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [keysOpen, setKeysOpen] = useState(false);

  // How the call looks for me; mirroring is shared with the lobby.
  const [view, setView] = useState<ViewOptions>(() => ({
    layout: 'auto',
    hideSelf: false,
    videoOnly: false,
    mirrorSelf: loadChoices().mirror !== false
  }));
  const changeView = (patch: Partial<ViewOptions>) => {
    setView((v) => ({ ...v, ...patch }));
    if (patch.mirrorSelf !== undefined) saveChoices({ ...loadChoices(), mirror: patch.mirrorSelf });
  };

  // Chat: count messages from others that arrived while the chat was closed.
  const chat = useChat();
  const [seen, setSeen] = useState(0);
  const fromOthers = chat.chatMessages.filter((m) => !m.from?.isLocal).length;
  useEffect(() => {
    if (panel === 'chat') setSeen(fromOthers);
  }, [panel, fromOthers]);
  const lastToast = useRef(0);
  useEffect(() => {
    const last = chat.chatMessages[chat.chatMessages.length - 1];
    if (
      !last ||
      last.from?.isLocal ||
      panel === 'chat' ||
      chat.chatMessages.length <= lastToast.current
    )
      return;
    lastToast.current = chat.chatMessages.length;
    toast(`${last.from ? nameOf(last.from) : 'Someone'}: ${last.message.slice(0, 120)}`, {
      action: { label: 'Open chat', onClick: () => setPanel('chat') }
    });
  }, [chat.chatMessages, panel]);

  // Host: people in the waiting room (polled; they also appear as toasts).
  const qc = useQueryClient();
  const { data: requests = [] } = useQuery({
    queryKey: ['meeting', meeting.code, 'requests'],
    queryFn: () => api.meetings.requests(meeting.code),
    enabled: isHost,
    refetchInterval: 3000
  });
  const announced = useRef(new Set<string>());
  useEffect(() => {
    for (const r of requests) {
      if (announced.current.has(r.user.id)) continue;
      announced.current.add(r.user.id);
      const who = r.user.displayName || r.user.username;
      toast(`${who} wants to join`, {
        id: `req-${r.user.id}`,
        duration: 15000,
        action: {
          label: 'Admit',
          onClick: () =>
            api.meetings
              .answer(meeting.code, r.user.id, true)
              .catch((err) => toast.error(errText(err, 'Could not admit')))
              .finally(() =>
                qc.invalidateQueries({ queryKey: ['meeting', meeting.code, 'requests'] })
              )
        }
      });
    }
  }, [requests, meeting.code, qc]);

  // Keyboard shortcuts (see SHORTCUTS).
  const panelRef = useRef(panel);
  panelRef.current = panel;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '?' && !isTyping(e) && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        setKeysOpen(true);
        return;
      }
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (!e.shiftKey && k === 'd') {
        e.preventDefault();
        void localParticipant.setMicrophoneEnabled(!localParticipant.isMicrophoneEnabled);
      } else if (!e.shiftKey && k === 'e') {
        e.preventDefault();
        void localParticipant.setCameraEnabled(!localParticipant.isCameraEnabled);
      } else if (e.shiftKey && k === 'h') {
        e.preventDefault();
        toggleMine();
      } else if (e.shiftKey && (k === 'c' || k === 'p')) {
        e.preventDefault();
        const target = k === 'c' ? 'chat' : 'people';
        setPanel(panelRef.current === target ? null : target);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [localParticipant, toggleMine]);

  const copy = () => void copyText(meetingLink(meeting.code));
  const leave = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    void room.disconnect();
    onLeave(false);
  };
  const endForAll = async () => {
    const ok = await confirm({
      title: 'End the meeting for everyone?',
      description: 'Everyone is disconnected and the invite link stops working.',
      confirmLabel: 'End meeting',
      danger: true
    });
    if (!ok) return;
    try {
      await api.meetings.end(meeting.code);
      if (document.fullscreenElement) void document.exitFullscreen();
      void room.disconnect();
      onLeave(true);
    } catch (err) {
      toast.error(errText(err, 'Could not end the meeting'));
    }
  };
  const raisedCount = participants.filter((p) => hands.has(p.identity)).length;

  return (
    <div className={`sl-call ${panel ? 'with-panel' : ''}`}>
      <header className="sl-call-top">
        <div className="sl-call-top-left">
          <span className="sl-call-mark" aria-hidden="true">
            <StreamlineSymbol size={18} />
          </span>
          <div className="sl-call-heading">
            <h1>{meeting.title}</h1>
            <span className="sl-call-meta">
              <span className="sl-call-live">
                <i /> {elapsed}
              </span>
              <span>
                <Users size={13} /> {participants.length}
              </span>
              {raisedCount > 0 && (
                <span className="sl-call-meta-hand">
                  <Hand size={13} /> {raisedCount} raised
                </span>
              )}
              {meeting.locked && (
                <span>
                  <Lock size={13} /> Locked
                </span>
              )}
            </span>
          </div>
        </div>
        <div className="sl-call-top-right">
          <span className="sl-call-private">
            <ShieldCheck size={14} /> Private, not recorded
          </span>
          <Tip label="Copy invite link">
            <button
              type="button"
              className="sl-call-code"
              onClick={copy}
              aria-label="Copy invite link"
            >
              <code>{meeting.code}</code>
              <Copy size={14} />
            </button>
          </Tip>
          <button type="button" className="sl-btn sl-btn-primary" onClick={() => setSharing(true)}>
            <Share2 size={15} /> Invite
          </button>
        </div>
      </header>

      {state === ConnectionState.Reconnecting && (
        <div className="sl-call-banner" role="status">
          <Sparkles size={15} /> Connection lost. Reconnecting…
        </div>
      )}

      <div className="sl-call-main">
        <div className="sl-call-stage-wrap">
          <Stage
            meeting={meeting}
            isHost={isHost}
            view={view}
            hands={hands}
            onLowerHand={lowerFor}
          />
          {participants.length === 1 && (
            <div className="sl-call-alone">
              <span className="sl-rowlist-ic">
                <Users size={16} />
              </span>
              <span className="sl-call-alone-text">
                <b>You are the only one here</b>
                <span>Send the link so others can join.</span>
              </span>
              <button type="button" className="sl-btn sl-btn-sm" onClick={copy}>
                <Copy size={14} /> Copy link
              </button>
              <button
                type="button"
                className="sl-btn sl-btn-sm sl-btn-primary"
                onClick={() => setSharing(true)}
              >
                <Share2 size={14} /> Share
              </button>
            </div>
          )}
          <div className="sl-call-reactions" aria-live="polite">
            {reactions.map((r) => (
              <span key={r.id} className="sl-call-reaction" style={{ left: `${r.left}%` }}>
                <i>{r.emoji}</i>
                <small>{r.name}</small>
              </span>
            ))}
          </div>
        </div>
        {panel && (
          <aside className="sl-call-panel" aria-label={PANEL_TITLE[panel]}>
            <div className="sl-call-panel-head">
              <div className="sl-lobby-seg sl-call-tabs" role="tablist">
                {(['people', 'chat', 'info'] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    role="tab"
                    aria-selected={panel === p}
                    className={panel === p ? 'on' : ''}
                    onClick={() => setPanel(p)}
                  >
                    {p === 'people' ? 'People' : p === 'chat' ? 'Chat' : 'Details'}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="sl-icon-btn"
                onClick={() => setPanel(null)}
                aria-label="Close panel"
              >
                <X size={18} />
              </button>
            </div>
            {panel === 'chat' ? (
              <ChatPanel chat={chat} />
            ) : panel === 'people' ? (
              <PeoplePanel
                meeting={meeting}
                isHost={isHost}
                requests={requests}
                hands={hands}
                onLowerHand={lowerFor}
                onMeeting={setMeeting}
              />
            ) : (
              <InfoPanel meeting={meeting} elapsed={elapsed} onShare={() => setSharing(true)} />
            )}
          </aside>
        )}
      </div>

      <Controls
        meeting={meeting}
        isHost={isHost}
        panel={panel}
        setPanel={setPanel}
        unread={Math.max(0, fromOthers - seen)}
        waiting={isHost ? requests.length : 0}
        handUp={mineUp}
        onHand={toggleMine}
        view={view}
        onView={changeView}
        fullscreen={full.on}
        onFullscreen={full.toggle}
        onSettings={() => setSettingsOpen(true)}
        onShortcuts={() => setKeysOpen(true)}
        onReact={react}
        onLeave={leave}
        onEndForAll={endForAll}
      />
      <RoomAudioRenderer />
      <StartAudio label="Click to turn on sound" className="sl-meet-start-audio" />
      <ShareDialog
        meeting={sharing ? meeting : null}
        onOpenChange={(v) => !v && setSharing(false)}
      />
      <SettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        view={view}
        onView={changeView}
      />
      <ShortcutsDialog open={keysOpen} onOpenChange={setKeysOpen} />
    </div>
  );
}
