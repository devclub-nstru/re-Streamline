import { randomInt } from 'node:crypto';
import { Prisma, prisma } from '@streamline/database';
import type {
  MeetingAccess,
  MeetingDTO,
  MeetingHome,
  MeetingJoinRequestDTO,
  MeetingJoinResult,
  MeetingPerson,
  SafeUser
} from '@streamline/types';
import type { CreateMeetingInput, UpdateMeetingInput } from '@streamline/validation';
import { config } from '../../config/env.js';
import { imageUrl } from '../../lib/user.js';
import { reportError } from '../../lib/monitoring.js';
import { meetingRtc } from './meetings.livekit.js';
import { getPlatformSettings } from '../../lib/platform.js';
import { isStaff } from '@streamline/types';

/** Private meeting rooms (ADR-0014). */

/** Live meetings one person may host at the same time. */
export const MAX_LIVE_MEETINGS_PER_HOST = 3;
/** A waiting request disappears from the host's list when its waiting screen stops asking. */
export const WAITING_STALE_MS = 20_000;
/** A meeting nobody ended is closed after this long. */
export const MEETING_MAX_LIFETIME_MS = 24 * 60 * 60 * 1000;

export class MeetingError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string
  ) {
    super(message);
  }
}

const meetingsPaused = () =>
  new MeetingError(
    403,
    'MEETINGS_PAUSED',
    'Meetings are paused on StreamLine right now. Please try again later.'
  );
const notFound = () => new MeetingError(404, 'MEETING_NOT_FOUND', 'This meeting does not exist');
const ended = () => new MeetingError(410, 'MEETING_ENDED', 'This meeting has ended');
const hostOnly = () =>
  new MeetingError(403, 'MEETING_HOST_ONLY', 'Only the host of the meeting can do this');

export const roomName = (meetingId: string) => `meet_${meetingId}`;

const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
const letters = (n: number) =>
  Array.from({ length: n }, () => LETTERS[randomInt(LETTERS.length)]).join('');
/** "kqd-mzrw-tpa": about 47 bits, so codes cannot be guessed. */
export const newMeetingCode = () => `${letters(3)}-${letters(4)}-${letters(3)}`;

const personSelect = {
  id: true,
  username: true,
  displayName: true,
  avatarKey: true
} as const;

type PersonRow = Prisma.UserGetPayload<{ select: typeof personSelect }>;
type MeetingRow = Prisma.MeetingGetPayload<{ include: { host: { select: typeof personSelect } } }>;

const toPerson = (u: PersonRow): MeetingPerson => ({
  id: u.id,
  username: u.username,
  displayName: u.displayName,
  avatarUrl: imageUrl(u.avatarKey)
});

function toDTO(
  m: MeetingRow,
  viewerId: string,
  access: MeetingAccess,
  inCall: number,
  people?: MeetingPerson[]
): MeetingDTO {
  return {
    ...(people ? { people } : {}),
    id: m.id,
    code: m.code,
    title: m.title,
    description: m.description,
    host: toPerson(m.host),
    status: m.status,
    waitingRoom: m.waitingRoom,
    locked: m.locked,
    guestsCanShareScreen: m.guestsCanShareScreen,
    maxParticipants: m.maxParticipants,
    createdAt: m.createdAt.toISOString(),
    endedAt: m.endedAt?.toISOString() ?? null,
    inCall,
    isHost: m.hostId === viewerId,
    access
  };
}

/** People in the call now; 0 when LiveKit cannot be asked (the page still works). */
async function inCallCount(m: { id: string; status: string }): Promise<number> {
  if (m.status !== 'LIVE') return 0;
  try {
    return (await meetingRtc().participants(roomName(m.id))).length;
  } catch (err) {
    reportError(err, '[Meetings] LiveKit participant count failed');
    return 0;
  }
}

/** Who is in the call now (for the meetings home), at most `limit`; [] when unknown. */
async function peopleInCall(
  m: { id: string; status: string },
  limit = 6
): Promise<{ count: number; people: MeetingPerson[] }> {
  if (m.status !== 'LIVE') return { count: 0, people: [] };
  let ids: string[];
  try {
    ids = await meetingRtc().participants(roomName(m.id));
  } catch (err) {
    reportError(err, '[Meetings] LiveKit participant list failed');
    return { count: 0, people: [] };
  }
  const users = await prisma.user.findMany({
    where: { id: { in: ids.slice(0, limit) } },
    select: personSelect
  });
  return { count: ids.length, people: users.map(toPerson) };
}

