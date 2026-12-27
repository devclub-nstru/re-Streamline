'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { api, ApiError } from '@/lib/api';
import { AuthAlert, AuthShell } from '@/components/auth/AuthShell';
import '@/styles/auth.css';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      setSent((await api.account.forgotPassword(email.trim())).message);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      headline="Back on air in a minute."
      switchPrompt={
        <>
          Remembered it? <Link href="/login">Log in</Link>
        </>
      }
    >
      <div className="sl-auth-head">
        <h1>Reset your password</h1>
        <p>Enter the email you signed up with. We&apos;ll send a link to choose a new password.</p>
      </div>
      {sent ? (
        <>
          <AuthAlert kind="ok">
            {sent} Check your inbox and spam folder. The link works once, for an hour.
          </AuthAlert>
          <div className="sl-auth-links">
            <button type="button" className="sl-auth-aside" onClick={() => setSent(null)}>
              Use a different email
            </button>
            <Link href="/login">Back to log in</Link>
          </div>
        </>
      ) : (
        <form onSubmit={submit} className="sl-auth-form">
          {error && <AuthAlert>{error}</AuthAlert>}
          <label className="sl-auth-field">
            <span className="sl-auth-label">Email</span>
            <input
              className="sl-auth-input"
              type="email"
              required
              autoFocus
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
            />
          </label>
          <button type="submit" className="sl-auth-btn" disabled={busy || !email.trim()}>
            {busy ? <span className="sl-auth-spin" aria-hidden="true" /> : null}
            {busy ? 'Sending…' : 'Send reset link'}
          </button>
        </form>
      )}
    </AuthShell>
  );
}
