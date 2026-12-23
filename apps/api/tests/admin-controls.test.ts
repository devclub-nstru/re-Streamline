import { describe, it, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { prisma } from '@streamline/database';
import { createApp } from '../src/app.js';
import { closeRedis } from '../src/lib/redis.js';
import { invalidatePlatformSettings, primePlatformSettings } from '../src/lib/platform.js';
import { setMeetingRtc, type MeetingRtc } from '../src/modules/meetings/meetings.livekit.js';
import { recordingsService } from '../src/modules/recordings/recordings.service.js';
import { testOutbox } from '../src/lib/mailer.js';
import { config } from '../src/config/env.js';

const ORIGIN = config.frontendUrl;
const PASSWORD = 'SuperSecurePassword123!';

const rtc: MeetingRtc = {
  async ensureRoom() {},
  async token(room, who) {
    return `token:${room}:${who.id}`;
  },
  async participants() {
    return [];
  },
  async remove() {},
  async muteMicrophone() {
    return true;
  },
  async setScreenShare() {},
  async close() {},
  async receiveWebhook(body) {
    return JSON.parse(body);
  }
};

describe('Admin controls: feature switches, replay takedowns, meetings, account controls, notes', () => {
  const app = createApp();
  const sfx = Date.now().toString().slice(-8);
  const mk = (n: string) => ({
    name: `ctl_${n}_${sfx}`,
    email: `ctl_${n}_${sfx}@streamline.live`,
    agent: request.agent(app),
    id: ''
  });
  const boss = mk('boss');
  const admin = mk('admin');
  const admin2 = mk('admin2');
  const creator = mk('creator');
  const viewer = mk('viewer');
  const all = [boss, admin, admin2, creator, viewer];

  const send = (
    a: request.Agent,
    method: 'post' | 'patch' | 'delete',
    url: string,
    body?: object
  ) => a[method](url).set('Origin', ORIGIN).set('X-Requested-With', 'XMLHttpRequest').send(body);

  const makeStream = async (userId: string, title = 'ctl stream') =>
    prisma.stream.create({ data: { userId, title } });
  const makeReplay = async (title: string) => {
    const s = await prisma.stream.create({
      data: { userId: creator.id, title, status: 'ENDED' }
    });
    return prisma.recording.create({
      data: { streamId: s.id, userId: creator.id, status: 'READY', durationSeconds: 60 }
    });
  };

  before(async () => {
    setMeetingRtc(rtc);
    for (const u of all) {
      const res = await send(u.agent, 'post', '/auth/signup', {
        email: u.email,
        username: u.name,
        password: PASSWORD,
        acceptTerms: true
      });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      u.id = res.body.data.user.id;
    }
    await prisma.user.update({ where: { id: boss.id }, data: { role: 'SUPER_ADMIN' } });
    await prisma.user.updateMany({
      where: { id: { in: [admin.id, admin2.id] } },
      data: { role: 'ADMIN' }
    });
  });

  afterEach(() => invalidatePlatformSettings());

  after(async () => {
    setMeetingRtc(null);
    invalidatePlatformSettings();
    await prisma.user.deleteMany({ where: { username: { in: all.map((u) => u.name) } } });
    await closeRedis();
  });

  it('validates and exposes the new settings', async () => {
    const bad = await send(boss.agent, 'patch', '/admin/settings', { maxLiveMeetingsPerHost: 50 });
    assert.equal(bad.status, 400);
    const denied = await send(admin.agent, 'patch', '/admin/settings', { meetingsEnabled: false });
    assert.equal(denied.status, 403, 'only super admins change settings');
    const status = await request(app).get('/platform/status');
    assert.deepEqual(Object.keys(status.body.data.features).sort(), [
      'meetings',
      'replays',
      'streaming',
      'verifiedEmailToLive'
    ]);
  });

  it('pauses going live for everyone but staff', async () => {
    primePlatformSettings({ streamingEnabled: false });
    const s = await makeStream(creator.id);
    const res = await send(creator.agent, 'post', `/streams/${s.id}/go-live`, {});
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'STREAMING_PAUSED');
    const staffStream = await makeStream(admin.id, 'staff stream');
    const ok = await send(admin.agent, 'post', `/streams/${staffStream.id}/go-live`, {});
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    await prisma.stream.deleteMany({ where: { id: { in: [s.id, staffStream.id] } } });
  });

  it('can require a verified email to go live', async () => {
    primePlatformSettings({ requireVerifiedEmailToLive: true });
    const s = await makeStream(creator.id);
    const res = await send(creator.agent, 'post', `/streams/${s.id}/go-live`, {});
    assert.equal(res.body.error?.code, 'EMAIL_NOT_VERIFIED');
    await prisma.user.update({ where: { id: creator.id }, data: { emailVerifiedAt: new Date() } });
    const ok = await send(creator.agent, 'post', `/streams/${s.id}/go-live`, {});
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    await prisma.stream.delete({ where: { id: s.id } });
  });

  it('stops new replays while replays are paused', async () => {
    const s = await prisma.stream.create({
      data: { userId: creator.id, title: 'rec pause', status: 'LIVE', startedAt: new Date() }
    });
    primePlatformSettings({ replaysEnabled: false });
    assert.equal(await recordingsService.startForUser(creator.name), null);
    invalidatePlatformSettings();
    assert.ok(await recordingsService.startForUser(creator.name));
    await prisma.stream.delete({ where: { id: s.id } });
  });

  it('pauses meetings and limits meetings per host', async () => {
    primePlatformSettings({ meetingsEnabled: false });
    const paused = await send(creator.agent, 'post', '/meetings', { title: 'a' });
    assert.equal(paused.status, 403);
    assert.equal(paused.body.error.code, 'MEETINGS_PAUSED');
    primePlatformSettings({ maxLiveMeetingsPerHost: 1 });
    assert.equal((await send(creator.agent, 'post', '/meetings', { title: 'one' })).status, 201);
    const second = await send(creator.agent, 'post', '/meetings', { title: 'two' });
    assert.equal(second.status, 409);
    assert.match(second.body.error.message, /1 meeting at once/);
  });

  it('lists meetings without invite codes and ends one with a reason', async () => {
    const list = await admin.agent.get(`/admin/meetings?status=live&q=${creator.name}`);
    assert.equal(list.status, 200);
    const m = list.body.data.meetings[0];
    assert.equal(m.title, 'one');
    assert.equal(m.code, undefined, 'invite codes stay private');
    const end = await send(admin.agent, 'post', `/admin/meetings/${m.id}/end`, {
      category: 'harassment'
    });
    assert.equal(end.status, 200);
    const row = await prisma.meeting.findUnique({ where: { id: m.id } });
    assert.equal(row?.status, 'ENDED');
    const note = await prisma.notification.findFirst({
      where: { userId: creator.id, type: 'PLATFORM_ACTION' },
      orderBy: { createdAt: 'desc' }
    });
    assert.match(note?.title ?? '', /was ended by StreamLine/);
    const again = await send(admin.agent, 'post', `/admin/meetings/${m.id}/end`, {
      category: 'harassment'
    });
    assert.equal(again.status, 409);
  });

  it('takes a replay down: hidden from others, cannot be re-published, can be restored', async () => {
    const r = await makeReplay('takedown me');
    const listed = async () =>
      (await request(app).get(`/recordings?creator=${creator.name}`)).body.data.recordings.map(
        (x: { id: string }) => x.id
      );
    assert.ok((await listed()).includes(r.id));

    const res = await send(admin.agent, 'post', `/admin/recordings/${r.id}/takedown`, {
      category: 'copyright',
      reason: 'Music claim'
    });
    assert.equal(res.status, 200);
    assert.ok(!(await listed()).includes(r.id), 'gone from public lists');
    assert.equal((await viewer.agent.get(`/recordings/${r.id}`)).status, 404);
    const own = await creator.agent.get(`/recordings/${r.id}`);
    assert.equal(own.status, 200);
    assert.equal(own.body.data.recording.takedown.category, 'copyright');
    const republish = await send(creator.agent, 'patch', `/recordings/${r.id}`, {
      published: true
    });
    assert.equal(republish.status, 403);
    assert.equal(republish.body.error.code, 'TAKEN_DOWN');

    const page = await admin.agent.get(`/admin/recordings?status=taken_down&q=${creator.name}`);
    assert.equal(page.body.data.recordings[0].takedown.by, admin.name);
    assert.ok(page.body.data.counts.takenDown >= 1);

    assert.equal(
      (await send(admin.agent, 'post', `/admin/recordings/${r.id}/restore`)).status,
      200
    );
    assert.ok((await listed()).includes(r.id));
  });

  it('only super admins delete replays permanently', async () => {
    const r = await makeReplay('delete me');
    assert.equal(
      (await send(admin.agent, 'post', `/admin/recordings/${r.id}/delete`, {})).status,
      403
    );
    assert.equal(
      (await send(boss.agent, 'post', `/admin/recordings/${r.id}/delete`, {})).status,
      200
    );
    assert.equal(await prisma.recording.findUnique({ where: { id: r.id } }), null);
    const log = await prisma.auditLog.findFirst({
      where: { action: 'recording.delete', targetId: r.id }
    });
    assert.ok(log);
  });

  it('resets profile fields with a reason and protects staff accounts', async () => {
    await prisma.user.update({
      where: { id: creator.id },
      data: { displayName: 'Bad Name', bio: 'bad bio', links: [{ label: 'x', url: 'https://x.y' }] }
    });
    const res = await send(admin.agent, 'post', `/admin/users/${creator.id}/reset-profile`, {
      fields: ['displayName', 'bio', 'links'],
      category: 'hate'
    });
    assert.equal(res.status, 200);
    const u = await prisma.user.findUnique({ where: { id: creator.id } });
    assert.equal(u?.displayName, null);
    assert.equal(u?.bio, null);
    assert.deepEqual(u?.links, []);
    const none = await send(admin.agent, 'post', `/admin/users/${creator.id}/reset-profile`, {
      fields: [],
      category: 'hate'
    });
    assert.equal(none.status, 400);
    const staff = await send(admin.agent, 'post', `/admin/users/${admin2.id}/reset-profile`, {
      fields: ['bio'],
      category: 'other'
    });
    assert.equal(staff.status, 403, 'admins cannot change other staff');
  });

  it('revokes stream keys and sends password resets', async () => {
    await send(creator.agent, 'post', '/stream-key/rotate');
    assert.ok(await prisma.streamKey.findUnique({ where: { userId: creator.id } }));
    const detail = await admin.agent.get(`/admin/users/${creator.id}`);
    assert.ok(detail.body.data.streamKey?.prefix);
    assert.equal(
      (await send(admin.agent, 'post', `/admin/users/${creator.id}/revoke-stream-key`)).status,
      200
    );
    assert.equal(await prisma.streamKey.findUnique({ where: { userId: creator.id } }), null);
    assert.equal(
      (await send(admin.agent, 'post', `/admin/users/${creator.id}/revoke-stream-key`)).status,
      404
    );

    const before = testOutbox.length;
    assert.equal(
      (await send(admin.agent, 'post', `/admin/users/${creator.id}/password-reset`)).status,
      200
    );
    assert.ok(
      testOutbox.slice(before).some((m) => m.to === creator.email && /Reset/.test(m.subject))
    );
  });

  it('keeps internal notes that only their author or a super admin can delete', async () => {
    const add = await send(admin.agent, 'post', `/admin/users/${viewer.id}/notes`, {
      body: 'Warned in DMs about spam.'
    });
    assert.equal(add.status, 201);
    const id = add.body.data.note.id;
    const list = await admin2.agent.get(`/admin/users/${viewer.id}/notes`);
    assert.equal(list.body.data.notes[0].author, admin.name);
    assert.equal((await send(admin2.agent, 'delete', `/admin/notes/${id}`)).status, 403);
    assert.equal((await send(boss.agent, 'delete', `/admin/notes/${id}`)).status, 200);
    assert.equal((await viewer.agent.get(`/admin/users/${viewer.id}/notes`)).status, 403);
  });

  it('lets super admins delete an account after typing its username', async () => {
    assert.equal(
      (
        await send(admin.agent, 'post', `/admin/users/${viewer.id}/delete`, {
          confirm: viewer.name
        })
      ).status,
      403
    );
    const wrong = await send(boss.agent, 'post', `/admin/users/${viewer.id}/delete`, {
      confirm: 'nope'
    });
    assert.equal(wrong.body.error.code, 'CONFIRM_MISMATCH');
    const staff = await send(boss.agent, 'post', `/admin/users/${admin.id}/delete`, {
      confirm: admin.name
    });
    assert.equal(staff.body.error.code, 'CANNOT_DELETE_STAFF');
    const ok = await send(boss.agent, 'post', `/admin/users/${viewer.id}/delete`, {
      confirm: viewer.name
    });
    assert.equal(ok.status, 200);
    assert.equal(await prisma.user.findUnique({ where: { id: viewer.id } }), null);
    const log = await prisma.auditLog.findFirst({
      where: { action: 'user.delete', targetId: viewer.id }
    });
    assert.equal((log?.details as { email: string }).email, viewer.email);
  });
});
