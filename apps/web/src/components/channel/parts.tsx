'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import {
  BellRing,
  CalendarClock,
  CalendarDays,
  Check,
  ChevronRight,
  Clock,
  ExternalLink,
  Eye,
  Play,
  Radio,
  ThumbsUp,
  Video,
  X
} from 'lucide-react';
import type { ChannelProfile, RecordingDTO, StreamDTO } from '@streamline/types';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { ThumbImage, formatDuration, formatViewers, thumbStyle } from '@/components/app/ui';
import { scheduleLabel } from '@/components/app/StreamNotices';
import { toast } from '@/components/app/primitives';

/* ---------- formatting ---------- */

export const plural = (n: number, word: string) =>
  `${formatViewers(n)} ${word}${n === 1 ? '' : 's'}`;

export const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/** "today", "yesterday", "3 days ago", "2 weeks ago", then a date. */
export function relDay(iso: string): string {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  if (days < 35) return `${Math.round(days / 7)} week${Math.round(days / 7) === 1 ? '' : 's'} ago`;
  return `on ${shortDate(iso)}`;
}

export const streamedHours = (s: number) => {
  const h = s / 3600;
  return h >= 10
    ? `${Math.round(h)} h`
    : h >= 1
      ? `${h.toFixed(1)} h`
      : `${Math.round(s / 60)} min`;
};

/* ---------- section shell (grey section holding white cards) ---------- */

export function Sec({
  icon,
  title,
  count,
  action,
  children,
  className
}: {
  icon?: ReactNode;
  title: ReactNode;
  count?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`sl-sec sl-chx-sec${className ? ` ${className}` : ''}`}>
      <h2 className="sl-sec-head">
        {icon}
        {title}
        {count != null && <span className="sl-sec-count">{count}</span>}
        {action && <span className="sl-chx-sec-action">{action}</span>}
      </h2>
      {children}
    </section>
  );
}

/* ---------- featured: live now, or the latest replay (compact, not a poster) ---------- */

