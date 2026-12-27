'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Check, Eye, EyeOff } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { safeNext } from '@/lib/meetings';
import { AuthAlert, AuthShell } from '@/components/auth/AuthShell';
import '@/styles/auth.css';

const USERNAME = /^[a-z0-9_]{3,30}$/;
const COLORS = ['#e5484d', '#2f8f5b', '#3e63dd', '#b7791f', '#8e4ec6', '#0d9488'];

function nextTarget(): string | null {
  if (typeof window === 'undefined') return null;
  return safeNext(new URLSearchParams(window.location.search).get('next'));
}

/** A handle suggestion from the email's local part (letters, numbers, underscores). */
const fromEmail = (email: string) =>
  (email.split('@')[0] ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 30);

function strength(p: string): 0 | 1 | 2 | 3 | 4 {
  if (!p) return 0;
  let s = 0;
  if (p.length >= 8) s++;
  if (p.length >= 12) s++;
  if (/[a-z]/.test(p) && /[A-Z]/.test(p)) s++;
  if (/\d/.test(p) && /[^A-Za-z0-9]/.test(p)) s++;
  return Math.min(4, s) as 0 | 1 | 2 | 3 | 4;
}
const STRENGTH = ['', 'Weak', 'Fair', 'Good', 'Strong'];

