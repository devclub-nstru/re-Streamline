'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Clapperboard, Compass, HeartOff, Radio, Search, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import type { FollowingEntry, RecordingDTO } from '@streamline/types';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Avatar, RecordingCard, StreamCard } from '@/components/app/ui';
import { FollowButton } from '@/components/app/FollowButton';
import { CardGridSkeleton, Skeleton, Tip } from '@/components/app/primitives';

/** Up to this many followed channels are scanned for recent replays. */
const MAX_CHANNELS_FOR_REPLAYS = 12;

interface Suggestion {
  username: string;
  replays: number;
  lastStreamed: string;
  category: string | null;
}

/** Creators with recent replays that the viewer doesn't follow yet. */
function useSuggestions(exclude: Set<string>, enabled: boolean) {
  const q = useQuery({
    queryKey: ['recordings', 'suggest-pool'],
    queryFn: async () => (await api.recordings.list({ limit: 40 })).recordings,
    enabled,
    staleTime: 60_000
  });
  return useMemo(() => {
    const byCreator = new Map<string, Suggestion>();
    for (const r of q.data ?? []) {
      const name = r.creator.username;
      if (exclude.has(name)) continue;
      const s = byCreator.get(name);
      if (s) s.replays += 1;
      else
        byCreator.set(name, {
          username: name,
          replays: 1,
          lastStreamed: r.startedAt,
          category: r.category?.name ?? null
        });
    }
    return [...byCreator.values()].sort((a, b) => b.replays - a.replays).slice(0, 6);
  }, [q.data, exclude]);
}

function SuggestedChannels({
  suggestions,
  onFollowed
}: {
  suggestions: Suggestion[];
  onFollowed: () => void;
}) {
  if (suggestions.length === 0) return null;
  return (
    <section className="sl-sec">
      <h2 className="sl-sec-head">
        <Sparkles size={16} /> Channels you might like
        <span className="sl-chx-sec-action">
          <Link href="/browse" className="sl-chx-link">
            Explore
          </Link>
        </span>
      </h2>
      <div className="sl-sec-body sl-suggest-grid">
        {suggestions.map((s) => (
          <div key={s.username} className="sl-sec-card sl-suggest">
            <Link href={`/channel/${s.username}`} className="sl-suggest-who">
              <Avatar name={s.username} size={48} />
              <span>
                <b>{s.username}</b>
                <small>
                  {s.replays} replay{s.replays === 1 ? '' : 's'}
                  {s.category ? ` · ${s.category}` : ''}
                </small>
              </span>
            </Link>
            <FollowButton
              username={s.username}
              initialFollowing={false}
              onChange={(f) => f && onFollowed()}
            />
          </div>
        ))}
      </div>
    </section>
  );
}

function FollowingRail({
  list,
  onUnfollow
}: {
  list: FollowingEntry[];
  onUnfollow: (username: string) => void;
}) {
  const [filter, setFilter] = useState('');
  const sorted = [...list].sort(
    (a, b) =>
      Number(!!b.liveStream) - Number(!!a.liveStream) || a.username.localeCompare(b.username)
  );
  const shown = filter
    ? sorted.filter((f) => f.username.toLowerCase().includes(filter.toLowerCase()))
    : sorted;
  const live = list.filter((f) => f.liveStream).length;

  return (
    <aside className="sl-sec sl-rail" aria-label="Channels you follow">
      <h2 className="sl-sec-head">
        Channels you follow
        <span className="sl-sec-count">
          {list.length}
          {live > 0 && <em> · {live} live</em>}
        </span>
      </h2>
      <div className="sl-sec-card sl-rail-card">
        {list.length > 8 && (
          <label className="sl-rail-filter">
            <Search size={15} />
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter channels"
              aria-label="Filter channels you follow"
            />
          </label>
        )}
        {list.length === 0 ? (
          <div className="sl-rail-empty">
            <p>You aren&apos;t following anyone yet.</p>
            <Link href="/browse" className="sl-btn sl-btn-sm">
              <Compass size={15} />
              Explore channels
            </Link>
          </div>
        ) : (
          <div className="sl-rail-list">
            {shown.map((f) => (
              <div key={f.username} className="sl-rail-item">
                <Link
                  href={f.liveStream ? `/watch/${f.liveStream.id}` : `/channel/${f.username}`}
                  className="sl-rail-main"
                >
                  <span className={`sl-chan-av ${f.liveStream ? 'live' : ''}`}>
                    <Avatar name={f.username} size={36} />
                  </span>
                  <span className="sl-rail-meta">
                    <b>{f.username}</b>
                    {f.liveStream ? (
                      <small className="live">● Live · {f.liveStream.title}</small>
                    ) : (
                      <small>Followed {new Date(f.followedAt).toLocaleDateString()}</small>
                    )}
                  </span>
                </Link>
                <Tip label="Unfollow">
                  <button
                    type="button"
                    className="sl-icon-btn sl-rail-unfollow"
                    onClick={() => onUnfollow(f.username)}
                    aria-label={`Unfollow ${f.username}`}
                  >
                    <HeartOff size={16} />
                  </button>
                </Tip>
              </div>
            ))}
            {shown.length === 0 && <p className="sl-rail-none">No channel matches “{filter}”.</p>}
          </div>
        )}
      </div>
    </aside>
  );
}

