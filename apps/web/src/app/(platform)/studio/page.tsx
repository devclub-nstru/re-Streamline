'use client';

import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  BarChart3,
  Bell,
  CalendarClock,
  Cable,
  Check,
  Circle,
  Clapperboard,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  Heart,
  MessageSquare,
  Pencil,
  Plus,
  Radio,
  ShieldCheck,
  Sparkles,
  UserPlus,
  Users
} from 'lucide-react';
import { toast } from 'sonner';
import type { NotificationDTO, StreamDTO } from '@streamline/types';
import { api } from '@/lib/api';
import { useRequireSession } from '@/lib/session';
import { notificationHref, notificationText } from '@/lib/notifications';
import { ThumbImage, formatDuration, formatViewers, thumbStyle } from '@/components/app/ui';
import { StreamsList } from '@/components/app/streams';
import { PageSkeleton, Skeleton, useConfirm } from '@/components/app/primitives';
import { StatTile, Trend, minutesText, periodChange, timeAgo } from '@/components/studio/kit';

const DASH_STREAMS = 5;

/** Notifications that are about running the channel (not about channels you follow). */
const CREATOR_TYPES: NotificationDTO['type'][] = [
  'NEW_FOLLOWER',
  'RECORDING_READY',
  'UNBAN_REQUEST'
];

const ACTIVITY_ICON: Partial<Record<NotificationDTO['type'], React.ReactNode>> = {
  NEW_FOLLOWER: <UserPlus size={15} />,
  RECORDING_READY: <Clapperboard size={15} />,
  UNBAN_REQUEST: <ShieldCheck size={15} />
};

function upcomingOf(streams: StreamDTO[]) {
  return streams
    .filter(
      (s) =>
        s.scheduledFor &&
        new Date(s.scheduledFor).getTime() > Date.now() &&
        s.status !== 'LIVE' &&
        s.status !== 'STARTING'
    )
    .sort((a, b) => new Date(a.scheduledFor!).getTime() - new Date(b.scheduledFor!).getTime());
}

/** The stream to get ready next: the soonest scheduled one, otherwise the newest draft. */
function nextStreamOf(streams: StreamDTO[]): StreamDTO | undefined {
  const upcoming = upcomingOf(streams);
  if (upcoming[0]) return upcoming[0];
  return streams
    .filter((s) => s.status === 'OFFLINE' && !s.startedAt)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
}

