'use client';

import { MeetingRoom } from '@/components/meet/MeetingRoom';

/** /meet/<code>: a private meeting room (ADR-0014), full window, outside the app shell. */
export default function MeetingRoomPage({ params }: { params: { code: string } }) {
  return <MeetingRoom code={params.code.toLowerCase()} />;
}
