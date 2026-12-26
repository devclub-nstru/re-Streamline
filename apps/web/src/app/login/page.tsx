'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff } from 'lucide-react';
import type { SuspensionInfo } from '@streamline/types';
import { api, ApiError } from '@/lib/api';
import { safeNext } from '@/lib/meetings';
import { AuthAlert, AuthShell } from '@/components/auth/AuthShell';
import { SuspendedNotice } from '@/components/auth/SuspendedNotice';
import '@/styles/auth.css';

function nextTarget(): string | null {
  if (typeof window === 'undefined') return null;
  return safeNext(new URLSearchParams(window.location.search).get('next'));
}

export default function LoginPage() {
  const router = useRouter();
  // Where to go after signing in (e.g. a meeting invite link), kept when switching pages.
  const [nextQuery, setNextQuery] = useState('');
  useEffect(() => {
    const next = nextTarget();
    if (next) setNextQuery(`?next=${encodeURIComponent(next)}`);
  }, []);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string; server?: string }>({});
  const [loading, setLoading] = useState(false);
  const [suspension, setSuspension] = useState<{ info: SuspensionInfo; email: string } | null>(
    null
  );

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (loading) return;
    const normalized = email.trim().toLowerCase();
    const next: typeof errors = {};
    if (!normalized) next.email = 'Enter your email address.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized))
      next.email = 'That doesn’t look like an email address.';
    if (!password) next.password = 'Enter your password.';
    setErrors(next);
    if (next.email || next.password) return;
    setLoading(true);
    try {
      await api.auth.login({ email: normalized, password });
      router.push(nextTarget() ?? '/');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ACCOUNT_SUSPENDED' && err.details) {
        setSuspension({ info: err.details as SuspensionInfo, email: normalized });
      } else {
        setErrors({
          server: err instanceof ApiError ? err.message : 'Something went wrong. Please try again.'
        });
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      headline="Welcome back to the stream."
      switchPrompt={
        <>
          New to StreamLine? <Link href={`/signup${nextQuery}`}>Create an account</Link>
        </>
      }
    >
      {suspension ? (
        <SuspendedNotice
          info={suspension.info}
          email={suspension.email}
          password={password}
          onBack={() => {
            setSuspension(null);
            setPassword('');
          }}
        />
      ) : (
        <>
          <div className="sl-auth-head">
            <h1>Log in</h1>
            <p>Pick up where you left off: your channels, replays and chat.</p>
          </div>
          {errors.server && <AuthAlert>{errors.server}</AuthAlert>}
          <form onSubmit={submit} noValidate className="sl-auth-form">
            <label className="sl-auth-field">
              <span className="sl-auth-label">Email</span>
              <input
                className="sl-auth-input"
                type="email"
                autoComplete="email"
                autoFocus
                value={email}
                disabled={loading}
                aria-invalid={!!errors.email}
                onChange={(e) => (setEmail(e.target.value), setErrors({}))}
                placeholder="you@example.com"
              />
              {errors.email && <small className="sl-auth-err">{errors.email}</small>}
            </label>
            <label className="sl-auth-field">
              <span className="sl-auth-label">
                Password
                <Link href="/forgot-password" className="sl-auth-aside">
                  Forgot it?
                </Link>
              </span>
              <span className="sl-auth-pw">
                <input
                  className="sl-auth-input"
                  type={show ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  disabled={loading}
                  aria-invalid={!!errors.password}
                  onChange={(e) => (setPassword(e.target.value), setErrors({}))}
                />
                <button
                  type="button"
                  aria-label={show ? 'Hide password' : 'Show password'}
                  onClick={() => setShow((s) => !s)}
                >
                  {show ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </span>
              {errors.password && <small className="sl-auth-err">{errors.password}</small>}
            </label>
            <button type="submit" className="sl-auth-btn" disabled={loading}>
              {loading ? <span className="sl-auth-spin" aria-hidden="true" /> : null}
              {loading ? 'Logging in…' : 'Log in'}
            </button>
          </form>
        </>
      )}
    </AuthShell>
  );
}
