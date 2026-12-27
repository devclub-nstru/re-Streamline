'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  CalendarDays,
  Clock,
  Download,
  Lightbulb,
  MessageSquare,
  Radio,
  RefreshCw,
  Timer,
  Trophy,
  UserPlus,
  Users
} from 'lucide-react';
import type { AnalyticsDayPoint, AnalyticsRange, AnalyticsStreamRow } from '@streamline/types';
import { api } from '@/lib/api';
import { useRequireSession } from '@/lib/session';
import { formatViewers } from '@/components/app/ui';
import { BarChart, LineChart } from '@/components/app/charts';
import { PageSkeleton } from '@/components/app/primitives';
import { StatTile, Trend, downloadCsv, minutesText } from '@/components/studio/kit';

const RANGES: [AnalyticsRange, string][] = [
  ['7d', '7 days'],
  ['30d', '30 days'],
  ['all', 'All time']
];

const shortDate = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC'
  });

type MetricKey = 'viewerMinutes' | 'peakViewers' | 'chatMessages' | 'newFollowers';

const METRICS: {
  key: MetricKey;
  label: string;
  unit: string;
  kind: 'area' | 'bar';
  blurb: string;
  icon: React.ReactNode;
}[] = [
  {
    key: 'viewerMinutes',
    label: 'Watch time',
    unit: 'viewer-minutes',
    kind: 'area',
    blurb: 'Minutes watched by all viewers, per day',
    icon: <Clock size={15} />
  },
  {
    key: 'peakViewers',
    label: 'Peak viewers',
    unit: 'viewers',
    kind: 'bar',
    blurb: 'Highest concurrent audience, per day',
    icon: <Users size={15} />
  },
  {
    key: 'chatMessages',
    label: 'Chat messages',
    unit: 'messages',
    kind: 'bar',
    blurb: 'Messages sent in your live chat, per day',
    icon: <MessageSquare size={15} />
  },
  {
    key: 'newFollowers',
    label: 'New followers',
    unit: 'followers',
    kind: 'bar',
    blurb: 'People who followed your channel, per day',
    icon: <UserPlus size={15} />
  }
];

type SortKey = 'lastLiveAt' | 'liveMinutes' | 'peakViewers' | 'viewerMinutes' | 'chatMessages';

/** The same metric over the period just before the selected one (from the all-time series). */
function previousPeriod(all: AnalyticsDayPoint[], current: AnalyticsDayPoint[], key: MetricKey) {
  if (!current.length) return null;
  const first = current[0].date;
  const before = all.filter((d) => d.date < first).slice(-current.length);
  if (!before.length) return 0;
  return key === 'peakViewers'
    ? Math.max(0, ...before.map((d) => d[key]))
    : before.reduce((s, d) => s + d[key], 0);
}

