'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useParams, usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  Bell,
  BellOff,
  Clapperboard,
  Eye,
  EyeOff,
  Flag,
  Heart,
  ImagePlus,
  Link2,
  Lock,
  MoreHorizontal,
  Pencil,
  Share2,
  ShieldCheck,
  Sparkles,
  UserX
} from 'lucide-react';
import type { ChannelProfile, RecordingDTO } from '@streamline/types';
import { api, ApiError } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Avatar, EmptyState, RecordingCard, formatViewers, thumbStyle } from '@/components/app/ui';
import { FollowButton } from '@/components/app/FollowButton';
import { ReportDialog } from '@/components/app/ReportDialog';
import {
  CardGridSkeleton,
  Menu,
  MenuItem,
  MenuSeparator,
  Skeleton,
  toast,
  useConfirm
} from '@/components/app/primitives';
import {
  AboutAside,
  Featured,
  Sec,
  SetupChecklist,
  Upcoming,
  setupComplete,
  useSetupHidden,
  relDay
} from '@/components/channel/parts';
import { ReplaysTab } from '@/components/channel/ReplaysTab';

type Tab = 'home' | 'replays' | 'liked';

/** Replays on Home: the latest broadcast is featured, then six more, then popular ones not shown yet. */
const SHELF = 6;

function LikedTab({ channel, self }: { channel: ChannelProfile; self: boolean }) {
  const { data, isLoading } = useQuery({
    queryKey: ['channel', channel.username, 'likes'],
    queryFn: () => api.users.likes(channel.username, 48)
  });
  return (
    <>
      {self && (
        <div className="sl-chx-note">
          <Lock size={15} />
          <span>
            Only you can see this tab unless you turn on <b>Show liked replays on my channel</b> in{' '}
            <Link href="/settings/privacy#visibility">Privacy settings</Link>.
          </span>
        </div>
      )}
      {isLoading ? (
        <CardGridSkeleton count={4} />
      ) : !data || data.length === 0 ? (
        <div className="sl-sec">
          <div className="sl-sec-card sl-sec-empty">
            <span className="sl-sec-empty-ic">
              <Heart size={18} />
            </span>
            <b>{self ? 'Replays you like show up here' : 'No liked replays yet'}</b>
            {self && (
              <Link href="/browse" className="sl-btn sl-btn-sm" style={{ marginTop: 10 }}>
                Find something to watch
              </Link>
            )}
          </div>
        </div>
      ) : (
        <div className="sl-vgrid sl-chx-grid">
          {data.map((r) => (
            <RecordingCard key={r.id} recording={r} />
          ))}
        </div>
      )}
    </>
  );
}