export function Featured({
  live,
  latest
}: {
  live: StreamDTO | null;
  latest: RecordingDTO | undefined;
}) {
  if (live) {
    return (
      <Sec icon={<Radio size={16} />} title="Live now" className="sl-chx-live">
        <Link href={`/watch/${live.id}`} className="sl-sec-card sl-chx-feat">
          <span className="sl-chx-feat-thumb sl-thumb" style={thumbStyle(live.id)}>
            <ThumbImage src={live.thumbnailUrl} live />
            <span className="sl-badge sl-badge-live sl-thumb-tl">Live</span>
          </span>
          <span className="sl-chx-feat-text">
            <b>{live.title}</b>
            <small>
              <Eye size={14} /> {formatViewers(live.viewerCount)} watching
              {live.category ? ` · ${live.category.name}` : ''}
              {live.startedAt
                ? ` · started ${new Date(live.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                : ''}
            </small>
            {live.description && <p>{live.description}</p>}
            <span className="sl-chx-feat-cta">
              <span className="sl-btn sl-btn-live sl-btn-sm">
                <Play size={14} /> Watch live
              </span>
            </span>
          </span>
        </Link>
      </Sec>
    );
  }
  if (!latest) return null;
  return (
    <Sec icon={<Play size={16} />} title="Latest broadcast">
      <Link href={`/vod/${latest.id}`} className="sl-sec-card sl-chx-feat">
        <span className="sl-chx-feat-thumb sl-thumb" style={thumbStyle(latest.streamId)}>
          <ThumbImage src={latest.thumbnailUrl} />
          {latest.isMature && <span className="sl-badge sl-badge-mature sl-thumb-tr">18+</span>}
          <span className="sl-thumb-bl">{formatDuration(latest.durationSeconds)}</span>
        </span>
        <span className="sl-chx-feat-text">
          <b>{latest.title}</b>
          <small>
            {plural(latest.viewCount, 'view')} · {shortDate(latest.startedAt)}
            {latest.category ? ` · ${latest.category.name}` : ''}
          </small>
          {latest.description && <p>{latest.description}</p>}
          <span className="sl-chx-feat-cta">
            <span className="sl-btn sl-btn-sm">
              <Play size={14} /> Watch replay
            </span>
            {latest.peakViewers > 0 && (
              <span className="sl-chx-feat-note">
                {plural(latest.peakViewers, 'viewer')} at peak
              </span>
            )}
          </span>
        </span>
      </Link>
    </Sec>
  );
}

/* ---------- upcoming streams ---------- */

export function Upcoming({
  channel,
  self,
  onChanged
}: {
  channel: ChannelProfile;
  self: boolean;
  onChanged: () => void;
}) {
  const { user } = useSession();
  const [busy, setBusy] = useState(false);
  if (channel.upcoming.length === 0) return null;
  const notified = channel.isFollowing && !!channel.notifyLive;

  const notifyMe = async () => {
    setBusy(true);
    try {
      if (!channel.isFollowing) await api.users.follow(channel.username);
      else await api.users.setNotify(channel.username, true);
      toast.success("You'll be notified when they go live.");
      onChanged();
    } catch {
      toast.error('Could not turn on notifications.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sec
      icon={<CalendarClock size={16} />}
      title="Coming up"
      count={channel.upcoming.length}
      action={
        self ? (
          <Link href="/studio/streams" className="sl-chx-link">
            Manage
          </Link>
        ) : !user ? (
          <Link href="/login" className="sl-chx-link">
            Log in to get notified
          </Link>
        ) : notified ? (
          <span className="sl-chx-link quiet">
            <Check size={14} /> You&apos;ll be notified
          </span>
        ) : (
          <button type="button" className="sl-chx-link" onClick={notifyMe} disabled={busy}>
            <BellRing size={14} /> Get notified
          </button>
        )
      }
    >
      <div className="sl-sec-card">
        {channel.upcoming.map((u) => {
          const d = new Date(u.scheduledFor!);
          return (
            <Link
              key={u.id}
              href={self ? `/studio/streams/${u.id}/edit` : `/watch/${u.id}`}
              className="sl-rowlist-item sl-chx-row"
            >
              <span className="sl-chx-date">
                <small>{d.toLocaleDateString(undefined, { month: 'short' })}</small>
                <b>{d.getDate()}</b>
              </span>
              <span className="sl-rowlist-body">
                <b>{u.title}</b>
                <small>
                  {scheduleLabel(u.scheduledFor!)}
                  {u.category ? ` · ${u.category.name}` : ''}
                  {u.isMature ? ' · 18+' : ''}
                </small>
              </span>
              <ChevronRight size={16} className="sl-chx-go" />
            </Link>
          );
        })}
      </div>
    </Sec>
  );
}

/* ---------- owner: set up your channel ---------- */

const SETUP_KEY = 'sl-ch-setup-hidden';

/** Whether the owner hid the setup list (shared so Home doesn't repeat its first-broadcast step). */
export function useSetupHidden() {
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    const read = () => setHidden(localStorage.getItem(SETUP_KEY) === '1');
    read();
    window.addEventListener('sl-setup-hidden', read);
    return () => window.removeEventListener('sl-setup-hidden', read);
  }, []);
  const hide = () => {
    localStorage.setItem(SETUP_KEY, '1');
    window.dispatchEvent(new Event('sl-setup-hidden'));
  };
  return { hidden, hide };
}

export function setupComplete(channel: ChannelProfile) {
  return (
    !!channel.avatarUrl &&
    !!channel.bannerUrl &&
    !!channel.bio &&
    channel.links.length > 0 &&
    (channel.stats.replays > 0 || !!channel.liveStream)
  );
}

export function SetupChecklist({ channel }: { channel: ChannelProfile }) {
  const { hidden, hide } = useSetupHidden();
  const steps: [boolean, string, string, string][] = [
    [
      !!channel.avatarUrl,
      'Add a profile photo',
      'People recognise you in chat and search.',
      '/settings#photo'
    ],
    [
      !!channel.bannerUrl,
      'Add a banner',
      'The wide image at the top of this page.',
      '/settings/channel#banner'
    ],
    [
      !!channel.bio,
      'Write a short bio',
      'Tell visitors what you stream and when.',
      '/settings#bio'
    ],
    [
      channel.links.length > 0,
      'Add your links',
      'Your website, socials or Discord.',
      '/settings#links'
    ],
    [
      channel.stats.replays > 0 || !!channel.liveStream,
      'Do your first broadcast',
      'It is saved as a replay on this page.',
      '/studio/streams/new'
    ]
  ];
  const done = steps.filter(([d]) => d).length;
  if (hidden || done === steps.length) return null;
  return (
    <Sec
      icon={<Check size={16} />}
      title="Set up your channel"
      count={`${done} of ${steps.length} done`}
      action={
        <button
          type="button"
          className="sl-chx-link quiet"
          aria-label="Hide the setup list"
          onClick={hide}
        >
          <X size={14} /> Hide
        </button>
      }
    >
      <div className="sl-sec-card">
        <div className="sl-chx-progress" aria-hidden="true">
          <i style={{ width: `${(done / steps.length) * 100}%` }} />
        </div>
        {steps.map(([ok, title, desc, href]) => (
          <Link
            key={title}
            href={href}
            className={`sl-rowlist-item sl-chx-row sl-chx-step${ok ? ' done' : ''}`}
          >
            <span className="sl-chx-check">{ok && <Check size={13} />}</span>
            <span className="sl-rowlist-body">
              <b>{title}</b>
              <small>{ok ? 'Done' : desc}</small>
            </span>
            {!ok && <ChevronRight size={16} className="sl-chx-go" />}
          </Link>
        ))}
      </div>
    </Sec>
  );
}

/* ---------- aside: about, numbers, links, topics ---------- */

export function AboutAside({
  channel,
  self,
  onTopic
}: {
  channel: ChannelProfile;
  self: boolean;
  onTopic: (slug: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const s = channel.stats;
  const long = (channel.bio?.length ?? 0) > 180;
  const facts: [ReactNode, string, string][] = [
    [<Eye key="v" size={15} />, 'Views', s.totalViews.toLocaleString()],
    [<ThumbsUp key="l" size={15} />, 'Likes', s.totalLikes.toLocaleString()],
    [<Video key="r" size={15} />, 'Replays', s.replays.toLocaleString()],
    [<Clock key="h" size={15} />, 'Streamed', streamedHours(s.streamedSeconds)],
    [
      <CalendarDays key="j" size={15} />,
      'Joined',
      new Date(channel.createdAt).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
    ]
  ];
  return (
    <aside className="sl-chx-aside">
      <Sec
        title="About"
        action={
          self ? (
            <Link href="/settings#bio" className="sl-chx-link">
              Edit
            </Link>
          ) : undefined
        }
      >
        <div className="sl-sec-card sl-chx-about">
          {channel.bio ? (
            <>
              <p className={`sl-chx-bio${long && !open ? ' clamp' : ''}`}>{channel.bio}</p>
              {long && (
                <button type="button" className="sl-chx-more" onClick={() => setOpen((o) => !o)}>
                  {open ? 'Show less' : 'Show more'}
                </button>
              )}
            </>
          ) : (
            <p className="sl-chx-bio muted">
              {self ? 'Add a bio so visitors know what you stream.' : 'No description yet.'}
            </p>
          )}
          <dl className="sl-chx-facts">
            {facts.map(([icon, k, v]) => (
              <div key={k}>
                <dt>
                  {icon}
                  {k}
                </dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </Sec>

      {channel.topCategories.length > 0 && (
        <Sec title="Streams about">
          <div className="sl-sec-card sl-chx-topics">
            {channel.topCategories.map((c) => (
              <button
                key={c.slug}
                type="button"
                className="sl-chx-topic"
                onClick={() => onTopic(c.slug)}
              >
                {c.name}
                <span>{c.count}</span>
              </button>
            ))}
          </div>
        </Sec>
      )}

      {channel.links.length > 0 && (
        <Sec title="Links" count={channel.links.length}>
          <div className="sl-sec-card">
            {channel.links.map((l) => (
              <a
                key={l.url}
                href={l.url}
                target="_blank"
                rel="noopener noreferrer nofollow ugc"
                className="sl-rowlist-item sl-chx-row"
              >
                <span className="sl-rowlist-ic" aria-hidden="true">
                  {(l.label.trim()[0] ?? '?').toUpperCase()}
                </span>
                <span className="sl-rowlist-body">
                  <b>{l.label}</b>
                  <small>{hostOf(l.url)}</small>
                </span>
                <ExternalLink size={15} className="sl-chx-go" />
              </a>
            ))}
          </div>
        </Sec>
      )}
    </aside>
  );
}

export function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url.replace(/^https?:\/\//, '');
  }
}
