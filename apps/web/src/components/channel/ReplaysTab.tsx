'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { LayoutGrid, List, Search, ThumbsUp, X } from 'lucide-react';
import type { ChannelProfile, RecordingDTO } from '@streamline/types';
import { api } from '@/lib/api';
import {
  RecordingCard,
  ThumbImage,
  formatDuration,
  formatViewers,
  thumbStyle
} from '@/components/app/ui';
import { CardGridSkeleton } from '@/components/app/primitives';
import { plural, shortDate } from './parts';

type Sort = 'latest' | 'popular' | 'oldest';
type View = 'grid' | 'list';
const VIEW_KEY = 'sl-ch-view';
/** The API returns at most 50 replays per request. */
const MAX = 50;

function Row({ r }: { r: RecordingDTO }) {
  return (
    <Link href={`/vod/${r.id}`} className="sl-chx-lrow">
      <span className="sl-chx-lrow-thumb sl-thumb" style={thumbStyle(r.streamId)}>
        <ThumbImage src={r.thumbnailUrl} />
        {r.isMature && <span className="sl-badge sl-badge-mature sl-thumb-tr">18+</span>}
        <span className="sl-thumb-bl">{formatDuration(r.durationSeconds)}</span>
      </span>
      <span className="sl-chx-lrow-text">
        <b>{r.title}</b>
        <small>
          {plural(r.viewCount, 'view')} · {shortDate(r.startedAt)}
          {r.category ? ` · ${r.category.name}` : ''}
        </small>
        {r.description && <p>{r.description}</p>}
      </span>
      <span className="sl-chx-lrow-likes" title="Likes">
        <ThumbsUp size={14} /> {formatViewers(r.likeCount)}
      </span>
    </Link>
  );
}

export function ReplaysTab({
  channel,
  topic,
  setTopic
}: {
  channel: ChannelProfile;
  topic: string | null;
  setTopic: (slug: string | null) => void;
}) {
  const [sort, setSort] = useState<Sort>('latest');
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [limit, setLimit] = useState(24);
  const [view, setView] = useState<View>('grid');
  useEffect(() => {
    if (localStorage.getItem(VIEW_KEY) === 'list') setView('list');
  }, []);
  useEffect(() => {
    const t = setTimeout(() => setTerm(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => setLimit(24), [sort, term, topic]);

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['channel', channel.username, 'replays', sort, term, topic, limit],
    queryFn: () =>
      api.recordings.list({
        creator: channel.username,
        sort,
        q: term || undefined,
        category: topic || undefined,
        limit
      }),
    placeholderData: (prev) => prev
  });
  const switchView = (v: View) => {
    setView(v);
    localStorage.setItem(VIEW_KEY, v);
  };
  const filtered = !!term || !!topic;
  const topicName = channel.topCategories.find((c) => c.slug === topic)?.name;

  return (
    <div className="sl-chx-replays">
      <div className="sl-chx-toolbar">
        <label className="sl-chx-search">
          <Search size={16} />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={`Search ${plural(channel.stats.replays, 'replay')}`}
            aria-label="Search this channel's replays"
          />
          {q && (
            <button type="button" aria-label="Clear search" onClick={() => setQ('')}>
              <X size={15} />
            </button>
          )}
        </label>
        <select
          className="sl-chx-select"
          value={sort}
          onChange={(e) => setSort(e.target.value as Sort)}
          aria-label="Sort replays"
        >
          <option value="latest">Newest first</option>
          <option value="popular">Most viewed</option>
          <option value="oldest">Oldest first</option>
        </select>
        <div className="sl-chx-viewtoggle" role="radiogroup" aria-label="Layout">
          <button
            type="button"
            role="radio"
            aria-checked={view === 'grid'}
            aria-label="Grid"
            className={view === 'grid' ? 'on' : ''}
            onClick={() => switchView('grid')}
          >
            <LayoutGrid size={16} />
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={view === 'list'}
            aria-label="List"
            className={view === 'list' ? 'on' : ''}
            onClick={() => switchView('list')}
          >
            <List size={16} />
          </button>
        </div>
      </div>

      {channel.topCategories.length > 1 && (
        <div className="sl-chx-chips" role="radiogroup" aria-label="Filter by category">
          <button
            type="button"
            role="radio"
            aria-checked={!topic}
            className={!topic ? 'on' : ''}
            onClick={() => setTopic(null)}
          >
            All
          </button>
          {channel.topCategories.map((c) => (
            <button
              key={c.slug}
              type="button"
              role="radio"
              aria-checked={topic === c.slug}
              className={topic === c.slug ? 'on' : ''}
              onClick={() => setTopic(c.slug)}
            >
              {c.name}
            </button>
          ))}
        </div>
      )}

      {isLoading ? (
        <CardGridSkeleton count={8} />
      ) : !data || data.recordings.length === 0 ? (
        <div className="sl-sec">
          <div className="sl-sec-card sl-sec-empty">
            <span className="sl-sec-empty-ic">
              <Search size={18} />
            </span>
            <b>
              {term
                ? `No replays match “${term}”${topicName ? ` in ${topicName}` : ''}`
                : topicName
                  ? `No replays in ${topicName} yet`
                  : 'No replays yet'}
            </b>
            {filtered && (
              <button
                type="button"
                className="sl-btn sl-btn-sm"
                style={{ marginTop: 10 }}
                onClick={() => (setQ(''), setTopic(null))}
              >
                Clear filters
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          <p className="sl-chx-count" aria-live="polite">
            {filtered
              ? `${plural(data.total, 'replay')} found`
              : data.total > data.recordings.length
                ? `Showing ${data.recordings.length} of ${plural(data.total, 'replay')}`
                : plural(data.total, 'replay')}
          </p>
          <div
            className={`${view === 'grid' ? 'sl-vgrid sl-chx-grid' : 'sl-chx-list'}${isFetching ? ' busy' : ''}`}
          >
            {data.recordings.map((r) =>
              view === 'grid' ? (
                <RecordingCard key={r.id} recording={r} hideCreator />
              ) : (
                <Row key={r.id} r={r} />
              )
            )}
          </div>
          {data.total > data.recordings.length && limit < MAX && (
            <button
              type="button"
              className="sl-btn sl-chx-more"
              disabled={isFetching}
              onClick={() => setLimit((l) => Math.min(l + 24, MAX))}
            >
              {isFetching ? 'Loading…' : 'Show more'}
            </button>
          )}
          {data.total > data.recordings.length && limit >= MAX && (
            <p className="sl-chx-count center">
              Showing the first {MAX}. Search or pick a category to find older replays.
            </p>
          )}
        </>
      )}
    </div>
  );
}
