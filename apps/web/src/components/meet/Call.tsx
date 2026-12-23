'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent
} from 'react';
import {
  RoomAudioRenderer,
  StartAudio,
  VideoTrack,
  isTrackReference,
  useChat,
  useConnectionState,
  useDataChannel,
  useIsMuted,
  useIsSpeaking,
  useLocalParticipant,
  useLocalParticipantPermissions,
  useMediaDeviceSelect,
  useParticipants,
  useRoomContext,
  useTracks,
  type TrackReferenceOrPlaceholder
} from '@livekit/components-react';
import { ConnectionState, Track, type Participant } from 'livekit-client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  ChevronUp,
  Copy,
  Crown,
  EllipsisVertical,
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  MonitorX,
  Music2,
  PhoneOff,
  Pin,
  PinOff,
  SendHorizontal,
  Share2,
  ShieldCheck,
  Smile,
  UserMinus,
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
import { Logo } from '@/components/Logo';
import { ShareDialog } from './MeetingDialogs';
import { AccessoriesMenu, MusicPanel, NowPlayingChip } from './Music';
import { useMeetingMusic } from './useMeetingMusic';

/** Who is listening to the call's music, for the badge on each tile. */
const MusicBadges = createContext<(identity: string) => string | null>(() => null);
import {
  Menu,
  MenuItem,
  MenuLabel,
  MenuSeparator,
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

/* ---------------- tiles ---------------- */

function Tile({
  trackRef,
  meeting,
  pinned,
  onPin,
  hostActions
}: {
  trackRef: TrackReferenceOrPlaceholder;
  meeting: MeetingDTO;
  pinned: boolean;
  onPin: () => void;
  hostActions: boolean;
}) {
  const p = trackRef.participant;
  const meta = metaOf(p);
  const speaking = useIsSpeaking(p);
  const micMuted = useIsMuted({ participant: p, source: Track.Source.Microphone });
  const screen = trackRef.source === Track.Source.ScreenShare;
  const videoMuted = useIsMuted(trackRef);
  const showVideo = isTrackReference(trackRef) && !videoMuted;
  const name = nameOf(p);
  const musicBadge = useContext(MusicBadges)(p.identity);
  const isMe = p.isLocal;

  return (
    <div
      className={`sl-meet-tile ${speaking && !screen ? 'speaking' : ''} ${screen ? 'screen' : ''}`}
    >
      {showVideo ? (
        <VideoTrack
          trackRef={trackRef}
          className={isMe && !screen ? 'sl-meet-mirror' : undefined}
        />
      ) : (
        <div className="sl-meet-tile-off">
          <Avatar name={meta.username} src={meta.avatarUrl} size={72} />
        </div>
      )}
      <span className="sl-meet-tile-name">
        {!screen && (micMuted ? <MicOff size={13} className="muted" /> : <Mic size={13} />)}
        {screen && <MonitorUp size={13} />}
        {meta.host && !screen && <Crown size={12} className="host" aria-label="Host" />}
        {screen ? `${isMe ? 'You are' : `${name} is`} presenting` : isMe ? `${name} (you)` : name}
      </span>
      {musicBadge && !screen && (
        <span className="sl-meet-tile-music">
          <Music2 size={11} /> {musicBadge}
        </span>
      )}
      <div className="sl-meet-tile-tools">
        <Tip label={pinned ? 'Unpin' : 'Pin to the main view'}>
          <button
            type="button"
            className="sl-meet-tile-btn"
            onClick={onPin}
            aria-label={pinned ? 'Unpin' : `Pin ${name}`}
          >
            {pinned ? <PinOff size={15} /> : <Pin size={15} />}
          </button>
        </Tip>
        {hostActions && !isMe && !screen && <HostMenu meeting={meeting} participant={p} />}
      </div>
    </div>
  );
}

function HostMenu({ meeting, participant }: { meeting: MeetingDTO; participant: Participant }) {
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
      width={200}
      trigger={
        <button type="button" className="sl-meet-tile-btn" aria-label={`Actions for ${name}`}>
          <EllipsisVertical size={15} />
        </button>
      }
    >
      <MenuLabel>{name}</MenuLabel>
      <MenuItem icon={<MicOff size={15} />} onSelect={mute}>
        Mute microphone
      </MenuItem>
      <MenuSeparator />
      <MenuItem icon={<UserMinus size={15} />} onSelect={remove} danger>
        Remove from meeting
      </MenuItem>
    </Menu>
  );
}

/* ---------------- stage: grid, or spotlight while someone presents ---------------- */

