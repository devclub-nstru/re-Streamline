'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import type { ChannelProfile, RecordingDTO, StreamDTO } from '@streamline/types';
import { api, ApiError } from '@/lib/api';
import { Avatar, StatusPill, formatViewers } from '@/components/app/ui';
import { Icon } from '@/components/app/Icon';
import { FollowButton } from '@/components/app/FollowButton';
import { ChatPanel } from '@/components/app/ChatPanel';
import dynamic from 'next/dynamic';

import { PlayerSkeleton } from '@/components/app/primitives';
import {
  AgeGate,
  PaidPromotionChip,
  UpcomingState,
  scheduleLabel,
  useAgeGate
} from '@/components/app/StreamNotices';
import { languageName } from '@/lib/language';
import { Languages } from 'lucide-react';
import { ReportDialog } from '@/components/app/ReportDialog';
import { useSession } from '@/lib/session';
import { useViewerHeartbeat } from '@/hooks/useViewerHeartbeat';

// The player (Video.js + hls.js) is large; load it only when a video is shown.
const VideoPlayer = dynamic(
  () => import('@/components/app/VideoPlayer').then((m) => m.VideoPlayer),
  { ssr: false, loading: () => <div className="sl-vplayer" /> }
);

const OFFLINE_TEXT: Record<StreamDTO['status'], [string, string]> = {
  OFFLINE: ['This stream is offline', 'Check back later.'],
  STARTING: ['Starting soon', 'The creator is getting ready. This page updates automatically.'],
  LIVE: ['', ''],
  ENDED: ['This broadcast has ended', 'No replay is available for this broadcast.']
};

