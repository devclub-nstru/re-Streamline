'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  Film,
  Flag,
  MoreHorizontal,
  Play,
  Search,
  ShieldX,
  Trash2,
  Undo2,
  UserRound
} from 'lucide-react';
import { PLATFORM_REASON_LABELS, type AdminRecordingDTO } from '@streamline/types';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import {
  ThumbImage,
  formatBytes,
  formatDuration,
  formatViewers,
  thumbStyle
} from '@/components/app/ui';
import {
  Menu,
  MenuItem,
  MenuSeparator,
  Skeleton,
  toast,
  useConfirm
} from '@/components/app/primitives';
import { StaffOnly } from '@/components/admin/guards';
import { NoteDialog, ReasonDialog, ago, errText } from '@/components/admin/shared';

type Status = 'all' | 'public' | 'hidden' | 'taken_down';
const STATUSES: [Status, string, string][] = [
  ['all', 'All replays', 'Everything stored'],
  ['public', 'Public', 'Anyone can watch'],
  ['hidden', 'Hidden by creator', 'Only the creator sees them'],
  ['taken_down', 'Removed by StreamLine', 'Taken down by staff']
];

function StatusPill({ r }: { r: AdminRecordingDTO }) {
  if (r.takedown) return <span className="sl-sg-pill bad">Removed</span>;
  if (r.status === 'RECORDING') return <span className="sl-sg-pill live">Recording</span>;
  if (r.status === 'FAILED') return <span className="sl-sg-pill bad">Failed</span>;
  if (!r.published) return <span className="sl-sg-pill">Hidden</span>;
  if (r.visibility !== 'PUBLIC')
    return (
      <span className="sl-sg-pill">{r.visibility === 'UNLISTED' ? 'Unlisted' : 'Private'}</span>
    );
  return <span className="sl-sg-pill ok">Public</span>;
}