function Stage({ meeting, isHost }: { meeting: MeetingDTO; isHost: boolean }) {
  const wide = useWide();
  const [pinnedKey, setPinnedKey] = useState<string | null>(null);
  const tracks = useTracks(
    [
      { source: Track.Source.Camera, withPlaceholder: true },
      { source: Track.Source.ScreenShare, withPlaceholder: false }
    ],
    { onlySubscribed: false }
  );
  const keyOf = (t: TrackReferenceOrPlaceholder) => `${t.participant.identity}:${t.source}`;
  const screens = tracks.filter((t) => t.source === Track.Source.ScreenShare);
  const cameras = tracks.filter((t) => t.source === Track.Source.Camera);

  const pinned = pinnedKey ? tracks.find((t) => keyOf(t) === pinnedKey) : undefined;
  // A new screen share takes the main view unless someone is pinned.
  const focus = pinned ?? screens[0];
  const others = focus ? tracks.filter((t) => keyOf(t) !== keyOf(focus)) : cameras;

  const tile = (t: TrackReferenceOrPlaceholder) => (
    <Tile
      key={keyOf(t)}
      trackRef={t}
      meeting={meeting}
      pinned={pinnedKey === keyOf(t)}
      onPin={() => setPinnedKey((k) => (k === keyOf(t) ? null : keyOf(t)))}
      hostActions={isHost}
    />
  );

  if (focus) {
    return (
      <div className="sl-meet-stage spotlight">
        <div className="sl-meet-focus">{tile(focus)}</div>
        {others.length > 0 && <div className="sl-meet-strip">{others.map(tile)}</div>}
      </div>
    );
  }
  const cols = gridColumns(cameras.length, wide);
  return (
    <div
      className="sl-meet-stage grid"
      style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
      data-count={cameras.length}
    >
      {cameras.map(tile)}
    </div>
  );
}

/* ---------------- side panels ---------------- */

