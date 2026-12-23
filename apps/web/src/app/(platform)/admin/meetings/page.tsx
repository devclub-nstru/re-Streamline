'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DoorClosed, Lock, PhoneOff, Presentation, Search, Users } from 'lucide-react';
import type { AdminMeetingDTO } from '@streamline/types';
import { api } from '@/lib/api';
import { Avatar } from '@/components/app/ui';
import { Skeleton, toast } from '@/components/app/primitives';
import { StaffOnly } from '@/components/admin/guards';
import { ReasonDialog, ago, errText } from '@/components/admin/shared';

const duration = (from: string, to: string | null) => {
  const m = Math.max(
    1,
    Math.round(((to ? new Date(to) : new Date()).getTime() - new Date(from).getTime()) / 60000)
  );
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
};

function Meetings() {
  const qc = useQueryClient();
  const [status, setStatus] = useState<'live' | 'ended'>('live');
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [ending, setEnding] = useState<AdminMeetingDTO | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setTerm(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);
  const { data, isLoading } = useQuery({
    queryKey: ['admin', 'meetings', status, term],
    queryFn: () => api.admin.meetings(status, term || undefined),
    refetchInterval: status === 'live' ? 15_000 : false
  });
  const { data: live } = useQuery({
    queryKey: ['admin', 'meetings', 'live', ''],
    queryFn: () => api.admin.meetings('live'),
    refetchInterval: 15_000
  });
  const inCalls = (live ?? []).reduce((a, m) => a + m.admitted, 0);
  const waiting = (live ?? []).reduce((a, m) => a + m.waiting, 0);

  return (
    <div className="sl-settings2 sl-adm2">
      <header className="sl-ph">
        <div className="sl-ph-text">
          <div className="sl-ph-crumb">
            <Link href="/admin">Admin console</Link> <span aria-hidden="true">/</span>{' '}
            <span className="sl-ph-crumb-here">Meetings</span>
          </div>
          <h1 className="sl-ph-title">Meetings</h1>
          <p>
            Private video calls. Staff see who hosts and how many people are in, never the invite
            link, chat or video. End a meeting that is being used to break the rules.
          </p>
        </div>
        <div className="sl-ph-actions">
          <label className="sl-chx-search sl-adm2-search">
            <Search size={16} />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Meeting title or host"
              aria-label="Search meetings"
            />
          </label>
        </div>
      </header>

      <div className="sl-sec sl-adm2-glance">
        <div className="sl-sec-body sl-cols-3">
          <div className="sl-sec-card sl-glance">
            <span className="sl-glance-k">
              <Presentation size={15} /> Live now
            </span>
            <b>{live ? live.length : '—'}</b>
            <small>Meetings in progress</small>
          </div>
          <div className="sl-sec-card sl-glance">
            <span className="sl-glance-k">
              <Users size={15} /> In calls
            </span>
            <b>{live ? inCalls : '—'}</b>
            <small>Hosts and admitted guests</small>
          </div>
          <div className="sl-sec-card sl-glance">
            <span className="sl-glance-k">
              <DoorClosed size={15} /> Waiting
            </span>
            <b>{live ? waiting : '—'}</b>
            <small>Asking to join right now</small>
          </div>
        </div>
      </div>

      <nav className="sl-utabs sl-adm2-tabs" aria-label="Meeting status">
        {(
          [
            ['live', 'Live'],
            ['ended', 'Recently ended']
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            className={status === k ? 'on' : ''}
            aria-current={status === k ? 'page' : undefined}
            onClick={() => setStatus(k)}
          >
            {label}
          </button>
        ))}
      </nav>

      <div className="sl-sec" style={{ marginTop: 22 }}>
        <div className="sl-sec-card">
          {isLoading ? (
            <div style={{ padding: 16 }}>
              <Skeleton height={220} radius={12} />
            </div>
          ) : !data || data.length === 0 ? (
            <div className="sl-sec-empty">
              <span className="sl-sec-empty-ic">
                <Presentation size={18} />
              </span>
              <b>
                {term
                  ? `No meetings match “${term}”`
                  : status === 'live'
                    ? 'No meetings right now'
                    : 'No ended meetings yet'}
              </b>
            </div>
          ) : (
            <div className="sl-sg-table-wrap">
              <table className="sl-sg-table sl-adm2-table">
                <thead>
                  <tr>
                    <th>Meeting</th>
                    <th>Host</th>
                    <th className="right">{status === 'live' ? 'In call' : 'Length'}</th>
                    {status === 'live' && <th className="right hide-md">Waiting</th>}
                    <th className="hide-md">{status === 'live' ? 'Started' : 'Ended'}</th>
                    {status === 'live' && (
                      <th>
                        <span className="sl-sr-only">Actions</span>
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {data.map((m) => (
                    <tr key={m.id}>
                      <td>
                        <b>{m.title}</b>
                        <small>
                          {m.locked ? (
                            <>
                              <Lock size={12} /> Locked
                            </>
                          ) : m.waitingRoom ? (
                            'Host lets people in'
                          ) : (
                            'Anyone with the link joins'
                          )}
                        </small>
                      </td>
                      <td>
                        <Link href={`/admin/users/${m.host.id}`} className="sl-sg-who">
                          <Avatar name={m.host.username} src={m.host.avatarUrl} size={30} />
                          <span>
                            <b>@{m.host.username}</b>
                          </span>
                        </Link>
                      </td>
                      <td className="right num">
                        {status === 'live' ? m.admitted : duration(m.createdAt, m.endedAt)}
                      </td>
                      {status === 'live' && <td className="right num hide-md">{m.waiting}</td>}
                      <td className="sl-muted hide-md">
                        {ago(status === 'live' ? m.createdAt : m.endedAt)}
                      </td>
                      {status === 'live' && (
                        <td className="right">
                          <button
                            type="button"
                            className="sl-btn sl-btn-sm sl-lobby-danger"
                            onClick={() => setEnding(m)}
                          >
                            <PhoneOff size={14} /> End
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {ending && (
        <ReasonDialog
          title={`End “${ending.title}”`}
          description={`The call closes for everyone in it. @${ending.host.username} gets an email and a notification with the reason.`}
          confirmLabel="End meeting"
          initialCategory="harassment"
          onClose={() => setEnding(null)}
          onSubmit={async (input) => {
            try {
              await api.admin.endMeeting(ending.id, input);
              toast.success('Meeting ended. The host was told why.');
              void qc.invalidateQueries({ queryKey: ['admin', 'meetings'] });
              return true;
            } catch (e) {
              toast.error(errText(e));
              return false;
            }
          }}
        />
      )}
    </div>
  );
}

export default function Page() {
  return (
    <StaffOnly>
      <Meetings />
    </StaffOnly>
  );
}
