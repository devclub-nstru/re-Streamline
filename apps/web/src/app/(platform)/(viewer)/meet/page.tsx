'use client';

import { useRequireSession } from '@/lib/session';
import { PageSkeleton } from '@/components/app/primitives';
import { MeetingsHome } from '@/components/meet/MeetingsHome';

/** /meet: start, join and manage private meetings (ADR-0014). */
export default function MeetingsPage() {
  const { user } = useRequireSession();
  if (!user) return <PageSkeleton cards={0} />;
  return <MeetingsHome user={user} />;
}
