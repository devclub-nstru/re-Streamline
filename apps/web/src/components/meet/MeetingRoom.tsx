'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { LiveKitRoom } from '@livekit/components-react';
import {
  DisconnectReason,
  ScreenSharePresets,
  VideoPresets,
  type RoomOptions
} from 'livekit-client';
import { ArrowLeft, Hourglass, Lock, LogIn, ShieldAlert, Video } from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiError } from '@/lib/api';
import { useSession } from '@/lib/session';
import { liveKitUrl } from '@/lib/meetings';
import { Skeleton } from '@/components/app/primitives';
import { loadChoices, PreJoin, saveChoices, type MediaChoices } from './PreJoin';
import { CallView } from './Call';

type Blocked = 'NOT_FOUND' | 'ENDED' | 'DENIED' | 'REMOVED' | 'LOCKED' | 'FULL' | 'UNAVAILABLE';

type Phase =
  | { kind: 'lobby' }
  | { kind: 'asking' }
  | { kind: 'waiting' }
  | { kind: 'call'; serverUrl: string; token: string }
  | { kind: 'left'; reason: 'self' | 'lost' }
  | { kind: 'blocked'; reason: Blocked };

const BLOCKED: Record<Blocked, { title: string; text: string }> = {
  NOT_FOUND: {
    title: 'Meeting not found',
    text: 'Check the link. Meeting codes look like abc-defg-hij.'
  },
  ENDED: { title: 'This meeting has ended', text: 'The host ended it, or everyone left.' },
  DENIED: {
    title: 'You were not let in',
    text: 'The host declined your request to join this meeting.'
  },
  REMOVED: {
    title: 'You were removed from the meeting',
    text: 'The host removed you, so you cannot join this meeting again.'
  },
  LOCKED: {
    title: 'This meeting is locked',
    text: 'The host is not letting anyone new in right now. Try again later.'
  },
  FULL: { title: 'This meeting is full', text: 'Wait until someone leaves, then try again.' },
  UNAVAILABLE: {
    title: 'Meetings are not available right now',
    text: 'The meeting server could not be reached. Try again in a moment.'
  }
};

const CODE_TO_BLOCKED: Record<string, Blocked> = {
  MEETING_NOT_FOUND: 'NOT_FOUND',
  MEETING_ENDED: 'ENDED',
  MEETING_LOCKED: 'LOCKED',
  MEETING_FULL: 'FULL',
  MEETINGS_UNAVAILABLE: 'UNAVAILABLE'
};

const WAIT_POLL_MS = 2500;

/**
 * The call covers the whole window; every other screen (lobby, waiting, ended…) sits in
 * the normal app layout, with the sidebar.
 */
function Screen({ children, call = false }: { children: ReactNode; call?: boolean }) {
  return <div className={call ? 'sl-meet-room' : 'sl-meet-page'}>{children}</div>;
}

function Centered({
  icon,
  title,
  text,
  children
}: {
  icon: ReactNode;
  title: string;
  text: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="sl-meet-center sl-mh-panel">
      <span className="sl-meet-center-ic">{icon}</span>
      <h1>{title}</h1>
      <p>{text}</p>
      {children && <div className="sl-meet-center-actions">{children}</div>}
    </div>
  );
}

