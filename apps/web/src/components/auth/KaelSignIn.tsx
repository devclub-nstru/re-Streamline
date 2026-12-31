'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { KeyRound } from 'lucide-react';
import type { SuspensionInfo } from '@streamline/types';
import { api } from '@/lib/api';
import { safeNext } from '@/lib/meetings';
import { AuthAlert } from './AuthShell';
import { SuspendedNotice } from './SuspendedNotice';

/** `?error=` codes the API's Kael callback redirects back with. */
const ERRORS: Record<string, string> = {
  access_denied: 'Sign-in was cancelled, or this Kael account isn’t allowed to use StreamLine.',
  invalid_state: 'That sign-in link expired. Please try again.',
  kael_unavailable: 'Kael sign-in isn’t configured on this server yet.',
  kael_error: 'Kael couldn’t complete the sign-in. Please try again.',
  kael_token_exchange_failed: 'Kael couldn’t complete the sign-in. Please try again.',
  kael_invalid_id_token: 'Kael returned an invalid sign-in. Please try again.',
  kael_email_missing: 'Kael didn’t share your email address. Allow the email permission and retry.',
  kael_email_unverified: 'Verify your email on Kael, then sign in again.',
  kael_account_conflict:
    'This email already belongs to a StreamLine account linked to a different Kael account.',
  signups_disabled:
    'New sign-ups are paused right now. If you were invited to the StreamLine team, sign in with the invited email.'
};

/**
 * Sign-in / sign-up through Kael (ADR-0016). New StreamLine accounts are created on the first
 * Kael sign-in, so both pages use the same button.
 */
export function KaelSignIn({
  intro,
  note
}: {
  intro: { title: string; body: string };
  /** One short line under the button. */
  note: string;
}) {
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [suspension, setSuspension] = useState<SuspensionInfo | null>(null);
  const [redirecting, setRedirecting] = useState(false);
  const { data: platform } = useQuery({
    queryKey: ['platform', 'status'],
    queryFn: api.platform.status,
    staleTime: 30_000
  });
  const minimumAge = platform?.legal.minimumAge ?? 13;

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setNext(safeNext(params.get('next')));
    const code = params.get('error');
    if (!code) return;
    if (code === 'suspended') {
      api.auth
        .kaelSuspension()
        .then(setSuspension)
        .catch(() => setError('This account is suspended. Sign in again to see the details.'));
    } else {
      setError(ERRORS[code] ?? 'Something went wrong. Please try again.');
    }
    // Don't show the same error again on reload.
    params.delete('error');
    const rest = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${rest ? `?${rest}` : ''}`);
  }, []);

  if (suspension) {
    return <SuspendedNotice info={suspension} onBack={() => setSuspension(null)} />;
  }

  return (
    <>
      <div className="sl-auth-head">
        <h1>{intro.title}</h1>
        <p>{intro.body}</p>
      </div>
      {error && <AuthAlert>{error}</AuthAlert>}
      <div className="sl-auth-form">
        <a
          className="sl-auth-btn"
          href={api.auth.kaelLoginUrl(next)}
          aria-disabled={redirecting}
          onClick={() => setRedirecting(true)}
        >
          {redirecting ? (
            <span className="sl-auth-spin" aria-hidden="true" />
          ) : (
            <KeyRound size={18} aria-hidden="true" />
          )}
          {redirecting ? 'Redirecting to Kael…' : 'Continue with Kael'}
        </a>
        <p className="sl-auth-kael-note">{note}</p>
      </div>
      <p className="sl-auth-legal">
        By continuing, you confirm you&apos;re {minimumAge} or older and agree to our{' '}
        <Link href="/docs/terms" target="_blank">
          Terms
        </Link>{' '}
        and{' '}
        <Link href="/docs/guidelines" target="_blank">
          Community Guidelines
        </Link>
        . Read our{' '}
        <Link href="/docs/privacy" target="_blank">
          Privacy Policy
        </Link>{' '}
        to see how we handle your data.
      </p>
    </>
  );
}