/** Recently ended meetings shown to their host ("Start again"). */
export const RECENT_MEETINGS = 6;
const RECENT_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

/** Ends the meeting: no new tokens, everyone disconnected, the guest list forgotten. */
async function closeMeeting(meetingId: string): Promise<void> {
  const res = await prisma.meeting.updateMany({
    where: { id: meetingId, status: 'LIVE' },
    data: { status: 'ENDED', endedAt: new Date() }
  });
  await prisma.meetingParticipant.deleteMany({ where: { meetingId } });
  if (res.count > 0) {
    await meetingRtc()
      .close(roomName(meetingId))
      .catch((err) => reportError(err, '[Meetings] LiveKit room close failed'));
  }
}

const expired = (m: { status: string; createdAt: Date }) =>
  m.status === 'LIVE' && Date.now() - m.createdAt.getTime() > MEETING_MAX_LIFETIME_MS;

async function load(code: string): Promise<MeetingRow> {
  const m = await prisma.meeting.findUnique({
    where: { code },
    include: { host: { select: personSelect } }
  });
  if (!m) throw notFound();
  if (expired(m)) {
    await closeMeeting(m.id);
    return { ...m, status: 'ENDED', endedAt: new Date() };
  }
  return m;
}

async function loadLiveAsHost(code: string, hostId: string): Promise<MeetingRow> {
  const m = await load(code);
  if (m.hostId !== hostId) throw hostOnly();
  if (m.status !== 'LIVE') throw ended();
  return m;
}

async function accessOf(m: MeetingRow, userId: string): Promise<MeetingAccess> {
  if (m.hostId === userId) return 'ADMITTED';
  const p = await prisma.meetingParticipant.findUnique({
    where: { meetingId_userId: { meetingId: m.id, userId } }
  });
  return p?.status ?? 'NONE';
}

async function connect(m: MeetingRow, user: SafeUser): Promise<MeetingJoinResult> {
  const room = roomName(m.id);
  const rtc = meetingRtc();
  const isHost = m.hostId === user.id;
  let present: string[];
  try {
    present = await rtc.participants(room);
    if (!isHost && !present.includes(user.id) && present.length >= m.maxParticipants) {
      throw new MeetingError(
        409,
        'MEETING_FULL',
        `This meeting is full (${m.maxParticipants} people)`
      );
    }
    await rtc.ensureRoom(room, m.maxParticipants);
    const token = await rtc.token(
      room,
      {
        id: user.id,
        name: user.displayName || user.username,
        metadata: { username: user.username, avatarUrl: user.avatarUrl, host: isHost }
      },
      isHost || m.guestsCanShareScreen
    );
    return { access: 'ADMITTED', connection: { serverUrl: config.livekit.publicUrl, token } };
  } catch (err) {
    if (err instanceof MeetingError) throw err;
    reportError(err, '[Meetings] LiveKit unavailable');
    throw new MeetingError(
      503,
      'MEETINGS_UNAVAILABLE',
      'Meetings are not available right now. Try again in a moment.'
    );
  }
}

