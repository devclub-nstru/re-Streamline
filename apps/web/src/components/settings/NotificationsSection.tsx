'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, BellOff, Search } from 'lucide-react';
import type { FollowingEntry, UserPreferences } from '@streamline/types';
import { api } from '@/lib/api';
import { Avatar } from '@/components/app/ui';
import { Skeleton, toast } from '@/components/app/primitives';
import { Box, Group, Pill, Switch, errText } from './shared';

type Channel = 'live' | 'newFollower' | 'recordingReady';
const ROWS: { key: Channel; title: string; desc: string }[] = [
  {
    key: 'live',
    title: 'Live streams',
    desc: 'A channel you follow goes live (only channels with their bell on).'
  },
  { key: 'newFollower', title: 'New followers', desc: 'Someone follows your channel.' },
  {
    key: 'recordingReady',
    title: 'Replay ready',
    desc: 'Your broadcast has been saved and can be published.'
  }
];

export function usePreferences() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['account', 'preferences'], queryFn: api.account.preferences });
  const update = async (
    patch: Parameters<typeof api.account.updatePreferences>[0],
    msg = 'Saved.'
  ) => {
    try {
      qc.setQueryData(['account', 'preferences'], await api.account.updatePreferences(patch));
      toast.success(msg);
    } catch (err) {
      toast.error(errText(err));
    }
  };
  return { prefs: q.data, update };
}

