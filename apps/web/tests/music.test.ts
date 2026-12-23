import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_QUEUE,
  acceptState,
  advanceIfEnded,
  applyRequest,
  emptyMusic,
  parseMusicMessage,
  positionAt,
  sortedQueue,
  takeOver,
  type MusicState,
  type MusicTrack
} from '../src/lib/music';
import { playable, streamUrl, toFound } from '../src/lib/audius';

const track = (n: number, durationMs = 180_000): MusicTrack => ({
  id: `T${n}x`,
  name: `Song ${n}`,
  artists: 'Band',
  durationMs
});

let k = 0;
const key = () => `k${++k}`;
const T0 = 1_000_000;

function playing(dj = 'dj'): MusicState {
  const s = takeOver(emptyMusic(), dj, T0);
  return applyRequest(s, { a: 'add', track: track(1) }, dj, T0, key);
}

describe('meeting music state', () => {
  it('the first song plays at once; later ones queue', () => {
    const s = playing();
    assert.equal(s.dj, 'dj');
    assert.equal(s.track?.name, 'Song 1');
    assert.equal(s.playing, true);
    const q = applyRequest(s, { a: 'add', track: track(2) }, 'guest', T0 + 1000, key);
    assert.equal(q.queue.length, 1);
    assert.equal(q.queue[0].by, 'guest');
    assert.ok(q.v > s.v);
  });

  it('works out the position from the DJ clock, and stops at the end', () => {
    const s = playing();
    assert.equal(positionAt(s, T0 + 30_000), 30_000);
    assert.equal(positionAt(s, T0 + 999_999), 180_000);
    const paused = applyRequest(s, { a: 'pause' }, 'dj', T0 + 10_000, key);
    assert.equal(positionAt(paused, T0 + 60_000), 10_000);
  });

  it('votes reorder the queue; voting twice takes it back', () => {
    let s = playing();
    s = applyRequest(s, { a: 'add', track: track(2) }, 'a', T0, key);
    s = applyRequest(s, { a: 'add', track: track(3) }, 'b', T0, key);
    const second = s.queue[1].key;
    s = applyRequest(s, { a: 'vote', key: second }, 'a', T0, key);
    assert.equal(sortedQueue(s.queue)[0].track.name, 'Song 3');
    s = applyRequest(s, { a: 'vote', key: second }, 'a', T0, key);
    assert.equal(sortedQueue(s.queue)[0].track.name, 'Song 2');
  });

  it('only the DJ controls playback unless control is shared', () => {
    let s = playing();
    s = applyRequest(s, { a: 'add', track: track(2) }, 'guest', T0, key);
    assert.equal(applyRequest(s, { a: 'pause' }, 'guest', T0, key), s);
    assert.equal(applyRequest(s, { a: 'next' }, 'guest', T0, key), s);
    assert.equal(applyRequest(s, { a: 'control', control: 'everyone' }, 'guest', T0, key), s);
    s = applyRequest(s, { a: 'control', control: 'everyone' }, 'dj', T0, key);
    const next = applyRequest(s, { a: 'next' }, 'guest', T0 + 5, key);
    assert.equal(next.track?.name, 'Song 2');
    assert.equal(next.queue.length, 0);
  });

  it('people remove only their own songs; the DJ removes any', () => {
    let s = playing();
    s = applyRequest(s, { a: 'add', track: track(2) }, 'a', T0, key);
    const k2 = s.queue[0].key;
    assert.equal(applyRequest(s, { a: 'remove', key: k2 }, 'b', T0, key), s);
    assert.equal(applyRequest(s, { a: 'remove', key: k2 }, 'a', T0, key).queue.length, 0);
    assert.equal(applyRequest(s, { a: 'remove', key: k2 }, 'dj', T0, key).queue.length, 0);
  });

  it('moves on when a song ends, and stops after the last', () => {
    let s = playing();
    s = applyRequest(s, { a: 'add', track: track(2, 60_000) }, 'a', T0, key);
    const after = advanceIfEnded(s, T0 + 181_000);
    assert.equal(after.track?.name, 'Song 2');
    assert.equal(after.positionMs, 0);
    const end = advanceIfEnded(after, T0 + 181_000 + 61_000);
    assert.equal(end.playing, false);
    assert.equal(advanceIfEnded(s, T0 + 10_000), s);
  });

  it('caps the queue', () => {
    let s = playing();
    for (let i = 0; i < MAX_QUEUE + 5; i++) {
      s = applyRequest(s, { a: 'add', track: track(i + 10) }, 'a', T0, key);
    }
    assert.equal(s.queue.length, MAX_QUEUE);
  });

  it('stopping clears the music but keeps the version moving forward', () => {
    const s = playing();
    const stopped = applyRequest(s, { a: 'stop' }, 'dj', T0 + 1, key);
    assert.equal(stopped.track, null);
    assert.equal(stopped.dj, null);
    assert.ok(stopped.v > s.v);
    assert.equal(applyRequest(s, { a: 'stop' }, 'guest', T0, key), s);
  });
});

