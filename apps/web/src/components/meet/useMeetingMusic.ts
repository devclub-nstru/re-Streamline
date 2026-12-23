'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  useConnectionState,
  useDataChannel,
  useLocalParticipant,
  useParticipants,
  useSpeakingParticipants
} from '@livekit/components-react';
import { ConnectionState, type Participant } from 'livekit-client';
import {
  DRIFT_MS,
  MUSIC_TOPIC,
  acceptState,
  advanceIfEnded,
  applyRequest,
  emptyMusic,
  parseMusicMessage,
  positionAt,
  takeOver,
  type ListenMode,
  type MusicMessage,
  type MusicRequest,
  type MusicState
} from '@/lib/music';
import { streamUrl } from '@/lib/audius';

const PREFS = 'sl-meet-music';
const DUCKED = 0.25;

interface Prefs {
  /** Play the call's music for me. On by default: music just plays. */
  listen: boolean;
  volume: number;
  duck: boolean;
}
const DEFAULT_PREFS: Prefs = { listen: true, volume: 0.5, duck: true };

function loadPrefs(): Prefs {
  try {
    const v = JSON.parse(localStorage.getItem(PREFS) ?? 'null');
    if (v && typeof v.volume === 'number' && typeof v.duck === 'boolean') {
      return { ...DEFAULT_PREFS, ...v, listen: v.listen !== false };
    }
  } catch {
    /* first time */
  }
  return DEFAULT_PREFS;
}

const isHostParticipant = (p: Participant | undefined) => {
  try {
    return JSON.parse(p?.metadata || '{}').host === true;
  } catch {
    return false;
  }
};

const newKey = () => Math.random().toString(36).slice(2, 12);

/**
 * Meeting music (ADR-0015): the shared state over the `music` data topic, and this person's
 * own player kept in step with it. Nothing goes to our server.
 */
