import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { gridColumns, liveKitUrl, parseMeetingCode, safeNext } from '../src/lib/meetings';

describe('meeting helpers', () => {
  it('reads a code from a link, a code, or a code without dashes', () => {
    assert.equal(parseMeetingCode('kqd-mzrw-tpa'), 'kqd-mzrw-tpa');
    assert.equal(
      parseMeetingCode('  https://stream.example.com/meet/KQD-MZRW-TPA  '),
      'kqd-mzrw-tpa'
    );
    assert.equal(parseMeetingCode('kqdmzrwtpa'), 'kqd-mzrw-tpa');
    assert.equal(parseMeetingCode('kqd mzrw tpa'), 'kqd-mzrw-tpa');
    assert.equal(parseMeetingCode(''), null);
    assert.equal(parseMeetingCode('hello'), null);
    assert.equal(parseMeetingCode('https://stream.example.com/watch/123'), null);
  });

  it('uses the page origin for LiveKit when the API sends no URL', () => {
    assert.equal(
      liveKitUrl('ws://localhost:7880', { protocol: 'http:', host: 'x' }),
      'ws://localhost:7880'
    );
    assert.equal(
      liveKitUrl('', { protocol: 'https:', host: '10.0.0.5:8443' }),
      'wss://10.0.0.5:8443'
    );
    assert.equal(
      liveKitUrl('', { protocol: 'http:', host: 'localhost:8088' }),
      'ws://localhost:8088'
    );
  });

  it('picks grid columns that keep tiles large', () => {
    assert.deepEqual(
      [1, 2, 3, 4, 5, 9, 10, 16, 17, 20].map((n) => gridColumns(n, true)),
      [1, 2, 2, 2, 3, 3, 4, 4, 5, 5]
    );
    assert.deepEqual(
      [1, 2, 3, 8].map((n) => gridColumns(n, false)),
      [1, 1, 2, 2]
    );
  });

  it('only redirects to paths on this site after sign-in', () => {
    assert.equal(safeNext('/meet/kqd-mzrw-tpa'), '/meet/kqd-mzrw-tpa');
    assert.equal(safeNext('//evil.example'), null);
    assert.equal(safeNext('/\\evil.example'), null);
    assert.equal(safeNext('https://evil.example'), null);
    assert.equal(safeNext(null), null);
  });
});