/** The channel they are about to create, shown on the wall as they type. */
function ChannelPreview({ username }: { username: string }) {
  const handle = username || 'yourname';
  const color = COLORS[[...handle].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
  const [host, setHost] = useState('streamline');
  useEffect(() => setHost(window.location.host), []);
  return (
    <div className={`sl-auth-preview${username ? ' on' : ''}`}>
      <span className="sl-auth-preview-label">Your channel</span>
      <div className="sl-auth-preview-row">
        <span className="sl-auth-preview-av" style={{ background: color }}>
          {handle.slice(0, 2).toUpperCase()}
        </span>
        <span className="sl-auth-preview-id">
          <b>{handle}</b>
          <small>
            {host}/channel/{handle}
          </small>
        </span>
        <span className="sl-auth-preview-live">Go live</span>
      </div>
      <div className="sl-auth-preview-stats">
        <span>0 followers</span>
        <span>Your first replay goes here</span>
      </div>
    </div>
  );
}

export default function SignupPage() {
  const router = useRouter();
  const [nextQuery, setNextQuery] = useState('');
  useEffect(() => {
    const next = nextTarget();
    if (next) setNextQuery(`?next=${encodeURIComponent(next)}`);
  }, []);
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [touchedName, setTouchedName] = useState(false);
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [agree, setAgree] = useState(false);
  const [errors, setErrors] = useState<{
    email?: string;
    username?: string;
    password?: string;
    agree?: string;
    server?: string;
  }>({});
  const [loading, setLoading] = useState(false);
  const { data: platform } = useQuery({
    queryKey: ['platform', 'status'],
    queryFn: api.platform.status,
    staleTime: 30_000
  });
  const minimumAge = platform?.legal.minimumAge ?? 13;
  const closed = platform ? !platform.signupsEnabled : false;
  const st = strength(password);

  // Suggest a handle from the email until they type their own.
  useEffect(() => {
    if (!touchedName) setUsername(fromEmail(email));
  }, [email, touchedName]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (loading) return;
    const normalized = email.trim().toLowerCase();
    const next: typeof errors = {};
    if (!normalized) next.email = 'Enter your email address.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized))
      next.email = 'That doesn’t look like an email address.';
    if (!USERNAME.test(username)) next.username = 'Use 3 to 30 letters, numbers or underscores.';
    if (password.length < 8) next.password = 'Use at least 8 characters.';
    if (!agree)
      next.agree = `Please confirm you are ${minimumAge} or older and agree to the Terms.`;
    setErrors(next);
    if (Object.keys(next).length) return;
    setLoading(true);
    try {
      await api.auth.signup({ email: normalized, username, password, acceptTerms: true });
      router.push(nextTarget() ?? '/');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'EMAIL_TAKEN')
        setErrors({ email: 'An account with this email already exists. Log in instead?' });
      else if (err instanceof ApiError && err.code === 'USERNAME_TAKEN')
        setErrors({ username: `@${username} is taken. Try another.` });
      else
        setErrors({
          server: err instanceof ApiError ? err.message : 'Something went wrong. Please try again.'
        });
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      headline="Your channel is one form away."
      overlay={closed ? undefined : <ChannelPreview username={username} />}
      switchPrompt={
        <>
          Have an account? <Link href={`/login${nextQuery}`}>Log in</Link>
        </>
      }
    >
      <div className="sl-auth-head">
        <h1>Create your account</h1>
        <p>Follow channels, chat live, and go live from your browser. Free, no software.</p>
      </div>

      {closed ? (
        <AuthAlert>
          Sign-ups are paused right now. If you were invited to the StreamLine team, use the link in
          your invite. Otherwise please check back soon.
        </AuthAlert>
      ) : (
        <form onSubmit={submit} noValidate className="sl-auth-form">
          {errors.server && <AuthAlert>{errors.server}</AuthAlert>}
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
            <span className="sl-auth-label">Username</span>
            <span className="sl-auth-at">
              <span aria-hidden="true">@</span>
              <input
                className="sl-auth-input"
                autoComplete="username"
                value={username}
                maxLength={30}
                disabled={loading}
                aria-invalid={!!errors.username}
                onChange={(e) => {
                  setTouchedName(true);
                  setErrors({});
                  setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''));
                }}
                placeholder="yourname"
              />
              {USERNAME.test(username) && (
                <Check size={16} className="sl-auth-ok" aria-label="Valid username" />
              )}
            </span>
            {errors.username ? (
              <small className="sl-auth-err">{errors.username}</small>
            ) : (
              <small className="sl-auth-hint">Your channel link. You can change it later.</small>
            )}
          </label>
          <label className="sl-auth-field">
            <span className="sl-auth-label">Password</span>
            <span className="sl-auth-pw">
              <input
                className="sl-auth-input"
                type={show ? 'text' : 'password'}
                autoComplete="new-password"
                value={password}
                disabled={loading}
                aria-invalid={!!errors.password}
                onChange={(e) => (setPassword(e.target.value), setErrors({}))}
                placeholder="At least 8 characters"
              />
              <button
                type="button"
                aria-label={show ? 'Hide password' : 'Show password'}
                onClick={() => setShow((s) => !s)}
              >
                {show ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </span>
            {password && (
              <span className={`sl-auth-meter s${st}`} aria-live="polite">
                <i />
                <i />
                <i />
                <i />
                <small>{STRENGTH[st] || 'Too short'}</small>
              </span>
            )}
            {errors.password && <small className="sl-auth-err">{errors.password}</small>}
          </label>
          <label className="sl-auth-check">
            <input
              type="checkbox"
              checked={agree}
              onChange={(e) => (setAgree(e.target.checked), setErrors({}))}
            />
            <span>
              I am {minimumAge} or older and agree to the{' '}
              <Link href="/docs/terms" target="_blank">
                Terms
              </Link>{' '}
              and{' '}
              <Link href="/docs/guidelines" target="_blank">
                Community Guidelines
              </Link>
              . I have read the{' '}
              <Link href="/docs/privacy" target="_blank">
                Privacy Policy
              </Link>
              .
            </span>
          </label>
          {errors.agree && <small className="sl-auth-err">{errors.agree}</small>}
          <button type="submit" className="sl-auth-btn" disabled={loading}>
            {loading ? <span className="sl-auth-spin" aria-hidden="true" /> : null}
            {loading ? 'Creating your account…' : 'Create account'}
          </button>
        </form>
      )}
    </AuthShell>
  );
}