function HomeTab({
  channel,
  self,
  recent,
  popular,
  onAll,
  onTopic,
  refetch
}: {
  channel: ChannelProfile;
  self: boolean;
  recent: RecordingDTO[] | undefined;
  popular: RecordingDTO[] | undefined;
  onAll: () => void;
  onTopic: (slug: string) => void;
  refetch: () => void;
}) {
  const live = channel.liveStream;
  const list = recent ?? [];
  const featured = live ? undefined : list[0];
  const shelf = list.slice(live ? 0 : 1, (live ? 0 : 1) + SHELF);
  // Never show a replay twice on Home.
  const shown = new Set([featured?.id, ...shelf.map((r) => r.id)]);
  const more = (popular ?? []).filter((r) => !shown.has(r.id)).slice(0, 3);
  const name = channel.displayName || channel.username;
  const { hidden: setupHidden } = useSetupHidden();
  // The owner's setup list already says "Do your first broadcast"; don't say it twice.
  const empty =
    !live &&
    !!recent &&
    list.length === 0 &&
    channel.upcoming.length === 0 &&
    (!self || setupHidden || setupComplete(channel));

  return (
    <div className="sl-chx-home">
      <div className="sl-chx-main">
        {self && <SetupChecklist channel={channel} />}
        {!recent && !live ? (
          <Skeleton height={230} radius={16} />
        ) : (
          <Featured live={live} latest={featured} />
        )}
        <Upcoming channel={channel} self={self} onChanged={refetch} />
        {shelf.length > 0 && (
          <Sec
            icon={<Clapperboard size={16} />}
            title="More replays"
            action={
              channel.stats.replays > shelf.length + (featured ? 1 : 0) ? (
                <button type="button" className="sl-chx-link" onClick={onAll}>
                  See all {channel.stats.replays}
                </button>
              ) : undefined
            }
          >
            <div className="sl-sec-card sl-chx-shelf">
              <div className="sl-vgrid sl-chx-grid">
                {shelf.map((r) => (
                  <RecordingCard key={r.id} recording={r} hideCreator />
                ))}
              </div>
            </div>
          </Sec>
        )}
        {more.length > 0 && (
          <Sec icon={<Sparkles size={16} />} title="Most watched">
            <div className="sl-sec-card sl-chx-shelf">
              <div className="sl-vgrid sl-chx-grid">
                {more.map((r) => (
                  <RecordingCard key={r.id} recording={r} hideCreator />
                ))}
              </div>
            </div>
          </Sec>
        )}
        {empty && (
          <div className="sl-sec">
            <div className="sl-sec-card sl-sec-empty sl-chx-empty">
              <span className="sl-sec-empty-ic">
                <Clapperboard size={18} />
              </span>
              <b>{self ? 'Nothing here yet' : `${name} hasn't streamed yet`}</b>
              <span>
                {self
                  ? 'Your broadcasts are saved as replays and show up here. Use Go live at the top of the page to start.'
                  : 'Follow to get a notification when they go live.'}
              </span>
            </div>
          </div>
        )}
      </div>
      <AboutAside channel={channel} self={self} onTopic={onTopic} />
    </div>
  );
}

