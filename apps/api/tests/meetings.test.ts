import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { prisma } from '@streamline/database';
import { createApp } from '../src/app.js';
import { closeRedis } from '../src/lib/redis.js';
import { setMeetingRtc, type MeetingRtc } from '../src/modules/meetings/meetings.livekit.js';
import { MAX_LIVE_MEETINGS_PER_HOST, roomName } from '../src/modules/meetings/meetings.service.js';

const ORIGIN = 'http://localhost:3000';

/** In-memory stand-in for the LiveKit server API. */
function fakeRtc() {
  const rooms = new Map<string, Set<string>>();
  const calls: string[] = [];
  let down = false;
  const rtc: MeetingRtc = {
    async ensureRoom(room) {
      if (down) throw new Error('livekit down');
      if (!rooms.has(room)) rooms.set(room, new Set());
    },
    async token(room, who, canShareScreen) {
      return `token:${room}:${who.id}:${canShareScreen ? 'screen' : 'noscreen'}`;
    },
    async participants(room) {
      if (down) throw new Error('livekit down');
      return [...(rooms.get(room) ?? [])];
    },
    async remove(room, identity) {
      calls.push(`remove ${identity}`);
      rooms.get(room)?.delete(identity);
    },
    async muteMicrophone(_room, identity) {
      calls.push(`mute ${identity}`);
      return true;
    },
    async setScreenShare(_room, identity, allowed) {
      calls.push(`screen ${identity} ${allowed}`);
    },
    async close(room) {
      calls.push(`close ${room}`);
      rooms.delete(room);
    },
    async receiveWebhook(body, auth) {
      if (auth !== 'signed') throw new Error('bad signature');
      return JSON.parse(body);
    }
  };
  return {
    rtc,
    calls,
    rooms,
    setDown: (v: boolean) => {
      down = v;
    }
  };
}

