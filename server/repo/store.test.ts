import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PersistentStore, REPO_COLLECTIONS, resolveDataDir } from './store';

function tempDir(label: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `shiguang-store-${label}-`));
}

const dirs: string[] = [];
function makeDir(label: string): string {
  const dir = tempDir(label);
  dirs.push(dir);
  return dir;
}

test.after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

test('resolveDataDir honors SHIGUANG_DATA_DIR and defaults to ~/.shiguang/data', () => {
  assert.equal(resolveDataDir({ SHIGUANG_DATA_DIR: '/tmp/sg-custom' }), path.resolve('/tmp/sg-custom'));
  const fallback = resolveDataDir({});
  assert.equal(fallback, path.join(os.homedir(), '.shiguang', 'data'));
});

test('put/get/delete/clear operate per collection without crosstalk', () => {
  const store = new PersistentStore({ dataDir: makeDir('crud'), debounceMs: 5 });
  store.put('objects', 'obj_a', { object_id: 'obj_a', payload: { title: 'A' } });
  store.put('meta', 'seeded_v1', true);
  store.put('objects', 'obj_b', { object_id: 'obj_b', payload: { title: 'B' } });

  assert.deepEqual(store.get<{ payload: { title: string } }>('objects', 'obj_a')?.payload, {
    title: 'A',
  });
  assert.equal(store.get('objects', 'missing'), undefined);
  assert.equal(store.get('meta', 'seeded_v1'), true);
  assert.equal(store.getAll('objects').length, 2);
  assert.equal(store.size('objects'), 2);
  assert.equal(store.stats().collections.objects, 2);

  assert.equal(store.delete('objects', 'obj_a'), true);
  assert.equal(store.delete('objects', 'obj_a'), false);
  assert.equal(store.size('objects'), 1);

  store.clear('objects');
  assert.equal(store.size('objects'), 0);
  assert.equal(store.get('meta', 'seeded_v1'), true);
});

test('flush writes one atomic JSON file per dirty collection and reloads', async () => {
  const dir = makeDir('roundtrip');
  const store = new PersistentStore({ dataDir: dir, debounceMs: 5000 });
  store.put('objects', 'obj_1', { object_id: 'obj_1', updated_at: '2026-01-01T00:00:00.000Z' });
  store.put('meta', 'seeded_v1', true);
  await store.flush();

  const files = fs.readdirSync(dir).sort();
  assert.deepEqual(files, ['meta.json', 'objects.json']);
  assert.ok(!files.some((f) => f.endsWith('.tmp')), 'no temp files left behind');

  const parsed = JSON.parse(fs.readFileSync(path.join(dir, 'objects.json'), 'utf8'));
  assert.equal(parsed.version, 1);
  assert.equal(parsed.collection, 'objects');
  assert.equal(parsed.rows.obj_1.object_id, 'obj_1');

  // A fresh store instance (server restart) sees the persisted rows.
  const reloaded = new PersistentStore({ dataDir: dir });
  assert.equal(reloaded.get<{ object_id: string }>('objects', 'obj_1')?.object_id, 'obj_1');
  assert.equal(reloaded.get('meta', 'seeded_v1'), true);
  assert.equal(reloaded.getAll('objects').length, 1);
  await reloaded.close();
  await store.close();
});

test('writes are debounced and land on disk without an explicit flush', async () => {
  const dir = makeDir('debounce');
  const store = new PersistentStore({ dataDir: dir, debounceMs: 5 });
  store.put('raw_entries', 'raw_1', { raw_id: 'raw_1' });
  assert.equal(fs.existsSync(path.join(dir, 'raw_entries.json')), false);
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(fs.existsSync(path.join(dir, 'raw_entries.json')), true);
  const parsed = JSON.parse(fs.readFileSync(path.join(dir, 'raw_entries.json'), 'utf8'));
  assert.equal(parsed.rows.raw_1.raw_id, 'raw_1');
  await store.close();
});

test('flushSync persists dirty collections synchronously (shutdown path)', () => {
  const dir = makeDir('flushsync');
  const store = new PersistentStore({ dataDir: dir, debounceMs: 60_000 });
  store.put('custom_specs', 'urn:shiguang:object:custom:books:1', { spec_urn: 'urn:shiguang:object:custom:books:1' });
  store.flushSync();
  const reloaded = new PersistentStore({ dataDir: dir });
  assert.equal(reloaded.size('custom_specs'), 1);
  // flushSync(all) rewrites every collection (used on hard exit).
  store.clear('custom_specs');
  store.flushSync(true);
  const reloadedAgain = new PersistentStore({ dataDir: dir });
  assert.equal(reloadedAgain.size('custom_specs'), 0);
});

