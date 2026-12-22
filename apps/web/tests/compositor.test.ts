import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  OUT_HEIGHT,
  OUT_WIDTH,
  cameraBox,
  canComposite,
  coverCrop,
  fitRect
} from '../src/lib/compositor.js';

describe('Studio screen + camera compositor layout', () => {
  it('fits a 16:10 screen into the 16:9 frame with side bars, never stretched', () => {
    assert.deepEqual(fitRect(1440, 900), { x: 64, y: 0, w: 1152, h: 720 });
  });

  it('fits a 16:9 screen edge to edge and an ultrawide one with top/bottom bars', () => {
    assert.deepEqual(fitRect(1920, 1080), { x: 0, y: 0, w: OUT_WIDTH, h: OUT_HEIGHT });
    assert.deepEqual(fitRect(3440, 1440), { x: 0, y: 92, w: 1280, h: 536 });
  });

  it('puts the camera in a 16:9 box inside the bottom-right corner', () => {
    const b = cameraBox();
    assert.deepEqual(b, { x: 973, y: 536, w: 282, h: 159 });
    assert.ok(b.x + b.w < OUT_WIDTH && b.y + b.h < OUT_HEIGHT);
  });

  it('crops a 4:3 camera to the box shape around the centre', () => {
    const c = coverCrop(640, 480, 160, 90);
    assert.equal(c.w, 640);
    assert.equal(c.h, 360);
    assert.equal(c.y, 60);
  });

  it('reports no support where insertable streams are missing (Node, Firefox, Safari)', () => {
    assert.equal(canComposite(), false);
  });
});
