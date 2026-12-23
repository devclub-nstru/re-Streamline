'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, EyeOff, Laptop, LogOut, ShieldCheck, Smartphone, Tablet } from 'lucide-react';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Skeleton, toast, useConfirm } from '@/components/app/primitives';
import { Box, Field, Group, Pill, ago, errText, fmtDate } from './shared';

/** Rough strength: length plus character variety. */
function strength(p: string): { score: 0 | 1 | 2 | 3 | 4; label: string } {
  if (!p) return { score: 0, label: '' };
  let s = 0;
  if (p.length >= 8) s++;
  if (p.length >= 12) s++;
  if (/[a-z]/.test(p) && /[A-Z]/.test(p)) s++;
  if (/\d/.test(p) && /[^A-Za-z0-9]/.test(p)) s++;
  const score = Math.min(4, s) as 0 | 1 | 2 | 3 | 4;
  return { score, label: ['Too short', 'Weak', 'Fair', 'Good', 'Strong'][score] };
}

function PasswordGroup() {
  const { setUser } = useSession();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const st = strength(next);
  const mismatch = confirmPw.length > 0 && confirmPw !== next;
  const filled = !!(current || next || confirmPw);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.account.changePassword(current, next);
      setUser(res.user);
      setCurrent('');
      setNext('');
      setConfirmPw('');
      toast.success(res.message);
    } catch (err) {
      toast.error(errText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Group
      id="password"
      title="Password"
      desc="Use at least 8 characters. Changing it signs you out on every other device."
    >
      <form onSubmit={submit} className="sl-sg-stack">
        <Field label="Current password">
          <input
            className="sl-input"
            type={show ? 'text' : 'password'}
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
          />
        </Field>
        <div className="sl-sf-grid">
          <Field
            label="New password"
            hint={!next ? 'A long passphrase is stronger than symbols.' : undefined}
          >
            <span className="sl-sf-affix end">
              <input
                className="sl-input"
                type={show ? 'text' : 'password'}
                autoComplete="new-password"
                value={next}
                onChange={(e) => setNext(e.target.value)}
              />
              <button
                type="button"
                className="sl-icon-btn"
                aria-label={show ? 'Hide passwords' : 'Show passwords'}
                onClick={() => setShow((s) => !s)}
              >
                {show ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </span>
            {next && (
              <span className={`sl-pw-meter s${st.score}`} aria-live="polite">
                <i />
                <i />
                <i />
                <i />
                <small>{st.label}</small>
              </span>
            )}
          </Field>
          <Field
            label="Confirm new password"
            error={mismatch ? "Passwords don't match." : undefined}
          >
            <input
              className="sl-input"
              type={show ? 'text' : 'password'}
              autoComplete="new-password"
              value={confirmPw}
              onChange={(e) => setConfirmPw(e.target.value)}
            />
          </Field>
        </div>
        <div className="sl-sg-btns end">
          {filled && (
            <button
              type="button"
              className="sl-btn"
              onClick={() => (setCurrent(''), setNext(''), setConfirmPw(''))}
            >
              Clear
            </button>
          )}
          <button
            type="submit"
            className="sl-btn sl-btn-primary"
            disabled={busy || !current || next.length < 8 || next !== confirmPw}
          >
            {busy ? 'Saving…' : 'Change password'}
          </button>
        </div>
      </form>
    </Group>
  );
}

const SHOW = 5;

function DevicesGroup() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const router = useRouter();
  const { setUser } = useSession();
  const { data, isLoading } = useQuery({
    queryKey: ['account', 'sessions'],
    queryFn: api.account.sessions
  });
  const [showAll, setShowAll] = useState(false);
  const others = (data ?? []).filter((s) => !s.current).length;
  // This device first, then the most recently active.
  const sorted = [...(data ?? [])].sort(
    (a, b) => Number(b.current) - Number(a.current) || b.lastActiveAt.localeCompare(a.lastActiveAt)
  );
  const shown = showAll ? sorted : sorted.slice(0, SHOW);

  const revoke = async (id: string, current: boolean) => {
    if (current) {
      const ok = await confirm({ title: 'Sign out of this device?', confirmLabel: 'Sign out' });
      if (!ok) return;
    }
    try {
      await api.account.revokeSession(id);
      if (current) {
        setUser(null);
        router.replace('/login');
        return;
      }
      toast.success('Device signed out.');
      void qc.invalidateQueries({ queryKey: ['account', 'sessions'] });
    } catch (err) {
      toast.error(errText(err));
    }
  };

  const signOutOthers = async () => {
    const ok = await confirm({
      title: `Sign out ${others} other device${others === 1 ? '' : 's'}?`,
      description: 'This device stays signed in.',
      confirmLabel: 'Sign out others'
    });
    if (!ok) return;
    try {
      const n = await api.account.revokeOtherSessions();
      toast.success(`${n} device${n === 1 ? '' : 's'} signed out.`);
      void qc.invalidateQueries({ queryKey: ['account', 'sessions'] });
    } catch (err) {
      toast.error(errText(err));
    }
  };

  return (
    <Group
      id="devices"
      title="Where you're signed in"
      desc="Devices that can use your account. Sign out any you don't recognise, then change your password."
      aside={
        data && (
          <span className="sl-sg-count">
            <ShieldCheck size={14} /> {data.length} active session{data.length === 1 ? '' : 's'}
          </span>
        )
      }
    >
      {isLoading ? (
        <Skeleton height={180} radius={14} />
      ) : (
        <Box
          flush
          foot={
            others > 0 ? (
              <>
                {sorted.length > SHOW ? (
                  <button
                    type="button"
                    className="sl-btn sl-btn-sm sl-btn-quiet sl-sg-foot-first"
                    aria-expanded={showAll}
                    onClick={() => setShowAll((v) => !v)}
                  >
                    {showAll ? 'Show fewer' : `Show all ${sorted.length}`}
                  </button>
                ) : (
                  <span className="sl-muted">
                    {others} other device{others === 1 ? '' : 's'}
                  </span>
                )}
                <button type="button" className="sl-btn sl-btn-sm" onClick={signOutOthers}>
                  <LogOut size={14} /> Sign out all others
                </button>
              </>
            ) : undefined
          }
        >
          {!data || data.length === 0 ? (
            <div className="sl-sec-empty">No active sessions.</div>
          ) : (
            <div className="sl-sg-table-wrap">
              <table className="sl-sg-table">
                <thead>
                  <tr>
                    <th>Device</th>
                    <th className="hide-sm">Last active</th>
                    <th className="hide-sm">Signed in</th>
                    <th>
                      <span className="sl-sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <div className="sl-sg-who">
                          <span className="sl-sg-row-ic">
                            {s.device === 'mobile' ? (
                              <Smartphone size={17} />
                            ) : s.device === 'tablet' ? (
                              <Tablet size={17} />
                            ) : (
                              <Laptop size={17} />
                            )}
                          </span>
                          <span>
                            <b>
                              {s.browser} on {s.os}
                            </b>
                            <small>{s.ip ?? 'Unknown network'}</small>
                            <small className="show-sm">
                              {s.current ? 'This device' : ago(s.lastActiveAt)}
                            </small>
                          </span>
                        </div>
                      </td>
                      <td className="hide-sm">
                        {s.current ? (
                          <Pill tone="ok">This device</Pill>
                        ) : (
                          <span className="sl-muted">{ago(s.lastActiveAt)}</span>
                        )}
                      </td>
                      <td className="sl-muted hide-sm">{fmtDate(s.createdAt)}</td>
                      <td className="right">
                        <button
                          type="button"
                          className="sl-btn sl-btn-sm"
                          onClick={() => void revoke(s.id, s.current)}
                        >
                          Sign out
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

export function SecuritySection() {
  return (
    <>
      <PasswordGroup />
      <DevicesGroup />
    </>
  );
}
