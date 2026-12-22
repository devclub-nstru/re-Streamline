/**
 * Screen + camera compositor for the browser Studio.
 *
 * Puts the shared screen and a camera picture-in-picture into one video track, so viewers see the
 * camera wherever the creator is on their screen.
 *
 * It must keep running while the Studio tab is hidden (the creator is in another app or tab),
 * which rules out the usual canvas recipe: `requestAnimationFrame` stops in hidden tabs, main-thread
 * timers are throttled to about once a second, and `canvas.captureStream()` only emits a frame
 * when the page paints. Instead, as call apps do, nothing here depends on the page being rendered:
 *  - `MediaStreamTrackProcessor` delivers camera and screen frames as the devices produce them;
 *  - a Web Worker timer (workers are not throttled in hidden tabs) drives a steady 30 fps;
 *  - each frame is drawn on an `OffscreenCanvas` and written to a `MediaStreamTrackGenerator`.
 *
 * The output is always 1280×720 at 30 fps, even when the shared screen is still or changes size,
 * so the encoder never sees a resolution change and the stall watchdog stays meaningful.
 * Chromium only (Chrome, Edge, Opera); `canComposite()` reports whether it is available.
 */

// Insertable streams for MediaStreamTrack are not in TypeScript's DOM library yet.
interface TrackProcessor {
  readable: ReadableStream<VideoFrame>;
}
interface TrackGenerator extends MediaStreamTrack {
  writable: WritableStream<VideoFrame>;
}
type ProcessorCtor = new (init: {
  track: MediaStreamTrack;
  maxBufferSize?: number;
}) => TrackProcessor;
type GeneratorCtor = new (init: { kind: 'video' }) => TrackGenerator;

const g = globalThis as unknown as {
  MediaStreamTrackProcessor?: ProcessorCtor;
  MediaStreamTrackGenerator?: GeneratorCtor;
};

export const OUT_WIDTH = 1280;
export const OUT_HEIGHT = 720;
const FPS = 30;

export function canComposite(): boolean {
  return (
    typeof g.MediaStreamTrackProcessor === 'function' &&
    typeof g.MediaStreamTrackGenerator === 'function' &&
    typeof OffscreenCanvas !== 'undefined' &&
    typeof VideoFrame !== 'undefined' &&
    typeof Worker !== 'undefined'
  );
}

/** Where the camera sits: a 16:9 box in the bottom-right corner, 22% of the frame wide. */
export function cameraBox(w = OUT_WIDTH, h = OUT_HEIGHT) {
  const margin = Math.round(h * 0.035);
  const bw = Math.round(w * 0.22);
  const bh = Math.round((bw * 9) / 16);
  return { x: w - bw - margin, y: h - bh - margin, w: bw, h: bh };
}

/** Scale (sw×sh) to fit inside (w×h), centred: the screen is never cropped or stretched. */
export function fitRect(sw: number, sh: number, w = OUT_WIDTH, h = OUT_HEIGHT) {
  const s = Math.min(w / sw, h / sh);
  const dw = Math.round(sw * s);
  const dh = Math.round(sh * s);
  return { x: Math.round((w - dw) / 2), y: Math.round((h - dh) / 2), w: dw, h: dh };
}

/** Source rectangle that crops (sw×sh) to the aspect ratio of (bw×bh) around the centre. */
export function coverCrop(sw: number, sh: number, bw: number, bh: number) {
  const s = Math.max(bw / sw, bh / sh);
  const cw = bw / s;
  const ch = bh / s;
  return { x: (sw - cw) / 2, y: (sh - ch) / 2, w: cw, h: ch };
}

// A tiny worker whose only job is a timer the browser will not throttle.
const TICKER = `let t;onmessage=e=>{clearInterval(t);if(e.data>0)t=setInterval(()=>postMessage(0),e.data)}`;

export class ScreenCompositor {
  /** The composed video track: send it, and show it as the preview. */
  readonly track: MediaStreamTrack;

