'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  Cable,
  ChartNoAxesColumn,
  Clapperboard,
  Eye,
  LayoutDashboard,
  Shield,
  ShieldCheck,
  Video
} from 'lucide-react';
import { isStaff, type StreamDTO } from '@streamline/types';
import { api } from '@/lib/api';
import { ProfileCard } from './ProfileCard';
import { useSession } from '@/lib/session';
import { GoLiveButton, NotificationsBell, ShellFrame, ThemeToggle, type NavGroup } from './parts';

const UUID = /^\/studio\/[0-9a-f-]{36}$/;

const GROUPS: NavGroup[] = [
  {
    label: 'Channel',
    items: [
      { href: '/studio', label: 'Dashboard', icon: <LayoutDashboard size={21} />, exact: true },
      { href: '/studio/streams', label: 'Streams', icon: <Video size={21} />, match: UUID },
      { href: '/studio/analytics', label: 'Analytics', icon: <ChartNoAxesColumn size={21} /> },
      { href: '/studio/recordings', label: 'Recordings', icon: <Clapperboard size={21} /> }
    ]
  },
  {
    label: 'Community & setup',
    items: [
      { href: '/studio/moderation', label: 'Moderation', icon: <ShieldCheck size={21} /> },
      { href: '/studio/setup', label: 'Stream setup', icon: <Cable size={21} /> }
    ]
  }
];

function useElapsed(since: string | null | undefined) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!since) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [since]);
  if (!since) return '';
  const s = Math.max(0, Math.floor((now - new Date(since).getTime()) / 1000));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

/** While a stream is live, every Studio page shows it, with a way back to the stream manager. */
function LiveBanner({ stream }: { stream: StreamDTO }) {
  const elapsed = useElapsed(stream.startedAt);
  const live = stream.status === 'LIVE';
  return (
    <div className="sl-studio-live" role="status">
      <span className="sl-studio-live-dot" aria-hidden="true" />
      <span className="sl-studio-live-text">
        <b>{live ? 'You are live' : 'Starting your stream'}</b>
        <span>{stream.title}</span>
      </span>
      {live && (
        <span className="sl-studio-live-meta">
          <span>{elapsed}</span>
          <span>
            <Eye size={14} /> {stream.viewerCount} watching
          </span>
        </span>
      )}
      <Link href={`/studio/${stream.id}`} className="sl-btn sl-btn-sm sl-btn-primary">
        Stream manager <ArrowRight size={14} />
      </Link>
    </div>
  );
}

const TITLES: [RegExp, string][] = [
  [/^\/studio$/, 'Dashboard'],
  [/^\/studio\/streams\/new/, 'Create stream'],
  [/^\/studio\/streams\/[^/]+\/edit/, 'Edit stream'],
  [/^\/studio\/streams/, 'Streams'],
  [UUID, 'Stream manager'],
  [/^\/studio\/analytics\/.+/, 'Stream analytics'],
  [/^\/studio\/analytics/, 'Analytics'],
  [/^\/studio\/recordings/, 'Recordings'],
  [/^\/studio\/moderation/, 'Moderation'],
  [/^\/studio\/setup/, 'Stream setup']
];

/** Creator Studio: its own navigation for everything about running a channel. */
export function StudioShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? '';
  const { user } = useSession();
  const title = TITLES.find(([re]) => re.test(pathname))?.[1] ?? 'Creator Studio';
  // Same query key as the Studio pages, so this costs no extra request.
  const { data: mine } = useQuery({
    queryKey: ['streams', 'mine'],
    queryFn: api.streams.mine,
    enabled: !!user,
    refetchInterval: 10_000
  });
  const live = mine?.find((s) => s.status === 'LIVE' || s.status === 'STARTING');
  const onItsManager = live && pathname === `/studio/${live.id}`;
  return (
    <ShellFrame
      home="/studio"
      badge={
        <>
          <Clapperboard size={13} /> Creator
        </>
      }
      badgeTone="creator"
      groups={GROUPS}
      sidebarFooter={
        <div className="sl-side-account">
          <Link href="/" className="sl-nav-item">
            <ArrowLeft size={21} />
            <span className="sl-nav-text">Back to StreamLine</span>
          </Link>
          <ProfileCard />
        </div>
      }
      topLeft={
        <nav className="sl-top-crumb" aria-label="Breadcrumb">
          <Link href="/studio">Creator Studio</Link>
          {pathname !== '/studio' && (
            <>
              <span aria-hidden="true">/</span>
              <span className="sl-top-crumb-here">{title}</span>
            </>
          )}
        </nav>
      }
      topRight={
        <>
          {user && isStaff(user.role) && (
            <Link href="/admin" className="sl-admin-badge">
              <Shield size={15} />
              Admin console
            </Link>
          )}
          {!UUID.test(pathname) && <GoLiveButton />}
          <ThemeToggle />
          <NotificationsBell />
        </>
      }
    >
      {live && !onItsManager && <LiveBanner stream={live} />}
      {children}
    </ShellFrame>
  );
}