function Readiness({ stream, keySet }: { stream: StreamDTO; keySet: boolean | undefined }) {
  const edit = `/studio/streams/${stream.id}/edit`;
  const items: { done: boolean; label: string; hint: string; href: string; optional?: boolean }[] =
    [
      {
        done: !!stream.description?.trim(),
        label: 'Description',
        hint: 'Tell viewers what to expect',
        href: edit
      },
      {
        done: !!stream.category,
        label: 'Category',
        hint: 'Helps people find you in Explore',
        href: edit
      },
      {
        done: stream.hasCustomThumbnail,
        label: 'Thumbnail',
        hint: 'Upload one or pick a ready-made image',
        href: edit
      },
      {
        done: stream.tags.length > 0,
        label: 'Tags',
        hint: 'A few words people search for',
        href: edit
      },
      {
        done: !!stream.scheduledFor,
        label: 'Start time',
        hint: 'Followers see it as Upcoming',
        href: edit,
        optional: true
      },
      {
        done: !!keySet,
        label: 'Stream key',
        hint: 'Only needed for OBS or other streaming software',
        href: '/studio/setup',
        optional: true
      }
    ];
  const required = items.filter((i) => !i.optional);
  const done = required.filter((i) => i.done).length;
  const pct = Math.round((done / required.length) * 100);
  return (
    <section className="sl-sec" aria-labelledby="dash-next">
      <h2 className="sl-sec-head" id="dash-next">
        <Sparkles size={16} /> Get ready for your next stream
        <span className="sl-sec-head-link">
          <Link href={edit}>Edit details</Link>
        </span>
      </h2>
      <div className="sl-sec-card sl-ready">
        <div className="sl-ready-top">
          <span className="sl-ready-thumb sl-thumb" style={thumbStyle(stream.id)}>
            <ThumbImage src={stream.thumbnailUrl} />
          </span>
          <span className="sl-ready-text">
            <b>{stream.title}</b>
            <small>
              {stream.scheduledFor ? (
                <>
                  <CalendarClock size={13} /> Starts{' '}
                  {new Date(stream.scheduledFor).toLocaleString(undefined, {
                    weekday: 'short',
                    day: 'numeric',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit'
                  })}
                </>
              ) : (
                'Draft · not scheduled'
              )}
            </small>
            <span className="sl-ready-bar" aria-label={`${pct}% ready`}>
              <i style={{ width: `${pct}%` }} />
            </span>
            <small>
              {done} of {required.length} details added
            </small>
          </span>
          <Link href={`/studio/${stream.id}`} className="sl-btn sl-btn-live">
            <Radio size={15} /> Go live
          </Link>
        </div>
        <ul className="sl-ready-list">
          {items.map((i) => (
            <li key={i.label} className={i.done ? 'done' : ''}>
              <span className="sl-ready-check" aria-hidden="true">
                {i.done ? <Check size={13} /> : <Circle size={13} />}
              </span>
              <span className="sl-ready-item">
                <b>
                  {i.label}
                  {i.optional && <em>Optional</em>}
                </b>
                <small>{i.hint}</small>
              </span>
              {!i.done && (
                <Link href={i.href} className="sl-btn sl-btn-sm">
                  {i.href === '/studio/setup' ? 'Set up' : 'Add'}
                </Link>
              )}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function LatestStream({ stream }: { stream: StreamDTO }) {
  const { data } = useQuery({
    queryKey: ['analytics', 'stream', stream.id],
    queryFn: () => api.analytics.stream(stream.id)
  });
  const t = data?.totals;
  return (
    <section className="sl-sec" aria-labelledby="dash-latest">
      <h2 className="sl-sec-head" id="dash-latest">
        <BarChart3 size={16} /> Latest stream
        <span className="sl-sec-head-link">
          <Link href={`/studio/analytics/${stream.id}`}>
            Analytics <ArrowRight size={14} />
          </Link>
        </span>
      </h2>
      <div className="sl-sec-card sl-latest2">
        <Link
          href={`/studio/analytics/${stream.id}`}
          className="sl-latest2-thumb sl-thumb"
          style={thumbStyle(stream.id)}
        >
          <ThumbImage src={stream.thumbnailUrl} />
        </Link>
        <div className="sl-latest2-body">
          <b>{stream.title}</b>
          <small>
            {stream.startedAt
              ? new Date(stream.startedAt).toLocaleString(undefined, {
                  day: 'numeric',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit'
                })
              : ''}
            {t ? ` · ${minutesText(t.liveMinutes)} live` : ''}
          </small>
          <dl className="sl-latest2-stats">
            <div>
              <dt>Peak viewers</dt>
              <dd>{Math.max(t?.peakViewers ?? 0, stream.peakViewers)}</dd>
            </div>
            <div>
              <dt>Watch time</dt>
              <dd>{t ? minutesText(t.viewerMinutes) : '—'}</dd>
            </div>
            <div>
              <dt>Chat messages</dt>
              <dd>{t ? t.chatMessages : '—'}</dd>
            </div>
            <div>
              <dt>New followers</dt>
              <dd>{t ? `+${t.newFollowers}` : '—'}</dd>
            </div>
          </dl>
        </div>
      </div>
    </section>
  );
}

function FirstStream() {
  return (
    <section className="sl-sec" aria-labelledby="dash-first">
      <h2 className="sl-sec-head" id="dash-first">
        <Sparkles size={16} /> Start your first stream
      </h2>
      <div className="sl-sec-body sl-cols-3">
        <Link href="/studio/streams/new" className="sl-opt primary">
          <span className="sl-opt-ic">
            <Plus size={18} />
          </span>
          <span className="sl-opt-text">
            <b>Create a stream</b>
            <small>Title, thumbnail, category and who can watch</small>
          </span>
          <ArrowRight size={16} className="sl-opt-go" />
        </Link>
        <Link href="/studio/setup" className="sl-opt">
          <span className="sl-opt-ic">
            <Cable size={18} />
          </span>
          <span className="sl-opt-text">
            <b>Set up your camera</b>
            <small>Stream from the browser, or use OBS with a stream key</small>
          </span>
          <ArrowRight size={16} className="sl-opt-go" />
        </Link>
        <Link href="/studio/moderation" className="sl-opt">
          <span className="sl-opt-ic">
            <ShieldCheck size={18} />
          </span>
          <span className="sl-opt-text">
            <b>Set chat rules</b>
            <small>Slow mode, followers-only chat and AutoMod</small>
          </span>
          <ArrowRight size={16} className="sl-opt-go" />
        </Link>
      </div>
    </section>
  );
}

export default function StudioDashboard() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { user } = useRequireSession();

  const streamsQ = useQuery({
    queryKey: ['streams', 'mine'],
    queryFn: api.streams.mine,
    enabled: !!user,
    refetchInterval: 10_000
  });
  const channelQ = useQuery({
    queryKey: ['channel', user?.username],
    queryFn: () => api.users.channel(user!.username),
    enabled: !!user
  });
  const statsQ = useQuery({
    queryKey: ['analytics', 'overview', '30d'],
    queryFn: () => api.analytics.overview('30d'),
    enabled: !!user
  });
  const activityQ = useQuery({
    queryKey: ['notifications', 'studio-activity'],
    queryFn: api.notifications.list,
    enabled: !!user,
    refetchInterval: 30_000
  });
  const replaysQ = useQuery({
    queryKey: ['recordings', 'mine'],
    queryFn: api.recordings.mine,
    enabled: !!user
  });
  const keyQ = useQuery({
    queryKey: ['stream-key'],
    queryFn: api.streamKey.get,
    enabled: !!user
  });

  if (!user || streamsQ.isLoading) return <PageSkeleton cards={4} />;

  const streams = streamsQ.data ?? [];
  const ended = streams
    .filter((s) => s.status === 'ENDED' && s.startedAt)
    .sort((a, b) => new Date(b.startedAt!).getTime() - new Date(a.startedAt!).getTime());
  const latest = ended[0];
  const upcoming = upcomingOf(streams);
  const next = nextStreamOf(streams);
  const rank = (s: StreamDTO) =>
    s.status === 'LIVE' || s.status === 'STARTING' ? 0 : upcoming.includes(s) ? 1 : 2;
  const recentStreams = [...streams]
    .sort((a, b) => {
      const r = rank(a) - rank(b);
      if (r) return r;
      if (rank(a) === 1)
        return new Date(a.scheduledFor!).getTime() - new Date(b.scheduledFor!).getTime();
      return (
        new Date(b.startedAt ?? b.createdAt).getTime() -
        new Date(a.startedAt ?? a.createdAt).getTime()
      );
    })
    .slice(0, DASH_STREAMS);

  const overview = statsQ.data;
  const totals = overview?.totals;
  const days = overview?.days ?? [];
  const series = {
    watch: days.map((d) => d.viewerMinutes),
    peak: days.map((d) => d.peakViewers),
    chat: days.map((d) => d.chatMessages),
    followers: days.map((d) => d.newFollowers)
  };
  const week = (v: number[]) => periodChange(v, 7);
  const activity = (activityQ.data?.notifications ?? [])
    .filter((n) => CREATOR_TYPES.includes(n.type))
    .slice(0, 6);
  const latestReplay = (replaysQ.data ?? [])
    .filter((r) => r.status === 'READY')
    .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())[0];
  const channelUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/channel/${user.username}` : '';

  const remove = async (s: StreamDTO) => {
    const ok = await confirm({
      title: 'Delete this stream?',
      description: `"${s.title}" will be deleted. This cannot be undone.`,
      confirmLabel: 'Delete stream',
      danger: true
    });
    if (!ok) return;
    try {
      await api.streams.remove(s.id);
      toast.success('Stream deleted.');
      void qc.invalidateQueries({ queryKey: ['streams', 'mine'] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete the stream');
    }
  };
  const copyChannel = async () => {
    try {
      await navigator.clipboard.writeText(channelUrl);
      toast.success('Channel link copied');
    } catch {
      toast.error('Could not copy the link');
    }
  };

  return (
    <div className="sl-studio-page">
      <header className="sl-ph">
        <div className="sl-ph-text">
          <h1 className="sl-ph-title">Channel dashboard</h1>
          <p>
            Welcome back, {user.displayName || user.username}. Here is how your channel is doing and
            what is coming up.
          </p>
        </div>
        <div className="sl-ph-actions">
          <Link href="/studio/setup" className="sl-btn">
            <Cable size={15} /> Stream setup
          </Link>
          <Link href="/studio/streams/new" className="sl-btn sl-btn-primary">
            <Plus size={15} /> Create stream
          </Link>
        </div>
      </header>

      <section className="sl-sec" aria-labelledby="dash-stats">
        <h2 className="sl-sec-head" id="dash-stats">
          <BarChart3 size={16} /> Last 30 days
          <span className="sl-sec-head-link">
            <Link href="/studio/analytics">
              Analytics <ArrowRight size={14} />
            </Link>
          </span>
        </h2>
        <div className="sl-sec-body sl-cols-4">
          <StatTile
            icon={<Users size={15} />}
            label="Followers"
            value={channelQ.data ? formatViewers(channelQ.data.followerCount) : '—'}
            foot={
              totals ? (
                <Trend {...week(series.followers)} label="new this week" />
              ) : (
                <Skeleton height={14} width={120} />
              )
            }
            spark={series.followers}
          />
          <StatTile
            icon={<Clock size={15} />}
            label="Watch time"
            value={totals ? minutesText(totals.viewerMinutes) : '—'}
            foot={totals ? <Trend {...week(series.watch)} label="vs last week" /> : null}
            spark={series.watch}
          />
          <StatTile
            icon={<Eye size={15} />}
            label="Peak viewers"
            value={totals ? totals.peakViewers : '—'}
            foot={
              totals
                ? `${totals.uniqueViewers} unique viewer${totals.uniqueViewers === 1 ? '' : 's'}`
                : null
            }
            spark={series.peak}
          />
          <StatTile
            icon={<MessageSquare size={15} />}
            label="Chat messages"
            value={totals ? totals.chatMessages : '—'}
            foot={
              totals
                ? `${totals.broadcasts} broadcast${totals.broadcasts === 1 ? '' : 's'} · ${minutesText(totals.liveMinutes)} live`
                : null
            }
            spark={series.chat}
          />
        </div>
      </section>

      <div className="sl-studio-grid">
        <div className="sl-studio-main">
          {next ? (
            <Readiness stream={next} keySet={keyQ.data?.exists} />
          ) : streams.length === 0 ? (
            <FirstStream />
          ) : null}
          {latest && <LatestStream stream={latest} />}

          <section className="sl-sec" aria-labelledby="dash-streams">
            <h2 className="sl-sec-head" id="dash-streams">
              <Radio size={16} /> Your streams
              <span className="sl-sec-count">{streams.length}</span>
              <span className="sl-sec-head-link">
                <Link href="/studio/streams">
                  View all <ArrowRight size={14} />
                </Link>
              </span>
            </h2>
            <div className="sl-sec-card sl-sec-list">
              {streams.length === 0 ? (
                <div className="sl-sec-empty">
                  <span className="sl-sec-empty-ic">
                    <Radio size={18} />
                  </span>
                  <b>No streams yet</b>
                  <span>Create a stream, then go live from your browser or OBS.</span>
                  <Link href="/studio/streams/new" className="sl-btn sl-btn-sm sl-btn-primary">
                    <Plus size={14} /> Create stream
                  </Link>
                </div>
              ) : (
                <StreamsList streams={recentStreams} onDelete={remove} />
              )}
            </div>
          </section>
        </div>

        <aside className="sl-studio-side">
          <section className="sl-sec" aria-labelledby="dash-upcoming">
            <h2 className="sl-sec-head" id="dash-upcoming">
              <CalendarClock size={16} /> Upcoming
              <span className="sl-sec-head-link">
                <Link href="/studio/streams/new">Schedule</Link>
              </span>
            </h2>
            <div className="sl-sec-card">
              {upcoming.length === 0 ? (
                <div className="sl-sec-empty">
                  <span className="sl-sec-empty-ic">
                    <CalendarClock size={18} />
                  </span>
                  <b>Nothing scheduled</b>
                  <span>
                    Scheduled streams show on your channel so followers know when to come.
                  </span>
                </div>
              ) : (
                <ul className="sl-rowlist">
                  {upcoming.slice(0, 4).map((s) => (
                    <li key={s.id} className="sl-rowlist-item">
                      <span className="sl-date-chip">
                        <b>{new Date(s.scheduledFor!).getDate()}</b>
                        {new Date(s.scheduledFor!).toLocaleDateString(undefined, {
                          month: 'short'
                        })}
                      </span>
                      <Link href={`/studio/${s.id}`} className="sl-rowlist-body">
                        <b>{s.title}</b>
                        <small>
                          {new Date(s.scheduledFor!).toLocaleString(undefined, {
                            weekday: 'short',
                            hour: '2-digit',
                            minute: '2-digit'
                          })}
                          {' · '}
                          {s.visibility === 'PUBLIC'
                            ? 'Public'
                            : s.visibility === 'UNLISTED'
                              ? 'Unlisted'
                              : 'Private'}
                        </small>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          <section className="sl-sec" aria-labelledby="dash-activity">
            <h2 className="sl-sec-head" id="dash-activity">
              <Bell size={16} /> Recent activity
            </h2>
            <div className="sl-sec-card">
              {activityQ.isLoading ? (
                <div style={{ padding: 14 }}>
                  <Skeleton height={80} radius={10} />
                </div>
              ) : activity.length === 0 ? (
                <div className="sl-sec-empty">
                  <span className="sl-sec-empty-ic">
                    <Heart size={18} />
                  </span>
                  <b>No activity yet</b>
                  <span>
                    New followers, replays that are ready and unban requests show up here.
                  </span>
                </div>
              ) : (
                <ul className="sl-rowlist">
                  {activity.map((n) => (
                    <li key={n.id} className="sl-rowlist-item">
                      <span className="sl-rowlist-ic">{ACTIVITY_ICON[n.type]}</span>
                      <Link href={notificationHref(n)} className="sl-rowlist-body">
                        <b className="sl-wrap">{notificationText(n)}</b>
                        <small>{timeAgo(n.createdAt)}</small>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          {latestReplay && (
            <section className="sl-sec" aria-labelledby="dash-replay">
              <h2 className="sl-sec-head" id="dash-replay">
                <Clapperboard size={16} /> Latest replay
                <span className="sl-sec-head-link">
                  <Link href="/studio/recordings">Recordings</Link>
                </span>
              </h2>
              <div className="sl-sec-card sl-replay-card">
                <Link
                  href={`/vod/${latestReplay.id}`}
                  className="sl-thumb sl-replay-thumb"
                  style={thumbStyle(latestReplay.streamId)}
                >
                  <ThumbImage src={latestReplay.thumbnailUrl} />
                  <span className="sl-thumb-bl">
                    {formatDuration(latestReplay.durationSeconds)}
                  </span>
                </Link>
                <div className="sl-replay-body">
                  <b>{latestReplay.title}</b>
                  <small>
                    {latestReplay.viewCount} view{latestReplay.viewCount === 1 ? '' : 's'} ·{' '}
                    {latestReplay.likeCount} like{latestReplay.likeCount === 1 ? '' : 's'} ·{' '}
                    {latestReplay.published ? 'Public' : 'Hidden'}
                  </small>
                </div>
              </div>
            </section>
          )}

          <section className="sl-sec" aria-labelledby="dash-shortcuts">
            <h2 className="sl-sec-head" id="dash-shortcuts">
              <ArrowRight size={16} /> Shortcuts
            </h2>
            <div className="sl-sec-card">
              <ul className="sl-rowlist sl-dash-links">
                <li className="sl-rowlist-item">
                  <button type="button" onClick={() => void copyChannel()}>
                    <Copy size={15} /> Copy channel link
                  </button>
                </li>
                <li className="sl-rowlist-item">
                  <Link href={`/channel/${user.username}`}>
                    <ExternalLink size={15} /> View your channel
                  </Link>
                </li>
                <li className="sl-rowlist-item">
                  <Link href="/settings/channel">
                    <Pencil size={15} /> Edit channel and banner
                  </Link>
                </li>
                <li className="sl-rowlist-item">
                  <Link href="/studio/moderation">
                    <ShieldCheck size={15} /> Chat rules and moderators
                  </Link>
                </li>
              </ul>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
