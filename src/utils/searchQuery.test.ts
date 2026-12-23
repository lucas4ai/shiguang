import test from 'node:test';
import assert from 'node:assert/strict';
import { SEARCH_DEBOUNCE_MS, createLatestOnly, debounce } from './searchQuery';

test('SEARCH_DEBOUNCE_MS sits inside the ADR-003 §3.3 window (180–250ms)', () => {
  assert.ok(SEARCH_DEBOUNCE_MS >= 180 && SEARCH_DEBOUNCE_MS <= 250);
});

test('debounce: trailing edge only, resets on each call', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const calls: string[] = [];
  const push = debounce((value: string) => calls.push(value), SEARCH_DEBOUNCE_MS);

  push('a');
  t.mock.timers.tick(150);
  push('b'); // resets the timer
  t.mock.timers.tick(150); // 300ms total since 'a', only 150 since 'b'
  assert.deepEqual(calls, []);
  t.mock.timers.tick(60); // 210ms since 'b'
  assert.deepEqual(calls, ['b']);

  push('c');
  push('d');
  t.mock.timers.tick(SEARCH_DEBOUNCE_MS);
  assert.deepEqual(calls, ['b', 'd']);
});

test('debounce: cancel drops the pending call, flush runs it now', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const calls: number[] = [];
  const push = debounce((n: number) => calls.push(n), SEARCH_DEBOUNCE_MS);

  push(1);
  push.cancel();
  t.mock.timers.tick(SEARCH_DEBOUNCE_MS * 2);
  assert.deepEqual(calls, []);

  push(2);
  push.flush();
  assert.deepEqual(calls, [2]);
  // flushed timer is gone; ticking later must not double-run
  t.mock.timers.tick(SEARCH_DEBOUNCE_MS);
  assert.deepEqual(calls, [2]);
});

test('createLatestOnly: only the newest call resolves, stale ones yield null', async () => {
  const run = createLatestOnly();
  const resolvers: Array<(value: string) => void> = [];
  const task = () =>
    new Promise<string>((resolve) => {
      resolvers.push(resolve);
    });

  const first = run(task);
  const second = run(task);
  const third = run(task);

  // three tasks started, all pending
  assert.equal(resolvers.length, 3);

  // the newest task resolves with its real result
  resolvers[2]!('newest');
  assert.equal(await third, 'newest');

  // late settlement of stale tasks is discarded
  resolvers[0]!('stale-1');
  resolvers[1]!('stale-2');
  assert.equal(await first, null);
  assert.equal(await second, null);

  // a fresh call after everything settled still resolves
  const fourth = run(async () => 'fresh');
  assert.equal(await fourth, 'fresh');
});

test('createLatestOnly: stale rejections are swallowed, current rejections propagate', async () => {
  const run = createLatestOnly();

  const staleFailure = run(() => Promise.reject(new Error('stale boom')));
  void run(async () => 'winner'); // invalidates the stale task immediately

  assert.equal(await staleFailure, null, 'stale rejection must not surface');

  await assert.rejects(
    run(() => Promise.reject(new Error('current boom'))),
    /current boom/,
    'the newest task still reports its own failure'
  );
});