  private latest: { screen: VideoFrame | null; camera: VideoFrame | null } = {
    screen: null,
    camera: null
  };
  private readers: ReadableStreamDefaultReader<VideoFrame>[] = [];
  private writer: WritableStreamDefaultWriter<VideoFrame>;
  private ctx: OffscreenCanvasRenderingContext2D;
  private worker: Worker;
  private workerUrl: string;
  private writing = false;
  private stopped = false;

  constructor(
    screen: MediaStreamTrack,
    private camera: MediaStreamTrack | null
  ) {
    if (!canComposite()) throw new Error('Compositing is not supported in this browser');
    const gen = new g.MediaStreamTrackGenerator!({ kind: 'video' });
    gen.contentHint = 'detail';
    this.track = gen;
    this.writer = gen.writable.getWriter();
    const canvas = new OffscreenCanvas(OUT_WIDTH, OUT_HEIGHT);
    this.ctx = canvas.getContext('2d', { alpha: false })!;

    this.pump(screen, 'screen');
    if (camera) this.pump(camera, 'camera');

    this.workerUrl = URL.createObjectURL(new Blob([TICKER], { type: 'text/javascript' }));
    this.worker = new Worker(this.workerUrl);
    this.worker.onmessage = () => this.draw();
    this.worker.postMessage(Math.round(1000 / FPS));
  }

  /** Keep the newest frame of a source; older ones are released straight away. */
  private pump(track: MediaStreamTrack, key: 'screen' | 'camera') {
    // A clone, so stopping the reader never ends the creator's own camera or screen track.
    const source = track.clone();
    const reader = new g.MediaStreamTrackProcessor!({
      track: source,
      maxBufferSize: 1
    }).readable.getReader();
    this.readers.push(reader);
    void (async () => {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done || !value) break;
          if (this.stopped) {
            value.close();
            break;
          }
          this.latest[key]?.close();
          this.latest[key] = value;
        }
      } catch {
        // The source ended or the reader was cancelled.
      } finally {
        source.stop();
      }
    })();
  }

  private draw() {
    // Skip a tick rather than queue frames if the encoder is behind.
    if (this.stopped || this.writing) return;
    const c = this.ctx;
    c.fillStyle = '#000';
    c.fillRect(0, 0, OUT_WIDTH, OUT_HEIGHT);

    const screen = this.latest.screen;
    if (screen) {
      const r = fitRect(screen.displayWidth, screen.displayHeight);
      c.drawImage(screen, r.x, r.y, r.w, r.h);
    }

    const cam = this.latest.camera;
    // A turned-off camera (track disabled) disappears from the picture instead of a black box.
    if (cam && this.camera?.enabled && this.camera.readyState === 'live') {
      const b = cameraBox();
      const s = coverCrop(cam.displayWidth, cam.displayHeight, b.w, b.h);
      const radius = Math.round(b.h * 0.08);
      c.save();
      c.shadowColor = 'rgba(0,0,0,0.45)';
      c.shadowBlur = 16;
      c.beginPath();
      c.roundRect(b.x, b.y, b.w, b.h, radius);
      c.fill();
      c.restore();
      c.save();
      c.beginPath();
      c.roundRect(b.x, b.y, b.w, b.h, radius);
      c.clip();
      c.drawImage(cam, s.x, s.y, s.w, s.h, b.x, b.y, b.w, b.h);
      c.restore();
    }

    const frame = new VideoFrame(c.canvas, { timestamp: Math.round(performance.now() * 1000) });
    this.writing = true;
    // The generator takes ownership of the frame and closes it once it is consumed.
    this.writer
      .write(frame)
      .catch(() => frame.close())
      .finally(() => {
        this.writing = false;
      });
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    this.worker.terminate();
    URL.revokeObjectURL(this.workerUrl);
    for (const r of this.readers) void r.cancel().catch(() => undefined);
    this.latest.screen?.close();
    this.latest.camera?.close();
    this.latest = { screen: null, camera: null };
    void this.writer.close().catch(() => undefined);
    this.track.stop();
  }
}