test('a corrupt collection file is quarantined and the store still boots', () => {
  const dir = makeDir('corrupt');
  fs.writeFileSync(path.join(dir, 'objects.json'), '{ not-json', 'utf8');
  const store = new PersistentStore({ dataDir: dir });
  assert.equal(store.size('objects'), 0);
  const quarantined = fs.readdirSync(dir).filter((f) => f.startsWith('objects.json.corrupt-'));
  assert.equal(quarantined.length, 1);
  assert.equal(fs.readFileSync(path.join(dir, quarantined[0]!), 'utf8'), '{ not-json');
  // store stays usable after quarantine
  store.put('objects', 'obj_after', { object_id: 'obj_after' });
  assert.equal(store.size('objects'), 1);
  store.flushSync();
});

test('every repository collection has its own file after flush', async () => {
  const dir = makeDir('all-collections');
  const store = new PersistentStore({ dataDir: dir });
  for (const collection of REPO_COLLECTIONS) {
    store.put(collection, 'k', { id: 'k' });
  }
  await store.flush();
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  assert.deepEqual(
    files,
    [...REPO_COLLECTIONS].map((c) => `${c}.json`).sort()
  );
  await store.close();
});

test('a failed flush keeps pending deltas and the next flush succeeds', async () => {
  const dir = makeDir('flush-fail');
  const store = new PersistentStore({ dataDir: dir, debounceMs: 60_000 });
  store.put('objects', 'obj_fail', { object_id: 'obj_fail' });

  const original = fs.promises.writeFile;
  let failed = false;
  fs.promises.writeFile = (async (...args: Parameters<typeof fs.promises.writeFile>) => {
    if (!failed) {
      failed = true;
      throw new Error('disk full');
    }
    return original.apply(fs.promises, args);
  }) as typeof fs.promises.writeFile;
  try {
    await assert.rejects(() => store.flush(), /disk full/);
  } finally {
    fs.promises.writeFile = original;
  }

  // The dirty delta survived the failure and lands on the retry.
  await store.flush();
  const reloaded = new PersistentStore({ dataDir: dir });
  assert.equal(
    reloaded.get<{ object_id: string }>('objects', 'obj_fail')?.object_id,
    'obj_fail'
  );
  await reloaded.close();
  await store.close();
});

test('WAL append failure retains the delta and retries cleanly', async () => {
  const dir = makeDir('wal-fail');
  const store = new PersistentStore({ dataDir: dir, debounceMs: 60_000 });
  for (let i = 0; i < 100; i += 1) store.put('objects', `obj_${i}`, { n: i });

  const original = fs.promises.appendFile;
  let failed = false;
  fs.promises.appendFile = (async (...args: Parameters<typeof fs.promises.appendFile>) => {
    if (!failed) {
      failed = true;
      throw new Error('append boom');
    }
    return original.apply(fs.promises, args);
  }) as typeof fs.promises.appendFile;
  try {
    await assert.rejects(() => store.flush(), /append boom/);
  } finally {
    fs.promises.appendFile = original;
  }

  await store.flush();
  const reloaded = new PersistentStore({ dataDir: dir });
  assert.equal(reloaded.size('objects'), 100);
  assert.equal(reloaded.get<{ n: number }>('objects', 'obj_99')?.n, 99);
  await reloaded.close();
  await store.close();
});

test('large collections use WAL deltas, quarantine corrupt lines, and compact after the threshold', async () => {
  const dir = makeDir('wal-compact');
  const store = new PersistentStore({
    dataDir: dir,
    debounceMs: 60_000,
    walCompactOps: 150,
  });
  for (let i = 0; i < 100; i += 1) store.put('objects', `obj_${i}`, { n: i });
  await store.flush();
  const walPath = path.join(dir, 'objects.wal.ndjson');
  assert.ok(fs.existsSync(walPath), 'large collection flushes to its WAL');
  assert.equal(fs.existsSync(path.join(dir, 'objects.json')), false);

  // Simulate a crash-truncated trailing line, then reload.
  fs.appendFileSync(walPath, '{"op":"put","key":"broken"\n', 'utf8');
  const reloaded = new PersistentStore({ dataDir: dir });
  assert.equal(reloaded.size('objects'), 100);
  assert.ok(
    fs.readdirSync(dir).some((f) => f.startsWith('objects.wal.ndjson.corrupt-')),
    'corrupt WAL line is quarantined'
  );
  await reloaded.close();

  // 100 more ops cross the 150-op threshold -> snapshot + WAL removed.
  for (let i = 0; i < 100; i += 1) store.put('objects', `obj_${i}`, { n: i, v: 2 });
  await store.flush();
  assert.ok(fs.existsSync(path.join(dir, 'objects.json')), 'compaction writes snapshot');
  assert.equal(fs.existsSync(walPath), false, 'compaction clears WAL');
  const reloadedAgain = new PersistentStore({ dataDir: dir });
  assert.equal(reloadedAgain.get<{ v: number }>('objects', 'obj_50')?.v, 2);
  await reloadedAgain.close();
  await store.close();
});