describe('Meetings (private rooms, ADR-0014)', () => {
  const app = createApp();
  const sfx = Date.now().toString().slice(-8);
  const mk = (name: string) => ({ name: `mt_${name}_${sfx}`, agent: request.agent(app), id: '' });
  const host = mk('h');
  const guest = mk('g');
  const other = mk('o');
  const sfu = fakeRtc();

  const send = (
    a: request.Agent,
    method: 'get' | 'post' | 'patch' | 'delete',
    url: string,
    body?: object
  ) => {
    const r = a[method](url).set('Origin', ORIGIN).set('X-Requested-With', 'XMLHttpRequest');
    return body ? r.send(body) : r.send();
  };
  const start = async (body: object = { title: 'Friday hangout' }) => {
    const res = await send(host.agent, 'post', '/meetings', body);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body.data.meeting as { id: string; code: string };
  };
  const webhook = (body: object, auth = 'signed') =>
    request(app)
      .post('/internal/meetings/livekit')
      .set('Content-Type', 'application/webhook+json')
      .set('Authorization', auth)
      .send(JSON.stringify(body));

  before(async () => {
    setMeetingRtc(sfu.rtc);
    for (const u of [host, guest, other]) {
      const res = await send(u.agent, 'post', '/auth/signup', {
        email: `${u.name}@streamline.live`,
        username: u.name,
        password: 'SuperSecurePassword123!'
      });
      assert.equal(res.status, 201);
      u.id = res.body.data.user.id;
    }
  });

  beforeEach(async () => {
    // Each test starts with no live meetings, so the per-host limit never interferes.
    await prisma.meeting.deleteMany({ where: { hostId: host.id } });
    sfu.calls.length = 0;
    sfu.setDown(false);
  });

  after(async () => {
    setMeetingRtc(null);
    await prisma.user.deleteMany({
      where: { username: { in: [host.name, guest.name, other.name] } }
    });
    await closeRedis();
  });

  it('needs a session', async () => {
    assert.equal((await request(app).get('/meetings')).status, 401);
    assert.equal((await request(app).post('/meetings/abc-defg-hij/join')).status, 401);
  });

  it('starts a meeting with a shareable code, and validates details', async () => {
    assert.equal((await send(host.agent, 'post', '/meetings', { title: '  ' })).status, 400);
    const m = await start({ title: 'Game night', description: 'Bring snacks' });
    assert.match(m.code, /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/);

    const got = await send(guest.agent, 'get', `/meetings/${m.code}`);
    assert.equal(got.status, 200);
    const meeting = got.body.data.meeting;
    assert.equal(meeting.title, 'Game night');
    assert.equal(meeting.description, 'Bring snacks');
    assert.equal(meeting.host.username, host.name);
    assert.equal(meeting.isHost, false);
    assert.equal(meeting.access, 'NONE');
    assert.equal(meeting.waitingRoom, true);

    const list = await send(host.agent, 'get', '/meetings');
    assert.deepEqual(
      list.body.data.hosted.map((x: { code: string }) => x.code),
      [m.code]
    );
    assert.equal((await send(guest.agent, 'get', '/meetings')).body.data.hosted.length, 0);
  });

  it('home: meetings you were let into, with who is in the call', async () => {
    const m = await start({ title: 'jump back', waitingRoom: false });
    await send(guest.agent, 'post', `/meetings/${m.code}/join`);
    sfu.rooms.set(roomName(m.id), new Set([host.id, guest.id]));
    const home = (await send(guest.agent, 'get', '/meetings')).body.data;
    assert.equal(home.hosted.length, 0);
    assert.equal(home.joined.length, 1);
    const j = home.joined[0];
    assert.equal(j.code, m.code);
    assert.equal(j.inCall, 2);
    assert.deepEqual(
      j.people.map((p: { username: string }) => p.username).sort(),
      [guest.name, host.name].sort()
    );
    // People still waiting (not admitted) do not see it.
    await send(host.agent, 'patch', `/meetings/${m.code}`, { waitingRoom: true });
    assert.equal(
      (await send(other.agent, 'post', `/meetings/${m.code}/join`)).body.data.access,
      'WAITING'
    );
    assert.equal((await send(other.agent, 'get', '/meetings')).body.data.joined.length, 0);
    // The meeting page names who is in the call only to people already let in.
    const asGuest = (await send(guest.agent, 'get', `/meetings/${m.code}`)).body.data.meeting;
    assert.equal(asGuest.people.length, 2);
    const asWaiting = (await send(other.agent, 'get', `/meetings/${m.code}`)).body.data.meeting;
    assert.equal(asWaiting.inCall, 2);
    assert.equal(asWaiting.people, undefined);
  });

  it('404s unknown or malformed codes', async () => {
    assert.equal((await send(guest.agent, 'get', '/meetings/zzz-zzzz-zzz')).status, 404);
    assert.equal((await send(guest.agent, 'get', '/meetings/not-a-code')).status, 404);
  });

  it('limits how many meetings one person hosts at once', async () => {
    for (let i = 0; i < MAX_LIVE_MEETINGS_PER_HOST; i++) await start();
    const res = await send(host.agent, 'post', '/meetings', { title: 'one too many' });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'MEETING_LIMIT');
  });

  it('host joins straight away and may share the screen', async () => {
    const m = await start({ title: 'x', guestsCanShareScreen: false });
    const res = await send(host.agent, 'post', `/meetings/${m.code}/join`);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.access, 'ADMITTED');
    assert.equal(res.body.data.connection.token, `token:${roomName(m.id)}:${host.id}:screen`);
  });

  it('waiting room: guest waits, host admits, guest gets a token', async () => {
    const m = await start();
    const ask = await send(guest.agent, 'post', `/meetings/${m.code}/join`);
    assert.equal(ask.status, 200);
    assert.deepEqual(ask.body.data, { access: 'WAITING' });
    // Asking again is harmless (the waiting screen polls).
    assert.equal(
      (await send(guest.agent, 'post', `/meetings/${m.code}/join`)).body.data.access,
      'WAITING'
    );

    assert.equal((await send(guest.agent, 'get', `/meetings/${m.code}/requests`)).status, 403);
    const reqs = await send(host.agent, 'get', `/meetings/${m.code}/requests`);
    assert.deepEqual(
      reqs.body.data.requests.map((r: { user: { id: string } }) => r.user.id),
      [guest.id]
    );

    assert.equal(
      (
        await send(host.agent, 'post', `/meetings/${m.code}/requests/${guest.id}`, {
          admit: true
        })
      ).status,
      200
    );
    const joined = await send(guest.agent, 'post', `/meetings/${m.code}/join`);
    assert.equal(joined.body.data.access, 'ADMITTED');
    assert.equal(joined.body.data.connection.token, `token:${roomName(m.id)}:${guest.id}:screen`);
    assert.equal(
      (await send(guest.agent, 'get', `/meetings/${m.code}`)).body.data.meeting.access,
      'ADMITTED'
    );
  });

  it('refused guests stay refused; withdrawn requests disappear', async () => {
    const m = await start();
    await send(guest.agent, 'post', `/meetings/${m.code}/join`);
    await send(host.agent, 'post', `/meetings/${m.code}/requests/${guest.id}`, { admit: false });
    assert.equal(
      (await send(guest.agent, 'post', `/meetings/${m.code}/join`)).body.data.access,
      'DENIED'
    );

    await send(other.agent, 'post', `/meetings/${m.code}/join`);
    assert.equal((await send(other.agent, 'delete', `/meetings/${m.code}/join`)).status, 204);
    const reqs = await send(host.agent, 'get', `/meetings/${m.code}/requests`);
    assert.equal(reqs.body.data.requests.length, 0);
  });

  it('hides requests whose waiting screen stopped asking', async () => {
    const m = await start();
    await send(guest.agent, 'post', `/meetings/${m.code}/join`);
    await prisma.meetingParticipant.updateMany({
      where: { meetingId: m.id },
      data: { updatedAt: new Date(Date.now() - 60_000) }
    });
    const reqs = await send(host.agent, 'get', `/meetings/${m.code}/requests`);
    assert.equal(reqs.body.data.requests.length, 0);
    // Asking again brings it back.
    await send(guest.agent, 'post', `/meetings/${m.code}/join`);
    const again = await send(host.agent, 'get', `/meetings/${m.code}/requests`);
    assert.equal(again.body.data.requests.length, 1);
  });

  it('admit all lets everyone waiting in', async () => {
    const m = await start();
    await send(guest.agent, 'post', `/meetings/${m.code}/join`);
    await send(other.agent, 'post', `/meetings/${m.code}/join`);
    const res = await send(host.agent, 'post', `/meetings/${m.code}/requests/admit-all`);
    assert.equal(res.body.data.admitted, 2);
    assert.equal(
      (await send(other.agent, 'post', `/meetings/${m.code}/join`)).body.data.access,
      'ADMITTED'
    );
  });

  it('without a waiting room, link holders join directly; a lock keeps new people out', async () => {
    const m = await start({ title: 'open', waitingRoom: false });
    assert.equal(
      (await send(guest.agent, 'post', `/meetings/${m.code}/join`)).body.data.access,
      'ADMITTED'
    );
    const locked = await send(host.agent, 'patch', `/meetings/${m.code}`, { locked: true });
    assert.equal(locked.status, 200);
    assert.equal(locked.body.data.meeting.locked, true);
    const res = await send(other.agent, 'post', `/meetings/${m.code}/join`);
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'MEETING_LOCKED');
    // Already admitted people can still reconnect.
    assert.equal(
      (await send(guest.agent, 'post', `/meetings/${m.code}/join`)).body.data.access,
      'ADMITTED'
    );
  });

  it('only the host changes settings; guests in the call get the new screen permission', async () => {
    const m = await start({ title: 'perm', waitingRoom: false });
    await send(guest.agent, 'post', `/meetings/${m.code}/join`);
    sfu.rooms.get(roomName(m.id))!.add(guest.id).add(host.id);

    assert.equal(
      (await send(guest.agent, 'patch', `/meetings/${m.code}`, { locked: true })).status,
      403
    );
    assert.equal(
      (await send(host.agent, 'patch', `/meetings/${m.code}`, { bogus: true })).status,
      400
    );
    const res = await send(host.agent, 'patch', `/meetings/${m.code}`, {
      guestsCanShareScreen: false
    });
    assert.equal(res.status, 200);
    assert.deepEqual(sfu.calls, [`screen ${guest.id} false`]);
    assert.equal(
      (await send(guest.agent, 'post', `/meetings/${m.code}/join`)).body.data.connection.token,
      `token:${roomName(m.id)}:${guest.id}:noscreen`
    );
  });

  it('the host renames a meeting and clears its description', async () => {
    const m = await start({ title: 'old name', description: 'about it' });
    const res = await send(host.agent, 'patch', `/meetings/${m.code}`, {
      title: '  New name ',
      description: ''
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.meeting.title, 'New name');
    assert.equal(res.body.data.meeting.description, null);
    assert.equal(
      (await send(host.agent, 'patch', `/meetings/${m.code}`, { title: '  ' })).status,
      400
    );
  });

  it('removing someone disconnects them and keeps them out', async () => {
    const m = await start({ title: 'rm', waitingRoom: false });
    await send(guest.agent, 'post', `/meetings/${m.code}/join`);
    assert.equal(
      (await send(guest.agent, 'post', `/meetings/${m.code}/participants/${host.id}/remove`))
        .status,
      403
    );
    assert.equal(
      (await send(host.agent, 'post', `/meetings/${m.code}/participants/${host.id}/remove`)).status,
      400
    );
    const res = await send(
      host.agent,
      'post',
      `/meetings/${m.code}/participants/${guest.id}/remove`
    );
    assert.equal(res.status, 200);
    assert.deepEqual(sfu.calls, [`remove ${guest.id}`]);
    const again = await send(guest.agent, 'post', `/meetings/${m.code}/join`);
    assert.deepEqual(again.body.data, { access: 'REMOVED' });

    const mute = await send(
      host.agent,
      'post',
      `/meetings/${m.code}/participants/${other.id}/mute`
    );
    assert.equal(mute.status, 200);
    assert.ok(sfu.calls.includes(`mute ${other.id}`));
  });

  it('a full meeting turns new people away', async () => {
    const m = await start({ title: 'full', waitingRoom: false });
    const room = sfu.rooms.set(roomName(m.id), new Set()).get(roomName(m.id))!;
    for (let i = 0; i < 20; i++) room.add(`someone-${i}`);
    const res = await send(guest.agent, 'post', `/meetings/${m.code}/join`);
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'MEETING_FULL');
    // The host always gets in.
    assert.equal((await send(host.agent, 'post', `/meetings/${m.code}/join`)).status, 200);
  });

  it('reports 503 when the meeting server is down', async () => {
    const m = await start({ title: 'down', waitingRoom: false });
    sfu.setDown(true);
    const res = await send(guest.agent, 'post', `/meetings/${m.code}/join`);
    assert.equal(res.status, 503);
    assert.equal(res.body.error.code, 'MEETINGS_UNAVAILABLE');
    // The meeting page still loads (people in the call: unknown → 0).
    const got = await send(guest.agent, 'get', `/meetings/${m.code}`);
    assert.equal(got.status, 200);
    assert.equal(got.body.data.meeting.inCall, 0);
  });

  it('ending closes the room and forgets the guest list', async () => {
    const m = await start({ title: 'end', waitingRoom: false });
    await send(guest.agent, 'post', `/meetings/${m.code}/join`);
    assert.equal((await send(guest.agent, 'post', `/meetings/${m.code}/end`)).status, 403);
    assert.equal((await send(host.agent, 'post', `/meetings/${m.code}/end`)).status, 200);
    assert.deepEqual(sfu.calls, [`close ${roomName(m.id)}`]);
    assert.equal(await prisma.meetingParticipant.count({ where: { meetingId: m.id } }), 0);

    const res = await send(guest.agent, 'post', `/meetings/${m.code}/join`);
    assert.equal(res.status, 410);
    assert.equal(
      (await send(guest.agent, 'get', `/meetings/${m.code}`)).body.data.meeting.status,
      'ENDED'
    );
    const home = (await send(host.agent, 'get', '/meetings')).body.data;
    assert.equal(home.hosted.length, 0);
    assert.deepEqual(
      home.recent.map((x: { code: string; status: string }) => [x.code, x.status]),
      [[m.code, 'ENDED']]
    );
    // The guest no longer has it under "Jump back in".
    assert.equal((await send(guest.agent, 'get', '/meetings')).body.data.joined.length, 0);
  });

  it('closes meetings older than a day', async () => {
    const m = await start({ title: 'old' });
    await prisma.meeting.update({
      where: { id: m.id },
      data: { createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000) }
    });
    assert.equal((await send(guest.agent, 'post', `/meetings/${m.code}/join`)).status, 410);
  });

  describe('LiveKit webhook', () => {
    it('rejects unsigned calls', async () => {
      const res = await webhook({ event: 'room_finished' }, 'forged');
      assert.equal(res.status, 401);
    });

    it('ends the meeting when the room closes', async () => {
      const m = await start({ title: 'wh' });
      const res = await webhook({ event: 'room_finished', room: { name: roomName(m.id) } });
      assert.equal(res.status, 200);
      const row = await prisma.meeting.findUnique({ where: { id: m.id } });
      assert.equal(row?.status, 'ENDED');
    });

    it('disconnects people who join without being admitted', async () => {
      const m = await start();
      await send(guest.agent, 'post', `/meetings/${m.code}/join`); // waiting, not admitted
      await webhook({
        event: 'participant_joined',
        room: { name: roomName(m.id) },
        participant: { identity: guest.id }
      });
      await webhook({
        event: 'participant_joined',
        room: { name: roomName(m.id) },
        participant: { identity: host.id }
      });
      assert.deepEqual(sfu.calls, [`remove ${guest.id}`]);
    });

    it('ignores rooms that are not meetings', async () => {
      const res = await webhook({ event: 'room_finished', room: { name: 'something_else' } });
      assert.equal(res.status, 200);
    });
  });
});
