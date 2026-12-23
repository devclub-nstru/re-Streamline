'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  Cable,
  Check,
  Copy,
  ExternalLink,
  Eye,
  HeartPulse,
  KeyRound,
  Layers,
  Link2,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  MonitorX,
  Pencil,
  Radio,
  Square,
  UserPlus,
  Users,
  Video,
  VideoOff
} from 'lucide-react';
import type { StreamDTO, StreamKeyInfo } from '@streamline/types';
import { api, ApiError } from '@/lib/api';
import { WhipPublisher, type PublisherState, type PublisherStats } from '@/lib/whip';
import { ScreenCompositor, canComposite } from '@/lib/compositor';
import { useRequireSession } from '@/lib/session';
import { StatusPill, formatViewers } from '@/components/app/ui';
import { ChatPanel } from '@/components/app/ChatPanel';
import { Sparkline, minutesText } from '@/components/studio/kit';
import {
  ChatControls,
  MicMeter,
  QuickEdit,
  useDeviceList,
  useHistory
} from '@/components/studio/manager';
import { useConfirm } from '@/components/app/primitives';
import { toast } from 'sonner';
import { PageSkeleton } from '@/components/app/primitives';

const RTMP_BASE = process.env.NEXT_PUBLIC_MEDIA_RTMP_URL || 'rtmp://localhost:1935';

type Mode = 'browser' | 'obs';

const errorText = (err: unknown, fallback: string) =>
  err instanceof ApiError || err instanceof Error ? err.message : fallback;

const CONNECTION_LABEL: Record<PublisherState, string> = {
  idle: 'Not connected',
  connecting: 'Connecting…',
  connected: 'Connected',
  failed: 'Connection failed',
  closed: 'Disconnected'
};

