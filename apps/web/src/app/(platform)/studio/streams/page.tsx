'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Plus, Radio, Search } from 'lucide-react';
import { toast } from 'sonner';
import type { StreamDTO } from '@streamline/types';
import { api } from '@/lib/api';
import { useRequireSession } from '@/lib/session';
import { StreamsTable, streamState } from '@/components/app/streams';
import { PageSkeleton, useConfirm } from '@/components/app/primitives';

type Filter = 'all' | 'Live' | 'Scheduled' | 'Draft' | 'Ended';
type Sort = 'newest' | 'oldest' | 'viewers' | 'title';

const FILTERS: [Filter, string][] = [
  ['all', 'All'],
  ['Live', 'Live'],
  ['Scheduled', 'Scheduled'],
  ['Draft', 'Drafts'],
  ['Ended', 'Ended']
];

/** "Live" filter also covers streams that are starting. */
const stateOf = (s: StreamDTO): Exclude<Filter, 'all'> => {
  const l = streamState(s).label;
  return l === 'Starting' ? 'Live' : (l as Exclude<Filter, 'all'>);
};
const dateOf = (s: StreamDTO) =>
  new Date(
    s.scheduledFor && stateOf(s) === 'Scheduled' ? s.scheduledFor : (s.startedAt ?? s.createdAt)
  ).getTime();

const EMPTY: Record<Filter, string> = {
  all: 'No streams yet. Create your first stream to go live.',
  Live: 'You are not live right now.',
  Scheduled: 'Nothing scheduled. Schedule a stream so followers know when to tune in.',
  Draft: 'No drafts. Streams you create but have not gone live with appear here.',
  Ended: 'No past broadcasts yet.'
};

export default function StreamsPage() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { user } = useRequireSession();
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('newest');
  const [q, setQ] = useState('');
  const { data, isLoading } = useQuery({
    queryKey: ['streams', 'mine'],
    queryFn: api.streams.mine,
    enabled: !!user,
    refetchInterval: 10_000
  });

  const streams = useMemo(() => data ?? [], [data]);
  const counts = useMemo(() => {
    const c: Record<Filter, number> = {
      all: streams.length,
      Live: 0,
      Scheduled: 0,
      Draft: 0,
      Ended: 0
    };
    for (const s of streams) c[stateOf(s)] += 1;
    return c;
  }, [streams]);

  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    const list = streams.filter(
      (s) =>
        (filter === 'all' || stateOf(s) === filter) &&
        (!term ||
          s.title.toLowerCase().includes(term) ||
          s.tags.some((t) => t.includes(term)) ||
          (s.description ?? '').toLowerCase().includes(term))
    );
    return list.sort((a, b) => {
      if (sort === 'title') return a.title.localeCompare(b.title);
      if (sort === 'viewers') return b.peakViewers - a.peakViewers;
      if (sort === 'oldest') return dateOf(a) - dateOf(b);
      // newest: live first, then by date
      const live = Number(stateOf(b) === 'Live') - Number(stateOf(a) === 'Live');
      return live || dateOf(b) - dateOf(a);
    });
  }, [streams, filter, sort, q]);

  const remove = async (s: StreamDTO) => {
    const ok = await confirm({
      title: 'Delete this stream?',
      description: `"${s.title}" will be deleted, including its chat history. Replays already saved stay in Recordings.`,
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

  if (!user || isLoading) return <PageSkeleton cards={0} />;

  return (
    <div className="sl-studio-page">
      <header className="sl-ph">
        <div className="sl-ph-text">
          <h1 className="sl-ph-title">Streams</h1>
          <p>
            Everything you have streamed, scheduled or drafted. Open one to go live, or duplicate it
            to start a new stream with the same details.
          </p>
        </div>
        <div className="sl-ph-actions">
          <Link href="/studio/streams/new" className="sl-btn">
            <CalendarClock size={15} /> Schedule
          </Link>
          <Link href="/studio/streams/new" className="sl-btn sl-btn-primary">
            <Plus size={15} /> Create stream
          </Link>
        </div>
      </header>

      <div className="sl-utabs sl-studio-tabs" role="tablist" aria-label="Filter streams">
        {FILTERS.map(([f, label]) => (
          <button
            key={f}
            type="button"
            role="tab"
            aria-selected={filter === f}
            className={filter === f ? 'on' : ''}
            onClick={() => setFilter(f)}
          >
            {label}
            <span className="sl-utabs-n">{counts[f]}</span>
          </button>
        ))}
      </div>

      <section className="sl-sec" aria-label="Your streams">
        <div className="sl-sec-toolbar">
          <label className="sl-toolbar-search">
            <Search size={15} />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search title, tags, description"
              aria-label="Search your streams"
            />
          </label>
          <select
            className="sl-toolbar-select"
            value={sort}
            onChange={(e) => setSort(e.target.value as Sort)}
            aria-label="Sort streams"
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="viewers">Most viewers</option>
            <option value="title">Title A–Z</option>
          </select>
        </div>
        <div className="sl-sec-card sl-table-card">
          {shown.length === 0 ? (
            <div className="sl-sec-empty">
              <span className="sl-sec-empty-ic">
                <Radio size={18} />
              </span>
              <b>{q ? `No streams match “${q}”` : 'Nothing here yet'}</b>
              <span>{q ? 'Try another word, or clear the search.' : EMPTY[filter]}</span>
              {!q && (filter === 'all' || filter === 'Scheduled' || filter === 'Draft') && (
                <Link href="/studio/streams/new" className="sl-btn sl-btn-sm sl-btn-primary">
                  <Plus size={14} />
                  {filter === 'Scheduled' ? 'Schedule a stream' : 'Create stream'}
                </Link>
              )}
            </div>
          ) : (
            <StreamsTable streams={shown} onDelete={remove} />
          )}
        </div>
      </section>
    </div>
  );
}