export default function WatchPage() {
  const { id } = useParams<{ id: string }>();
  const [stream, setStream] = useState<StreamDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [latency, setLatency] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const [channel, setChannel] = useState<ChannelProfile | null>(null);
  const [replay, setReplay] = useState<RecordingDTO | null>(null);
  const [reporting, setReporting] = useState(false);
  const { user } = useSession();
  // Bumped when the creator comes back from a reconnect, to rebuild the player cleanly.
  const [playerEpoch, setPlayerEpoch] = useState(0);
  const wasReconnecting = useRef(false);

  const live = stream?.status === 'LIVE';
  const [ageOk, confirmAge] = useAgeGate(id, !!stream?.isMature, stream?.creator.id);
  const heartbeatCount = useViewerHeartbeat(id, live && !stream?.reconnecting);
  const creatorName = stream?.creator.username;

  useEffect(() => {
    if (!creatorName) return;
    api.users
      .channel(creatorName)
      .then(setChannel)
      .catch(() => undefined);
  }, [creatorName]);

  const ended = stream?.status === 'ENDED';
  useEffect(() => {
    if (!ended) return;
    api.recordings
      .list({ streamId: id, limit: 1 })
      .then((r) => setReplay(r.recordings[0] ?? null))
      .catch(() => undefined);
  }, [ended, id]);

  useEffect(() => {
    const reconnecting = !!stream?.reconnecting;
    if (wasReconnecting.current && !reconnecting) setPlayerEpoch((n) => n + 1);
    wasReconnecting.current = reconnecting;
  }, [stream?.reconnecting]);

  // Poll the stream record so the page reacts to go-live / end / ladder becoming ready.
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const s = await api.streams.get(id);
        if (active) {
          setStream(s);
          setError(null);
        }
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof ApiError && err.status === 404
            ? 'Stream not found.'
            : 'Could not load this stream.'
        );
      }
    };
    void load();
    const timer = setInterval(load, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [id]);

  const playbackUrl = stream?.reconnecting ? null : (stream?.playbackUrl ?? null);
  // Live links are signed and re-signed hourly (`/hls/<expires>/<sig>/<user>/…`). Only
  // restart the player when the stream itself changes, not when the signature rotates;
  // an expired link (403/410) reloads with the latest one.
  const playbackKey = playbackUrl?.replace(/\/hls\/\d+\/[^/]+\//, '/hls/') ?? null;
  const latestUrl = useRef(playbackUrl);
  latestUrl.current = playbackUrl;

  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard unavailable
    }
  };

  if (error) {
    return (
      <div className="sl-card">
        <div className="sl-empty">
          <b>{error}</b>
          <Link href="/" className="sl-btn" style={{ marginTop: 12 }}>
            Back to Discover
          </Link>
        </div>
      </div>
    );
  }
  if (!stream) return <PlayerSkeleton />;
  const upcoming =
    stream.status === 'OFFLINE' &&
    !!stream.scheduledFor &&
    new Date(stream.scheduledFor).getTime() > Date.now() - 15 * 60_000;

  const viewers = heartbeatCount ?? stream.viewerCount;
  const [offTitle, offText] = OFFLINE_TEXT[stream.status];

  return (
    <div className="sl-watch">
      <div>
        <div className="sl-player">
          {!ageOk ? (
            <AgeGate onConfirm={confirmAge} />
          ) : upcoming ? (
            <UpcomingState
              scheduledFor={stream.scheduledFor!}
              canFollow={!!channel && !channel.isSelf && !channel.isFollowing}
            />
          ) : live && stream.reconnecting ? (
            <div className="sl-player-state">
              <div>
                <b>The creator is reconnecting…</b>
                The stream will resume automatically.
              </div>
            </div>
          ) : live && stream.videoMissing ? (
            <div className="sl-player-state">
              <div>
                <b>The creator’s video isn’t coming through</b>
                They are live, but no picture is reaching StreamLine right now. This page updates on
                its own as soon as it does.
              </div>
            </div>
          ) : live && playbackKey && latestUrl.current ? (
            <VideoPlayer
              key={`${playbackKey}#${playerEpoch}`}
              src={latestUrl.current}
              live
              title={stream.title}
              onLatency={setLatency}
              onAuthExpired={() => setPlayerEpoch((n) => n + 1)}
            />
          ) : live ? (
            <div className="sl-player-state">
              <div>
                <b>Starting the video…</b>
              </div>
            </div>
          ) : (
            <div className="sl-player-state">
              <div>
                <b>{offTitle}</b>
                {stream.status === 'ENDED' && replay ? (
                  <Link
                    href={`/vod/${replay.id}`}
                    className="sl-btn sl-btn-primary"
                    style={{ marginTop: 12 }}
                  >
                    Watch the replay
                  </Link>
                ) : (
                  offText
                )}
              </div>
            </div>
          )}
          {live && ageOk && stream.paidPromotion && (
            <div className="sl-player-tr">
              <PaidPromotionChip overlay />
            </div>
          )}
          {live && (
            <div className="sl-player-tl">
              <span className="sl-badge sl-badge-live">Live</span>
              <span className="sl-badge sl-badge-dark">
                <Icon name="eye" size={13} />
                {formatViewers(viewers)} watching
              </span>
              {latency !== null && !stream.reconnecting && (
                <span className="sl-badge sl-badge-dark">
                  {latency < 60
                    ? `${latency.toFixed(1)}s behind`
                    : `${Math.floor(latency / 60)}:${String(Math.round(latency % 60)).padStart(2, '0')} behind`}
                </span>
              )}
            </div>
          )}
        </div>

        <div className="sl-vod-info">
          <h1 className="sl-vod-title">{stream.title}</h1>
          <div className="sl-vod-bar">
            <div className="sl-vod-channel">
              <Link
                href={`/channel/${stream.creator.username}`}
                aria-label={`${stream.creator.username}'s channel`}
              >
                <Avatar name={stream.creator.username} size={44} src={channel?.avatarUrl ?? null} />
              </Link>
              <div>
                <Link href={`/channel/${stream.creator.username}`}>
                  <b>{channel?.displayName || stream.creator.username}</b>
                </Link>
                <small>
                  {channel
                    ? `${formatViewers(channel.followerCount)} follower${channel.followerCount === 1 ? '' : 's'}`
                    : `@${stream.creator.username}`}
                </small>
              </div>
              {channel && !channel.isSelf && (
                <FollowButton
                  key={channel.username}
                  username={channel.username}
                  initialFollowing={channel.isFollowing}
                  onChange={(_f, followerCount) =>
                    setChannel((c) => (c ? { ...c, followerCount } : c))
                  }
                />
              )}
            </div>
            <div className="sl-vod-actions">
              <button type="button" className="sl-btn" onClick={share}>
                <Icon name="share" />
                {copied ? 'Link copied' : 'Share'}
              </button>
              {user && user.id !== stream.creator.id && (
                <button
                  type="button"
                  className="sl-btn"
                  onClick={() => setReporting(true)}
                  aria-label="Report this stream"
                >
                  <Icon name="flag" />
                </button>
              )}
            </div>
          </div>

          <section className="sl-vod-desc">
            <div className="sl-vod-stats">
              {upcoming ? (
                <b>Upcoming · {scheduleLabel(stream.scheduledFor!)}</b>
              ) : live ? (
                <b className="sl-vod-live">{formatViewers(viewers)} watching now</b>
              ) : (
                <StatusPill status={stream.status} />
              )}
              {live && stream.startedAt && (
                <span>
                  Started{' '}
                  {new Date(stream.startedAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit'
                  })}
                </span>
              )}
              {stream.peakViewers > 0 && <span>Peak {formatViewers(stream.peakViewers)}</span>}
            </div>
            <div className="sl-vod-chips">
              {stream.category && (
                <Link href={`/browse?category=${stream.category.slug}`} className="sl-vod-chip">
                  {stream.category.name}
                </Link>
              )}
              {languageName(stream.language) && (
                <span className="sl-vod-chip">
                  <Languages size={12} /> {languageName(stream.language)}
                </span>
              )}
              {stream.isMature && <span className="sl-badge sl-badge-mature">18+</span>}
              {stream.paidPromotion && <PaidPromotionChip />}
              {stream.tags.map((t) => (
                <Link key={t} href={`/browse?tag=${encodeURIComponent(t)}`} className="sl-vod-tag">
                  #{t}
                </Link>
              ))}
            </div>
            {stream.description ? (
              <p className="sl-vod-desc-text">{stream.description}</p>
            ) : (
              <p className="sl-vod-desc-text sl-muted">No description.</p>
            )}
            {live && (
              <p className="sl-vod-quality">
                {stream.qualities.includes('source')
                  ? 'Single quality for now. Multi-quality versions are being prepared.'
                  : `Adaptive quality: ${stream.qualities.join(', ')}`}
              </p>
            )}
          </section>
        </div>
      </div>

      <ChatPanel streamId={stream.id} open={live} />
      {reporting && (
        <ReportDialog
          target={{ targetType: 'STREAM', streamId: stream.id, label: 'stream' }}
          onClose={() => setReporting(false)}
        />
      )}
    </div>
  );
}