function Channel() {
  const { username } = useParams<{ username: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { user } = useSession();
  const [reporting, setReporting] = useState(false);
  const [preview, setPreview] = useState(false);
  const key = username.toLowerCase();

  const {
    data: channel,
    error,
    refetch
  } = useQuery({
    queryKey: ['channel', key, user?.id ?? 'anon'],
    queryFn: () => api.users.channel(username),
    refetchInterval: 15_000,
    retry: false
  });
  const { data: latest } = useQuery({
    queryKey: ['channel', key, 'latest'],
    queryFn: () => api.recordings.list({ creator: key, sort: 'latest', limit: SHELF + 1 }),
    enabled: !!channel
  });
  const { data: popular } = useQuery({
    queryKey: ['channel', key, 'popular'],
    queryFn: () => api.recordings.list({ creator: key, sort: 'popular', limit: SHELF + 4 }),
    enabled: !!channel && channel.stats.replays > SHELF + 1
  });
  // While the owner previews their channel, hide Liked unless it is public.
  const { data: prefs } = useQuery({
    queryKey: ['account', 'preferences'],
    queryFn: api.account.preferences,
    enabled: !!channel?.isSelf && preview
  });

  if (error) {
    return (
      <div className="sl-card">
        <EmptyState
          title={
            error instanceof ApiError && error.status === 404
              ? 'Channel not found.'
              : 'Could not load this channel.'
          }
        >
          <Link href="/" className="sl-btn" style={{ marginTop: 12 }}>
            Back home
          </Link>
        </EmptyState>
      </div>
    );
  }
  if (!channel)
    return (
      <div role="status" aria-label="Loading channel">
        <Skeleton height={190} radius={16} style={{ marginBottom: 80 }} />
        <CardGridSkeleton count={4} />
      </div>
    );

  const self = channel.isSelf && !preview;
  const live = channel.liveStream;
  const name = channel.displayName || channel.username;
  const likesTab = self || (channel.isSelf ? !!prefs?.privacy.showLikes : channel.likesVisible);
  const tabs: [Tab, string, number | null][] = [
    ['home', 'Home', null],
    ...(channel.stats.replays > 0
      ? [['replays', 'Replays', channel.stats.replays] as [Tab, string, number]]
      : []),
    ...(likesTab ? [['liked', 'Liked', null] as [Tab, string, null]] : [])
  ];
  const tabParam = params.get('tab') as Tab | null;
  const tab: Tab = tabs.some(([t]) => t === tabParam) ? tabParam! : 'home';
  const topicParam = params.get('topic');
  const topic = channel.topCategories.some((c) => c.slug === topicParam) ? topicParam : null;
  const nav = (patch: { tab?: Tab; category?: string | null }) => {
    const next = new URLSearchParams(params.toString());
    if (patch.tab === 'home') next.delete('tab');
    else if (patch.tab) next.set('tab', patch.tab);
    if (patch.tab && patch.tab !== 'replays') next.delete('topic');
    if (patch.category) next.set('topic', patch.category);
    else if ('category' in patch) next.delete('topic');
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
  const lastLive = latest?.recordings[0]?.startedAt;
  const url =
    typeof window !== 'undefined' ? `${window.location.origin}/channel/${channel.username}` : '';

  const copyLink = async () => {
    await navigator.clipboard?.writeText(url);
    toast.success('Channel link copied.');
  };
  const share = async () => {
    try {
      if (typeof navigator.share === 'function')
        await navigator.share({ title: `${name} on StreamLine`, url });
      else await copyLink();
    } catch {
      /* cancelled */
    }
  };
  const toggleBell = async () => {
    const next = !channel.notifyLive;
    try {
      await api.users.setNotify(channel.username, next);
      void refetch();
      toast.success(
        next ? `You'll be notified when ${name} goes live.` : 'Live notifications off.'
      );
    } catch {
      toast.error('Could not update notifications.');
    }
  };
  const block = async () => {
    const ok = await confirm({
      title: `Block @${channel.username}?`,
      description:
        "They won't be able to follow you, and you won't see their chat messages. They aren't told.",
      confirmLabel: 'Block',
      danger: true
    });
    if (!ok) return;
    try {
      qc.setQueryData(['account', 'blocks'], await api.account.block(channel.username));
      toast.success(`Blocked @${channel.username}.`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not block');
    }
  };

  return (
    <div className="sl-chx">
      {preview && (
        <div className="sl-chx-preview" role="status">
          <Eye size={16} />
          <span>You&apos;re seeing your channel the way visitors see it.</span>
          <button type="button" className="sl-btn sl-btn-sm" onClick={() => setPreview(false)}>
            <EyeOff size={14} /> Exit preview
          </button>
        </div>
      )}

      <header className="sl-chx-head">
        <div
          className={`sl-chx-banner${channel.bannerUrl ? '' : ' empty'}`}
          style={channel.bannerUrl ? undefined : thumbStyle(channel.username)}
        >
          {channel.bannerUrl && <img src={channel.bannerUrl} alt="" />}
          {self && (
            <Link href="/settings/channel#banner" className="sl-chx-banner-edit">
              {channel.bannerUrl ? <Pencil size={14} /> : <ImagePlus size={14} />}
              {channel.bannerUrl ? 'Change banner' : 'Add a banner'}
            </Link>
          )}
        </div>

        <div className="sl-chx-id">
          <Link
            href={live ? `/watch/${live.id}` : `/channel/${channel.username}`}
            className={`sl-chx-avatar${live ? ' live' : ''}`}
            aria-label={live ? `${name} is live. Watch now` : name}
            tabIndex={live ? 0 : -1}
          >
            <Avatar name={channel.username} size={104} src={channel.avatarUrl} />
            {live && <span className="sl-chx-avatar-live">Live</span>}
          </Link>
          <div className="sl-chx-text">
            <h1>
              {name}
              {channel.isStaff && (
                <span className="sl-chx-staff" title="Member of the StreamLine team">
                  <ShieldCheck size={14} /> StreamLine team
                </span>
              )}
            </h1>
            <p className="sl-chx-meta">
              <span>@{channel.username}</span>
              <span>
                <b>{formatViewers(channel.followerCount)}</b>{' '}
                {channel.followerCount === 1 ? 'follower' : 'followers'}
              </span>
              {live ? (
                <span className="sl-chx-meta-live">Live now</span>
              ) : lastLive ? (
                <span>Last live {relDay(lastLive)}</span>
              ) : null}
            </p>
          </div>
          <div className="sl-chx-actions">
            {self ? (
              <>
                <Link href="/settings" className="sl-btn">
                  <Pencil size={15} /> Customize channel
                </Link>
                <button
                  type="button"
                  className="sl-btn sl-chx-icon"
                  onClick={() => void share()}
                  aria-label="Share channel"
                >
                  <Share2 size={16} />
                </button>
                <Menu
                  width={220}
                  trigger={
                    <button
                      type="button"
                      className="sl-btn sl-chx-icon"
                      aria-label="More channel options"
                    >
                      <MoreHorizontal size={16} />
                    </button>
                  }
                >
                  <MenuItem icon={<Eye size={15} />} onSelect={() => setPreview(true)}>
                    View as a visitor
                  </MenuItem>
                  <MenuItem icon={<Link2 size={15} />} onSelect={() => void copyLink()}>
                    Copy channel link
                  </MenuItem>
                  <MenuSeparator />
                  <MenuItem icon={<Clapperboard size={15} />} href="/studio/recordings">
                    Manage replays
                  </MenuItem>
                  <MenuItem icon={<BarChart3 size={15} />} href="/studio/analytics">
                    Channel analytics
                  </MenuItem>
                </Menu>
              </>
            ) : channel.isSelf ? null : (
              <>
                <FollowButton
                  key={`${channel.username}-${channel.isFollowing}`}
                  username={channel.username}
                  initialFollowing={channel.isFollowing}
                  onChange={() => void refetch()}
                />
                {channel.isFollowing && (
                  <button
                    type="button"
                    className={`sl-btn sl-chx-icon${channel.notifyLive ? ' on' : ''}`}
                    onClick={() => void toggleBell()}
                    aria-pressed={!!channel.notifyLive}
                    aria-label={
                      channel.notifyLive
                        ? 'Turn off live notifications'
                        : 'Turn on live notifications'
                    }
                    title={channel.notifyLive ? 'Live notifications on' : 'Live notifications off'}
                  >
                    {channel.notifyLive ? <Bell size={16} /> : <BellOff size={16} />}
                  </button>
                )}
                <button
                  type="button"
                  className="sl-btn sl-chx-icon"
                  onClick={() => void share()}
                  aria-label="Share channel"
                >
                  <Share2 size={16} />
                </button>
                {user && (
                  <Menu
                    width={210}
                    trigger={
                      <button type="button" className="sl-btn sl-chx-icon" aria-label="More">
                        <MoreHorizontal size={16} />
                      </button>
                    }
                  >
                    <MenuItem icon={<Link2 size={15} />} onSelect={() => void copyLink()}>
                      Copy channel link
                    </MenuItem>
                    <MenuItem icon={<Flag size={15} />} onSelect={() => setReporting(true)}>
                      Report channel
                    </MenuItem>
                    <MenuSeparator />
                    <MenuItem danger icon={<UserX size={15} />} onSelect={() => void block()}>
                      Block @{channel.username}
                    </MenuItem>
                  </Menu>
                )}
              </>
            )}
          </div>
        </div>

        <nav className="sl-utabs sl-chx-tabs" aria-label="Channel sections">
          {tabs.map(([t, label, count]) => (
            <button
              key={t}
              type="button"
              className={tab === t ? 'on' : ''}
              aria-current={tab === t ? 'page' : undefined}
              onClick={() => nav({ tab: t })}
            >
              {label}
              {count ? <span className="sl-utabs-n">{count}</span> : null}
            </button>
          ))}
        </nav>
      </header>

      <div className="sl-chx-body">
        {tab === 'home' && (
          <HomeTab
            channel={channel}
            self={self}
            recent={latest?.recordings}
            popular={popular?.recordings}
            onAll={() => nav({ tab: 'replays' })}
            onTopic={(slug) => nav({ tab: 'replays', category: slug })}
            refetch={() => void refetch()}
          />
        )}
        {tab === 'replays' && (
          <ReplaysTab
            channel={channel}
            topic={topic}
            setTopic={(slug) => nav({ category: slug })}
          />
        )}
        {tab === 'liked' && <LikedTab channel={channel} self={self} />}
      </div>

      {reporting && (
        <ReportDialog
          target={{ targetType: 'USER', username: channel.username, label: channel.username }}
          onClose={() => setReporting(false)}
        />
      )}
    </div>
  );
}

export default function ChannelPage() {
  return (
    <Suspense fallback={<Skeleton height={190} radius={16} />}>
      <Channel />
    </Suspense>
  );
}
