'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Ban,
  Eraser,
  ExternalLink,
  KeyRound,
  LogOut,
  MailCheck,
  MailWarning,
  Radio,
  RotateCcwKey,
  ShieldCheck,
  StickyNote,
  Trash2,
  Undo2
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import {
  PLATFORM_REASON_LABELS,
  PROFILE_RESET_FIELDS,
  PROFILE_RESET_LABELS,
  type AdminUserDetail,
  type ProfileResetField
} from '@streamline/types';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Avatar } from '@/components/app/ui';
import { Skeleton, toast, useConfirm } from '@/components/app/primitives';
import { StaffOnly } from '@/components/admin/guards';
import { Modal } from '@/components/app/primitives';
import {
  ActivityList,
  PlatformActionDialog,
  ReasonDialog,
  PriorityBadge,
  REPORT_REASON_LABELS,
  ago,
  errText
} from '@/components/admin/shared';

function UserDetail() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { user: me } = useSession();
  const { data: u, error } = useQuery({
    queryKey: ['admin', 'user', id],
    queryFn: () => api.admin.user(id),
    retry: false
  });
  const [dialog, setDialog] = useState<'suspend' | 'end' | 'reset' | 'delete' | null>(null);

  const run = async (fn: () => Promise<unknown>, msg: string) => {
    try {
      await fn();
      toast.success(msg);
      void qc.invalidateQueries({ queryKey: ['admin'] });
      return true;
    } catch (e) {
      toast.error(errText(e));
      return false;
    }
  };

  if (error)
    return (
      <div className="sl-content">
        <div className="sl-content-empty">
          <p>This account doesn&apos;t exist (it may have been deleted).</p>
          <Link href="/admin/users" className="sl-btn">
            Back to users
          </Link>
        </div>
      </div>
    );
  if (!u) return <Skeleton height={600} radius={24} />;
  const openReports = u.reports.filter((r) => r.status === 'OPEN');
  const isStaffTarget = u.role !== 'USER';
  const self = me?.id === u.id;
  const stats: [string, number][] = [
    ['Followers', u.stats.followers],
    ['Following', u.stats.following],
    ['Streams', u.stats.streams],
    ['Replays', u.stats.recordings],
    ['Chat messages', u.stats.messages],
    ['Reports against', u.stats.reportsAgainst],
    ['Reports filed', u.stats.reportsFiled],
    ['Channel bans', u.stats.channelBans]
  ];

  return (
    <div className="sl-content sl-adm">
      <Link href="/admin/users" className="sl-adm-back">
        <ArrowLeft size={16} /> Users
      </Link>
      <section className="sl-panel sl-adm-profile">
        <Avatar name={u.username} src={u.avatarUrl} size={72} />
        <div className="sl-adm-profile-id">
          <h1>
            {u.displayName || u.username}
            {isStaffTarget && (
              <span className="sl-state sl-state-info">
                <ShieldCheck size={12} /> {u.role === 'SUPER_ADMIN' ? 'Super admin' : 'Admin'}
              </span>
            )}
            {u.liveStream && <span className="sl-state sl-state-live">Live</span>}
            {u.suspension ? (
              <span className="sl-state sl-state-bad">Suspended</span>
            ) : (
              <span className="sl-state sl-state-ok">Active</span>
            )}
          </h1>
          <p className="sl-muted">
            @{u.username} · {u.email}{' '}
            {u.emailVerified ? (
              <span className="sl-adm-verified">
                <MailCheck size={13} /> verified
              </span>
            ) : (
              <span className="sl-adm-unverified">
                <MailWarning size={13} /> unverified
              </span>
            )}
          </p>
          <p className="sl-muted sl-adm-facts">
            Joined {new Date(u.createdAt).toLocaleDateString()} · last active {ago(u.lastActiveAt)}{' '}
            · {u.activeSessions} active session{u.activeSessions === 1 ? '' : 's'} · terms{' '}
            {u.termsAcceptedAt
              ? `accepted ${new Date(u.termsAcceptedAt).toLocaleDateString()}`
              : 'not recorded'}
          </p>
          {u.bio && <p className="sl-adm-bio">{u.bio}</p>}
        </div>
        <div className="sl-adm-profile-actions">
          <Link href={`/channel/${u.username}`} className="sl-btn sl-btn-sm">
            <ExternalLink size={14} /> Channel
          </Link>
          {u.liveStream && (
            <button type="button" className="sl-btn sl-btn-sm" onClick={() => setDialog('end')}>
              <Radio size={14} /> End live stream
            </button>
          )}
          {!u.emailVerified && (
            <button
              type="button"
              className="sl-btn sl-btn-sm"
              onClick={() => void run(() => api.admin.verifyEmail(u.id), 'Email marked verified.')}
            >
              <MailCheck size={14} /> Verify email
            </button>
          )}
          {!self && (
            <button
              type="button"
              className="sl-btn sl-btn-sm"
              onClick={async () =>
                (await confirm({
                  title: `Sign ${u.username} out everywhere?`,
                  description: 'All their sessions end. They can sign in again unless suspended.',
                  confirmLabel: 'Sign out everywhere'
                })) &&
                void run(async () => {
                  const n = await api.admin.revokeSessions(u.id);
                  toast.message(`${n} session${n === 1 ? '' : 's'} ended.`);
                }, 'Signed out everywhere.')
              }
            >
              <LogOut size={14} /> Sign out everywhere
            </button>
          )}
          {!isStaffTarget &&
            !self &&
            (u.suspension ? (
              <button
                type="button"
                className="sl-btn sl-btn-sm sl-btn-primary"
                onClick={async () =>
                  (await confirm({
                    title: `Lift ${u.username}'s suspension?`,
                    description:
                      'They can sign in again and are emailed that their account is restored.',
                    confirmLabel: 'Unsuspend'
                  })) && void run(() => api.admin.unsuspend(u.id), `${u.username} restored.`)
                }
              >
                <Undo2 size={14} /> Unsuspend
              </button>
            ) : (
              <button
                type="button"
                className="sl-btn sl-btn-sm sl-btn-danger"
                onClick={() => setDialog('suspend')}
              >
                <Ban size={14} /> Suspend
              </button>
            ))}
        </div>
      </section>

      {u.suspension && (
        <div className="sl-adm-suspended">
          <b>
            Suspended {ago(u.suspension.at)}
            {u.suspension.by ? ` by ${u.suspension.by}` : ''} ·{' '}
            {u.suspension.until
              ? `until ${new Date(u.suspension.until).toLocaleString()}`
              : 'until lifted'}
          </b>
          <span>
            {u.suspension.category
              ? PLATFORM_REASON_LABELS[u.suspension.category]
              : 'No reason recorded'}
            {u.suspension.reason ? ` — “${u.suspension.reason}”` : ''}
          </span>
        </div>
      )}

      <div className="sl-adm-statgrid">
        {stats.map(([label, value]) => (
          <div key={label}>
            <span>{label}</span>
            <b>{value.toLocaleString()}</b>
          </div>
        ))}
      </div>

      <div className="sl-adm-two">
        <section className="sl-panel">
          <div className="sl-panel-head">
            <h2>Reports about this account</h2>
            {openReports.length > 0 && (
              <Link href={`/admin/reports?target=${u.id}`} className="sl-panel-link">
                Review {openReports.length} open
              </Link>
            )}
          </div>
          {u.reports.length === 0 ? (
            <p className="sl-muted" style={{ margin: 0 }}>
              No reports. Clean record.
            </p>
          ) : (
            <ul className="sl-adm-mini">
              {u.reports.map((r) => (
                <li key={r.id}>
                  <PriorityBadge p={r.priority} />
                  <div>
                    <b>{REPORT_REASON_LABELS[r.reason] ?? r.reason}</b>{' '}
                    <span className="sl-muted">
                      · {r.targetType.toLowerCase()} · by {r.reporter.username} · {ago(r.createdAt)}
                    </span>
                    {r.excerpt && r.targetType === 'MESSAGE' && <small>“{r.excerpt}”</small>}
                  </div>
                  <span
                    className={`sl-state ${r.status === 'OPEN' ? 'sl-state-warn' : r.status === 'RESOLVED' ? 'sl-state-ok' : ''}`}
                  >
                    {r.status.toLowerCase()}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="sl-panel">
          <div className="sl-panel-head">
            <h2>Recent streams</h2>
          </div>
          {u.recentStreams.length === 0 ? (
            <p className="sl-muted" style={{ margin: 0 }}>
              Never streamed.
            </p>
          ) : (
            <ul className="sl-adm-mini">
              {u.recentStreams.map((s) => (
                <li key={s.id}>
                  <span className={`sl-state ${s.status === 'LIVE' ? 'sl-state-live' : ''}`}>
                    {s.status.toLowerCase()}
                  </span>
                  <div>
                    <Link href={`/watch/${s.id}`}>
                      <b>{s.title}</b>
                    </Link>
                  </div>
                  <span className="sl-muted">{ago(s.createdAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="sl-adm-two">
        <section className="sl-panel">
          <div className="sl-panel-head">
            <h2>Staff actions on this account</h2>
          </div>
          <ActivityList entries={u.history} compact />
        </section>
        <section className="sl-panel">
          <div className="sl-panel-head">
            <h2>Appeals</h2>
          </div>
          {u.appeals.length === 0 ? (
            <p className="sl-muted" style={{ margin: 0 }}>
              No appeals.
            </p>
          ) : (
            <ul className="sl-adm-mini">
              {u.appeals.map((a) => (
                <li key={a.id}>
                  <span
                    className={`sl-state ${a.status === 'PENDING' ? 'sl-state-warn' : a.status === 'APPROVED' ? 'sl-state-ok' : 'sl-state-bad'}`}
                  >
                    {a.status.toLowerCase()}
                  </span>
                  <div>
                    <small>“{a.message}”</small>
                    {a.resolution && <small className="sl-muted">Answer: {a.resolution}</small>}
                  </div>
                  <span className="sl-muted">{ago(a.createdAt)}</span>
                </li>
              ))}
            </ul>
          )}
          {u.appeals.some((a) => a.status === 'PENDING') && (
            <Link
              href="/admin/appeals"
              className="sl-btn sl-btn-sm"
              style={{ justifySelf: 'start' }}
            >
              Review in Appeals
            </Link>
          )}
        </section>
      </div>

      <div className="sl-adm-two">
        <Controls
          u={u}
          self={self}
          superAdmin={me?.role === 'SUPER_ADMIN'}
          run={run}
          open={setDialog}
        />
        <Notes u={u} meId={me?.id} superAdmin={me?.role === 'SUPER_ADMIN'} />
      </div>

      {dialog === 'reset' && <ResetProfileDialog u={u} run={run} onClose={() => setDialog(null)} />}
      {dialog === 'delete' && <DeleteUserDialog u={u} onClose={() => setDialog(null)} />}
      {dialog === 'suspend' && (
        <PlatformActionDialog
          kind="suspend"
          subject={u.username}
          openReports={openReports.length}
          onClose={() => setDialog(null)}
          onSubmit={(input) =>
            run(
              () =>
                api.admin.suspend(u.id, {
                  category: input.category,
                  reason: input.reason,
                  durationHours: input.durationHours,
                  resolveReportIds: input.resolveReports ? openReports.map((r) => r.id) : undefined
                }),
              `${u.username} suspended. They were emailed the reason.`
            )
          }
        />
      )}
      {dialog === 'end' && u.liveStream && (
        <PlatformActionDialog
          kind="end_stream"
          subject={u.liveStream.title}
          onClose={() => setDialog(null)}
          onSubmit={(input) =>
            run(
              () =>
                api.admin.endStream(u.liveStream!.id, {
                  category: input.category,
                  reason: input.reason
                }),
              'Stream ended. The creator was told why.'
            )
          }
        />
      )}
    </div>
  );
}

type Run = (fn: () => Promise<unknown>, msg: string) => Promise<boolean>;

const filled = (u: AdminUserDetail, f: ProfileResetField) =>
  f === 'avatar'
    ? !!u.avatarUrl
    : f === 'banner'
      ? !!u.bannerUrl
      : f === 'displayName'
        ? !!u.displayName
        : f === 'bio'
          ? !!u.bio
          : u.links.length > 0;

/** Account controls that don't fit the header: profile, stream key, password, deletion. */
function Controls({
  u,
  self,
  superAdmin,
  run,
  open
}: {
  u: AdminUserDetail;
  self: boolean;
  superAdmin: boolean;
  run: Run;
  open: (d: 'reset' | 'delete') => void;
}) {
  const confirm = useConfirm();
  const staffTarget = u.role !== 'USER';
  const locked = staffTarget && !superAdmin && !self;
  return (
    <section className="sl-panel">
      <div className="sl-panel-head">
        <h2>Account controls</h2>
      </div>
      {locked && (
        <p className="sl-muted" style={{ margin: 0 }}>
          Only super admins can change another staff account.
        </p>
      )}
      <ul className="sl-adm-ctl">
        <li>
          <span className="sl-adm-ctl-ic">
            <Eraser size={16} />
          </span>
          <div>
            <b>Clear profile content</b>
            <small>
              Remove a photo, banner, display name, bio or links that break the rules. They are told
              why.
            </small>
          </div>
          <button
            type="button"
            className="sl-btn sl-btn-sm"
            disabled={locked || !PROFILE_RESET_FIELDS.some((f) => filled(u, f))}
            onClick={() => open('reset')}
          >
            Choose…
          </button>
        </li>
        <li>
          <span className="sl-adm-ctl-ic">
            <KeyRound size={16} />
          </span>
          <div>
            <b>Stream key</b>
            <small>
              {u.streamKey
                ? `Starts ${u.streamKey.prefix}… · created ${ago(u.streamKey.createdAt)} · ${
                    u.streamKey.lastUsedAt
                      ? `last used ${ago(u.streamKey.lastUsedAt)}`
                      : 'never used'
                  }`
                : 'No stream key. They can only go live from the browser.'}
            </small>
          </div>
          {u.streamKey && (
            <button
              type="button"
              className="sl-btn sl-btn-sm"
              disabled={locked}
              onClick={async () =>
                (await confirm({
                  title: `Revoke ${u.username}'s stream key?`,
                  description:
                    'OBS and other encoders stop working right away. They can create a new key in Settings.',
                  confirmLabel: 'Revoke key',
                  danger: true
                })) && void run(() => api.admin.revokeStreamKey(u.id), 'Stream key revoked.')
              }
            >
              <RotateCcwKey size={14} /> Revoke
            </button>
          )}
        </li>
        <li>
          <span className="sl-adm-ctl-ic">
            <MailCheck size={16} />
          </span>
          <div>
            <b>Password reset</b>
            <small>
              Email {u.email} a link to choose a new password. It works once, for an hour.
            </small>
          </div>
          <button
            type="button"
            className="sl-btn sl-btn-sm"
            disabled={locked || !!u.suspension}
            title={u.suspension ? 'Suspended accounts cannot reset their password' : undefined}
            onClick={() => void run(() => api.admin.sendPasswordReset(u.id), 'Reset link sent.')}
          >
            Send link
          </button>
        </li>
        {superAdmin && (
          <li className="danger">
            <span className="sl-adm-ctl-ic">
              <Trash2 size={16} />
            </span>
            <div>
              <b>Delete account</b>
              <small>
                {staffTarget
                  ? 'Remove their staff role before deleting the account.'
                  : 'Deletes the account, channel, replays and chat history for good.'}
              </small>
            </div>
            <button
              type="button"
              className="sl-btn sl-btn-sm sl-btn-danger"
              disabled={self || staffTarget}
              onClick={() => open('delete')}
            >
              Delete…
            </button>
          </li>
        )}
      </ul>
    </section>
  );
}

function ResetProfileDialog({
  u,
  run,
  onClose
}: {
  u: AdminUserDetail;
  run: Run;
  onClose: () => void;
}) {
  const [fields, setFields] = useState<ProfileResetField[]>([]);
  const preview = (f: ProfileResetField) =>
    f === 'displayName'
      ? u.displayName
      : f === 'bio'
        ? u.bio
        : f === 'links'
          ? u.links.map((l) => l.label).join(', ')
          : null;
  return (
    <ReasonDialog
      title={`Clear part of ${u.username}'s profile`}
      description="Pick what to remove. They get an email and a notification with the reason, and can set it again within the rules."
      confirmLabel={
        fields.length ? `Clear ${fields.length} item${fields.length === 1 ? '' : 's'}` : 'Clear'
      }
      canSubmit={fields.length > 0}
      onClose={onClose}
      onSubmit={(input) =>
        run(() => api.admin.resetProfile(u.id, { ...input, fields }), 'Profile content cleared.')
      }
    >
      <div className="sl-field">
        <span>Remove</span>
        <div className="sl-adm-reset">
          {PROFILE_RESET_FIELDS.map((f) => {
            const has = filled(u, f);
            const p = preview(f);
            return (
              <label key={f} className={`sl-check${has ? '' : ' disabled'}`}>
                <input
                  type="checkbox"
                  disabled={!has}
                  checked={fields.includes(f)}
                  onChange={(e) =>
                    setFields(e.target.checked ? [...fields, f] : fields.filter((x) => x !== f))
                  }
                />
                <span>
                  {PROFILE_RESET_LABELS[f]}
                  {!has ? (
                    <small> (not set)</small>
                  ) : p ? (
                    <small> — {p.length > 60 ? `${p.slice(0, 60)}…` : p}</small>
                  ) : null}
                </span>
              </label>
            );
          })}
        </div>
      </div>
    </ReasonDialog>
  );
}

function DeleteUserDialog({ u, onClose }: { u: AdminUserDetail; onClose: () => void }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [typed, setTyped] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Delete ${u.username} permanently?`}
      description="Their account, channel, streams, replays, chat messages and follows are deleted and cannot be recovered. The audit log keeps the username and email. Consider suspending instead."
      width={480}
    >
      <form
        className="sl-modact"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await api.admin.deleteUser(u.id, typed, reason.trim() || undefined);
            toast.success(`${u.username} was deleted.`);
            void qc.invalidateQueries({ queryKey: ['admin'] });
            router.replace('/admin/users');
          } catch (err) {
            toast.error(errText(err));
            setBusy(false);
          }
        }}
      >
        <label className="sl-field">
          <span>
            Type <code>{u.username}</code> to confirm
          </span>
          <input
            className="sl-input"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
          />
        </label>
        <label className="sl-field">
          <span>Reason for the audit log (optional)</span>
          <textarea
            className="sl-input"
            rows={2}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        <div className="sl-row" style={{ justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="sl-btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="sl-btn sl-btn-danger-solid"
            disabled={busy || typed.toLowerCase() !== u.username.toLowerCase()}
          >
            {busy ? 'Deleting…' : 'Delete forever'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Internal notes: context for the next staff member. Never shown to the user. */
function Notes({
  u,
  meId,
  superAdmin
}: {
  u: AdminUserDetail;
  meId?: string;
  superAdmin: boolean;
}) {
  const qc = useQueryClient();
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin', 'user', u.id] });
  return (
    <section className="sl-panel">
      <div className="sl-panel-head">
        <h2>Staff notes</h2>
        <span className="sl-muted">Only staff see these</span>
      </div>
      <form
        className="sl-adm-noteform"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!body.trim()) return;
          setBusy(true);
          try {
            await api.admin.addNote(u.id, body.trim());
            setBody('');
            await refresh();
          } catch (err) {
            toast.error(errText(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <textarea
          className="sl-input"
          rows={2}
          maxLength={2000}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Context for other staff: warnings given, links to evidence, follow-ups…"
          aria-label="New staff note"
        />
        <button
          type="submit"
          className="sl-btn sl-btn-sm sl-btn-primary"
          disabled={busy || !body.trim()}
        >
          <StickyNote size={14} /> Add note
        </button>
      </form>
      {u.notes.length === 0 ? (
        <p className="sl-muted" style={{ margin: 0 }}>
          No notes yet.
        </p>
      ) : (
        <ul className="sl-adm-notes">
          {u.notes.map((n) => (
            <li key={n.id}>
              <p>{n.body}</p>
              <small>
                {n.author ?? 'Former staff'} · {ago(n.createdAt)}
                {(n.authorId === meId || superAdmin) && (
                  <button
                    type="button"
                    className="sl-adm-note-del"
                    onClick={async () => {
                      try {
                        await api.admin.deleteNote(n.id);
                        await refresh();
                      } catch (err) {
                        toast.error(errText(err));
                      }
                    }}
                  >
                    Delete
                  </button>
                )}
              </small>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function Page() {
  return (
    <StaffOnly>
      <UserDetail />
    </StaffOnly>
  );
}
