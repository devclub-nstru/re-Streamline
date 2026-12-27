'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { api, ApiError } from '@/lib/api';
import { SessionProvider, useSession } from '@/lib/session';
import { AuthAlert, AuthShell } from '@/components/auth/AuthShell';
import '@/styles/auth.css';

function Verify() {
  const params = useSearchParams();
  const change = params.get('change') ?? '';
  const token = change || params.get('token') || '';
  const { user, setUser } = useSession();
  const [state, setState] = useState<'working' | 'ok' | 'error'>('working');
  const [message, setMessage] = useState('');
  const once = useRef(false);

  useEffect(() => {
    if (once.current) return;
    once.current = true;
    if (!token) {
      setState('error');
      setMessage('This verification link is incomplete.');
      return;
    }
    (change ? api.account.confirmEmailChange(token) : api.account.verifyEmail(token))
      .then(async () => {
        setState('ok');
        // An email change updates the address: reload the signed-in user.
        if (change) setUser(await api.auth.getMe().catch(() => null));
      })
      .catch((err) => {
        setState('error');
        setMessage(err instanceof ApiError ? err.message : 'Verification failed');
      });
  }, [token]);

  useEffect(() => {
    if (state === 'ok' && user && !user.emailVerified) setUser({ ...user, emailVerified: true });
  }, [state, user, setUser]);

  if (state === 'working')
    return (
      <p className="sl-auth-hint" style={{ marginTop: 24 }}>
        <span
          className="sl-auth-spin"
          aria-hidden="true"
          style={{ display: 'inline-block', verticalAlign: -3, marginRight: 8 }}
        />
        Confirming your email…
      </p>
    );
  if (state === 'error')
    return (
      <>
        <AuthAlert>{message} You can request a new link from Settings.</AuthAlert>
        <div className="sl-auth-links">
          <Link href="/settings/account">Open Settings</Link>
          <Link href="/">Go home</Link>
        </div>
      </>
    );
  return (
    <>
      <AuthAlert kind="ok">
        {change
          ? 'Your new email address is confirmed and saved.'
          : 'Your email is confirmed. Thanks!'}
      </AuthAlert>
      <Link href="/" className="sl-auth-btn" style={{ marginTop: 18 }}>
        Continue to StreamLine
      </Link>
    </>
  );
}

export default function VerifyEmailPage() {
  return (
    <SessionProvider>
      <AuthShell headline="One click and you’re in.">
        <div className="sl-auth-head">
          <h1>Confirm your email</h1>
          <p>One moment while we check your link.</p>
        </div>
        <Suspense fallback={null}>
          <Verify />
        </Suspense>
      </AuthShell>
    </SessionProvider>
  );
}
