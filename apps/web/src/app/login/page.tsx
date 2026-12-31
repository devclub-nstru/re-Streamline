'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { safeNext } from '@/lib/meetings';
import { AuthShell } from '@/components/auth/AuthShell';
import { KaelSignIn } from '@/components/auth/KaelSignIn';
import '@/styles/auth.css';

export default function LoginPage() {
  // Where to go after signing in (e.g. a meeting invite link), kept when switching pages.
  const [nextQuery, setNextQuery] = useState('');
  useEffect(() => {
    const next = safeNext(new URLSearchParams(window.location.search).get('next'));
    if (next) setNextQuery(`?next=${encodeURIComponent(next)}`);
  }, []);

  return (
    <AuthShell
      headline="Welcome back to the stream."
      switchPrompt={
        <>
          New to StreamLine? <Link href={`/signup${nextQuery}`}>Create an account</Link>
        </>
      }
    >
      <KaelSignIn
        intro={{
          title: 'Log in',
          body: 'Pick up where you left off: your channels, replays and chat.'
        }}
        note="New here? Your account is set up on first sign-in."
      />
    </AuthShell>
  );
}