function Replays() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { user } = useSession();
  const superAdmin = user?.role === 'SUPER_ADMIN';
  const q = params.get('q') ?? '';
  const status = (params.get('status') as Status) || 'all';
  const sort = params.get('sort') ?? 'newest';
  const page = Number(params.get('page') ?? 1);
  const [term, setTerm] = useState(q);
  const [removing, setRemoving] = useState<AdminRecordingDTO | null>(null);
  const [deleting, setDeleting] = useState<AdminRecordingDTO | null>(null);
  useEffect(() => setTerm(q), [q]);

  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (!v || (k === 'status' && v === 'all') || (k === 'sort' && v === 'newest')) next.delete(k);
      else next.set(k, v);
    }
    if (!('page' in patch)) next.delete('page');
    router.replace(`${pathname}${next.toString() ? `?${next}` : ''}`, { scroll: false });
  };
  useEffect(() => {
    const t = setTimeout(() => term.trim() !== q && set({ q: term.trim() }), 300);
    return () => clearTimeout(t);
  }, [term]); // eslint-disable-line

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['admin', 'recordings', q, status, sort, page],
    queryFn: () => api.admin.recordings({ q: q || undefined, status, sort, page }),
    placeholderData: (prev) => prev
  });
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const refresh = () => void qc.invalidateQueries({ queryKey: ['admin', 'recordings'] });

  const restore = async (r: AdminRecordingDTO) => {
    const ok = await confirm({
      title: `Restore “${r.title}”?`,
      description: 'It becomes visible again if the creator had it published. They are told.',
      confirmLabel: 'Restore'
    });
    if (!ok) return;
    try {
      await api.admin.restoreRecording(r.id);
      toast.success('Replay restored.');
      refresh();
    } catch (e) {
      toast.error(errText(e));
    }
  };

  return (
    <div className="sl-settings2 sl-adm2">
      <header className="sl-ph">
        <div className="sl-ph-text">
          <div className="sl-ph-crumb">
            <Link href="/admin">Admin console</Link> <span aria-hidden="true">/</span>{' '}
            <span className="sl-ph-crumb-here">Replays</span>
          </div>
          <h1 className="sl-ph-title">Replays</h1>
          <p>
            Every saved broadcast on StreamLine
            {data ? `, ${formatBytes(data.storageBytes)} in storage` : ''}. Remove replays that
            break the rules; the creator is told why and can&apos;t publish them again.
          </p>
        </div>
        <div className="sl-ph-actions">
          <label className="sl-chx-search sl-adm2-search">
            <Search size={16} />
            <input
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              placeholder="Title, creator or replay id"
              aria-label="Search replays"
            />
          </label>
        </div>
      </header>

      <div className="sl-sec sl-adm2-glance">
        <div className="sl-sec-body sl-adm2-cols-4" role="radiogroup" aria-label="Filter replays">
          {STATUSES.map(([k, label, hint]) => {
            const n = data
              ? {
                  all: data.counts.all,
                  public: data.counts.public,
                  hidden: data.counts.hidden,
                  taken_down: data.counts.takenDown
                }[k]
              : null;
            return (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={status === k}
                className={`sl-sec-card sl-glance sl-adm2-filter${status === k ? ' on' : ''}${k === 'taken_down' && n ? ' bad' : ''}`}
                onClick={() => set({ status: k })}
              >
                <span className="sl-glance-k">{label}</span>
                <b>{n === null ? '—' : n.toLocaleString()}</b>
                <small>{hint}</small>
              </button>
            );
          })}
        </div>
      </div>

      <div className="sl-sec">
        <h2 className="sl-sec-head">
          <Film size={16} />
          {data
            ? data.total === 0
              ? 'Nothing to show'
              : `Showing ${(page - 1) * data.pageSize + 1}–${Math.min(page * data.pageSize, data.total)} of ${data.total.toLocaleString()}`
            : 'Loading…'}
          <span className="sl-chx-sec-action">
            <select
              className="sl-chx-select sl-adm2-sort"
              value={sort}
              onChange={(e) => set({ sort: e.target.value })}
              aria-label="Sort replays"
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="views">Most viewed</option>
              <option value="reports">Most reported</option>
              <option value="size">Largest files</option>
            </select>
          </span>
        </h2>
        <div className={`sl-sec-card${isFetching ? ' sl-adm2-busy' : ''}`}>
          {isLoading ? (
            <div style={{ padding: 16 }}>
              <Skeleton height={320} radius={12} />
            </div>
          ) : !data || data.recordings.length === 0 ? (
            <div className="sl-sec-empty">
              <span className="sl-sec-empty-ic">
                <Film size={18} />
              </span>
              <b>{q ? `No replays match “${q}”` : 'No replays here'}</b>
            </div>
          ) : (
            <div className="sl-sg-table-wrap">
              <table className="sl-sg-table sl-adm2-table">
                <thead>
                  <tr>
                    <th>Replay</th>
                    <th>Status</th>
                    <th className="right">Views</th>
                    <th className="right hide-md">Likes</th>
                    <th className="right">Reports</th>
                    <th className="right hide-md">Size</th>
                    <th className="hide-md">Recorded</th>
                    <th>
                      <span className="sl-sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.recordings.map((r) => (
                    <tr key={r.id} className={r.takedown ? 'muted' : ''}>
                      <td>
                        <div className="sl-adm2-rec">
                          <Link
                            href={`/vod/${r.id}`}
                            className="sl-thumb sl-adm2-thumb"
                            style={thumbStyle(r.streamId)}
                            aria-label={`Watch ${r.title}`}
                          >
                            <ThumbImage src={r.thumbnailUrl} />
                            <span className="sl-thumb-bl">{formatDuration(r.durationSeconds)}</span>
                          </Link>
                          <span>
                            <b title={r.title}>{r.title}</b>
                            <small>
                              <Link href={`/admin/users/${r.creator.id}`}>
                                @{r.creator.username}
                              </Link>
                              {r.category ? ` · ${r.category}` : ''}
                              {r.isMature ? ' · 18+' : ''}
                            </small>
                            {r.takedown && (
                              <small className="sl-adm2-why">
                                {PLATFORM_REASON_LABELS[r.takedown.category ?? 'other']}
                                {r.takedown.by ? ` · by ${r.takedown.by}` : ''} ·{' '}
                                {ago(r.takedown.at)}
                              </small>
                            )}
                          </span>
                        </div>
                      </td>
                      <td>
                        <StatusPill r={r} />
                      </td>
                      <td className="right num">{formatViewers(r.viewCount)}</td>
                      <td className="right num hide-md">{formatViewers(r.likeCount)}</td>
                      <td className="right num">
                        {r.openReports ? (
                          <Link
                            href={`/admin/reports?target=${r.creator.id}`}
                            className="sl-adm2-reports"
                          >
                            <Flag size={13} /> {r.openReports}
                          </Link>
                        ) : (
                          <span className="sl-muted">0</span>
                        )}
                      </td>
                      <td className="right num hide-md">
                        {r.sizeBytes ? formatBytes(r.sizeBytes) : '—'}
                      </td>
                      <td className="sl-muted hide-md">{ago(r.startedAt)}</td>
                      <td className="right">
                        <Menu
                          width={230}
                          trigger={
                            <button
                              type="button"
                              className="sl-icon-btn"
                              aria-label={`Actions for ${r.title}`}
                            >
                              <MoreHorizontal size={16} />
                            </button>
                          }
                        >
                          <MenuItem icon={<Play size={15} />} href={`/vod/${r.id}`}>
                            Watch
                          </MenuItem>
                          <MenuItem
                            icon={<UserRound size={15} />}
                            href={`/admin/users/${r.creator.id}`}
                          >
                            Open creator
                          </MenuItem>
                          <MenuSeparator />
                          {r.takedown ? (
                            <MenuItem icon={<Undo2 size={15} />} onSelect={() => void restore(r)}>
                              Restore replay
                            </MenuItem>
                          ) : (
                            <MenuItem icon={<ShieldX size={15} />} onSelect={() => setRemoving(r)}>
                              Remove from StreamLine…
                            </MenuItem>
                          )}
                          {superAdmin && (
                            <MenuItem
                              danger
                              icon={<Trash2 size={15} />}
                              onSelect={() => setDeleting(r)}
                            >
                              Delete permanently…
                            </MenuItem>
                          )}
                        </Menu>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        {data && pages > 1 && (
          <div className="sl-sg-foot">
            <span className="sl-muted">
              Page {page} of {pages}
            </span>
            <button
              type="button"
              className="sl-btn sl-btn-sm"
              disabled={page <= 1}
              onClick={() => set({ page: String(page - 1) })}
            >
              <ChevronLeft size={15} /> Previous
            </button>
            <button
              type="button"
              className="sl-btn sl-btn-sm"
              disabled={page >= pages}
              onClick={() => set({ page: String(page + 1) })}
            >
              Next <ChevronRight size={15} />
            </button>
          </div>
        )}
      </div>

      {removing && (
        <ReasonDialog
          title={`Remove “${removing.title}”`}
          description={`It disappears for everyone except @${removing.creator.username}, who can't publish it again. They get an email and a notification with the reason. You can restore it later.`}
          confirmLabel="Remove replay"
          initialCategory="copyright"
          onClose={() => setRemoving(null)}
          onSubmit={async (input) => {
            try {
              await api.admin.takedownRecording(removing.id, input);
              toast.success('Replay removed. The creator was told why.');
              refresh();
              return true;
            } catch (e) {
              toast.error(errText(e));
              return false;
            }
          }}
        />
      )}
      {deleting && (
        <NoteDialog
          title={`Delete “${deleting.title}” permanently?`}
          description="The video files and the replay are deleted for good. This can't be undone. Prefer Remove if you might need it later (for example for an appeal)."
          confirmLabel="Delete permanently"
          danger
          placeholder="Reason for the audit log (optional)"
          onClose={() => setDeleting(null)}
          onSubmit={async (note) => {
            try {
              await api.admin.deleteRecording(deleting.id, note || undefined);
              toast.success('Replay deleted.');
              refresh();
              return true;
            } catch (e) {
              toast.error(errText(e));
              return false;
            }
          }}
        />
      )}
    </div>
  );
}

export default function Page() {
  return (
    <StaffOnly>
      <Suspense fallback={<Skeleton height={500} radius={22} />}>
        <Replays />
      </Suspense>
    </StaffOnly>
  );
}