export const meetingsService = {
  async create(host: SafeUser, input: CreateMeetingInput): Promise<MeetingDTO> {
    const live = await prisma.meeting.findMany({
      where: { hostId: host.id, status: 'LIVE' },
      select: { id: true, status: true, createdAt: true }
    });
    const stale = live.filter(expired);
    for (const m of stale) await closeMeeting(m.id);
    const settings = await getPlatformSettings();
    const staff = isStaff(host.role);
    if (!settings.meetingsEnabled && !staff) throw meetingsPaused();
    const limit = staff
      ? Math.max(settings.maxLiveMeetingsPerHost, MAX_LIVE_MEETINGS_PER_HOST)
      : settings.maxLiveMeetingsPerHost;
    if (live.length - stale.length >= limit) {
      throw new MeetingError(
        409,
        'MEETING_LIMIT',
        `You can host ${limit} meeting${limit === 1 ? '' : 's'} at once. End one to start another.`
      );
    }
    for (let attempt = 0; ; attempt++) {
      try {
        const m = await prisma.meeting.create({
          data: {
            code: newMeetingCode(),
            hostId: host.id,
            title: input.title.trim(),
            description: input.description?.trim() || null,
            waitingRoom: input.waitingRoom ?? true,
            guestsCanShareScreen: input.guestsCanShareScreen ?? true
          },
          include: { host: { select: personSelect } }
        });
        return toDTO(m, host.id, 'ADMITTED', 0);
      } catch (err) {
        const clash = err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
        if (!clash || attempt >= 4) throw err;
      }
    }
  },

  /**
   * The meetings home: live meetings the user hosts, live meetings they were let into, and
   * the host's recently ended meetings.
   */
  async home(userId: string): Promise<MeetingHome> {
    const [hostedRows, seats, recentRows] = await Promise.all([
      prisma.meeting.findMany({
        where: { hostId: userId, status: 'LIVE' },
        include: { host: { select: personSelect } },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.meetingParticipant.findMany({
        where: { userId, status: 'ADMITTED', meeting: { status: 'LIVE' } },
        include: { meeting: { include: { host: { select: personSelect } } } },
        orderBy: { updatedAt: 'desc' },
        take: 10
      }),
      prisma.meeting.findMany({
        where: {
          hostId: userId,
          status: 'ENDED',
          createdAt: { gt: new Date(Date.now() - RECENT_WINDOW_MS) }
        },
        include: { host: { select: personSelect } },
        orderBy: { createdAt: 'desc' },
        take: RECENT_MEETINGS
      })
    ]);
    const live = async (rows: MeetingRow[]) => {
      const out: MeetingDTO[] = [];
      for (const m of rows) {
        if (expired(m)) {
          await closeMeeting(m.id);
          continue;
        }
        const { count, people } = await peopleInCall(m);
        out.push(toDTO(m, userId, 'ADMITTED', count, people));
      }
      return out;
    };
    return {
      hosted: await live(hostedRows),
      joined: await live(seats.map((s) => s.meeting)),
      recent: recentRows.map((m) => toDTO(m, userId, 'ADMITTED', 0))
    };
  },

  async get(code: string, userId: string): Promise<MeetingDTO> {
    const m = await load(code);
    const access = await accessOf(m, userId);
    // Who is in the call is shown to the host and to people already let in; anyone else
    // with the link only sees how many.
    if (m.hostId === userId || access === 'ADMITTED') {
      const { count, people } = await peopleInCall(m);
      return toDTO(m, userId, access, count, people);
    }
    return toDTO(m, userId, access, await inCallCount(m));
  },

  /**
   * "Let me in". Idempotent, so the waiting screen calls it again until the host answers.
   * Admitted people (and the host) get a LiveKit token.
   */
  async join(code: string, user: SafeUser): Promise<MeetingJoinResult> {
    const m = await load(code);
    if (m.status !== 'LIVE') throw ended();
    if (!isStaff(user.role) && !(await getPlatformSettings()).meetingsEnabled)
      throw meetingsPaused();
    if (m.hostId === user.id) return connect(m, user);

    const key = { meetingId_userId: { meetingId: m.id, userId: user.id } };
    const seat = await prisma.meetingParticipant.findUnique({ where: key });
    if (seat?.status === 'ADMITTED') return connect(m, user);
    if (seat?.status === 'DENIED' || seat?.status === 'REMOVED') return { access: seat.status };
    if (seat?.status === 'WAITING') {
      // Still on the waiting screen: keeps the request on the host's list.
      await prisma.meetingParticipant.update({ where: key, data: { status: 'WAITING' } });
      return { access: 'WAITING' };
    }

    if (m.locked) {
      throw new MeetingError(403, 'MEETING_LOCKED', 'The host has locked this meeting');
    }
    const status = m.waitingRoom ? 'WAITING' : 'ADMITTED';
    await prisma.meetingParticipant.upsert({
      where: key,
      create: { meetingId: m.id, userId: user.id, status },
      update: {}
    });
    return status === 'ADMITTED' ? connect(m, user) : { access: 'WAITING' };
  },

  /** Withdraw a request to join (leaving the waiting screen). */
  async cancelRequest(code: string, userId: string): Promise<void> {
    const m = await prisma.meeting.findUnique({ where: { code }, select: { id: true } });
    if (!m) throw notFound();
    await prisma.meetingParticipant.deleteMany({
      where: { meetingId: m.id, userId, status: 'WAITING' }
    });
  },

  async requests(code: string, hostId: string): Promise<MeetingJoinRequestDTO[]> {
    const m = await loadLiveAsHost(code, hostId);
    const rows = await prisma.meetingParticipant.findMany({
      where: {
        meetingId: m.id,
        status: 'WAITING',
        updatedAt: { gt: new Date(Date.now() - WAITING_STALE_MS) }
      },
      include: { user: { select: personSelect } },
      orderBy: { requestedAt: 'asc' }
    });
    return rows.map((r) => ({ user: toPerson(r.user), requestedAt: r.requestedAt.toISOString() }));
  },

  async answer(code: string, hostId: string, userId: string, admit: boolean): Promise<void> {
    const m = await loadLiveAsHost(code, hostId);
    const res = await prisma.meetingParticipant.updateMany({
      where: { meetingId: m.id, userId, status: 'WAITING' },
      data: { status: admit ? 'ADMITTED' : 'DENIED' }
    });
    if (res.count === 0) {
      throw new MeetingError(404, 'REQUEST_NOT_FOUND', 'This person is no longer waiting');
    }
  },

  async admitAll(code: string, hostId: string): Promise<number> {
    const m = await loadLiveAsHost(code, hostId);
    const res = await prisma.meetingParticipant.updateMany({
      where: { meetingId: m.id, status: 'WAITING' },
      data: { status: 'ADMITTED' }
    });
    return res.count;
  },

  async update(code: string, hostId: string, patch: UpdateMeetingInput): Promise<MeetingDTO> {
    const m = await loadLiveAsHost(code, hostId);
    const next = await prisma.meeting.update({
      where: { id: m.id },
      data: patch,
      include: { host: { select: personSelect } }
    });
    if (
      patch.guestsCanShareScreen !== undefined &&
      patch.guestsCanShareScreen !== m.guestsCanShareScreen
    ) {
      // Guests already in the call get the new permission right away.
      const rtc = meetingRtc();
      const room = roomName(m.id);
      const present = await rtc.participants(room).catch(() => [] as string[]);
      await Promise.all(
        present
          .filter((id) => id !== hostId)
          .map((id) =>
            rtc
              .setScreenShare(room, id, patch.guestsCanShareScreen!)
              .catch((err) => reportError(err, '[Meetings] permission update failed'))
          )
      );
    }
    return toDTO(next, hostId, 'ADMITTED', await inCallCount(next));
  },

  /** Disconnects someone and keeps them out of this meeting. */
  async remove(code: string, hostId: string, userId: string): Promise<void> {
    const m = await loadLiveAsHost(code, hostId);
    if (userId === hostId) {
      throw new MeetingError(400, 'MEETING_HOST_SELF', 'You cannot remove yourself');
    }
    await prisma.meetingParticipant.upsert({
      where: { meetingId_userId: { meetingId: m.id, userId } },
      create: { meetingId: m.id, userId, status: 'REMOVED' },
      update: { status: 'REMOVED' }
    });
    await meetingRtc().remove(roomName(m.id), userId);
  },

  /** Mutes someone's microphone. They can unmute themselves (as in other meeting apps). */
  async mute(code: string, hostId: string, userId: string): Promise<boolean> {
    const m = await loadLiveAsHost(code, hostId);
    return meetingRtc().muteMicrophone(roomName(m.id), userId);
  },

  /** Staff: end any meeting by id (the room closes for everyone). */
  async forceEnd(meetingId: string): Promise<void> {
    await closeMeeting(meetingId);
  },

  async end(code: string, hostId: string): Promise<void> {
    const m = await load(code);
    if (m.hostId !== hostId) throw hostOnly();
    await closeMeeting(m.id);
  },

  /**
   * LiveKit webhooks: the room closed (everyone left), or someone connected. Anyone in the
   * room who is not admitted (a cached token after removal, a token for an ended meeting)
   * is disconnected.
   */
  async onRtcEvent(event: string, roomNameValue: string | undefined, identity?: string) {
    const id = roomNameValue?.startsWith('meet_') ? roomNameValue.slice(5) : null;
    if (!id) return;
    if (event === 'room_finished') {
      await closeMeeting(id);
      return;
    }
    if (event !== 'participant_joined' || !identity) return;
    const m = await prisma.meeting.findUnique({ where: { id } });
    const allowed =
      !!m &&
      m.status === 'LIVE' &&
      (m.hostId === identity ||
        (
          await prisma.meetingParticipant.findUnique({
            where: { meetingId_userId: { meetingId: id, userId: identity } }
          })
        )?.status === 'ADMITTED');
    if (!allowed) await meetingRtc().remove(roomNameValue!, identity);
  }
};
