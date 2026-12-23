import { prisma, type Prisma } from '@streamline/database';
import {
  CHAT_EVENTS_CHANNEL,
  PROFILE_RESET_LABELS,
  platformActionNotice,
  type AdminMeetingDTO,
  type AdminNoteDTO,
  type AdminRecordingDTO,
  type AdminRecordingPage,
  type PlatformReasonCategory,
  type UserRole
} from '@streamline/types';

type Actor = AuditActor & { role: UserRole };
import type {
  AdminMeetingsQuery,
  AdminRecordingsQuery,
  ProfileResetInput,
  TakedownInput
} from '@streamline/validation';
import { audit, type Actor as AuditActor } from '../../lib/audit.js';
import { deleteObject, deletePrefix } from '../../lib/storage.js';
import { imageUrl } from '../../lib/user.js';
import { getRedis, redisReady } from '../../lib/redis.js';
import { reportError } from '../../lib/monitoring.js';
import { StreamError, streamsService } from '../streams/streams.service.js';
import { meetingsService } from '../meetings/meetings.service.js';
import { accountService, purgeAccount } from '../account/account.service.js';
import { adminService } from './admin.service.js';

const PAGE_SIZE = 25;

const recordingInclude = {
  user: { select: { id: true, username: true } },
  stream: {
    select: {
      title: true,
      visibility: true,
      isMature: true,
      thumbnailKey: true,
      category: { select: { name: true } }
    }
  },
  _count: { select: { likes: true } }
} satisfies Prisma.RecordingInclude;
type RecordingRow = Prisma.RecordingGetPayload<{ include: typeof recordingInclude }>;

/** Staff must not act on other staff accounts through these controls (except super admins). */
async function targetUser(actor: Actor, id: string) {
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user) throw new StreamError(404, 'NOT_FOUND', 'User not found');
  if (user.role !== 'USER' && actor.role !== 'SUPER_ADMIN' && user.id !== actor.id) {
    throw new StreamError(403, 'FORBIDDEN', 'Only super admins can change other staff accounts');
  }
  return user;
}

