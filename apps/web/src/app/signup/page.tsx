'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { safeNext } from '@/lib/meetings';
import { AuthAlert, AuthShell } from '@/components/auth/AuthShell';
import { KaelSignIn } from '@/components/auth/KaelSignIn';
import '@/styles/auth.css';

export default function SignupPage() {
  const [nextQuery, setNextQuery] = useState('');
  useEffect(() => {
    const next = safeNext(new URLSearchParams(window.location.search).get('next'));
    if (next) setNextQuery(`?next=${encodeURIComponent(next)}`);
  }, []);
  const { data: platform } = useQuery({
    queryKey: ['platform', 'status'],
    queryFn: api.platform.status,
    staleTime: 30_000
  });
  const closed = platform ? !platform.signupsEnabled : false;

  return (
    <AuthShell
      headline="Your channel is one click away."
      switchPrompt={
        <>
          Have an account? <Link href={`/login${nextQuery}`}>Log in</Link>
        </>
      }
    >
      {closed && (
        <AuthAlert>
          Sign-ups are paused right now. If you were invited to the StreamLine team, continue with
          the invited email. Otherwise please check back soon.
        </AuthAlert>
      )}
      <KaelSignIn
        intro={{
          title: 'Create your account',
          body: 'Follow channels, chat live, and go live from your browser. Free, no software.'
        }}
        note="Your channel is ready the moment you’re back."
      />
    </AuthShell>
  );
}
