'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck, Film, Gavel, ShieldAlert, UserPlus } from 'lucide-react';
import type { NotificationDTO } from '@streamline/types';
import { api } from '@/lib/api';
import { useRequireSession } from '@/lib/session';
import { NOTIFICATIONS_READ_EVENT, notificationHref, notificationText } from '@/lib/notifications';
import { Avatar } from '@/components/app/ui';
import { Skeleton } from '@/components/app/primitives';

type Filter = 'all' | 'unread' | 'live' | 'channel' | 'streamline';
const FILTERS: [Filter, string][] = [
  ['all', 'All'],
  ['unread', 'Unread'],
  ['live', 'Live'],
  ['channel', 'Your channel'],
  ['streamline', 'From StreamLine']
];

const MODERATION = ['CHAT_RESTRICTION', 'CHAT_WARNING', 'UNBAN_REQUEST', 'UNBAN_RESOLVED'];
const matches = (n: NotificationDTO, f: Filter) =>
  f === 'all' ||
  (f === 'unread' && !n.read) ||
  (f === 'live' && n.type === 'LIVE') ||
  (f === 'channel' && (n.type === 'NEW_FOLLOWER' || n.type === 'RECORDING_READY')) ||
  (f === 'streamline' && (n.type === 'PLATFORM_ACTION' || MODERATION.includes(n.type)));

function time(iso: string): string {
  const s = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

function day(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(today) - start(d)) / 86400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  if (diff < 7) return 'This week';
  return 'Earlier';
}

function Glyph({ n }: { n: NotificationDTO }) {
  if (n.actor && (n.type === 'LIVE' || n.type === 'NEW_FOLLOWER'))
    return (
      <span className={`sl-notif-av${n.type === 'LIVE' ? ' live' : ''}`}>
        <Avatar name={n.actor.username} size={40} />
        {n.type === 'NEW_FOLLOWER' && (
          <i>
            <UserPlus size={11} />
          </i>
        )}
      </span>
    );
  const icon =
    n.type === 'RECORDING_READY' ? (
      <Film size={17} />
    ) : n.type === 'PLATFORM_ACTION' ? (
      <ShieldAlert size={17} />
    ) : MODERATION.includes(n.type) ? (
      <Gavel size={17} />
    ) : (
      <Bell size={17} />
    );
  return (
    <span className={`sl-notif-ic${n.type === 'PLATFORM_ACTION' ? ' warn' : ''}`}>{icon}</span>
  );
}

export default function NotificationsPage() {
  const { user } = useRequireSession();
  const qc = useQueryClient();
  const [filter, setFilter] = useState<Filter>('all');
  const { data, isLoading } = useQuery({
    queryKey: ['notifications', 'page', user?.id],
    queryFn: async () => (await api.notifications.list()).notifications,
    enabled: !!user,
    refetchInterval: 15_000
  });
  const items = useMemo(() => data ?? [], [data]);
  const unread = items.filter((n) => !n.read).length;
  const shown = items.filter((n) => matches(n, filter));
  const groups = useMemo(() => {
    const out: [string, NotificationDTO[]][] = [];
    for (const n of shown) {
      const label = day(n.createdAt);
      const last = out[out.length - 1];
      if (last && last[0] === label) last[1].push(n);
      else out.push([label, [n]]);
    }
    return out;
  }, [shown]);

  const refresh = () => void qc.invalidateQueries({ queryKey: ['notifications', 'page'] });
  const readAll = async () => {
    await api.notifications.readAll().catch(() => undefined);
    window.dispatchEvent(new Event(NOTIFICATIONS_READ_EVENT));
    refresh();
  };
  const open = (n: NotificationDTO) => {
    if (n.read) return;
    void api.notifications.read(n.id).then(() => {
      window.dispatchEvent(new Event(NOTIFICATIONS_READ_EVENT));
      refresh();
    });
  };

  return (
    <div className="sl-notifs">
      <header className="sl-ph">
        <div className="sl-ph-text">
          <div className="sl-ph-crumb">Your account</div>
          <h1 className="sl-ph-title">Notifications</h1>
          <p>Channels going live, new followers, your replays and messages from StreamLine.</p>
        </div>
        <div className="sl-ph-actions">
          <Link href="/settings/notifications" className="sl-btn">
            Settings
          </Link>
          <button
            type="button"
            className="sl-btn sl-btn-primary"
            onClick={readAll}
            disabled={!unread}
          >
            <CheckCheck size={16} /> Mark all as read
          </button>
        </div>
      </header>

      <nav className="sl-utabs" aria-label="Filter notifications">
        {FILTERS.map(([f, label]) => {
          const n = f === 'all' ? 0 : items.filter((x) => matches(x, f)).length;
          return (
            <button
              key={f}
              type="button"
              className={filter === f ? 'on' : ''}
              aria-current={filter === f ? 'page' : undefined}
              onClick={() => setFilter(f)}
            >
              {label}
              {n > 0 && <span className="sl-utabs-n">{n}</span>}
            </button>
          );
        })}
      </nav>

      <div className="sl-notifs-body">
        {!user || isLoading ? (
          <Skeleton height={320} radius={16} />
        ) : groups.length === 0 ? (
          <div className="sl-sec">
            <div className="sl-sec-card sl-sec-empty">
              <span className="sl-sec-empty-ic">
                <Bell size={18} />
              </span>
              <b>{filter === 'all' ? 'No notifications yet' : 'Nothing here'}</b>
              <span>
                {filter === 'all'
                  ? 'Follow channels to hear when they go live.'
                  : 'Try another filter.'}
              </span>
            </div>
          </div>
        ) : (
          groups.map(([label, list]) => (
            <section key={label} className="sl-sec">
              <h2 className="sl-sec-head">
                {label}
                <span className="sl-sec-count">{list.length}</span>
              </h2>
              <div className="sl-sec-card">
                {list.map((n) => (
                  <Link
                    key={n.id}
                    href={notificationHref(n)}
                    className={`sl-notif${n.read ? '' : ' unread'}`}
                    onClick={() => open(n)}
                  >
                    <Glyph n={n} />
                    <span className="sl-notif-text">
                      <b>{notificationText(n)}</b>
                      {n.body && <span>{n.body}</span>}
                      <small>{time(n.createdAt)}</small>
                    </span>
                    {!n.read && <i className="sl-notif-dot" aria-label="Unread" />}
                  </Link>
                ))}
              </div>
            </section>
          ))
        )}
      </div>
    </div>
  );
}