export function useMeetingMusic() {
  const { localParticipant } = useLocalParticipant();
  const participants = useParticipants();
  const me = localParticipant.identity;

  const [state, setStateRaw] = useState<MusicState>(emptyMusic);
  const stateRef = useRef(state);
  const setState = useCallback((s: MusicState) => {
    stateRef.current = s;
    setStateRaw(s);
  }, []);
  const [statuses, setStatuses] = useState<Record<string, ListenMode>>({});
  const [prefs, setPrefsRaw] = useState<Prefs>(DEFAULT_PREFS);
  useEffect(() => setPrefsRaw(loadPrefs()), []);
  const mode: ListenMode = prefs.listen ? 'on' : 'off';
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const participantsRef = useRef(participants);
  participantsRef.current = participants;
  const present = (id: string | null) =>
    !!id && participantsRef.current.some((p) => p.identity === id);

  /* ---------------- messages ---------------- */

  const encoder = useMemo(() => new TextEncoder(), []);
  const decoder = useMemo(() => new TextDecoder(), []);
  const handler = useRef<(from: string, m: MusicMessage) => void>(() => undefined);
  const { send } = useDataChannel(MUSIC_TOPIC, (msg) => {
    const from = msg.from?.identity;
    if (!from || from === me) return;
    const m = parseMusicMessage(decoder.decode(msg.payload));
    if (m) handler.current(from, m);
  });
  const sendRef = useRef(send);
  sendRef.current = send;
  const connection = useConnectionState();
  const connected = connection === ConnectionState.Connected;
  const connectedRef = useRef(connected);
  connectedRef.current = connected;
  const broadcast = useCallback(
    (m: MusicMessage, to?: string[]) =>
      // Sending before the call is connected can leave LiveKit's sender on a closed connection.
      connectedRef.current &&
      void sendRef
        .current(encoder.encode(JSON.stringify(m)), {
          reliable: true,
          ...(to ? { destinationIdentities: to } : {})
        })
        .catch(() => undefined),
    [encoder]
  );

  /** The DJ changes the state: keep it and tell everyone. */
  const commit = useCallback(
    (next: MusicState) => {
      if (next === stateRef.current) return;
      setState(next);
      broadcast({ t: 'state', s: next });
    },
    [broadcast, setState]
  );

  handler.current = (from, m) => {
    const s = stateRef.current;
    switch (m.t) {
      case 'state': {
        const sender = participantsRef.current.find((p) => p.identity === from);
        if (
          acceptState(s, m.s, from, {
            djPresent: present(s.dj),
            fromHost: isHostParticipant(sender)
          })
        ) {
          setState(m.s);
        }
        break;
      }
      case 'req':
        if (s.dj === me) commit(applyRequest(s, m.r, from, Date.now(), newKey));
        break;
      case 'hello':
        if (s.dj === me) broadcast({ t: 'state', s }, [from]);
        if (modeRef.current !== 'off') broadcast({ t: 'status', mode: modeRef.current }, [from]);
        break;
      case 'status':
        setStatuses((x) => ({ ...x, [from]: m.mode }));
        break;
    }
  };

  // Once connected, ask for the current state (late joiners).
  useEffect(() => {
    if (!connected) return;
    const t = setTimeout(() => broadcast({ t: 'hello' }), 600);
    return () => clearTimeout(t);
  }, [connected, broadcast]);

  const isDj = state.dj === me;
  // The DJ moves on when a track ends, and repeats the state so drift and missed messages heal.
  useEffect(() => {
    if (!isDj) return;
    const tick = setInterval(() => commit(advanceIfEnded(stateRef.current, Date.now())), 1000);
    const beat = setInterval(() => broadcast({ t: 'state', s: stateRef.current }), 5000);
    return () => {
      clearInterval(tick);
      clearInterval(beat);
    };
  }, [isDj, commit, broadcast]);

  /** Anyone may ask; the DJ decides. With no DJ, the first song makes you the DJ. */
  const dispatch = useCallback(
    (req: MusicRequest) => {
      const s = stateRef.current;
      const now = Date.now();
      if (s.dj === me) commit(applyRequest(s, req, me, now, newKey));
      else if (!s.dj || !present(s.dj)) {
        if (req.a === 'add' || req.a === 'playNow') {
          commit(applyRequest(takeOver(s, me, now), req, me, now, newKey));
        }
      } else broadcast({ t: 'req', r: req }, [s.dj]);
    },
    [me, commit, broadcast]
  );

  const takeOverDj = useCallback(
    () => commit(takeOver(stateRef.current, me, Date.now())),
    [me, commit]
  );

  /* ---------------- this person's player ---------------- */

  const setPrefs = useCallback((p: Partial<Prefs>) => {
    setPrefsRaw((cur) => {
      const next = { ...cur, ...p };
      try {
        localStorage.setItem(PREFS, JSON.stringify(next));
      } catch {
        /* private mode */
      }
      return next;
    });
  }, []);

  // Others see who is listening.
  useEffect(() => {
    if (connected) broadcast({ t: 'status', mode });
  }, [connected, mode, broadcast]);

  const audio = useRef<HTMLAudioElement | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [loading, setLoading] = useState(false);
  const [playerError, setPlayerError] = useState<string | null>(null);

  useEffect(() => {
    const el = new Audio();
    el.preload = 'auto';
    audio.current = el;
    const onWait = () => setLoading(true);
    const onPlaying = () => {
      setLoading(false);
      setBlocked(false);
      setPlayerError(null);
    };
    const onError = () => {
      if (!el.getAttribute('src')) return;
      setLoading(false);
      setPlayerError('This song cannot play right now. Try the next one.');
    };
    el.addEventListener('waiting', onWait);
    el.addEventListener('playing', onPlaying);
    el.addEventListener('error', onError);
    return () => {
      el.removeEventListener('waiting', onWait);
      el.removeEventListener('playing', onPlaying);
      el.removeEventListener('error', onError);
      el.pause();
      el.removeAttribute('src');
      el.load();
      audio.current = null;
    };
  }, []);

  /** Puts this browser's audio on the shared track, position and play/pause. */
  const sync = useCallback(() => {
    const el = audio.current;
    if (!el) return;
    const s = stateRef.current;
    if (modeRef.current === 'off' || !s.track) {
      if (!el.paused) el.pause();
      if (!s.track && el.getAttribute('src')) {
        el.removeAttribute('src');
        el.load();
        setPlayerError(null);
      }
      return;
    }
    const target = positionAt(s, Date.now()) / 1000;
    if (el.dataset.track !== s.track.id) {
      el.dataset.track = s.track.id;
      setPlayerError(null);
      setLoading(true);
      el.src = streamUrl(s.track.id);
      el.currentTime = target;
    } else if (el.readyState >= 1 && Math.abs(el.currentTime - target) * 1000 > DRIFT_MS) {
      el.currentTime = target;
    }
    if (s.playing && el.paused) {
      el.play().then(
        () => setBlocked(false),
        (err: unknown) => {
          // The browser wants a click before sound. "Tap to play" in the panel and chip.
          if (err instanceof DOMException && err.name === 'NotAllowedError') setBlocked(true);
        }
      );
    } else if (!s.playing && !el.paused) {
      el.pause();
    }
  }, []);

  useEffect(sync, [sync, state.v, mode]);
  // Seek once the new song's length is known, so joining mid-song starts at the right place.
  useEffect(() => {
    const el = audio.current;
    if (!el) return;
    el.addEventListener('loadedmetadata', sync);
    return () => el.removeEventListener('loadedmetadata', sync);
  }, [sync]);
  useEffect(() => {
    const t = setInterval(sync, 2000);
    return () => clearInterval(t);
  }, [sync]);

  /** From a click: lets the browser play sound. */
  const unblock = useCallback(() => {
    setBlocked(false);
    if (!prefs.listen) setPrefs({ listen: true });
    const el = audio.current;
    if (el && stateRef.current.track && stateRef.current.playing)
      void el.play().catch(() => undefined);
  }, [prefs.listen, setPrefs]);

  // Quieter while someone else talks.
  const speaking = useSpeakingParticipants();
  const othersTalking = speaking.some((p) => !p.isLocal);
  const [ducked, setDucked] = useState(false);
  useEffect(() => {
    if (othersTalking) {
      setDucked(true);
      return;
    }
    // Hold briefly so the music doesn't pump between words.
    const t = setTimeout(() => setDucked(false), 900);
    return () => clearTimeout(t);
  }, [othersTalking]);
  const isDucked = prefs.duck && ducked;
  useEffect(() => {
    if (!audio.current) return;
    audio.current.volume = Math.max(0, Math.min(1, prefs.volume * (isDucked ? DUCKED : 1)));
  }, [prefs.volume, isDucked]);

  const listeners =
    Object.entries(statuses).filter(
      ([id, m]) => m === 'on' && participants.some((p) => p.identity === id)
    ).length + (mode === 'on' ? 1 : 0);

  return {
    state,
    me,
    isDj,
    djPresent: present(state.dj),
    canControl: isDj || state.control === 'everyone',
    statuses,
    listeners,
    mode,
    prefs,
    setPrefs,
    blocked: blocked && mode === 'on' && !!state.track && state.playing,
    unblock,
    loading: loading && mode === 'on' && !!state.track && state.playing,
    playerError: mode === 'on' && state.track ? playerError : null,
    ducked: mode === 'on' && isDucked && !!state.track,
    dispatch,
    takeOverDj
  };
}

export type MeetingMusic = ReturnType<typeof useMeetingMusic>;