function SettingRow({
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
    <label className="sl-meet-setting">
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

function PeoplePanel({
  meeting,
  isHost,
  requests,
  onMeeting
}: {
  meeting: MeetingDTO;
  isHost: boolean;
  requests: MeetingJoinRequestDTO[];
  onMeeting: (m: MeetingDTO) => void;
}) {
  const participants = useParticipants();
  const qc = useQueryClient();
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

  return (
    <div className="sl-meet-panel-body">
      {isHost && requests.length > 0 && (
        <section className="sl-meet-requests">
          <div className="sl-meet-panel-sub">
            <span>Waiting to join ({requests.length})</span>
            {requests.length > 1 && (
              <button type="button" className="sl-linkish" onClick={admitAll}>
                Admit all
              </button>
            )}
          </div>
          {requests.map((r) => (
            <div key={r.user.id} className="sl-meet-person">
              <Avatar name={r.user.username} src={r.user.avatarUrl} size={32} />
              <span className="sl-meet-person-name">
                <b>{r.user.displayName || r.user.username}</b>
                <small>@{r.user.username}</small>
              </span>
              <button
                type="button"
                className="sl-btn sl-btn-sm sl-btn-quiet"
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
        </section>
      )}

      <div className="sl-meet-panel-sub">
        <span>In the call ({participants.length})</span>
      </div>
      {participants.map((p) => (
        <PersonRow key={p.identity} p={p} meeting={meeting} isHost={isHost} />
      ))}

      {isHost && (
        <section className="sl-meet-host-settings">
          <div className="sl-meet-panel-sub">
            <span>Host controls</span>
          </div>
          <SettingRow
            label="Waiting room"
            hint="New people ask to join"
            checked={meeting.waitingRoom}
            onChange={(v) => setting({ waitingRoom: v })}
          />
          <SettingRow
            label="Lock meeting"
            hint="Nobody new can join or ask"
            checked={meeting.locked}
            onChange={(v) => setting({ locked: v })}
          />
          <SettingRow
            label="Everyone can share their screen"
            hint="Off: only you can present"
            checked={meeting.guestsCanShareScreen}
            onChange={(v) => setting({ guestsCanShareScreen: v })}
          />
        </section>
      )}
    </div>
  );
}

function PersonRow({
  p,
  meeting,
  isHost
}: {
  p: Participant;
  meeting: MeetingDTO;
  isHost: boolean;
}) {
  const meta = metaOf(p);
  const micMuted = useIsMuted({ participant: p, source: Track.Source.Microphone });
  const camMuted = useIsMuted({ participant: p, source: Track.Source.Camera });
  const speaking = useIsSpeaking(p);
  return (
    <div className={`sl-meet-person ${speaking ? 'speaking' : ''}`}>
      <Avatar name={meta.username} src={meta.avatarUrl} size={32} />
      <span className="sl-meet-person-name">
        <b>
          {nameOf(p)}
          {p.isLocal && ' (you)'}
        </b>
        <small>{meta.host ? 'Host' : `@${meta.username}`}</small>
      </span>
      <span className="sl-meet-person-state">
        {camMuted ? <VideoOff size={15} /> : <Video size={15} />}
        {micMuted ? <MicOff size={15} className="muted" /> : <Mic size={15} />}
      </span>
      {isHost && !p.isLocal && <HostMenu meeting={meeting} participant={p} />}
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
    <div className="sl-meet-chat">
      <div className="sl-meet-chat-list" ref={list}>
        <p className="sl-meet-chat-note">
          Messages are only seen by people in the call now, and are not saved.
        </p>
        {chat.chatMessages.map((m) => {
          const me = m.from?.isLocal;
          return (
            <div key={m.id} className={`sl-meet-msg ${me ? 'me' : ''}`}>
              <span className="sl-meet-msg-head">
                <b>{me ? 'You' : m.from ? nameOf(m.from) : 'Someone'}</b>
                <time>
                  {new Date(m.timestamp).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit'
                  })}
                </time>
              </span>
              <span className="sl-meet-msg-text">{m.message}</span>
            </div>
          );
        })}
      </div>
      <form className="sl-meet-chat-input" onSubmit={submit}>
        <input
          className="sl-input"
          value={text}
          maxLength={1000}
          onChange={(e) => setText(e.target.value)}
          placeholder="Send a message"
          aria-label="Message"
        />
        <button
          type="submit"
          className="sl-icon-btn"
          disabled={!text.trim() || chat.isSending}
          aria-label="Send"
        >
          <SendHorizontal size={18} />
        </button>
      </form>
    </div>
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
        <button type="button" className="sl-meet-ctl-more" aria-label={`Choose ${label}`}>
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

function Controls({
  meeting,
  isHost,
  panel,
  setPanel,
  unread,
  waiting,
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
    <div className="sl-meet-controls" role="toolbar" aria-label="Call controls">
      <div className="sl-meet-controls-group">
        <span className="sl-meet-ctl-split">
          <Tip label={isMicrophoneEnabled ? 'Turn off microphone (⌘D)' : 'Turn on microphone (⌘D)'}>
            <button
              type="button"
              className={`sl-meet-ctl ${isMicrophoneEnabled ? '' : 'off'}`}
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
        <span className="sl-meet-ctl-split">
          <Tip label={isCameraEnabled ? 'Turn off camera (⌘E)' : 'Turn on camera (⌘E)'}>
            <button
              type="button"
              className={`sl-meet-ctl ${isCameraEnabled ? '' : 'off'}`}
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
              className={`sl-meet-ctl ${isScreenShareEnabled ? 'on' : ''}`}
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
        <Menu
          align="center"
          width={260}
          trigger={
            <button type="button" className="sl-meet-ctl" aria-label="Send a reaction">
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
        {isHost ? (
          <Menu
            align="center"
            width={230}
            trigger={
              <button type="button" className="sl-meet-ctl leave" aria-label="Leave or end">
                <PhoneOff size={20} />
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
          <Tip label="Leave the call">
            <button
              type="button"
              className="sl-meet-ctl leave"
              onClick={onLeave}
              aria-label="Leave the call"
            >
              <PhoneOff size={20} />
            </button>
          </Tip>
        )}
      </div>

      <div className="sl-meet-controls-group right">
        <Tip label="People">
          <button
            type="button"
            className={`sl-meet-ctl flat ${panel === 'people' ? 'on' : ''}`}
            onClick={() => setPanel(panel === 'people' ? null : 'people')}
            aria-label="People"
          >
            <Users size={20} />
            {waiting > 0 && <span className="sl-meet-badge">{waiting}</span>}
          </button>
        </Tip>
        <Tip label="Chat">
          <button
            type="button"
            className={`sl-meet-ctl flat ${panel === 'chat' ? 'on' : ''}`}
            onClick={() => setPanel(panel === 'chat' ? null : 'chat')}
            aria-label="Chat"
          >
            <MessageSquare size={20} />
            {unread > 0 && <span className="sl-meet-badge">{unread}</span>}
          </button>
        </Tip>
        {meeting.locked && (
          <span className="sl-meet-lock" title="Locked: nobody new can join">
            <Lock size={15} />
          </span>
        )}
      </div>
    </div>
  );
}

/* ---------------- the call ---------------- */

type Panel = 'people' | 'chat' | 'music' | null;
const PANEL_TITLE = { people: 'People', chat: 'Chat', music: 'Music' } as const;

/**
 * Inside <LiveKitRoom>: everything people see during the call. Media and chat go through
 * LiveKit only; nothing here is stored (ADR-0014).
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
  const music = useMeetingMusic();
  const musicBadge = useCallback(
    (identity: string) => {
      if (!music.state.track) return null;
      return identity === music.state.dj ? 'DJ' : null;
    },
    [music.state.track, music.state.dj]
  );
  // Tell people when someone starts music.
  const hadTrack = useRef(false);
  useEffect(() => {
    const on = !!music.state.track;
    if (on && !hadTrack.current && music.state.dj && music.state.dj !== music.me) {
      const dj = participants.find((p) => p.identity === music.state.dj);
      toast(`${dj ? nameOf(dj) : 'Someone'} started music`, {
        description: music.state.track?.name,
        action: {
          label: 'Open',
          onClick: () => {
            music.unblock();
            setPanel('music');
          }
        }
      });
    }
    hadTrack.current = on;
  }, [music.state.track, music.state.dj, music.me, participants]);
  const { localParticipant } = useLocalParticipant();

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

  // Keyboard shortcuts, as in other meeting apps: ⌘/Ctrl+D microphone, ⌘/Ctrl+E camera.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'd') {
        e.preventDefault();
        void localParticipant.setMicrophoneEnabled(!localParticipant.isMicrophoneEnabled);
      } else if (k === 'e') {
        e.preventDefault();
        void localParticipant.setCameraEnabled(!localParticipant.isCameraEnabled);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [localParticipant]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(meetingLink(meeting.code));
      toast.success('Invite link copied');
    } catch {
      toast.error('Could not copy the link');
    }
  };
  const leave = () => {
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
      void room.disconnect();
      onLeave(true);
    } catch (err) {
      toast.error(errText(err, 'Could not end the meeting'));
    }
  };

  return (
    <MusicBadges.Provider value={musicBadge}>
      <div className={`sl-meet-call ${panel ? 'with-panel' : ''}`}>
        <header className="sl-meet-top">
          <div className="sl-meet-top-left">
            <span className="sl-meet-top-logo" aria-hidden="true">
              <Logo variant="icon" size={26} />
            </span>
            <div className="sl-meet-top-title">
              <b>{meeting.title}</b>
              <span>
                <i className="sl-meet-rec-dot" aria-hidden="true" />
                {elapsed}
                <span aria-hidden="true">·</span>
                <Users size={12} /> {participants.length}
                {meeting.locked && (
                  <>
                    <span aria-hidden="true">·</span>
                    <Lock size={12} /> Locked
                  </>
                )}
              </span>
            </div>
          </div>
          <NowPlayingChip music={music} onOpen={() => setPanel('music')} />
          <div className="sl-meet-top-right">
            <span className="sl-meet-private" title="Nothing is recorded">
              <ShieldCheck size={14} /> Private · not recorded
            </span>
            <button
              type="button"
              className="sl-meet-code"
              onClick={copy}
              aria-label="Copy invite link"
            >
              <code>{meeting.code}</code>
              <Copy size={14} />
            </button>
            <button
              type="button"
              className="sl-btn sl-btn-sm sl-btn-primary"
              onClick={() => setSharing(true)}
            >
              <Share2 size={14} /> Invite
            </button>
            <AccessoriesMenu onMusic={() => setPanel('music')} musicOn={!!music.state.track} />
          </div>
        </header>

        {state === ConnectionState.Reconnecting && (
          <div className="sl-meet-banner" role="status">
            Connection lost. Reconnecting…
          </div>
        )}

        <div className="sl-meet-main">
          <Stage meeting={meeting} isHost={isHost} />
          {participants.length === 1 && !panel && (
            <div className="sl-meet-alone">
              <span className="sl-meet-alone-ic">
                <Users size={18} />
              </span>
              <span className="sl-meet-alone-text">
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
          {panel && (
            <aside className="sl-meet-panel" aria-label={PANEL_TITLE[panel]}>
              <div className="sl-meet-panel-head">
                <b>{PANEL_TITLE[panel]}</b>
                <button
                  type="button"
                  className="sl-icon-btn"
                  onClick={() => setPanel(null)}
                  aria-label="Close panel"
                >
                  <X size={18} />
                </button>
              </div>
              {panel === 'music' ? (
                <MusicPanel music={music} participants={participants} isHost={isHost} />
              ) : panel === 'chat' ? (
                <ChatPanel chat={chat} />
              ) : (
                <PeoplePanel
                  meeting={meeting}
                  isHost={isHost}
                  requests={requests}
                  onMeeting={setMeeting}
                />
              )}
            </aside>
          )}
          <div className="sl-meet-reactions" aria-live="polite">
            {reactions.map((r) => (
              <span key={r.id} className="sl-meet-reaction" style={{ left: `${r.left}%` }}>
                <i>{r.emoji}</i>
                <small>{r.name}</small>
              </span>
            ))}
          </div>
        </div>

        <Controls
          meeting={meeting}
          isHost={isHost}
          panel={panel}
          setPanel={setPanel}
          unread={Math.max(0, fromOthers - seen)}
          waiting={isHost ? requests.length : 0}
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
      </div>
    </MusicBadges.Provider>
  );
}