function Matrix({
  prefs,
  update
}: {
  prefs: UserPreferences;
  update: ReturnType<typeof usePreferences>['update'];
}) {
  const n = prefs.notifications;
  return (
    <div className="sl-sg-table-wrap">
      <table className="sl-sg-table sl-sg-matrix">
        <thead>
          <tr>
            <th>Notify me about</th>
            <th className="center">In-app</th>
            <th className="center">Email</th>
          </tr>
        </thead>
        <tbody>
          {ROWS.map((r) => (
            <tr key={r.key}>
              <td>
                <b>{r.title}</b>
                <small>{r.desc}</small>
              </td>
              <td className="center">
                <Switch
                  label={`${r.title} in-app`}
                  checked={n[r.key].inApp}
                  onChange={(v) => void update({ notifications: { [r.key]: { inApp: v } } })}
                />
              </td>
              <td className="center">
                <Switch
                  label={`${r.title} by email`}
                  checked={n[r.key].email}
                  onChange={(v) => void update({ notifications: { [r.key]: { email: v } } })}
                />
              </td>
            </tr>
          ))}
          <tr>
            <td>
              <b>Product news</b>
              <small>Occasional emails about new features. No more than a couple a month.</small>
            </td>
            <td className="center sl-muted">—</td>
            <td className="center">
              <Switch
                label="Product news by email"
                checked={n.productEmail}
                onChange={(v) => void update({ notifications: { productEmail: v } })}
              />
            </td>
          </tr>
          <tr className="locked">
            <td>
              <b>Moderation and account notices</b>
              <small>
                Warnings, timeouts, bans, appeal outcomes and security emails, so you always know
                why something happened.
              </small>
            </td>
            <td className="center">
              <Switch
                label="Moderation notices in-app"
                checked
                disabled
                onChange={() => undefined}
              />
            </td>
            <td className="center">
              <Switch label="Account emails" checked disabled onChange={() => undefined} />
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function Bells() {
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [bulk, setBulk] = useState(false);
  const { data, isLoading } = useQuery({
    queryKey: ['users', 'following'],
    queryFn: api.users.following
  });
  const list = (data ?? []).filter((f) => f.username.includes(q.trim().toLowerCase()));
  const on = (data ?? []).filter((f) => f.notify).length;

  const patch = (username: string, notify: boolean) =>
    qc.setQueryData(['users', 'following'], (cur: FollowingEntry[] | undefined) =>
      cur?.map((f) => (f.username === username ? { ...f, notify } : f))
    );

  const toggle = async (username: string, notify: boolean) => {
    try {
      await api.users.setNotify(username, notify);
      patch(username, notify);
      toast.success(
        notify
          ? `You'll be notified when ${username} goes live.`
          : `Notifications off for ${username}.`
      );
    } catch (err) {
      toast.error(errText(err));
    }
  };

  /** Turn every bell on or off (one request per channel that needs to change). */
  const setAll = async (notify: boolean) => {
    const todo = (data ?? []).filter((f) => f.notify !== notify);
    if (!todo.length) return;
    setBulk(true);
    let failed = 0;
    for (const f of todo) {
      try {
        await api.users.setNotify(f.username, notify);
        patch(f.username, notify);
      } catch {
        failed++;
      }
    }
    setBulk(false);
    if (failed) toast.error(`${failed} channel${failed === 1 ? '' : 's'} could not be updated.`);
    else toast.success(notify ? 'Notifications on for every channel.' : 'All channel bells off.');
  };

  return (
    <Group
      id="channel-bells"
      title="Channel notifications"
      desc="Choose which channels you follow can tell you when they go live."
      aside={
        data && data.length > 0 ? (
          <span className="sl-sg-count">
            <Bell size={14} /> {on} of {data.length} on
          </span>
        ) : undefined
      }
    >
      {isLoading ? (
        <Skeleton height={160} radius={14} />
      ) : !data || data.length === 0 ? (
        <Box>
          <div className="sl-sec-empty">
            <span className="sl-sec-empty-ic">
              <Bell size={18} />
            </span>
            <b>You don&apos;t follow any channels yet</b>
            <span>
              <Link href="/browse">Explore</Link> to find people to follow. Their bells show up
              here.
            </span>
          </div>
        </Box>
      ) : (
        <Box
          flush
          foot={
            <>
              <span className="sl-muted">Turn every bell</span>
              <button
                type="button"
                className="sl-btn sl-btn-sm"
                disabled={bulk || on === data.length}
                onClick={() => void setAll(true)}
              >
                <Bell size={14} /> On
              </button>
              <button
                type="button"
                className="sl-btn sl-btn-sm"
                disabled={bulk || on === 0}
                onClick={() => void setAll(false)}
              >
                <BellOff size={14} /> Off
              </button>
            </>
          }
        >
          {data.length > 6 && (
            <label className="sl-sg-search">
              <Search size={16} />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Find a channel"
                aria-label="Find a channel"
              />
            </label>
          )}
          {list.map((f) => (
            <div key={f.username} className="sl-sg-row">
              <Link href={`/channel/${f.username}`} className="sl-sg-who">
                <Avatar name={f.username} size={36} />
                <span>
                  <b>{f.username}</b>
                  <small>
                    {f.liveStream ? (
                      <Pill tone="live">Live now</Pill>
                    ) : (
                      `Following since ${new Date(f.followedAt).toLocaleDateString()}`
                    )}
                  </small>
                </span>
              </Link>
              <div className="sl-sg-row-ctl">
                <button
                  type="button"
                  className={`sl-chanbell ${f.notify ? 'on' : ''}`}
                  aria-pressed={f.notify}
                  disabled={bulk}
                  aria-label={
                    f.notify
                      ? `Turn off live notifications for ${f.username}`
                      : `Turn on live notifications for ${f.username}`
                  }
                  onClick={() => void toggle(f.username, !f.notify)}
                >
                  {f.notify ? <Bell size={15} /> : <BellOff size={15} />}
                  {f.notify ? 'On' : 'Off'}
                </button>
              </div>
            </div>
          ))}
          {list.length === 0 && <div className="sl-sec-empty">No channels match “{q}”.</div>}
        </Box>
      )}
    </Group>
  );
}

export function NotificationsSection() {
  const { prefs, update } = usePreferences();
  return (
    <>
      <Group
        id="channels"
        title="How we reach you"
        desc="In-app notifications appear under the bell at the top of the page. Emails go to your account address."
      >
        {prefs ? (
          <Box flush>
            <Matrix prefs={prefs} update={update} />
          </Box>
        ) : (
          <Skeleton height={280} radius={14} />
        )}
      </Group>
      <Bells />
    </>
  );
}
