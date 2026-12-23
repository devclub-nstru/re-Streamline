'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  Clapperboard,
  Clock,
  Download,
  Eye,
  HeartPulse,
  MessageSquare,
  Radio,
  RefreshCw,
  Sparkles,
  Timer,
  TrendingUp,
  UserPlus,
  Users
} from 'lucide-react';
import { api } from '@/lib/api';
import { useRequireSession } from '@/lib/session';
import { formatViewers } from '@/components/app/ui';
import { BarChart, LineChart } from '@/components/app/charts';
import { PageSkeleton } from '@/components/app/primitives';
import { StatTile, downloadCsv, minutesText } from '@/components/studio/kit';

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export default function StreamAnalyticsPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useRequireSession();
  const { data, error, isLoading } = useQuery({
    queryKey: ['analytics', 'stream', id],
    queryFn: () => api.analytics.stream(id),
    enabled: !!user
  });
  const replaysQ = useQuery({
    queryKey: ['recordings', 'mine'],
    queryFn: api.recordings.mine,
    enabled: !!user
  });

  if (error) {
    return (
      <div className="sl-sec-card">
        <div className="sl-sec-empty">
          <span className="sl-sec-empty-ic">
            <Radio size={18} />
          </span>
          <b>Stream not found</b>
          <span>It may have been deleted.</span>
          <Link href="/studio/analytics" className="sl-btn sl-btn-sm">
            Back to analytics
          </Link>
        </div>
      </div>
    );
  }
  if (isLoading || !data) return <PageSkeleton cards={4} />;

  const t = data.totals;
  const mins = data.minutes;
  const first = mins[0]?.minute;
  const replay = (replaysQ.data ?? [])
    .filter((r) => r.streamId === id && r.status === 'READY')
    .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())[0];

  // Moments worth knowing about.
  const peak = mins.reduce<(typeof mins)[number] | null>(
    (best, m) => (m.viewersMax > (best?.viewersMax ?? -1) ? m : best),
    null
  );
  const busiest = mins.reduce<(typeof mins)[number] | null>(
    (best, m) => (m.chatMessages > (best?.chatMessages ?? 0) ? m : best),
    null
  );
  const drops = mins.filter((m) => m.reconnects > 0);

  const exportCsv = () =>
    downloadCsv(`streamline-stream-${id.slice(0, 8)}.csv`, [
      ['Minute', 'Average viewers', 'Most viewers', 'Chat messages', 'Reconnects'],
      ...mins.map((m) => [m.minute, m.viewersAvg, m.viewersMax, m.chatMessages, m.reconnects])
    ]);

  return (
    <div className="sl-studio-page">
      <header className="sl-ph">
        <div className="sl-ph-text">
          <h1 className="sl-ph-title sl-ph-title-md">{data.title}</h1>
          <p>
            {first
              ? `Latest broadcast, started ${new Date(first).toLocaleString(undefined, {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit'
                })} · ${minutesText(t.liveMinutes || mins.length)} live`
              : 'This stream has not been live yet.'}
          </p>
        </div>
        <div className="sl-ph-actions">
          <Link href="/studio/analytics" className="sl-btn">
            <ArrowLeft size={15} /> All analytics
          </Link>
          {replay && (
            <Link href={`/vod/${replay.id}`} className="sl-btn">
              <Clapperboard size={15} /> Watch replay
            </Link>
          )}
          <Link href={`/studio/${id}`} className="sl-btn">
            <Radio size={15} /> Stream manager
          </Link>
          <button type="button" className="sl-btn" onClick={exportCsv} disabled={!mins.length}>
            <Download size={15} /> CSV
          </button>
        </div>
      </header>

      <section className="sl-sec" aria-labelledby="sa-totals">
        <h2 className="sl-sec-head" id="sa-totals">
          <TrendingUp size={16} /> This broadcast
        </h2>
        <div className="sl-sec-body sl-cols-4">
          <StatTile
            icon={<Eye size={15} />}
            label="Peak viewers"
            value={formatViewers(t.peakViewers)}
            foot={peak && peak.viewersMax > 0 ? `At ${time(peak.minute)}` : ' '}
          />
          <StatTile
            icon={<Users size={15} />}
            label="Unique viewers"
            value={formatViewers(t.uniqueViewers)}
            foot={`${t.avgWatchMinutes} min average watch`}
          />
          <StatTile
            icon={<Clock size={15} />}
            label="Watch time"
            value={minutesText(t.viewerMinutes)}
            foot="All viewers together"
          />
          <StatTile
            icon={<MessageSquare size={15} />}
            label="Chat messages"
            value={t.chatMessages}
            foot={`${t.chatters} chatter${t.chatters === 1 ? '' : 's'}`}
          />
        </div>
      </section>

      <section className="sl-sec" aria-labelledby="sa-viewers">
        <h2 className="sl-sec-head" id="sa-viewers">
          <Eye size={16} /> Viewers per minute
          <span className="sl-sec-count">average</span>
        </h2>
        <div className="sl-sec-card sl-chart-card">
          <LineChart
            id="vpm"
            unit="viewers"
            color="var(--live)"
            height={260}
            points={mins.map((m) => ({ label: time(m.minute), value: m.viewersAvg }))}
          />
        </div>
      </section>

      <div className="sl-studio-grid">
        <div className="sl-studio-main">
          <section className="sl-sec" aria-labelledby="sa-chat">
            <h2 className="sl-sec-head" id="sa-chat">
              <MessageSquare size={16} /> Chat messages per minute
            </h2>
            <div className="sl-sec-card sl-chart-card">
              <BarChart
                unit="messages"
                color="var(--text-2)"
                height={220}
                points={mins.map((m) => ({ label: time(m.minute), value: m.chatMessages }))}
              />
            </div>
          </section>
        </div>
        <aside className="sl-studio-side">
          <section className="sl-sec" aria-labelledby="sa-moments">
            <h2 className="sl-sec-head" id="sa-moments">
              <Sparkles size={16} /> Moments
            </h2>
            <div className="sl-sec-card">
              <ul className="sl-rowlist">
                <li className="sl-rowlist-item">
                  <span className="sl-rowlist-ic">
                    <TrendingUp size={16} />
                  </span>
                  <span className="sl-rowlist-body">
                    <b>Peak audience</b>
                    <small>
                      {peak && peak.viewersMax > 0
                        ? `${peak.viewersMax} watching at ${time(peak.minute)}`
                        : 'No viewers during this broadcast'}
                    </small>
                  </span>
                </li>
                <li className="sl-rowlist-item">
                  <span className="sl-rowlist-ic">
                    <MessageSquare size={16} />
                  </span>
                  <span className="sl-rowlist-body">
                    <b>Busiest chat</b>
                    <small>
                      {busiest
                        ? `${busiest.chatMessages} messages at ${time(busiest.minute)}`
                        : 'No chat messages'}
                    </small>
                  </span>
                </li>
                <li className="sl-rowlist-item">
                  <span className="sl-rowlist-ic">
                    <UserPlus size={16} />
                  </span>
                  <span className="sl-rowlist-body">
                    <b>New followers</b>
                    <small>
                      +{t.newFollowers} during this broadcast
                      {t.uniqueViewers
                        ? ` (${Math.round((t.newFollowers / t.uniqueViewers) * 100)}% of viewers)`
                        : ''}
                    </small>
                  </span>
                </li>
              </ul>
            </div>
          </section>

          <section className="sl-sec" aria-labelledby="sa-health">
            <h2 className="sl-sec-head" id="sa-health">
              <HeartPulse size={16} /> Connection
            </h2>
            <div className="sl-sec-card">
              <ul className="sl-rowlist">
                <li className="sl-rowlist-item">
                  <span className="sl-rowlist-ic">
                    <RefreshCw size={16} />
                  </span>
                  <span className="sl-rowlist-body">
                    <b>
                      {t.reconnects === 0
                        ? 'No drops'
                        : `${t.reconnects} drop${t.reconnects === 1 ? '' : 's'}`}
                    </b>
                    <small className="sl-wrap">
                      {drops.length
                        ? `At ${drops
                            .slice(0, 4)
                            .map((m) => time(m.minute))
                            .join(', ')}${drops.length > 4 ? '…' : ''}`
                        : 'Your connection stayed up the whole time'}
                    </small>
                  </span>
                </li>
                <li className="sl-rowlist-item">
                  <span className="sl-rowlist-ic">
                    <Timer size={16} />
                  </span>
                  <span className="sl-rowlist-body">
                    <b>Average watch time</b>
                    <small>{t.avgWatchMinutes} min per unique viewer</small>
                  </span>
                </li>
              </ul>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