export default function StudioPage() {
  const confirm = useConfirm();
  const { id } = useParams<{ id: string }>();
  const { user } = useRequireSession();

  const [stream, setStream] = useState<StreamDTO | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<Mode>('browser');

  const videoRef = useRef<HTMLVideoElement>(null);
  const mediaRef = useRef<MediaStream | null>(null);
  const [hasCamera, setHasCamera] = useState(false);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  // Screen sharing (replaceTrack, no reconnect). Where the browser can, the screen and a camera
  // picture-in-picture are composed into one track (lib/compositor), which keeps running when the
  // Studio tab is hidden; elsewhere the screen replaces the camera. Screen audio, if the browser
  // offers it, is mixed with the mic in an AudioContext.
  const screenRef = useRef<MediaStream | null>(null);
  const compRef = useRef<ScreenCompositor | null>(null);
  const [composited, setComposited] = useState(false);
  const mixRef = useRef<{ ctx: AudioContext; track: MediaStreamTrack } | null>(null);
  const camThumbRef = useRef<HTMLVideoElement>(null);
  const [sharing, setSharing] = useState(false);
  const [shareAudio, setShareAudio] = useState(false);
  const [canShare, setCanShare] = useState(false);
  useEffect(() => setCanShare(!!navigator.mediaDevices?.getDisplayMedia), []);

  const [pubState, setPubState] = useState<PublisherState>('idle');
  // Auto-reconnect bookkeeping (browser publishing only)
  const endingRef = useRef(false);
  const attemptsRef = useRef(0);
  const [reconnectAttempt, setReconnectAttempt] = useState(0);
  const [videoStalled, setVideoStalled] = useState(false);
  const videoStalledRef = useRef(false);
  videoStalledRef.current = videoStalled;
  const [stats, setStats] = useState<PublisherStats | null>(null);
  // Publish session this tab owns (survives a reload, so the tab can resume its broadcast).
  const sessionKey = `sl-publish-session:${id}`;
  const sessionRef = useRef<string | null>(null);
  if (sessionRef.current === null && typeof window !== 'undefined')
    sessionRef.current = sessionStorage.getItem(sessionKey);
  const rememberSession = (s: string | null) => {
    sessionRef.current = s;
    if (s) sessionStorage.setItem(sessionKey, s);
    else sessionStorage.removeItem(sessionKey);
  };
  // 'elsewhere': live from another tab/device (offer to take over). 'replaced': another tab
  // or device took this broadcast over, so this one stopped (and must not reconnect).
  const [conflict, setConflict] = useState<'elsewhere' | 'replaced' | null>(null);
  const replacedRef = useRef(false);
  // Audio-only reconnects (the server got no video track), at most 2 per broadcast.
  const videoFixesRef = useRef(0);
  const publisherRef = useRef<WhipPublisher | null>(null);
  if (!publisherRef.current)
    publisherRef.current = new WhipPublisher(setPubState, () => setVideoStalled(true));

  const [keyInfo, setKeyInfo] = useState<StreamKeyInfo | null>(null);
  const [revealedKey, setRevealedKey] = useState<string | null>(null);

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const isOwner = !!stream && !!user && stream.creator.id === user.id;
  const broadcasting = stream?.status === 'STARTING' || stream?.status === 'LIVE';

  useEffect(() => {
    if (!user) return;
    api.streams
      .get(id)
      .then(setStream)
      .catch((err) =>
        setLoadError(
          err instanceof ApiError && err.status === 404
            ? 'Stream not found.'
            : 'Could not load stream.'
        )
      );
    api.streamKey
      .get()
      .then(setKeyInfo)
      .catch(() => undefined);
  }, [id, user]);

  // Status polling (STARTING -> LIVE happens server-side once video arrives)
  useEffect(() => {
    if (!user) return;
    const timer = setInterval(() => {
      api.streams
        .get(id)
        .then(setStream)
        .catch(() => undefined);
    }, 3000);
    return () => clearInterval(timer);
  }, [id, user]);

  // Outgoing WebRTC stats while connected
  useEffect(() => {
    if (pubState !== 'connected') {
      setStats(null);
      return;
    }
    const timer = setInterval(() => {
      publisherRef.current
        ?.stats()
        .then(setStats)
        .catch(() => undefined);
    }, 1000);
    return () => clearInterval(timer);
  }, [pubState]);

  useEffect(() => {
    const publisher = publisherRef.current;
    return () => {
      void publisher?.stop();
      mediaRef.current?.getTracks().forEach((t) => t.stop());
      compRef.current?.stop();
      screenRef.current?.getTracks().forEach((t) => t.stop());
      void mixRef.current?.ctx.close();
    };
  }, []);

  useEffect(() => {
    if (pubState !== 'connected' && pubState !== 'connecting') return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [pubState]);

  const enableCamera = async () => {
    setError(null);
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
        audio: { echoCancellation: true, noiseSuppression: true }
      });
      mediaRef.current = media;
      if (videoRef.current) videoRef.current.srcObject = media;
      setHasCamera(true);
      setMicOn(true);
      setCamOn(true);
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      setError(
        name === 'NotAllowedError'
          ? 'Camera/microphone permission was denied. Allow access in your browser settings and try again.'
          : name === 'NotFoundError'
            ? 'No camera or microphone was found.'
            : 'Could not start the camera.'
      );
    }
  };

  /** What the broadcast sends: the screen (or camera) and the mixed (or plain) mic audio. */
  const outgoing = (): MediaStream | null => {
    const cam = mediaRef.current;
    if (!cam) return null;
    const video =
      compRef.current?.track ?? screenRef.current?.getVideoTracks()[0] ?? cam.getVideoTracks()[0];
    const audio = mixRef.current?.track ?? cam.getAudioTracks()[0];
    return new MediaStream([video, audio].filter((t): t is MediaStreamTrack => !!t));
  };

  const stopShare = async () => {
    const screen = screenRef.current;
    if (!screen) return;
    screenRef.current = null;
    const cam = mediaRef.current;
    const camVideo = cam?.getVideoTracks()[0];
    const mic = cam?.getAudioTracks()[0];
    // Swap back before stopping the screen, so viewers don't get a gap.
    if (camVideo) await publisherRef.current?.replaceTrack(camVideo).catch(() => undefined);
    const mix = mixRef.current;
    mixRef.current = null;
    if (mix) {
      if (mic) await publisherRef.current?.replaceTrack(mic).catch(() => undefined);
      void mix.ctx.close();
    }
    compRef.current?.stop();
    compRef.current = null;
    screen.getTracks().forEach((t) => t.stop());
    setSharing(false);
    setShareAudio(false);
    setComposited(false);
  };

  const startShare = async () => {
    setError(null);
    // Created inside the click, so the browser lets it play (it is closed if unused).
    const ctx = typeof AudioContext !== 'undefined' ? new AudioContext() : null;
    let screen: MediaStream;
    try {
      screen = await navigator.mediaDevices.getDisplayMedia({
        video: { width: { max: 1920 }, height: { max: 1080 }, frameRate: { ideal: 30, max: 30 } },
        audio: true,
        // Chrome and Edge options; other browsers ignore them.
        selfBrowserSurface: 'exclude',
        surfaceSwitching: 'include',
        systemAudio: 'include'
      } as DisplayMediaStreamOptions);
    } catch (err) {
      void ctx?.close();
      // NotAllowedError: the creator closed the picker. Nothing to report.
      if (!(err instanceof DOMException && err.name === 'NotAllowedError'))
        setError('Could not share your screen. Try again, or pick a different window.');
      return;
    }
    const video = screen.getVideoTracks()[0];
    if (!video) {
      screen.getTracks().forEach((t) => t.stop());
      void ctx?.close();
      return;
    }
    // Text and fine detail matter more than smooth motion for most screen shares.
    video.contentHint = 'detail';
    screenRef.current = screen;
    // The browser's own "Stop sharing" button ends the track.
    video.addEventListener('ended', () => void stopShare(), { once: true });

    const screenAudio = screen.getAudioTracks()[0];
    const mic = mediaRef.current?.getAudioTracks()[0];
    if (screenAudio && ctx) {
      const dest = ctx.createMediaStreamDestination();
      for (const t of [mic, screenAudio]) {
        if (t) ctx.createMediaStreamSource(new MediaStream([t])).connect(dest);
      }
      void ctx.resume();
      mixRef.current = { ctx, track: dest.stream.getAudioTracks()[0] };
      await publisherRef.current?.replaceTrack(mixRef.current.track).catch(() => undefined);
    } else {
      void ctx?.close();
    }
    // Screen + camera in one picture where supported; otherwise the screen alone.
    let comp: ScreenCompositor | null = null;
    if (canComposite()) {
      try {
        comp = new ScreenCompositor(video, mediaRef.current?.getVideoTracks()[0] ?? null);
      } catch {
        comp = null;
      }
    }
    compRef.current = comp;
    await publisherRef.current?.replaceTrack(comp?.track ?? video).catch(() => undefined);
    setShareAudio(!!screenAudio && !!ctx);
    setComposited(!!comp);
    setSharing(true);
  };

  // Preview: what viewers get (the composed picture, or the screen with a local-only camera
  // thumbnail when the browser cannot compose).
  useEffect(() => {
    if (videoRef.current) {
      const comp = compRef.current;
      videoRef.current.srcObject =
        (sharing ? (comp ? new MediaStream([comp.track]) : screenRef.current) : mediaRef.current) ??
        null;
    }
    if (camThumbRef.current)
      camThumbRef.current.srcObject = sharing && !composited ? mediaRef.current : null;
  }, [sharing, composited, hasCamera]);

  // Switching to streaming software ends a screen share.
  useEffect(() => {
    if (mode === 'obs') void stopShare();
    // stopShare only touches refs and state setters.
  }, [mode]);

  const toggleTrack = (kind: 'audio' | 'video') => {
    const media = mediaRef.current;
    if (!media) return;
    const next = !(kind === 'audio' ? micOn : camOn);
    (kind === 'audio' ? media.getAudioTracks() : media.getVideoTracks()).forEach(
      (t) => (t.enabled = next)
    );
    if (kind === 'audio') setMicOn(next);
    else setCamOn(next);
  };

  const goLive = useCallback(
    async (opts: { takeover?: boolean } = {}) => {
      endingRef.current = false;
      setError(null);
      const media = mode === 'browser' ? outgoing() : null;
      if (mode === 'browser' && !media) {
        setError('Enable your camera first.');
        return;
      }
      setBusy(true);
      try {
        const res = await api.streams.goLive(
          id,
          mode === 'browser'
            ? {
                mode: 'browser',
                resume: opts.takeover ? undefined : (sessionRef.current ?? undefined),
                takeover: opts.takeover
              }
            : { mode: 'encoder' }
        );
        setStream(res.stream);
        setConflict(null);
        replacedRef.current = false;
        if (mode === 'browser' && media) {
          rememberSession(res.publish.session);
          await publisherRef.current!.start(media, res.publish.whipUrl, res.publish.token);
          toast.success('Connected. You will be live in a few seconds.');
        } else {
          toast.success('Ready. Press “Start Streaming” in OBS now.');
        }
      } catch (err) {
        const code = err instanceof ApiError ? err.code : '';
        if (code === 'PUBLISHING_ELSEWHERE') {
          setConflict('elsewhere');
        } else if (code === 'SESSION_REPLACED') {
          // Another tab or device owns the broadcast now: stop here, don't fight it.
          replacedRef.current = true;
          attemptsRef.current = 0;
          setReconnectAttempt(0);
          rememberSession(null);
          await publisherRef.current?.stop();
          setConflict('replaced');
        } else {
          setError(errorText(err, 'Could not go live'));
        }
      } finally {
        setBusy(false);
      }
    },
    // rememberSession only touches refs/sessionStorage.
    [id, mode]
  );

  // Automatically re-establish the WHIP connection if it drops while broadcasting
  // (network blip, media server restart). Up to 5 attempts: 2s, 4s, 8s, 16s, 16s.
  useEffect(() => {
    if (pubState === 'connected') {
      attemptsRef.current = 0;
      setReconnectAttempt(0);
      setVideoStalled(false);
      return;
    }
    if (pubState !== 'failed' || endingRef.current || replacedRef.current || !broadcasting) return;
    if (mode !== 'browser' || !mediaRef.current) return;
    if (attemptsRef.current >= 5) {
      setError(
        videoStalledRef.current
          ? 'Your browser keeps failing to send video. Close other apps using the camera, then press Reconnect camera.'
          : 'Lost the connection to the media server. Check your network and press Reconnect camera.'
      );
      setReconnectAttempt(0);
      return;
    }
    const delay = Math.min(16000, 2000 * 2 ** attemptsRef.current);
    attemptsRef.current += 1;
    setReconnectAttempt(attemptsRef.current);
    const timer = setTimeout(() => void goLive(), delay);
    return () => clearTimeout(timer);
  }, [pubState, broadcasting, mode, goLive]);

  // Opened while an encoder (OBS) is broadcasting: show the encoder view, not the webcam one.
  useEffect(() => {
    if (stream?.publishSession === 'key' && pubState === 'idle' && !hasCamera) setMode('obs');
  }, [stream?.publishSession, pubState, hasCamera]);

  // Another tab or device took this broadcast over: the browser may keep "sending" for a while
  // (until WebRTC notices the server closed it), so watch the owner field the API reports.
  // Two consecutive mismatching polls, so a poll that raced our own go-live doesn't count.
  const mismatchRef = useRef(0);
  useEffect(() => {
    const owner = stream?.publishSession;
    const mine = sessionRef.current;
    if (
      mode !== 'browser' ||
      pubState !== 'connected' ||
      !mine ||
      owner === undefined ||
      (stream?.status !== 'LIVE' && stream?.status !== 'STARTING')
    ) {
      mismatchRef.current = 0;
      return;
    }
    if (owner === mine) {
      mismatchRef.current = 0;
      return;
    }
    mismatchRef.current += 1;
    if (mismatchRef.current < 2) return;
    mismatchRef.current = 0;
    replacedRef.current = true;
    rememberSession(null);
    void publisherRef.current?.stop();
    setConflict('replaced');
    // rememberSession only touches refs/sessionStorage.
  }, [stream, mode, pubState]);

  // The media server is getting audio but no video (e.g. the camera/encoder started late and
  // the video track missed the server's window). Republishing usually fixes it; try twice.
  useEffect(() => {
    if (!stream?.videoMissing || stream.status !== 'LIVE') return;
    if (mode !== 'browser' || pubState !== 'connected' || videoFixesRef.current >= 2) return;
    const t = setTimeout(() => {
      videoFixesRef.current += 1;
      void goLive();
    }, 4000);
    return () => clearTimeout(t);
  }, [stream?.videoMissing, stream?.status, mode, pubState, goLive]);

  const endStream = async () => {
    endingRef.current = true;
    rememberSession(null);
    videoFixesRef.current = 0;
    attemptsRef.current = 0;
    setReconnectAttempt(0);
    setVideoStalled(false);
    setError(null);
    setBusy(true);
    try {
      await publisherRef.current?.stop();
      const s = await api.streams.end(id);
      setStream(s);
      toast.success(s.status === 'ENDED' ? 'Broadcast ended.' : 'Stopped before going live.');
    } catch (err) {
      setError(errorText(err, 'Could not end the stream'));
    } finally {
      setBusy(false);
    }
  };

  const rotateKey = async () => {
    if (
      keyInfo?.exists &&
      !(await confirm({
        title: 'Generate a new stream key?',
        description: 'The old key stops working immediately. Update OBS with the new key.',
        confirmLabel: 'Generate new key',
        danger: true
      }))
    )
      return;
    try {
      const issued = await api.streamKey.rotate();
      setRevealedKey(issued.key);
      setKeyInfo(issued);
    } catch (err) {
      setError(errorText(err, 'Could not generate a key'));
    }
  };

  const copy = (text: string) => {
    void navigator.clipboard?.writeText(text);
    toast.success('Copied to clipboard.');
  };

  // ---- devices: pick a camera and microphone (switchable live, except while sharing) ----
  const cams = useDeviceList('videoinput', hasCamera);
  const mics = useDeviceList('audioinput', hasCamera);
  const [camId, setCamId] = useState('');
  const [micId, setMicId] = useState('');
  useEffect(() => {
    const media = mediaRef.current;
    if (!hasCamera || !media) return;
    setCamId(media.getVideoTracks()[0]?.getSettings().deviceId ?? '');
    setMicId(media.getAudioTracks()[0]?.getSettings().deviceId ?? '');
  }, [hasCamera]);
  const switchDevice = async (kind: 'video' | 'audio', deviceId: string) => {
    const media = mediaRef.current;
    if (!media || sharing) return;
    try {
      const fresh = await navigator.mediaDevices.getUserMedia(
        kind === 'video'
          ? {
              video: {
                deviceId: { exact: deviceId },
                width: { ideal: 1280 },
                height: { ideal: 720 },
                frameRate: { ideal: 30 }
              }
            }
          : {
              audio: {
                deviceId: { exact: deviceId },
                echoCancellation: true,
                noiseSuppression: true
              }
            }
      );
      const next = (kind === 'video' ? fresh.getVideoTracks() : fresh.getAudioTracks())[0];
      if (!next) return;
      next.enabled = kind === 'video' ? camOn : micOn;
      const old = (kind === 'video' ? media.getVideoTracks() : media.getAudioTracks())[0];
      // While live, swap the track viewers get without reconnecting.
      if (pubState === 'connected') await publisherRef.current?.replaceTrack(next);
      if (old) {
        media.removeTrack(old);
        old.stop();
      }
      media.addTrack(next);
      if (kind === 'video') {
        setCamId(deviceId);
        if (videoRef.current) videoRef.current.srcObject = media;
      } else setMicId(deviceId);
      toast.success(kind === 'video' ? 'Camera switched' : 'Microphone switched');
    } catch {
      toast.error(
        kind === 'video' ? 'Could not start that camera' : 'Could not start that microphone'
      );
    }
  };

  // ---- live charts and this broadcast's numbers ----
  const isLive = stream?.status === 'LIVE';
  const viewerHistory = useHistory(isLive ? stream?.viewerCount : null, isLive, 200);
  const bitrateHistory = useHistory(stats?.bitrateKbps ?? null, pubState === 'connected', 90);
  const sessionQ = useQuery({
    queryKey: ['analytics', 'stream', id, 'live'],
    queryFn: () => api.analytics.stream(id),
    enabled: !!user && isLive,
    refetchInterval: 20_000
  });
  const [linkCopied, setLinkCopied] = useState(false);
  const copyWatchLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/watch/${id}`);
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 1500);
    } catch {
      toast.error('Could not copy the link');
    }
  };

  if (loadError) {
    return (
      <div className="sl-sec-card sl-mgr-blocked">
        <div className="sl-sec-empty">
          <span className="sl-sec-empty-ic">
            <Radio size={18} />
          </span>
          <b>{loadError}</b>
          <Link href="/studio/streams" className="sl-btn sl-btn-sm">
            Back to your streams
          </Link>
        </div>
      </div>
    );
  }
  if (!user || !stream) return <PageSkeleton cards={0} />;
  if (!isOwner) {
    return (
      <div className="sl-sec-card sl-mgr-blocked">
        <div className="sl-sec-empty">
          <span className="sl-sec-empty-ic">
            <Radio size={18} />
          </span>
          <b>You can only open the Studio for your own streams</b>
          <Link href={`/watch/${stream.id}`} className="sl-btn sl-btn-sm">
            Go to the watch page
          </Link>
        </div>
      </div>
    );
  }

  // OBS's "Stream key" field: the path plus the publisher credentials.
  const obsKey = `${user.username}?user=publisher&pass=${revealedKey ?? '<your-stream-key>'}`;

  const live = stream.status === 'LIVE';
  const elapsed =
    live && stream.startedAt
      ? Math.max(0, Math.floor((now - new Date(stream.startedAt).getTime()) / 1000))
      : 0;
  const clock = `${Math.floor(elapsed / 3600)}:${String(Math.floor((elapsed % 3600) / 60)).padStart(2, '0')}:${String(elapsed % 60).padStart(2, '0')}`;

  // Overall health: browser → from WebRTC stats; OBS → whether the server receives video.
  const health: { label: string; tone: 'ok' | 'warn' | 'bad' | 'idle' } =
    live && stream.videoMissing
      ? { label: 'Audio only, no video', tone: 'bad' }
      : mode === 'obs'
        ? live
          ? { label: 'Receiving video', tone: 'ok' }
          : stream.status === 'STARTING'
            ? { label: 'Waiting for encoder', tone: 'warn' }
            : { label: 'Encoder offline', tone: 'idle' }
        : pubState !== 'connected'
          ? { label: CONNECTION_LABEL[pubState], tone: pubState === 'failed' ? 'bad' : 'idle' }
          : stats?.lossRate != null && stats.lossRate > 0.05
            ? { label: 'Poor: packet loss', tone: 'bad' }
            : stats?.bitrateKbps != null && stats.bitrateKbps < 800
              ? { label: 'Fair: low bitrate', tone: 'warn' }
              : { label: 'Excellent', tone: 'ok' };

  const language = (() => {
    if (!stream.language) return null;
    try {
      return (
        new Intl.DisplayNames(undefined, { type: 'language' }).of(stream.language) ??
        stream.language
      );
    } catch {
      return stream.language;
    }
  })();

  const facts: [string, string][] = [
    [
      'Visibility',
      { PUBLIC: 'Public', UNLISTED: 'Unlisted', PRIVATE: 'Private' }[stream.visibility]
    ],
    ['Language', language ?? 'Not set'],
    ['Audience', stream.isMature ? '18+ only' : 'Everyone'],
    ['Replay', stream.recordReplay ? 'Saved' : 'Off'],
    ['Paid promotion', stream.paidPromotion ? 'Disclosed' : 'No'],
    ['Last live', stream.startedAt ? new Date(stream.startedAt).toLocaleString() : 'Never']
  ];

  const session = sessionQ.data?.totals;
  const healthTiles: [string, string][] = [
    ['Bitrate', stats?.bitrateKbps != null ? `${(stats.bitrateKbps / 1000).toFixed(1)} Mbps` : '—'],
    ['Frame rate', stats?.fps != null ? `${Math.round(stats.fps)} fps` : '—'],
    ['Resolution', stats?.height ? `${stats.height}p` : '—'],
    ['Packet loss', stats?.lossRate != null ? `${(stats.lossRate * 100).toFixed(1)}%` : '—']
  ];
  const micTrack = mediaRef.current?.getAudioTracks()[0] ?? null;

  return (
    <div className="sl-mgr">
      <header className="sl-mgr-head">
        <div className="sl-mgr-headline">
          <div className="sl-mgr-status">
            <StatusPill status={stream.status} />
            {live && <span className="sl-mgr-clock">{clock}</span>}
            {live && (
              <span className="sl-mgr-watching">
                <Eye size={14} /> {formatViewers(stream.viewerCount)} watching
              </span>
            )}
            {sharing && (
              <span className="sl-mgr-watching">
                <MonitorUp size={14} /> Sharing your screen
              </span>
            )}
          </div>
          <h1>{stream.title}</h1>
        </div>
        <div className="sl-mgr-actions">
          <button type="button" className="sl-btn" onClick={() => void copyWatchLink()}>
            {linkCopied ? <Check size={15} /> : <Link2 size={15} />}
            {linkCopied ? 'Copied' : 'Copy link'}
          </button>
          <Link href={`/watch/${stream.id}`} target="_blank" className="sl-btn">
            <ExternalLink size={15} /> Watch page
          </Link>
          {broadcasting ? (
            <button type="button" className="sl-btn sl-mgr-end" onClick={endStream} disabled={busy}>
              <Square size={13} fill="currentColor" />
              {busy ? 'Ending…' : 'End stream'}
            </button>
          ) : (
            <button
              type="button"
              className="sl-btn sl-btn-live sl-mgr-golive"
              onClick={() => void goLive()}
              disabled={busy}
            >
              <Radio size={16} />
              {busy ? 'Starting…' : 'Go live'}
            </button>
          )}
        </div>
      </header>

      {error && (
        <div className="sl-mgr-alert bad" role="alert">
          {error}
        </div>
      )}
      {conflict && (
        <div className="sl-mgr-alert bad" role="alert">
          <span>
            {conflict === 'elsewhere'
              ? 'You are already live from another tab or device.'
              : 'You started broadcasting from another tab or device, so this one stopped.'}
          </span>
          <button
            type="button"
            className="sl-btn sl-btn-sm"
            onClick={() => void goLive({ takeover: true })}
            disabled={busy || (mode === 'browser' && !hasCamera)}
          >
            Take over here
          </button>
        </div>
      )}
      {stream.videoMissing && stream.status === 'LIVE' && (
        <div className="sl-mgr-alert bad" role="alert">
          {mode === 'browser'
            ? 'StreamLine is receiving your audio but not your video, so viewers see no picture. ' +
              (pubState === 'connected' && videoFixesRef.current < 2
                ? 'Reconnecting your camera…'
                : 'Check that no other app is using the camera, then press Reconnect.')
            : 'Your encoder is sending audio only. Check the video source in OBS (Settings → Output and your scene).'}
        </div>
      )}
      {reconnectAttempt > 0 && (
        <div className="sl-mgr-alert warn" role="status">
          {videoStalled ? 'Your browser stopped sending video.' : 'Connection lost.'} Reconnecting
          automatically (attempt {reconnectAttempt} of 5)… Viewers see “reconnecting” for up to 15
          seconds before the stream ends.
        </div>
      )}
      {stream.reconnecting && reconnectAttempt === 0 && mode === 'obs' && (
        <div className="sl-mgr-alert warn" role="status">
          The media server lost your encoder. Restart streaming in OBS within 15 seconds.
        </div>
      )}

      <div className="sl-mgr-grid">
        <div className="sl-mgr-main">
          <section className="sl-sec" aria-label="Broadcast">
            <div className="sl-mgr-stagebar">
              <div
                className="sl-lobby-seg sl-mgr-source"
                role="tablist"
                aria-label="Broadcast source"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'browser'}
                  className={mode === 'browser' ? 'on' : ''}
                  onClick={() => setMode('browser')}
                  disabled={broadcasting}
                >
                  <Video size={14} /> Webcam
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'obs'}
                  className={mode === 'obs' ? 'on' : ''}
                  onClick={() => setMode('obs')}
                  disabled={broadcasting}
                >
                  <Cable size={14} /> Streaming software
                </button>
              </div>
              {mode === 'browser' && hasCamera && (
                <div className="sl-mgr-devices">
                  <label>
                    <Video size={14} />
                    <select
                      value={camId}
                      onChange={(e) => void switchDevice('video', e.target.value)}
                      disabled={sharing || cams.length < 2}
                      aria-label="Camera"
                      title={sharing ? 'Stop sharing your screen to switch cameras' : 'Camera'}
                    >
                      {cams.map((d, i) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.label || `Camera ${i + 1}`}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <Mic size={14} />
                    <select
                      value={micId}
                      onChange={(e) => void switchDevice('audio', e.target.value)}
                      disabled={sharing || mics.length < 2}
                      aria-label="Microphone"
                      title={
                        sharing ? 'Stop sharing your screen to switch microphones' : 'Microphone'
                      }
                    >
                      {mics.map((d, i) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.label || `Microphone ${i + 1}`}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
            </div>

            {mode === 'browser' ? (
              <div className="sl-mgr-stage">
                <video
                  ref={videoRef}
                  autoPlay
                  muted
                  playsInline
                  className={sharing ? 'sl-cam-screen' : undefined}
                  style={{ display: hasCamera ? 'block' : 'none' }}
                />
                {sharing && !composited && (
                  <div className="sl-cam-thumb">
                    <video ref={camThumbRef} autoPlay muted playsInline />
                    <span>Only you see this</span>
                  </div>
                )}
                {!hasCamera && (
                  <div className="sl-mgr-stage-ph">
                    <span className="sl-mgr-stage-ic">
                      <Video size={22} />
                    </span>
                    <b>Preview your camera</b>
                    <span>Check how you look and sound, then go live.</span>
                    <button type="button" className="sl-btn sl-btn-primary" onClick={enableCamera}>
                      <Video size={15} /> Enable camera
                    </button>
                  </div>
                )}
                {hasCamera && (
                  <div className="sl-mgr-stage-top">
                    {live ? (
                      <span className="sl-mgr-tag live">
                        <i /> Live · {clock}
                      </span>
                    ) : (
                      <span className="sl-mgr-tag">Preview: only you see this</span>
                    )}
                    {live && (
                      <span className="sl-mgr-tag">
                        <Eye size={13} /> {formatViewers(stream.viewerCount)}
                      </span>
                    )}
                  </div>
                )}
                {hasCamera && (
                  <div className="sl-mgr-stage-bottom">
                    <MicMeter track={micTrack} muted={!micOn} />
                    <div className="sl-mgr-ctl-row">
                      <button
                        type="button"
                        className={`sl-lobby-ctl ${micOn ? '' : 'off'}`}
                        onClick={() => toggleTrack('audio')}
                        aria-label={micOn ? 'Mute microphone' : 'Unmute microphone'}
                        title={micOn ? 'Mute microphone' : 'Unmute microphone'}
                      >
                        {micOn ? <Mic size={19} /> : <MicOff size={19} />}
                      </button>
                      <button
                        type="button"
                        className={`sl-lobby-ctl ${camOn ? '' : 'off'}`}
                        onClick={() => toggleTrack('video')}
                        aria-label={camOn ? 'Turn camera off' : 'Turn camera on'}
                        title={camOn ? 'Turn camera off' : 'Turn camera on'}
                      >
                        {camOn ? <Video size={19} /> : <VideoOff size={19} />}
                      </button>
                      {canShare && (
                        <button
                          type="button"
                          className={`sl-lobby-ctl ${sharing ? 'active' : ''}`}
                          onClick={() => void (sharing ? stopShare() : startShare())}
                          aria-label={sharing ? 'Stop sharing your screen' : 'Share your screen'}
                          title={sharing ? 'Stop sharing' : 'Share your screen'}
                        >
                          {sharing ? <MonitorX size={19} /> : <MonitorUp size={19} />}
                        </button>
                      )}
                    </div>
                    <span />
                  </div>
                )}
                {broadcasting && hasCamera && pubState !== 'connected' && (
                  <button
                    type="button"
                    className="sl-btn sl-btn-sm sl-mgr-reconnect"
                    onClick={() => void goLive()}
                    disabled={busy}
                  >
                    Reconnect camera
                  </button>
                )}
              </div>
            ) : (
              <div className="sl-mgr-stage encoder">
                <div className="sl-mgr-stage-ph">
                  <span className="sl-mgr-stage-ic">
                    <Layers size={22} />
                  </span>
                  <b>
                    {!live
                      ? stream.status === 'STARTING'
                        ? 'Waiting for your encoder…'
                        : 'Press Go live, then Start Streaming in OBS'
                      : stream.videoMissing
                        ? 'Receiving audio only from your encoder'
                        : 'Receiving video from your encoder'}
                  </b>
                  <span>Your server URL and stream key are below.</span>
                </div>
                {live && (
                  <div className="sl-mgr-stage-top">
                    <span className="sl-mgr-tag live">
                      <i /> Live · {clock}
                    </span>
                  </div>
                )}
              </div>
            )}
            {mode === 'browser' && sharing && (
              <p className="sl-mgr-note" role="status">
                <MonitorUp size={15} />
                <span>
                  {composited
                    ? `Viewers see your screen with your camera in the corner${shareAudio ? ', and hear its sound with your mic' : ''}. It keeps going while you use other apps or tabs.`
                    : `Viewers see your screen${shareAudio ? ' and hear its sound with your mic' : ''}. This browser can't add your camera on top; use Chrome or Edge for that.`}
                </span>
              </p>
            )}

            <div className="sl-sec-body sl-cols-4 sl-mgr-session">
              <div className="sl-stile">
                <div className="sl-stile-label">
                  <Eye size={15} /> Watching now
                </div>
                <div className="sl-stile-value">
                  {live ? formatViewers(stream.viewerCount) : '—'}
                </div>
                <div className="sl-stile-foot">
                  {live ? `Peak ${formatViewers(stream.peakViewers)}` : 'Once you are live'}
                </div>
                {viewerHistory.length > 1 && <Sparkline values={viewerHistory} />}
              </div>
              <div className="sl-stile">
                <div className="sl-stile-label">
                  <Users size={15} /> Unique viewers
                </div>
                <div className="sl-stile-value">{session ? session.uniqueViewers : '—'}</div>
                <div className="sl-stile-foot">
                  {session ? `${minutesText(session.viewerMinutes)} watched` : 'This broadcast'}
                </div>
              </div>
              <div className="sl-stile">
                <div className="sl-stile-label">
                  <MessageSquare size={15} /> Chat messages
                </div>
                <div className="sl-stile-value">{session ? session.chatMessages : '—'}</div>
                <div className="sl-stile-foot">
                  {session
                    ? `${session.chatters} chatter${session.chatters === 1 ? '' : 's'}`
                    : 'This broadcast'}
                </div>
              </div>
              <div className="sl-stile">
                <div className="sl-stile-label">
                  <UserPlus size={15} /> New followers
                </div>
                <div className="sl-stile-value">{session ? `+${session.newFollowers}` : '—'}</div>
                <div className="sl-stile-foot">This broadcast</div>
              </div>
            </div>
          </section>

          <section className="sl-sec" aria-labelledby="sm-health">
            <h2 className="sl-sec-head" id="sm-health">
              <HeartPulse size={16} /> Stream health
              <span className={`sl-mgr-health ${health.tone}`}>
                <i /> {health.label}
              </span>
            </h2>
            <div className="sl-sec-card sl-mgr-healthcard">
              <dl className="sl-mgr-health-tiles">
                {healthTiles.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              {bitrateHistory.length > 1 && (
                <div className="sl-mgr-bitrate">
                  <span>Bitrate, last {Math.round(bitrateHistory.length)} s</span>
                  <Sparkline values={bitrateHistory} height={44} />
                </div>
              )}
              <div className="sl-mgr-qualities">
                <span>Viewer qualities</span>
                {live && !stream.qualities.includes('source') ? (
                  stream.qualities.map((q) => (
                    <span key={q} className="sl-mgr-chip">
                      {q}
                    </span>
                  ))
                ) : (
                  <span className="sl-muted">
                    {live
                      ? 'Single quality, adaptive versions starting…'
                      : 'Available once you are live'}
                  </span>
                )}
              </div>
            </div>
          </section>

          {mode === 'obs' && (
            <section className="sl-sec" aria-labelledby="sm-encoder">
              <h2 className="sl-sec-head" id="sm-encoder">
                <KeyRound size={16} /> Encoder setup
                <span className="sl-sec-head-link">
                  <Link href="/studio/setup">Recommended settings</Link>
                </span>
              </h2>
              <div className="sl-sec-card sl-keycard">
                <div className="sl-copyfield">
                  <span className="sl-copyfield-label">Server URL</span>
                  <div className="sl-copyfield-box">
                    <code>{`${RTMP_BASE}/live`}</code>
                    <button
                      type="button"
                      className="sl-btn sl-btn-sm"
                      onClick={() => copy(`${RTMP_BASE}/live`)}
                      aria-label="Copy server"
                    >
                      <Copy size={14} /> Copy
                    </button>
                  </div>
                </div>
                <div className="sl-copyfield">
                  <span className="sl-copyfield-label">Stream key</span>
                  {revealedKey ? (
                    <div className="sl-copyfield-box">
                      <code>{obsKey}</code>
                      <button
                        type="button"
                        className="sl-btn sl-btn-sm"
                        onClick={() => copy(obsKey)}
                        aria-label="Copy stream key"
                      >
                        <Copy size={14} /> Copy
                      </button>
                    </div>
                  ) : (
                    <div className="sl-copyfield-box">
                      <code>
                        {keyInfo?.exists
                          ? `${keyInfo.prefix}${'•'.repeat(16)}`
                          : 'No stream key yet'}
                      </code>
                      <button type="button" className="sl-btn sl-btn-sm" onClick={rotateKey}>
                        <KeyRound size={14} />
                        {keyInfo?.exists ? 'Create new key' : 'Create key'}
                      </button>
                    </div>
                  )}
                </div>
                <div className="sl-keyfoot">
                  <span>
                    In OBS: Settings → Stream → Custom, paste both, press <b>Go live</b> here, then{' '}
                    <b>Start Streaming</b>.
                  </span>
                </div>
              </div>
            </section>
          )}

          <section className="sl-sec" aria-labelledby="sm-details">
            <h2 className="sl-sec-head" id="sm-details">
              <Pencil size={16} /> Stream details
              <span className="sl-sec-head-link">
                <Link href={`/studio/streams/${stream.id}/edit`}>Edit all details</Link>
              </span>
            </h2>
            <div className="sl-sec-card sl-mgr-details">
              <QuickEdit stream={stream} onSaved={setStream} />
              <div className="sl-mgr-desc">
                <p>{stream.description || 'No description yet.'}</p>
                {stream.tags.length > 0 && (
                  <div className="sl-mgr-tags">
                    {stream.tags.slice(0, 8).map((t) => (
                      <span key={t} className="sl-mgr-chip">
                        #{t}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <dl className="sl-mgr-facts">
                {facts.map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </section>
        </div>

        <aside className="sl-mgr-side">
          <section className="sl-sec sl-mgr-chatsec" aria-label="Live chat">
            <ChatControls />
            <ChatPanel
              streamId={stream.id}
              open={broadcasting}
              className="sl-cr-chat sl-mgr-chat"
            />
          </section>
        </aside>
      </div>
    </div>
  );
}
