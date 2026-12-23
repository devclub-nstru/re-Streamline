'use client';

import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, ExternalLink, FileText, History, UserX } from 'lucide-react';
import { api } from '@/lib/api';
import { Avatar } from '@/components/app/ui';
import { Skeleton, toast, useConfirm } from '@/components/app/primitives';
import { Box, Group, Row, Switch, errText, fmtDate } from './shared';
import { usePreferences } from './NotificationsSection';

function Blocked() {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const { data, isLoading } = useQuery({
    queryKey: ['account', 'blocks'],
    queryFn: api.account.blocks
  });
  const set = (blocks: Awaited<ReturnType<typeof api.account.blocks>>) =>
    qc.setQueryData(['account', 'blocks'], blocks);
  const add = async (e: FormEvent) => {
    e.preventDefault();
    const u = name.trim().replace(/^@/, '').toLowerCase();
    if (!u) return;
    try {
      set(await api.account.block(u));
      setName('');
      toast.success(`Blocked @${u}.`);
    } catch (err) {
      toast.error(errText(err));
    }
  };
  return (
    <Group
      id="blocked"
      title="Blocked users"
      desc="Blocked people can't follow you (any existing follow is removed) and their chat messages are hidden from you everywhere. They aren't told."
      aside={
        data && data.length > 0 ? (
          <span className="sl-sg-count">
            <UserX size={14} /> {data.length} blocked
          </span>
        ) : undefined
      }
    >
      <form onSubmit={add} className="sl-sg-inline">
        <span className="sl-sf-affix">
          <span>@</span>
          <input
            className="sl-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="username"
            aria-label="Username to block"
            autoComplete="off"
          />
        </span>
        <button type="submit" className="sl-btn" disabled={!name.trim()}>
          <UserX size={15} /> Block
        </button>
      </form>
      {isLoading ? (
        <Skeleton height={100} radius={14} />
      ) : (
        <Box flush>
          {!data || data.length === 0 ? (
            <div className="sl-sec-empty">
              <span className="sl-sec-empty-ic">
                <UserX size={18} />
              </span>
              <b>You haven&apos;t blocked anyone</b>
              <span>You can also block someone from the ⋯ menu on a chat message.</span>
            </div>
          ) : (
            <div className="sl-sg-table-wrap">
              <table className="sl-sg-table">
                <thead>
                  <tr>
                    <th>User</th>
                    <th>Blocked on</th>
                    <th>
                      <span className="sl-sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.map((b) => (
                    <tr key={b.username}>
                      <td>
                        <div className="sl-sg-who">
                          <Avatar name={b.username} size={34} src={b.avatarUrl} />
                          <span>
                            <b>{b.displayName || b.username}</b>
                            <small>@{b.username}</small>
                          </span>
                        </div>
                      </td>
                      <td className="sl-muted">{fmtDate(b.blockedAt)}</td>
                      <td className="right">
                        <button
                          type="button"
                          className="sl-btn sl-btn-sm"
                          onClick={async () => {
                            try {
                              set(await api.account.unblock(b.username));
                              toast.success(`Unblocked @${b.username}.`);
                            } catch (err) {
                              toast.error(errText(err));
                            }
                          }}
                        >
                          Unblock
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Box>
      )}
    </Group>
  );
}

export function PrivacySection() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { prefs, update } = usePreferences();

  return (
    <>
      <Group
        id="visibility"
        title="Your channel"
        desc="What other people can see on your channel page."
      >
        {!prefs ? (
          <Skeleton height={64} radius={14} />
        ) : (
          <Box flush>
            <Row
              htmlFor="set-likes"
              title="Show liked replays on my channel"
              desc="Adds a “Liked” tab listing the replays you've liked. You always see it yourself."
            >
              <Switch
                id="set-likes"
                label="Show liked replays on my channel"
                checked={prefs.privacy.showLikes}
                onChange={(v) =>
                  void update(
                    { privacy: { showLikes: v } },
                    v
                      ? 'Liked replays are now public on your channel.'
                      : 'Liked replays are private.'
                  )
                }
              />
            </Row>
          </Box>
        )}
      </Group>

      <Group
        id="history"
        title="Watch history"
        desc="Used for “Recently watched” and to resume replays where you stopped."
      >
        {!prefs ? (
          <Skeleton height={130} radius={14} />
        ) : (
          <Box flush>
            <Row
              htmlFor="set-history"
              title="Pause watch history"
              desc="While paused, replays you watch aren't added and we don't remember where you stopped."
            >
              <Switch
                id="set-history"
                label="Pause watch history"
                checked={prefs.privacy.historyPaused}
                onChange={(v) =>
                  void update(
                    { privacy: { historyPaused: v } },
                    v ? 'Watch history paused.' : 'Watch history on.'
                  )
                }
              />
            </Row>
            <Row
              title="Clear watch history"
              desc="Removes everything from “Recently watched” and all resume points."
            >
              <button
                type="button"
                className="sl-btn sl-btn-sm"
                onClick={async () => {
                  const ok = await confirm({
                    title: 'Clear your watch history?',
                    confirmLabel: 'Clear history',
                    danger: true
                  });
                  if (!ok) return;
                  try {
                    await api.recordings.clearHistory();
                    void qc.invalidateQueries({ queryKey: ['recordings', 'history'] });
                    toast.success('Watch history cleared.');
                  } catch (err) {
                    toast.error(errText(err));
                  }
                }}
              >
                <History size={14} /> Clear history
              </button>
            </Row>
          </Box>
        )}
      </Group>

      <Blocked />

      <Group
        id="data"
        title="Your data"
        desc="Get a copy of everything StreamLine stores about you, as a JSON file you can keep or move."
      >
        <Box flush>
          <Row
            icon={<Download size={17} />}
            title="Download your data"
            desc="Profile, preferences, streams, replays, follows, chat messages, watch history, likes, notifications, reports you filed, blocked users and signed-in devices."
          >
            <a className="sl-btn sl-btn-sm" href={api.account.exportUrl()} download>
              Download
            </a>
          </Row>
          <Row
            icon={<FileText size={17} />}
            title="Privacy policy"
            desc="What we collect, why, how long we keep it and your rights."
          >
            <a className="sl-btn sl-btn-sm" href="/docs/privacy" target="_blank" rel="noopener">
              Read <ExternalLink size={13} />
            </a>
          </Row>
        </Box>
      </Group>
    </>
  );
}