export const adminControls = {
  /* ---------------- replays ---------------- */

  async recordings(q: AdminRecordingsQuery): Promise<AdminRecordingPage> {
    const search: Prisma.RecordingWhereInput = {
      ...(q.creator ? { userId: q.creator } : {}),
      ...(q.q
        ? {
            OR: [
              { stream: { title: { contains: q.q, mode: 'insensitive' } } },
              { user: { username: { contains: q.q.toLowerCase() } } },
              ...(/^[0-9a-f-]{36}$/i.test(q.q) ? [{ id: q.q }] : [])
            ]
          }
        : {})
    };
    const byStatus: Record<AdminRecordingsQuery['status'], Prisma.RecordingWhereInput> = {
      all: {},
      public: { published: true, takenDownAt: null, status: 'READY' },
      hidden: { published: false, takenDownAt: null },
      taken_down: { takenDownAt: { not: null } }
    };
    const where = { ...search, ...byStatus[q.status] };
    // Open reports point at the stream a replay came from.
    const reportCounts = async (streamIds: string[]) => {
      if (!streamIds.length) return new Map<string, number>();
      const rows = await prisma.report.groupBy({
        by: ['streamId'],
        where: { streamId: { in: streamIds }, status: 'OPEN' },
        _count: { _all: true }
      });
      return new Map(rows.map((r) => [r.streamId!, r._count._all]));
    };

    let rows: RecordingRow[];
    let total: number;
    if (q.sort === 'reports') {
      // Rank by open reports on the source stream, then newest.
      const ranked = await prisma.report.groupBy({
        by: ['streamId'],
        where: { status: 'OPEN', streamId: { not: null } },
        _count: { _all: true },
        orderBy: { _count: { streamId: 'desc' } },
        take: 500
      });
      const order = ranked.map((r) => r.streamId!);
      const all = await prisma.recording.findMany({
        where,
        include: recordingInclude,
        orderBy: { startedAt: 'desc' },
        take: 1000
      });
      all.sort((a, b) => {
        const ia = order.indexOf(a.streamId);
        const ib = order.indexOf(b.streamId);
        return (ia === -1 ? 1e9 : ia) - (ib === -1 ? 1e9 : ib);
      });
      total = all.length;
      rows = all.slice((q.page - 1) * PAGE_SIZE, q.page * PAGE_SIZE);
    } else {
      [rows, total] = await prisma.$transaction([
        prisma.recording.findMany({
          where,
          include: recordingInclude,
          orderBy:
            q.sort === 'oldest'
              ? { startedAt: 'asc' }
              : q.sort === 'views'
                ? [{ viewCount: 'desc' }, { startedAt: 'desc' }]
                : q.sort === 'size'
                  ? [{ sizeBytes: 'desc' }, { startedAt: 'desc' }]
                  : { startedAt: 'desc' },
          skip: (q.page - 1) * PAGE_SIZE,
          take: PAGE_SIZE
        }),
        prisma.recording.count({ where })
      ]);
    }

    const [counts, storage, reports, staff] = await Promise.all([
      Promise.all(
        (['all', 'public', 'hidden', 'taken_down'] as const).map((s) =>
          prisma.recording.count({ where: { ...search, ...byStatus[s] } })
        )
      ),
      prisma.recording.aggregate({ _sum: { sizeBytes: true } }),
      reportCounts(rows.map((r) => r.streamId)),
      (async () => {
        const ids = [...new Set(rows.map((r) => r.takenDownById).filter((x): x is string => !!x))];
        if (!ids.length) return new Map<string, string>();
        const us = await prisma.user.findMany({
          where: { id: { in: ids } },
          select: { id: true, username: true }
        });
        return new Map(us.map((u) => [u.id, u.username]));
      })()
    ]);

    return {
      recordings: rows.map((r): AdminRecordingDTO => ({
        id: r.id,
        streamId: r.streamId,
        title: r.stream.title,
        creator: r.user,
        category: r.stream.category?.name ?? null,
        status: r.status,
        published: r.published,
        visibility: r.stream.visibility,
        isMature: r.stream.isMature,
        durationSeconds: r.durationSeconds,
        sizeBytes: Number(r.sizeBytes),
        viewCount: r.viewCount,
        likeCount: r._count.likes,
        openReports: reports.get(r.streamId) ?? 0,
        thumbnailUrl: imageUrl(r.stream.thumbnailKey ?? `thumbnails/rec-${r.id}.jpg`),
        startedAt: r.startedAt.toISOString(),
        takedown: r.takenDownAt
          ? {
              at: r.takenDownAt.toISOString(),
              category: (r.takedownCategory as PlatformReasonCategory | null) ?? null,
              reason: r.takedownReason,
              by: r.takenDownById ? (staff.get(r.takenDownById) ?? null) : null
            }
          : null
      })),
      total,
      page: q.page,
      pageSize: PAGE_SIZE,
      counts: { all: counts[0], public: counts[1], hidden: counts[2], takenDown: counts[3] },
      storageBytes: Number(storage._sum.sizeBytes ?? 0)
    };
  },

  async takedownRecording(actor: Actor, id: string, input: TakedownInput): Promise<void> {
    const r = await prisma.recording.findUnique({
      where: { id },
      include: {
        stream: { select: { title: true } },
        user: { select: { id: true, email: true, username: true } }
      }
    });
    if (!r) throw new StreamError(404, 'NOT_FOUND', 'Replay not found');
    if (r.takenDownAt)
      throw new StreamError(409, 'ALREADY_TAKEN_DOWN', 'This replay is already removed');
    await prisma.recording.update({
      where: { id },
      data: {
        takenDownAt: new Date(),
        takedownCategory: input.category,
        takedownReason: input.reason || null,
        takenDownById: actor.id
      }
    });
    await audit(
      actor,
      'recording.takedown',
      { type: 'recording', id, label: r.stream.title },
      { creator: r.user.username, category: input.category, reason: input.reason || null }
    );
    await adminService.tell(
      r.user,
      platformActionNotice({
        kind: 'replay_takedown',
        category: input.category,
        reason: input.reason,
        replayTitle: r.stream.title
      }),
      '/studio/recordings'
    );
  },

  async restoreRecording(actor: Actor, id: string): Promise<void> {
    const r = await prisma.recording.findUnique({
      where: { id },
      include: {
        stream: { select: { title: true } },
        user: { select: { id: true, email: true, username: true } }
      }
    });
    if (!r) throw new StreamError(404, 'NOT_FOUND', 'Replay not found');
    if (!r.takenDownAt) return;
    await prisma.recording.update({
      where: { id },
      data: { takenDownAt: null, takedownCategory: null, takedownReason: null, takenDownById: null }
    });
    await audit(
      actor,
      'recording.restore',
      { type: 'recording', id, label: r.stream.title },
      {
        creator: r.user.username
      }
    );
    await adminService.tell(
      r.user,
      platformActionNotice({ kind: 'replay_restored', replayTitle: r.stream.title }),
      '/studio/recordings'
    );
  },

  /** Super admins: delete a replay and its files for good. */
  async deleteRecording(actor: Actor, id: string, reason?: string): Promise<void> {
    const r = await prisma.recording.findUnique({
      where: { id },
      include: { stream: { select: { title: true } }, user: { select: { username: true } } }
    });
    if (!r) throw new StreamError(404, 'NOT_FOUND', 'Replay not found');
    if (r.status === 'RECORDING') {
      throw new StreamError(
        409,
        'RECORDING_IN_PROGRESS',
        'End the broadcast before deleting its replay'
      );
    }
    await prisma.recording.delete({ where: { id } });
    await deleteObject(`thumbnails/rec-${id}.jpg`).catch(() => undefined);
    await deletePrefix(`recordings/${id}/`).catch((err) =>
      reportError(err, '[Admin] failed to delete replay files')
    );
    await audit(
      actor,
      'recording.delete',
      { type: 'recording', id, label: r.stream.title },
      {
        creator: r.user.username,
        reason: reason || null,
        sizeBytes: Number(r.sizeBytes)
      }
    );
  },

  /* ---------------- meetings ---------------- */

  async meetings(q: AdminMeetingsQuery): Promise<AdminMeetingDTO[]> {
    const rows = await prisma.meeting.findMany({
      where: {
        status: q.status === 'live' ? 'LIVE' : 'ENDED',
        ...(q.q
          ? {
              OR: [
                { title: { contains: q.q, mode: 'insensitive' } },
                { host: { username: { contains: q.q.toLowerCase() } } }
              ]
            }
          : {})
      },
      orderBy: q.status === 'live' ? { createdAt: 'desc' } : { endedAt: 'desc' },
      take: 100,
      include: { host: { select: { id: true, username: true, avatarKey: true } } }
    });
    const seats = rows.length
      ? await prisma.meetingParticipant.groupBy({
          by: ['meetingId', 'status'],
          where: { meetingId: { in: rows.map((m) => m.id) } },
          _count: { _all: true }
        })
      : [];
    const count = (id: string, status: string) =>
      seats.find((s) => s.meetingId === id && s.status === status)?._count._all ?? 0;
    return rows.map((m) => ({
      id: m.id,
      title: m.title,
      host: { id: m.host.id, username: m.host.username, avatarUrl: imageUrl(m.host.avatarKey) },
      status: m.status,
      locked: m.locked,
      waitingRoom: m.waitingRoom,
      // The host plus admitted guests.
      admitted: m.status === 'LIVE' ? count(m.id, 'ADMITTED') + 1 : 0,
      waiting: count(m.id, 'WAITING'),
      createdAt: m.createdAt.toISOString(),
      endedAt: m.endedAt?.toISOString() ?? null
    }));
  },

  async endMeeting(actor: Actor, id: string, input: TakedownInput): Promise<void> {
    const m = await prisma.meeting.findUnique({
      where: { id },
      include: { host: { select: { id: true, email: true, username: true } } }
    });
    if (!m) throw new StreamError(404, 'NOT_FOUND', 'Meeting not found');
    if (m.status !== 'LIVE')
      throw new StreamError(409, 'NOT_LIVE', 'This meeting has already ended');
    await meetingsService.forceEnd(id);
    await audit(
      actor,
      'meeting.end',
      { type: 'meeting', id, label: m.title },
      { host: m.host.username, category: input.category, reason: input.reason || null }
    );
    await adminService.tell(
      m.host,
      platformActionNotice({
        kind: 'meeting_end',
        category: input.category,
        reason: input.reason,
        meetingTitle: m.title
      }),
      '/meet'
    );
  },

  /* ---------------- account controls ---------------- */

  async resetProfile(actor: Actor, userId: string, input: ProfileResetInput): Promise<void> {
    const user = await targetUser(actor, userId);
    const f = new Set(input.fields);
    await prisma.user.update({
      where: { id: userId },
      data: {
        ...(f.has('avatar') ? { avatarKey: null } : {}),
        ...(f.has('banner') ? { bannerKey: null } : {}),
        ...(f.has('displayName') ? { displayName: null } : {}),
        ...(f.has('bio') ? { bio: null } : {}),
        ...(f.has('links') ? { links: [] } : {})
      }
    });
    if (f.has('avatar') && user.avatarKey)
      await deleteObject(user.avatarKey).catch(() => undefined);
    if (f.has('banner') && user.bannerKey)
      await deleteObject(user.bannerKey).catch(() => undefined);
    await audit(
      actor,
      'user.profile_reset',
      { type: 'user', id: userId, label: user.username },
      {
        fields: input.fields.map((x) => PROFILE_RESET_LABELS[x]),
        category: input.category,
        reason: input.reason || null
      }
    );
    await adminService.tell(
      user,
      platformActionNotice({
        kind: 'profile_reset',
        category: input.category,
        reason: input.reason,
        fields: input.fields
      }),
      '/settings'
    );
  },

  /** Removes the account's stream key: OBS stops working until they create a new one. */
  async revokeStreamKey(actor: Actor, userId: string): Promise<void> {
    const user = await targetUser(actor, userId);
    const res = await prisma.streamKey.deleteMany({ where: { userId } });
    if (!res.count) throw new StreamError(404, 'NO_STREAM_KEY', 'This account has no stream key');
    await audit(actor, 'user.stream_key_revoke', {
      type: 'user',
      id: userId,
      label: user.username
    });
  },

  async sendPasswordReset(actor: Actor, userId: string): Promise<void> {
    const user = await targetUser(actor, userId);
    if (user.suspendedAt) {
      throw new StreamError(409, 'SUSPENDED', 'Suspended accounts cannot reset their password');
    }
    await accountService.forgotPassword(user.email);
    await audit(actor, 'user.password_reset', { type: 'user', id: userId, label: user.username });
  },

  /** Super admins: delete an account permanently (type the username to confirm). */
  async deleteUser(actor: Actor, userId: string, confirm: string, reason?: string): Promise<void> {
    if (userId === actor.id) {
      throw new StreamError(400, 'CANNOT_DELETE_SELF', 'Delete your own account from Settings');
    }
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new StreamError(404, 'NOT_FOUND', 'User not found');
    if (user.role !== 'USER') {
      throw new StreamError(400, 'CANNOT_DELETE_STAFF', 'Remove their staff role first');
    }
    if (confirm.toLowerCase() !== user.username.toLowerCase()) {
      throw new StreamError(400, 'CONFIRM_MISMATCH', 'Type the username exactly to confirm');
    }
    const live = await prisma.stream.findMany({
      where: { userId, status: { in: ['STARTING', 'LIVE'] } },
      select: { id: true }
    });
    for (const s of live) await streamsService.end(s.id, userId).catch(() => undefined);
    if (redisReady()) {
      await getRedis()
        .publish(CHAT_EVENTS_CHANNEL, JSON.stringify({ type: 'user-suspended', userId }))
        .catch(() => undefined);
    }
    await purgeAccount(user);
    // The target row is gone; the audit entry keeps the username and email for the record.
    await audit(
      actor,
      'user.delete',
      { type: 'user', id: userId, label: user.username },
      { email: user.email, reason: reason || null }
    );
  },

  /* ---------------- staff notes ---------------- */

  async notes(userId: string): Promise<AdminNoteDTO[]> {
    const rows = await prisma.adminNote.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { author: { select: { username: true } } }
    });
    return rows.map((n) => ({
      id: n.id,
      body: n.body,
      author: n.author?.username ?? null,
      authorId: n.authorId,
      createdAt: n.createdAt.toISOString()
    }));
  },

  async addNote(actor: Actor, userId: string, body: string): Promise<AdminNoteDTO> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { username: true }
    });
    if (!user) throw new StreamError(404, 'NOT_FOUND', 'User not found');
    const n = await prisma.adminNote.create({ data: { userId, authorId: actor.id, body } });
    await audit(actor, 'user.note', { type: 'user', id: userId, label: user.username });
    return {
      id: n.id,
      body: n.body,
      author: actor.username,
      authorId: actor.id,
      createdAt: n.createdAt.toISOString()
    };
  },

  /** The author, or a super admin, can delete a note. */
  async deleteNote(actor: Actor, id: string): Promise<void> {
    const n = await prisma.adminNote.findUnique({ where: { id } });
    if (!n) throw new StreamError(404, 'NOT_FOUND', 'Note not found');
    if (n.authorId !== actor.id && actor.role !== 'SUPER_ADMIN') {
      throw new StreamError(403, 'FORBIDDEN', 'Only the author or a super admin can delete a note');
    }
    await prisma.adminNote.delete({ where: { id } });
  }
};