describe('who may speak for the music', () => {
  const current = playing('dj');
  const next = (dj: string | null, v = current.v + 1): MusicState => ({ ...current, dj, v });

  it('accepts newer states from the DJ only', () => {
    const opts = { djPresent: true, fromHost: false };
    assert.equal(acceptState(current, next('dj'), 'dj', opts), true);
    assert.equal(acceptState(current, next('dj', current.v), 'dj', opts), false);
    assert.equal(acceptState(current, next('mallory'), 'mallory', opts), false);
    // Claiming to be someone else.
    assert.equal(acceptState(current, next('dj'), 'mallory', opts), false);
    assert.equal(acceptState(current, next(null), 'mallory', opts), false);
  });

  it('lets someone take over when the DJ left, and the host at any time', () => {
    assert.equal(
      acceptState(current, next('sam'), 'sam', { djPresent: false, fromHost: false }),
      true
    );
    assert.equal(
      acceptState(current, next('host'), 'host', { djPresent: true, fromHost: true }),
      true
    );
    assert.equal(
      acceptState(emptyMusic(), next('sam', 0), 'sam', { djPresent: false, fromHost: false }),
      true
    );
  });
});

describe('music messages from the data channel', () => {
  it('parses good messages', () => {
    const s = playing();
    assert.deepEqual(parseMusicMessage(JSON.stringify({ t: 'state', s })), { t: 'state', s });
    assert.deepEqual(parseMusicMessage('{"t":"hello"}'), { t: 'hello' });
    assert.deepEqual(parseMusicMessage('{"t":"status","mode":"on"}'), {
      t: 'status',
      mode: 'on'
    });
    assert.deepEqual(parseMusicMessage('{"t":"req","r":{"a":"pause"}}'), {
      t: 'req',
      r: { a: 'pause' }
    });
  });

  it('rejects malformed or unsafe ones', () => {
    const bad = (s: unknown) => parseMusicMessage(typeof s === 'string' ? s : JSON.stringify(s));
    assert.equal(bad('not json'), null);
    assert.equal(bad({ t: 'nope' }), null);
    assert.equal(bad({ t: 'status', mode: 'loud' }), null);
    assert.equal(bad({ t: 'status', mode: 'tab' }), null);
    // Track ids decide the stream URL, so only plain ids pass.
    assert.equal(
      bad({ t: 'req', r: { a: 'add', track: { ...track(1), id: '../../evil' } } }),
      null
    );
    assert.equal(
      bad({ t: 'req', r: { a: 'add', track: { ...track(1), id: 'https://x.io/a' } } }),
      null
    );
    assert.equal(bad({ t: 'req', r: { a: 'add', track: { ...track(1), durationMs: 0 } } }), null);
    const s = playing();
    assert.equal(bad({ t: 'state', s: { ...s, dj: '<script>' } }), null);
    assert.equal(
      bad({ t: 'state', s: { ...s, queue: new Array(MAX_QUEUE + 1).fill(s.queue[0]) } }),
      null
    );
    assert.equal(bad({ t: 'state', s: { ...s, positionMs: -5 } }), null);
  });
});

describe('audius helpers', () => {
  const api = {
    id: 'PV4kWWN',
    title: 'Uninvited',
    duration: 157,
    permalink: '/purrplecatmusic/uninvited',
    is_streamable: true,
    is_stream_gated: false,
    artwork: { '150x150': 'https://cdn.example/150.jpg', '480x480': 'https://cdn.example/480.jpg' },
    user: { name: 'Purrple Cat', handle: 'purrplecatmusic' }
  };

  it('maps an Audius track, keeping artwork and the link out of the shared track', () => {
    const f = toFound(api);
    assert.deepEqual(f.track, {
      id: 'PV4kWWN',
      name: 'Uninvited',
      artists: 'Purrple Cat',
      durationMs: 157_000
    });
    assert.equal(f.info.artwork, 'https://cdn.example/480.jpg');
    assert.equal(f.info.link, 'https://audius.co/purrplecatmusic/uninvited');
    assert.equal(
      toFound({ ...api, artwork: { '480x480': 'http://plain.example/a.jpg' } }).info.artwork,
      null
    );
  });

  it('only offers songs that play in full here', () => {
    assert.equal(playable(api), true);
    assert.equal(playable({ ...api, is_stream_gated: true }), false);
    assert.equal(playable({ ...api, is_streamable: false }), false);
    assert.equal(playable({ ...api, duration: 12 }), false);
    assert.equal(playable({ ...api, duration: 3 * 3600 }), false);
    assert.equal(playable({ ...api, id: 'a/b' }), false);
  });

  it('builds the stream URL from the id only', () => {
    assert.match(
      streamUrl('PV4kWWN'),
      /^https:\/\/api\.audius\.co\/v1\/tracks\/PV4kWWN\/stream\?app_name=/
    );
  });
});
