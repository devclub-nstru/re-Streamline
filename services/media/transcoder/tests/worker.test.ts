import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createWorker, type LadderState, type RunningProcess } from '../src/worker.ts';

function harness(
  opts: {
    maxJobs?: number;
    height?: number;
    probeFails?: boolean;
    resume?: boolean;
    resolve?: () => Promise<void>;
  } = {}
) {
  let clock = 0;
  let paths: { name: string; ready: boolean }[] = [];
  const spawned: {
    username: string;
    renditions: string[];
    exit: (code: number) => void;
    stopped: boolean;
    append: boolean;
  }[] = [];
  const prepared: { username: string; keep: boolean }[] = [];
  const calls: string[] = [];
  const running: { username: string; fresh: boolean }[] = [];
  const states = new Map<string, LadderState>();
  const playable = new Set<string>();
  const removed: string[] = [];

  const worker = createWorker({
    listPaths: async () => paths,
    probe: async () => {
      if (opts.probeFails) throw new Error('probe failed');
      return { height: opts.height ?? 720, hasVideo: true, hasAudio: true, frameRate: 30 };
    },
    spawnLadder: (username, renditions, _audio, _fps, append) => {
      let exit!: (code: number) => void;
      const exited = new Promise<number | null>((r) => (exit = r));
      const entry = {
        username,
        renditions: renditions.map((r) => r.name),
        exit,
        stopped: false,
        append: !!append
      };
      spawned.push(entry);
      const proc: RunningProcess = { exited, stop: () => (entry.stopped = true) };
      return proc;
    },
    isPlayable: async (u) => playable.has(u),
    prepareDir: async (u, keep) => {
      calls.push(`prepare:${u}`);
      prepared.push({ username: u, keep: !!keep });
    },
    resolveFolder: async (u) => {
      calls.push(`resolve:${u}`);
      await opts.resolve?.();
    },
    ...(opts.resume === undefined ? {} : { canResume: async () => opts.resume! }),
    onRunning: async (u, _r, _e, fresh) => void running.push({ username: u, fresh }),
    removeDir: async (u) => void removed.push(u),
    publishState: async (u, s) => void states.set(u, s),
    clearState: async (u) => void states.delete(u),
    maxJobs: opts.maxJobs ?? 4,
    now: () => clock,
    cleanupDelayMs: 0
  });

  const tick = async () => {
    await worker.reconcile();
    await new Promise((r) => setImmediate(r)); // let async job starts settle
    await new Promise((r) => setImmediate(r));
  };
  return {
    worker,
    tick,
    spawned,
    states,
    playable,
    removed,
    prepared,
    running,
    calls,
    setPaths: (p: typeof paths) => (paths = p),
    advance: (ms: number) => (clock += ms)
  };
}

const live = (u: string, ready = true) => ({ name: `live/${u}`, ready });

