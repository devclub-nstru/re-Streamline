'use client';

import { Suspense, useMemo } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Clapperboard, Compass, Hash, Radio, X } from 'lucide-react';
import type { StreamDTO } from '@streamline/types';
import { api } from '@/lib/api';
import { categoryMeta } from '@/lib/categories';
import { StreamCard } from '@/components/app/ui';
import { CardGridSkeleton } from '@/components/app/primitives';

function Empty({
  icon,
  title,
  children
}: {
  icon: React.ReactNode;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="sl-sec-empty">
      <span className="sl-sec-empty-ic">{icon}</span>
      <b>{title}</b>
      {children && <span>{children}</span>}
    </div>
  );
}

function BrowseContent() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const q = params.get('q') ?? '';
  const category = params.get('category') ?? '';
  const tag = params.get('tag') ?? '';

  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const { data: categories = [] } = useQuery({
    queryKey: ['categories'],
    queryFn: api.streams.categories,
    staleTime: 60_000
  });
  const filters = { q: q || undefined, category: category || undefined, tag: tag || undefined };
  // Live streams come ranked by viewers (the API default for LIVE); past ones by recency.
  const { data: live, isLoading: liveLoading } = useQuery({
    queryKey: ['explore', 'live', q, category, tag],
    queryFn: async () =>
      (await api.streams.list({ ...filters, status: 'LIVE', limit: 50 })).streams,
    refetchInterval: 20_000
  });
  const { data: past, isLoading: pastLoading } = useQuery({
    queryKey: ['explore', 'past', q, category, tag],
    queryFn: async () =>
      (await api.streams.list({ ...filters, status: 'ENDED', limit: 50 })).streams
  });

  // Tags that appear in what's on screen, most used first.
  const tags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of [...(live ?? []), ...(past ?? [])] as StreamDTO[])
      for (const t of s.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14);
  }, [live, past]);

  const liveByCat = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of live ?? [])
      if (s.category) m.set(s.category.slug, (m.get(s.category.slug) ?? 0) + 1);
    return m;
  }, [live]);

  const catName = categories.find((c) => c.slug === category)?.name;
  const filtered = !!(q || category || tag);
  const scope = [q && `“${q}”`, catName, tag && `#${tag}`].filter(Boolean).join(', ');

  return (
    <div className="sl-explore">
      <header className="sl-ph">
        <div className="sl-ph-text">
          <div className="sl-ph-crumb">Explore</div>
          <h1 className="sl-ph-title">{catName ?? (q ? 'Search' : tag ? `#${tag}` : 'Explore')}</h1>
          <p>
            {filtered
              ? `Live channels and past broadcasts for ${scope}.`
              : 'Live channels right now, and past broadcasts from across StreamLine.'}
          </p>
        </div>
        {filtered && (
          <div className="sl-ph-actions">
            <Link href="/browse" className="sl-btn">
              <X size={15} /> Clear filters
            </Link>
          </div>
        )}
      </header>

      <div className="sl-explore-filters">
        <div className="sl-chx-chips" role="radiogroup" aria-label="Category">
          <button
            type="button"
            role="radio"
            aria-checked={!category}
            className={!category ? 'on' : ''}
            onClick={() => set({ category: null })}
          >
            <Compass size={15} /> All
          </button>
          {categories.map((c) => {
            const { icon: CatIcon } = categoryMeta(c.slug);
            const n = liveByCat.get(c.slug) ?? 0;
            return (
              <button
                key={c.id}
                type="button"
                role="radio"
                aria-checked={category === c.slug}
                className={category === c.slug ? 'on' : ''}
                onClick={() => set({ category: category === c.slug ? null : c.slug })}
              >
                <CatIcon size={15} /> {c.name}
                {n > 0 && <span className="sl-explore-n">{n} live</span>}
              </button>
            );
          })}
        </div>
        {tags.length > 0 && (
          <div className="sl-explore-tags" aria-label="Popular tags">
            <Hash size={14} />
            {tags.map(([t]) => (
              <button
                key={t}
                type="button"
                className={tag === t ? 'on' : ''}
                onClick={() => set({ tag: tag === t ? null : t })}
              >
                {t}
              </button>
            ))}
          </div>
        )}
      </div>

      <section className="sl-sec">
        <h2 className="sl-sec-head">
          <span className="sl-live-dot" /> Live now
          {live && live.length > 0 && <span className="sl-sec-count">{live.length}</span>}
          <span className="sl-chx-sec-action sl-muted">Most watched first</span>
        </h2>
        <div className="sl-sec-card sl-explore-shelf">
          {liveLoading ? (
            <CardGridSkeleton count={4} />
          ) : !live || live.length === 0 ? (
            <Empty
              icon={<Radio size={18} />}
              title={filtered ? 'Nobody is live here right now' : 'Nobody is live right now'}
            >
              {filtered
                ? 'Past broadcasts are below.'
                : 'Catch up on past broadcasts below, or go live yourself.'}
            </Empty>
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
          <Clapperboard size={16} /> Past broadcasts
          {past && past.length > 0 && <span className="sl-sec-count">{past.length}</span>}
        </h2>
        <div className="sl-sec-card sl-explore-shelf">
          {pastLoading ? (
            <CardGridSkeleton count={8} />
          ) : !past || past.length === 0 ? (
            <Empty icon={<Clapperboard size={18} />} title="No past broadcasts yet" />
          ) : (
            <div className="sl-vgrid">
              {past.map((s) => (
                <StreamCard key={s.id} stream={s} />
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

export default function BrowsePage() {
  return (
    <Suspense fallback={<CardGridSkeleton count={8} />}>
      <BrowseContent />
    </Suspense>
  );
}