export default function AnalyticsPage() {
  const { user } = useRequireSession();
  const [range, setRange] = useState<AnalyticsRange>('30d');
  const [metric, setMetric] = useState<MetricKey>('viewerMinutes');
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({
    key: 'lastLiveAt',
    dir: -1
  });
  const { data, isLoading, error } = useQuery({
    queryKey: ['analytics', 'overview', range],
    queryFn: () => api.analytics.overview(range),
    enabled: !!user
  });
  // All-time days, for "vs previous period".
  const allQ = useQuery({
    queryKey: ['analytics', 'overview', 'all'],
    queryFn: () => api.analytics.overview('all'),
    enabled: !!user && range !== 'all'
  });

  const streams = useMemo(() => {
    const list = [...(data?.streams ?? [])];
    return list.sort((a, b) => {
      const av = a[sort.key] ?? '';
      const bv = b[sort.key] ?? '';
      return (av < bv ? -1 : av > bv ? 1 : 0) * sort.dir;
    });
  }, [data?.streams, sort]);

  if (error) {
    return (
      <div className="sl-sec-card">
        <div className="sl-sec-empty">
          <b>Could not load analytics</b>
          <span>Check your connection and try again.</span>
        </div>
      </div>
    );
  }
  if (isLoading || !data) return <PageSkeleton cards={4} />;

  const t = data.totals;
  const days = data.days;
  const current = METRICS.find((m) => m.key === metric)!;
  const points = days.map((d) => ({ label: shortDate(d.date), value: d[metric] }));
  const value = (k: MetricKey) =>
    k === 'viewerMinutes'
      ? minutesText(t.viewerMinutes)
      : k === 'newFollowers'
        ? `+${formatViewers(t.newFollowers)}`
        : formatViewers(t[k]);
  const label = range === '7d' ? 'vs previous 7 days' : 'vs previous 30 days';

  // Insights from the data already loaded.
  const bestDay = days.reduce<AnalyticsDayPoint | null>(
    (best, d) => (d.viewerMinutes > (best?.viewerMinutes ?? 0) ? d : best),
    null
  );
  const topStream = [...data.streams].sort((a, b) => b.viewerMinutes - a.viewerMinutes)[0] as
    AnalyticsStreamRow | undefined;
  const perBroadcast = t.broadcasts ? t.viewerMinutes / t.broadcasts : 0;
  const chatPerViewer = t.uniqueViewers ? t.chatMessages / t.uniqueViewers : 0;
  const conversion = t.uniqueViewers ? Math.round((t.newFollowers / t.uniqueViewers) * 100) : 0;
  const maxWatch = Math.max(1, ...data.streams.map((s) => s.viewerMinutes));

  const exportCsv = () => {
    downloadCsv(`streamline-analytics-${range}.csv`, [
      ['Day', 'Watch time (viewer-minutes)', 'Peak viewers', 'Chat messages', 'New followers'],
      ...days.map((d) => [d.date, d.viewerMinutes, d.peakViewers, d.chatMessages, d.newFollowers]),
      [],
      [
        'Stream',
        'Last live',
        'Time live (min)',
        'Peak viewers',
        'Watch time (viewer-minutes)',
        'Chat messages'
      ],
      ...data.streams.map((s) => [
        s.title,
        s.lastLiveAt ?? '',
        s.liveMinutes,
        s.peakViewers,
        s.viewerMinutes,
        s.chatMessages
      ])
    ]);
  };

  const th = (key: SortKey, text: string, right = true) => (
    <th className={right ? 'right' : ''}>
      <button
        type="button"
        className={`sl-sort ${sort.key === key ? 'on' : ''}`}
        onClick={() =>
          setSort((s) => ({ key, dir: s.key === key ? ((s.dir * -1) as 1 | -1) : -1 }))
        }
        aria-label={`Sort by ${text}`}
      >
        {text}
        {sort.key === key && (sort.dir === -1 ? <ArrowDown size={12} /> : <ArrowUp size={12} />)}
      </button>
    </th>
  );

  return (
    <div className="sl-studio-page">
      <header className="sl-ph">
        <div className="sl-ph-text">
          <h1 className="sl-ph-title">Analytics</h1>
          <p>
            How your audience watches and takes part. Viewers are sampled every 2 seconds; days are
            in UTC.
          </p>
        </div>
        <div className="sl-ph-actions">
          <div className="sl-lobby-seg sl-range" role="tablist" aria-label="Date range">
            {RANGES.map(([r, text]) => (
              <button
                key={r}
                type="button"
                role="tab"
                aria-selected={range === r}
                className={range === r ? 'on' : ''}
                onClick={() => setRange(r)}
              >
                {text}
              </button>
            ))}
          </div>
          <button type="button" className="sl-btn" onClick={exportCsv}>
            <Download size={15} /> Download CSV
          </button>
        </div>
      </header>

      <section className="sl-sec" aria-label="Overview chart">
        <div className="sl-sec-body sl-cols-4 sl-metric-row" role="tablist" aria-label="Metric">
          {METRICS.map((m) => {
            const prev =
              range === 'all' ? null : previousPeriod(allQ.data?.days ?? [], days, m.key);
            const now =
              m.key === 'peakViewers'
                ? Math.max(0, ...days.map((d) => d.peakViewers))
                : days.reduce((s, d) => s + d[m.key], 0);
            return (
              <button
                key={m.key}
                type="button"
                role="tab"
                aria-selected={metric === m.key}
                className={`sl-metric ${metric === m.key ? 'on' : ''}`}
                onClick={() => setMetric(m.key)}
              >
                <span className="sl-stile-label">
                  {m.icon}
                  {m.label}
                </span>
                <span className="sl-stile-value">{value(m.key)}</span>
                <span className="sl-stile-foot">
                  {prev === null ? (
                    range === 'all' ? (
                      'Since your first stream'
                    ) : (
                      ' '
                    )
                  ) : (
                    <Trend now={now} before={prev} label={label} />
                  )}
                </span>
              </button>
            );
          })}
        </div>
        <div className="sl-sec-card sl-chart-card">
          <p className="sl-chart-caption">{current.blurb}</p>
          {current.kind === 'area' ? (
            <LineChart
              id={`metric-${current.key}`}
              unit={current.unit}
              color="var(--live)"
              points={points}
              height={280}
            />
          ) : (
            <BarChart unit={current.unit} color="var(--live)" points={points} height={280} />
          )}
        </div>
      </section>

      <div className="sl-studio-grid">
        <div className="sl-studio-main">
          <section className="sl-sec" aria-labelledby="an-more">
            <h2 className="sl-sec-head" id="an-more">
              <BarChart3 size={16} /> Audience and broadcasts
            </h2>
            <div className="sl-sec-body sl-cols-2">
              <StatTile
                icon={<Users size={15} />}
                label="Unique viewers"
                value={formatViewers(t.uniqueViewers)}
                foot={`${t.chatters} chatter${t.chatters === 1 ? '' : 's'}`}
              />
              <StatTile
                icon={<Timer size={15} />}
                label="Average watch time"
                value={`${t.avgWatchMinutes} min`}
                foot={t.uniqueViewers ? 'Per unique viewer' : 'No viewers yet'}
              />
              <StatTile
                icon={<Radio size={15} />}
                label="Time live"
                value={minutesText(t.liveMinutes)}
                foot={`${t.broadcasts} broadcast${t.broadcasts === 1 ? '' : 's'}`}
              />
              <StatTile
                icon={<RefreshCw size={15} />}
                label="Reconnects"
                value={t.reconnects}
                foot="Times your connection dropped"
              />
            </div>
          </section>
        </div>
        <aside className="sl-studio-side">
          <section className="sl-sec" aria-labelledby="an-insights">
            <h2 className="sl-sec-head" id="an-insights">
              <Lightbulb size={16} /> Insights
            </h2>
            <div className="sl-sec-card">
              <ul className="sl-rowlist">
                <li className="sl-rowlist-item">
                  <span className="sl-rowlist-ic">
                    <CalendarDays size={16} />
                  </span>
                  <span className="sl-rowlist-body">
                    <b>Best day</b>
                    <small>
                      {bestDay
                        ? `${shortDate(bestDay.date)}: ${minutesText(bestDay.viewerMinutes)} watched`
                        : 'No watch time yet'}
                    </small>
                  </span>
                </li>
                <li className="sl-rowlist-item">
                  <span className="sl-rowlist-ic">
                    <Trophy size={16} />
                  </span>
                  <span className="sl-rowlist-body">
                    <b>Top stream</b>
                    <small className="sl-wrap">
                      {topStream && topStream.viewerMinutes > 0
                        ? `${topStream.title}: ${minutesText(topStream.viewerMinutes)} watched`
                        : 'No watch time yet'}
                    </small>
                  </span>
                </li>
                <li className="sl-rowlist-item">
                  <span className="sl-rowlist-ic">
                    <Clock size={16} />
                  </span>
                  <span className="sl-rowlist-body">
                    <b>Watch time per broadcast</b>
                    <small>{t.broadcasts ? minutesText(perBroadcast) : 'No broadcasts yet'}</small>
                  </span>
                </li>
                <li className="sl-rowlist-item">
                  <span className="sl-rowlist-ic">
                    <MessageSquare size={16} />
                  </span>
                  <span className="sl-rowlist-body">
                    <b>Chat per viewer</b>
                    <small>
                      {t.uniqueViewers
                        ? `${chatPerViewer.toFixed(1)} messages per unique viewer`
                        : 'No viewers yet'}
                    </small>
                  </span>
                </li>
                <li className="sl-rowlist-item">
                  <span className="sl-rowlist-ic">
                    <UserPlus size={16} />
                  </span>
                  <span className="sl-rowlist-body">
                    <b>Follower conversion</b>
                    <small>
                      {t.uniqueViewers
                        ? `${conversion}% of unique viewers followed you`
                        : 'No viewers yet'}
                    </small>
                  </span>
                </li>
              </ul>
            </div>
          </section>
        </aside>
      </div>

      <section className="sl-sec sl-an-streams" aria-labelledby="an-streams">
        <h2 className="sl-sec-head" id="an-streams">
          <Radio size={16} /> Streams in this period
          <span className="sl-sec-count">{data.streams.length}</span>
        </h2>
        <div className="sl-sec-card sl-table-card">
          {streams.length === 0 ? (
            <div className="sl-sec-empty">
              <span className="sl-sec-empty-ic">
                <Radio size={18} />
              </span>
              <b>No broadcasts in this period</b>
              <span>Pick a longer range, or go live to start collecting numbers.</span>
            </div>
          ) : (
            <table className="sl-table">
              <thead>
                <tr>
                  {th('lastLiveAt', 'Stream', false)}
                  {th('liveMinutes', 'Time live')}
                  {th('peakViewers', 'Peak')}
                  {th('viewerMinutes', 'Watch time')}
                  {th('chatMessages', 'Chat')}
                  <th className="right" />
                </tr>
              </thead>
              <tbody>
                {streams.map((s) => (
                  <tr key={s.streamId}>
                    <td>
                      <Link href={`/studio/analytics/${s.streamId}`} className="sl-an-stream">
                        <b>{s.title}</b>
                        <small>
                          {s.lastLiveAt
                            ? new Date(s.lastLiveAt).toLocaleString(undefined, {
                                day: 'numeric',
                                month: 'short',
                                hour: '2-digit',
                                minute: '2-digit'
                              })
                            : '—'}
                        </small>
                      </Link>
                    </td>
                    <td className="right">{minutesText(s.liveMinutes)}</td>
                    <td className="right">{s.peakViewers}</td>
                    <td className="right">
                      <span className="sl-an-share">
                        <span>{minutesText(s.viewerMinutes)}</span>
                        <i aria-hidden="true">
                          <b style={{ width: `${(s.viewerMinutes / maxWatch) * 100}%` }} />
                        </i>
                      </span>
                    </td>
                    <td className="right">{s.chatMessages}</td>
                    <td className="right">
                      <Link href={`/studio/analytics/${s.streamId}`} className="sl-btn sl-btn-sm">
                        Details
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}