export function MeetingRoom({ code }: { code: string }) {
  const router = useRouter();
  const { user, loading } = useSession();
  const [phase, setPhase] = useState<Phase>({ kind: 'lobby' });
  const [choices, setChoicesState] = useState<MediaChoices>({ audio: true, video: true });
  useEffect(() => setChoicesState(loadChoices()), []);
  const setChoices = (c: MediaChoices) => {
    setChoicesState(c);
    saveChoices(c);
  };

  // Not signed in: sign in first, then come back to this link.
  useEffect(() => {
    if (!loading && !user) router.replace(`/login?next=${encodeURIComponent(`/meet/${code}`)}`);
  }, [loading, user, code, router]);

  const { data: meeting, error } = useQuery({
    queryKey: ['meeting', code],
    queryFn: () => api.meetings.get(code),
    enabled: !!user,
    retry: (n, err) => !(err instanceof ApiError && err.status === 404) && n < 2,
    refetchInterval: phase.kind === 'lobby' || phase.kind === 'waiting' ? 8000 : false
  });

  const fail = useCallback((err: unknown) => {
    const reason = err instanceof ApiError ? CODE_TO_BLOCKED[err.code] : undefined;
    if (reason) setPhase({ kind: 'blocked', reason });
    else {
      toast.error(err instanceof ApiError ? err.message : 'Could not join the meeting');
      setPhase({ kind: 'lobby' });
    }
  }, []);

  /** Ask for a token; the waiting room answers WAITING until the host admits. */
  const join = useCallback(async () => {
    try {
      const res = await api.meetings.join(code);
      if (res.access === 'ADMITTED' && res.connection) {
        setPhase({
          kind: 'call',
          serverUrl: liveKitUrl(res.connection.serverUrl, window.location),
          token: res.connection.token
        });
      } else if (res.access === 'WAITING') {
        setPhase((p) => (p.kind === 'waiting' ? p : { kind: 'waiting' }));
      } else if (res.access === 'DENIED' || res.access === 'REMOVED') {
        setPhase({ kind: 'blocked', reason: res.access });
      }
    } catch (err) {
      fail(err);
    }
  }, [code, fail]);

  // Waiting room: ask again until the host answers.
  useEffect(() => {
    if (phase.kind !== 'waiting') return;
    const t = setInterval(() => void join(), WAIT_POLL_MS);
    return () => clearInterval(t);
  }, [phase.kind, join]);

  // Leaving the waiting screen withdraws the request.
  const waitingRef = useRef(false);
  waitingRef.current = phase.kind === 'waiting';
  useEffect(
    () => () => {
      if (waitingRef.current) void api.meetings.cancelRequest(code).catch(() => undefined);
    },
    [code]
  );

  const roomOptions = useMemo<RoomOptions>(
    () => ({
      // Only send/receive the quality each tile needs: what makes ~20 cameras workable.
      adaptiveStream: true,
      dynacast: true,
      videoCaptureDefaults: {
        resolution: VideoPresets.h720.resolution,
        deviceId: choices.videoDeviceId
      },
      audioCaptureDefaults: {
        deviceId: choices.audioDeviceId,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      },
      // Speaker picked in the lobby, where the browser can switch outputs.
      ...(choices.audioOutputDeviceId
        ? { audioOutput: { deviceId: choices.audioOutputDeviceId } }
        : {}),
      publishDefaults: {
        simulcast: true,
        videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360],
        screenShareEncoding: ScreenSharePresets.h1080fps15.encoding,
        dtx: true,
        red: true
      }
    }),
    // Devices picked in the lobby; during the call the device menus switch them.
    [choices.audioDeviceId, choices.videoDeviceId, choices.audioOutputDeviceId]
  );

  const left = useRef(false);
  const onDisconnected = useCallback((reason?: DisconnectReason) => {
    if (left.current) return;
    if (reason === DisconnectReason.PARTICIPANT_REMOVED) {
      setPhase({ kind: 'blocked', reason: 'REMOVED' });
    } else if (
      reason === DisconnectReason.ROOM_DELETED ||
      reason === DisconnectReason.ROOM_CLOSED
    ) {
      setPhase({ kind: 'blocked', reason: 'ENDED' });
    } else if (reason === DisconnectReason.CLIENT_INITIATED) {
      setPhase({ kind: 'left', reason: 'self' });
    } else {
      setPhase({ kind: 'left', reason: 'lost' });
    }
  }, []);

  if (loading || !user) {
    return (
      <Screen>
        <div className="sl-meet-loading">
          <Skeleton height={420} radius={24} />
          <Skeleton height={420} radius={24} />
        </div>
      </Screen>
    );
  }

  if (phase.kind === 'blocked' || (error instanceof ApiError && error.status === 404)) {
    const reason = phase.kind === 'blocked' ? phase.reason : 'NOT_FOUND';
    const b = BLOCKED[reason];
    return (
      <Screen>
        <Centered
          icon={reason === 'LOCKED' ? <Lock size={26} /> : <ShieldAlert size={26} />}
          title={b.title}
          text={b.text}
        >
          {(reason === 'LOCKED' || reason === 'FULL' || reason === 'UNAVAILABLE') && (
            <button
              type="button"
              className="sl-btn sl-btn-primary"
              onClick={() => setPhase({ kind: 'lobby' })}
            >
              Try again
            </button>
          )}
          <Link href="/meet" className="sl-btn">
            <ArrowLeft size={16} /> Meetings
          </Link>
        </Centered>
      </Screen>
    );
  }

  if (!meeting) {
    return (
      <Screen>
        {error ? (
          <Centered
            icon={<ShieldAlert size={26} />}
            title="Could not load the meeting"
            text="Check your connection and try again."
          >
            <button type="button" className="sl-btn" onClick={() => window.location.reload()}>
              Reload
            </button>
          </Centered>
        ) : (
          <div className="sl-meet-loading">
            <Skeleton height={420} radius={24} />
            <Skeleton height={420} radius={24} />
          </div>
        )}
      </Screen>
    );
  }

  if (meeting.status === 'ENDED' && phase.kind !== 'call') {
    const b = BLOCKED.ENDED;
    return (
      <Screen>
        <Centered icon={<ShieldAlert size={26} />} title={b.title} text={b.text}>
          <Link href="/meet" className="sl-btn sl-btn-primary">
            <Video size={16} /> Start a new meeting
          </Link>
        </Centered>
      </Screen>
    );
  }

  if (phase.kind === 'call') {
    left.current = false;
    return (
      <Screen call>
        <LiveKitRoom
          serverUrl={phase.serverUrl}
          token={phase.token}
          connect
          audio={choices.audio}
          video={choices.video}
          options={roomOptions}
          onDisconnected={onDisconnected}
          onError={(err) => toast.error(err.message || 'Call error')}
          onMediaDeviceFailure={() => toast.error('Your camera or microphone could not be started')}
          className="sl-meet-lk"
        >
          <CallView
            meeting={meeting}
            onLeave={(ended) => {
              left.current = true;
              if (ended) setPhase({ kind: 'blocked', reason: 'ENDED' });
              else setPhase({ kind: 'left', reason: 'self' });
            }}
          />
        </LiveKitRoom>
      </Screen>
    );
  }

  if (phase.kind === 'left') {
    return (
      <Screen>
        <Centered
          icon={<LogIn size={26} />}
          title={phase.reason === 'lost' ? 'You were disconnected' : 'You left the meeting'}
          text={
            phase.reason === 'lost'
              ? 'The connection to the meeting was lost.'
              : `“${meeting.title}” is still going.`
          }
        >
          <button
            type="button"
            className="sl-btn sl-btn-primary"
            onClick={() => {
              setPhase({ kind: 'asking' });
              void join();
            }}
          >
            Rejoin
          </button>
          <Link href="/meet" className="sl-btn">
            <ArrowLeft size={16} /> Meetings
          </Link>
        </Centered>
      </Screen>
    );
  }

  // Lobby, asking and waiting share the camera preview.
  const directly = meeting.isHost || meeting.access === 'ADMITTED' || !meeting.waitingRoom;
  const action =
    phase.kind === 'waiting' ? (
      <div className="sl-meet-waiting" role="status">
        <span className="sl-meet-waiting-row">
          <Hourglass size={18} className="sl-meet-spin" />
          <span>
            <b>Asking to join…</b>
            <small>You will join as soon as the host lets you in.</small>
          </span>
        </span>
        <button
          type="button"
          className="sl-btn sl-btn-quiet"
          onClick={() => {
            void api.meetings.cancelRequest(code).catch(() => undefined);
            setPhase({ kind: 'lobby' });
          }}
        >
          Cancel
        </button>
      </div>
    ) : (
      <div className="sl-meet-join-actions">
        {meeting.locked && !meeting.isHost && meeting.access !== 'ADMITTED' ? (
          <p className="sl-meet-warn">
            <Lock size={14} /> The host has locked this meeting.
          </p>
        ) : null}
        <button
          type="button"
          className="sl-btn sl-btn-primary sl-btn-lg sl-meet-join-btn"
          disabled={phase.kind === 'asking'}
          onClick={() => {
            setPhase({ kind: 'asking' });
            void join();
          }}
        >
          <Video size={18} />
          {phase.kind === 'asking' ? 'Joining…' : directly ? 'Join now' : 'Ask to join'}
        </button>
      </div>
    );

  return (
    <Screen>
      <div className="sl-meet-lobby">
        <nav className="sl-meet-crumbs" aria-label="Breadcrumb">
          <Link href="/meet">
            <ArrowLeft size={16} /> Meetings
          </Link>
          <span aria-hidden="true">/</span>
          <span className="sl-meet-crumb-here">{meeting.title}</span>
        </nav>
        <PreJoin
          meeting={meeting}
          user={user}
          choices={choices}
          onChoices={setChoices}
          action={action}
        />
      </div>
    </Screen>
  );
}