describe('transcoder worker', () => {
  it('starts one ladder per ready live path and ignores other paths', async () => {
    const h = harness();
    h.setPaths([live('alice'), live('bob', false), { name: 'other/x', ready: true }]);
    await h.tick();
    assert.deepEqual(
      h.spawned.map((s) => s.username),
      ['alice']
    );
    assert.deepEqual(h.spawned[0].renditions, ['720p', '480p', '360p']);
    await h.tick();
    assert.equal(h.spawned.length, 1, 'no duplicate job on the next reconcile');
  });

  it('respects the source height (no upscaling)', async () => {
    const h = harness({ height: 480 });
    h.setPaths([live('alice')]);
    await h.tick();
    assert.deepEqual(h.spawned[0].renditions, ['480p', '360p']);
  });

  it('publishes ladder state only once playlists are playable', async () => {
    const h = harness();
    h.setPaths([live('alice')]);
    await h.tick();
    await h.tick();
    assert.equal(h.states.has('alice'), false);
    h.playable.add('alice');
    await h.tick();
    assert.deepEqual(
      h.states.get('alice')?.renditions.map((r) => r.name),
      ['720p', '480p', '360p']
    );
  });

  it('stops the ladder, clears state and cleans files when the stream goes offline', async () => {
    const h = harness();
    h.setPaths([live('alice')]);
    h.playable.add('alice');
    await h.tick();
    await h.tick();
    assert.ok(h.states.has('alice'));
    h.setPaths([]);
    await h.tick();
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(h.spawned[0].stopped, true);
    assert.equal(h.states.has('alice'), false);
    assert.deepEqual(h.removed, ['alice']);
    assert.equal(h.worker.snapshot().length, 0);
  });

  it('restarts a crashed ladder with exponential backoff', async () => {
    const h = harness();
    h.setPaths([live('alice')]);
    await h.tick();
    h.spawned[0].exit(1);
    await h.tick();
    assert.equal(h.spawned.length, 1, 'waits before retrying');
    h.advance(2000);
    await h.tick();
    assert.equal(h.spawned.length, 2, 'retried after 2s');
    h.spawned[1].exit(1);
    await h.tick();
    h.advance(2000);
    await h.tick();
    assert.equal(h.spawned.length, 2, 'second retry waits 4s');
    h.advance(2000);
    await h.tick();
    assert.equal(h.spawned.length, 3);
  });

  it('cleans files when ffmpeg exits before the stream goes offline', async () => {
    const h = harness();
    h.setPaths([live('alice')]);
    await h.tick();
    h.spawned[0].exit(0); // source ended, ffmpeg exits on its own
    await h.tick();
    h.setPaths([]);
    await h.tick();
    await new Promise((r) => setTimeout(r, 5));
    assert.deepEqual(h.removed, ['alice']);
  });

  it('caps concurrent ladders at maxJobs', async () => {
    const h = harness({ maxJobs: 2 });
    h.setPaths([live('aaa'), live('bbb'), live('ccc')]);
    await h.tick();
    assert.equal(h.spawned.length, 2);
    h.setPaths([live('bbb'), live('ccc')]); // aaa ends, frees a slot
    await h.tick();
    await h.tick();
    assert.deepEqual(
      h.worker
        .snapshot()
        .map((s) => s.username)
        .sort(),
      ['bbb', 'ccc']
    );
  });

  it('backs off when probing fails', async () => {
    const h = harness({ probeFails: true });
    h.setPaths([live('alice')]);
    await h.tick();
    assert.equal(h.spawned.length, 0);
    assert.equal(h.worker.snapshot().length, 0);
  });

  it('continues the live folder when the same broadcast restarts, and wipes it otherwise', async () => {
    const kept = harness({ resume: true });
    kept.setPaths([live('ana')]);
    await kept.tick();
    assert.deepEqual(kept.prepared, [{ username: 'ana', keep: true }]);
    assert.equal(kept.spawned[0].append, true);
    await kept.tick(); // running: the recorder is told the run is a continuation
    assert.equal(kept.running.at(-1)?.fresh, false);

    const wiped = harness({ resume: false });
    wiped.setPaths([live('ben')]);
    await wiped.tick();
    assert.deepEqual(wiped.prepared, [{ username: 'ben', keep: false }]);
    assert.equal(wiped.spawned[0].append, false);
    await wiped.tick();
    assert.equal(wiped.running.at(-1)?.fresh, true);
  });

  it("resolves the broadcast's own live folder before preparing it; retries if it cannot", async () => {
    const ok = harness();
    ok.setPaths([live('ana')]);
    await ok.tick();
    assert.deepEqual(ok.calls.slice(0, 2), ['resolve:ana', 'prepare:ana']);

    let fail = true;
    const h = harness({
      resolve: async () => {
        if (fail) throw new Error('API down');
      }
    });
    h.setPaths([live('ben')]);
    await h.tick();
    assert.equal(h.spawned.length, 0, 'no ladder without a folder');
    fail = false;
    h.advance(2500); // past the first backoff
    await h.tick();
    assert.equal(h.spawned.length, 1);
  });
});
