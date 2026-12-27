'use client';

import { Suspense, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Eye, EyeOff } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { AuthAlert, AuthShell } from '@/components/auth/AuthShell';
import '@/styles/auth.css';

function ResetForm() {
  const token = useSearchParams().get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 8) return setError('Use at least 8 characters.');
    if (password !== confirm) return setError('The passwords don’t match.');
    setBusy(true);
    try {
      await api.account.resetPassword(token, password);
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  if (!token)
    return (
      <>
        <AuthAlert>This reset link is incomplete. Request a new one.</AuthAlert>
        <div className="sl-auth-links">
          <Link href="/forgot-password">Request a new link</Link>
        </div>
      </>
    );
  if (done)
    return (
      <>
        <AuthAlert kind="ok">
          Your password was changed, and you were signed out on every device.
        </AuthAlert>
        <Link href="/login" className="sl-auth-btn" style={{ marginTop: 18 }}>
          Log in
        </Link>
      </>
    );
  return (
    <form onSubmit={submit} className="sl-auth-form">
      {error && <AuthAlert>{error}</AuthAlert>}
      <label className="sl-auth-field">
        <span className="sl-auth-label">New password</span>
        <span className="sl-auth-pw">
          <input
            className="sl-auth-input"
            type={show ? 'text' : 'password'}
            autoComplete="new-password"
            autoFocus
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="At least 8 characters"
          />
          <button
            type="button"
            aria-label={show ? 'Hide passwords' : 'Show passwords'}
            onClick={() => setShow((s) => !s)}
          >
            {show ? <EyeOff size={17} /> : <Eye size={17} />}
          </button>
        </span>
      </label>
      <label className="sl-auth-field">
        <span className="sl-auth-label">Confirm new password</span>
        <input
          className="sl-auth-input"
          type={show ? 'text' : 'password'}
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
        />
      </label>
      <button type="submit" className="sl-auth-btn" disabled={busy}>
        {busy ? <span className="sl-auth-spin" aria-hidden="true" /> : null}
        {busy ? 'Saving…' : 'Set new password'}
      </button>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <AuthShell headline="Fresh password, same channel.">
      <div className="sl-auth-head">
        <h1>Choose a new password</h1>
        <p>Use at least 8 characters. A long passphrase is stronger than symbols.</p>
      </div>
      <Suspense fallback={null}>
        <ResetForm />
      </Suspense>
    </AuthShell>
  );
}
