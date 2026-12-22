'use client';

import { MeetingRoom } from '@/components/meet/MeetingRoom';

/** /meet/<code>: a private meeting room (ADR-0014), in the app layout; the call itself covers the window. */
export default function MeetingRoomPage({ params }: { params: { code: string } }) {
  return <MeetingRoom code={params.code.toLowerCase()} />;
}
