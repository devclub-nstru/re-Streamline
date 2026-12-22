import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { config } from '../src/config/env.js';
import { liveThumbnailKey, signedLivePath, signedVodPath } from '../src/lib/mediaSign.js';

const STREAM = '0f8b2a52-7d3e-4c1a-9b6e-2f7a1c3d4e5f';
const OTHER = '9c1d3e5f-0a2b-4c6d-8e0f-1a2b3c4d5e6f';
const md5 = (v: string) => crypto.createHash('md5').update(v).digest('base64url');

describe('Signed playback links and thumbnail names', () => {
  it("signs one stream's live folder the way nginx secure_link checks it", () => {
    const now = Date.UTC(2026, 11, 13, 10, 20);
    const path = signedLivePath('alice', STREAM, now);
    const [, , expires, sig, folder] = path.split('/');
    assert.equal(folder, `alice.${STREAM}`, 'each broadcast has its own folder');
    const expSec = Number(expires);
    assert.equal(expSec % 900, 0, 'aligned to 15 minutes so the link is stable');
    const ttl = expSec - now / 1000;
    assert.ok(ttl > 60 * 60 && ttl <= 75 * 60, `valid 60–75 minutes (was ${ttl}s)`);
    assert.equal(sig, md5(`${expires}/alice.${STREAM} ${config.media.hlsSigningSecret}`));
    assert.equal(signedLivePath('alice', STREAM, now + 60_000), path, 'same within the bucket');
    // A link for one broadcast does not fit another broadcast of the same channel.
    assert.notEqual(signedLivePath('alice', OTHER, now).split('/')[3], sig);
  });

  it('signs replays separately from live (namespaced, same expiry rules)', () => {
    const now = Date.UTC(2026, 11, 13, 10, 20);
    const path = signedVodPath(STREAM, now);
    const [, kind, expires, sig, id] = path.split('/');
    assert.equal(kind, 'vod');
    assert.equal(id, STREAM);
    assert.equal(sig, md5(`${expires}/vod/${STREAM} ${config.media.hlsSigningSecret}`));
    assert.notEqual(sig, md5(`${expires}/${STREAM} ${config.media.hlsSigningSecret}`));
  });

  it('live thumbnail keys are unguessable but deterministic (matches the transcoder)', () => {
    if (config.media.hlsSigningSecret === 'streamline_dev_hls_signing_secret') {
      // Same vector as services/media/transcoder/tests/thumbnails.test.ts
      assert.equal(liveThumbnailKey('alice'), 'thumbnails/live-alice-e0d294ce08340a03e627.jpg');
    }
    assert.match(liveThumbnailKey('alice'), /^thumbnails\/live-alice-[0-9a-f]{20}\.jpg$/);
    assert.notEqual(liveThumbnailKey('alice'), liveThumbnailKey('alicf'));
  });
});