export default function FollowingPage() {
  const { user, loading } = useSession();
  const qc = useQueryClient();

  const followingQ = useQuery({
    queryKey: ['following', user?.id],
    queryFn: api.users.following,
    enabled: !!user,
    refetchInterval: 30_000
  });
  const following = followingQ.data;
  const names = useMemo(
    () => (following ?? []).map((f) => f.username).slice(0, MAX_CHANNELS_FOR_REPLAYS),
    [following]
  );

  const liveQ = useQuery({
    queryKey: ['streams', 'following-live', user?.id],
    queryFn: async () =>
      (await api.streams.list({ following: true, status: 'LIVE', limit: 50 })).streams,
    enabled: !!user,
    refetchInterval: 15_000
  });

  const replaysQ = useQuery({
    queryKey: ['recordings', 'following', names],
    queryFn: async () => {
      const lists = await Promise.all(
        names.map((creator) =>
          api.recordings
            .list({ creator, limit: 6 })
            .then((r) => r.recordings)
            .catch(() => [] as RecordingDTO[])
        )
      );
      return lists
        .flat()
        .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())
        .slice(0, 12);
    },
    enabled: !!user && names.length > 0
  });

  const exclude = useMemo(
    () => new Set([...(following ?? []).map((f) => f.username), ...(user ? [user.username] : [])]),
    [following, user]
  );
  const suggestions = useSuggestions(exclude, !!user);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['following'] });
    void qc.invalidateQueries({ queryKey: ['streams', 'following-live'] });
    void qc.invalidateQueries({ queryKey: ['recordings', 'following'] });
  };

  const unfollow = async (username: string) => {
    try {
      await api.users.unfollow(username);
      toast.success(`Unfollowed ${username}`);
      refresh();
    } catch {
      toast.error('Could not unfollow. Try again.');
    }
  };

  if (loading || (user && followingQ.isLoading)) {
    return (
      <div className="sl-follow-layout">
        <div>
          <Skeleton height={72} radius={20} />
          <div style={{ marginTop: 24 }}>
            <CardGridSkeleton count={3} />
          </div>
        </div>
        <Skeleton height={420} radius={24} />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="sl-follow-intro">
        <span className="sl-follow-intro-ic">
          <Bell size={22} />
        </span>
        <h1>Your channels, in one place</h1>
        <p>
          Log in to follow channels, see who&apos;s live and get notified when they start streaming.
        </p>
        <div className="sl-row" style={{ gap: 10 }}>
          <Link href="/login" className="sl-btn sl-btn-primary sl-btn-lg">
            Log in
          </Link>
          <Link href="/signup" className="sl-btn sl-btn-lg">
            Create account
          </Link>
        </div>
      </div>
    );
  }

  const list = following ?? [];
  const live = liveQ.data ?? [];
  const replays = replaysQ.data ?? [];

  return (
    <div className="sl-follow-layout">
      <div className="sl-follow-main">
        <header className="sl-ph">
          <div className="sl-ph-text">
            <div className="sl-ph-crumb">Your feed</div>
            <h1 className="sl-ph-title">Following</h1>
            <p>
              {list.length === 0
                ? 'Follow channels to see their live streams and replays here.'
                : 'Live streams and new replays from the channels you follow.'}
            </p>
          </div>
        </header>

        {list.length === 0 ? (
          <div className="sl-follow-empty">
            <span className="sl-follow-intro-ic">
              <Bell size={20} />
            </span>
            <div>
              <b>Build your feed</b>
              <span>
                Follow channels to see their live streams and replays here, and get a notification
                when they go live.
              </span>
            </div>
            <Link href="/browse" className="sl-btn">
              <Compass size={16} />
              Explore
            </Link>
          </div>
        ) : (
          <>
            <section className="sl-sec">
              <h2 className="sl-sec-head">
                <span className="sl-live-dot" /> Live now
                {live.length > 0 && <span className="sl-sec-count">{live.length}</span>}
              </h2>
              <div className="sl-sec-card sl-explore-shelf">
                {live.length === 0 ? (
                  <div className="sl-sec-empty">
                    <span className="sl-sec-empty-ic">
                      <Radio size={18} />
                    </span>
                    <b>Nobody you follow is live</b>
                    <span>We&apos;ll notify you when they start streaming.</span>
                  </div>
                ) : (
                  <div className="sl-vgrid">
                    {live.map((s) => (
                      <StreamCard key={s.id} stream={s} />
                    ))}
                  </div>
                )}
              </div>
            </section>

            <section className="sl-sec">
              <h2 className="sl-sec-head">
                <Clapperboard size={16} /> Latest replays
              </h2>
              <div className="sl-sec-card sl-explore-shelf">
                {replaysQ.isLoading ? (
                  <CardGridSkeleton count={3} />
                ) : replays.length === 0 ? (
                  <div className="sl-sec-empty">
                    <span className="sl-sec-empty-ic">
                      <Clapperboard size={18} />
                    </span>
                    <b>No replays yet</b>
                    <span>Replays from channels you follow appear here after their streams.</span>
                  </div>
                ) : (
                  <div className="sl-vgrid">
                    {replays.map((r) => (
                      <RecordingCard key={r.id} recording={r} />
                    ))}
                  </div>
                )}
              </div>
            </section>
          </>
        )}

        <SuggestedChannels suggestions={suggestions} onFollowed={refresh} />
      </div>

      <FollowingRail list={list} onUnfollow={unfollow} />
    </div>
  );
}
