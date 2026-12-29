import test from 'node:test';
import assert from 'node:assert/strict';
import type { ProcessingRun, RawEntry } from '@shiguang/core';
import {
  INGEST_STORAGE_KEY,
  MAX_INGEST_HISTORY,
  MAX_INGEST_PREVIEW_CHARS,
  createIngestStore,
  describeIngestHistoryTiming,
  describeIngestSummary,
  describeIngestTaskTiming,
  formatIngestDuration,
  isActiveIngestStage,
  makeIngestPreview,
  type IngestStorage,
} from './ingestStore';

function makeStorage(initial: Record<string, string> = {}): IngestStorage & {
  data: Record<string, string>;
} {
  const data: Record<string, string> = { ...initial };
  return {
    data,
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => {
      data[key] = value;
    },
    removeItem: (key) => {
      delete data[key];
    },
  };
}

function makeRaw(id: string, text: string | null): RawEntry {
  return {
    raw_id: id,
    modality: 'text',
    content_text: text,
    blob_ids: [],
    source_device: 'dev',
    source_app: 'shiguang-web',
    captured_at: '2026-12-29T00:00:00.000Z',
    hlc: '0001',
  };
}

function makeRun(
  runId: string,
  rawId: string,
  status: ProcessingRun['status'],
  patch: Partial<ProcessingRun> = {}
): ProcessingRun {
  return {
    run_id: runId,
    raw_id: rawId,
    idempotency_key: `key-${runId}`,
    provider: 'test',
    model_name: 'test',
    prompt_version: 'v1',
    status,
    outputs: [],
    created_at: '2026-12-29T00:00:01.000Z',
    ...patch,
  };
}

test('preview compresses whitespace, truncates and falls back by modality', () => {
  assert.equal(makeIngestPreview('  明天 下午 三点\n开会  '), '明天 下午 三点 开会');
  const long = makeIngestPreview('a'.repeat(100));
  assert.equal(long.length, MAX_INGEST_PREVIEW_CHARS);
  assert.ok(long.endsWith('…'));
  assert.equal(makeIngestPreview('', 'image'), '（图片）');
  assert.equal(makeIngestPreview('   '), '（无文字内容）');
});

test('concurrent tasks: independent stages, completion removes only itself', () => {
  let clock = 1000;
  const store = createIngestStore({ storage: makeStorage(), now: () => clock });
  const a = store.start({ text: '第一条', scopeKind: 'home' });
  clock += 10;
  const b = store.start({ text: '第二条', scopeKind: 'type' });
  clock += 10;
  assert.deepEqual(
    store.getSnapshot().tasks.map((t) => [t.id, t.stage]),
    [
      [a.id, 'saving'],
      [b.id, 'saving'],
    ]
  );

  store.update(a.id, { stage: 'triage', rawId: 'raw_a', runId: 'run_a' });
  store.update(b.id, { stage: 'triage', rawId: 'raw_b' });
  assert.equal(store.getSnapshot().tasks.length, 2);
  assert.equal(store.getSnapshot().tasks.find((t) => t.id === a.id)?.runId, 'run_a');

  store.complete(a.id);
  const remaining = store.getSnapshot().tasks;
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].id, b.id);
  assert.equal(remaining[0].stage, 'triage');
});

test('store survives "page unmount": late subscriber still sees active task and updates', () => {
  const store = createIngestStore({ storage: makeStorage() });
  const task = store.start({ text: '写一条待办' });
  // 模拟首页 capture 卸载：订阅者退订不会清空任何状态。
  const unsubscribeFirstView = store.subscribe(() => undefined);
  unsubscribeFirstView();
  store.update(task.id, { stage: 'triage', rawId: 'raw_1' });

  // 模拟切走再切回：新的订阅者（新挂载的指示条）立刻拿到同一条任务。
  const seen: string[] = [];
  const unsubscribeSecondView = store.subscribe(() => {
    seen.push(store.getSnapshot().tasks[0]?.stage ?? 'empty');
  });
  const snapshot = store.getSnapshot();
  assert.equal(snapshot.tasks.length, 1);
  assert.equal(snapshot.tasks[0].id, task.id);
  assert.equal(snapshot.tasks[0].stage, 'triage');
  assert.equal(snapshot.tasks[0].rawId, 'raw_1');

  store.fail(task.id, 'AI 请求失败');
  assert.deepEqual(seen, ['error']);
  const failed = store.getSnapshot().tasks[0];
  assert.equal(failed.stage, 'error');
  assert.equal(failed.error, 'AI 请求失败');
  assert.equal(failed.retryable, true);
  unsubscribeSecondView();
});

test('fail keeps error retryable only when a raw entry exists; restart clears error', () => {
  const store = createIngestStore({ storage: makeStorage() });
  const withRaw = store.start({ text: '有原件' });
  store.update(withRaw.id, { rawId: 'raw_x' });
  store.fail(withRaw.id, '失败');
  const failed = store.getSnapshot().tasks.find((t) => t.id === withRaw.id)!;
  assert.equal(failed.retryable, true);

  const withoutRaw = store.start({ text: '无原件' });
  store.fail(withoutRaw.id, '保存失败');
  const failedNoRaw = store.getSnapshot().tasks.find((t) => t.id === withoutRaw.id)!;
  assert.equal(failedNoRaw.retryable, false);

  store.restart(withRaw.id);
  const restarted = store.getSnapshot().tasks.find((t) => t.id === withRaw.id)!;
  assert.equal(restarted.stage, 'triage');
  assert.equal(restarted.error, null);
  assert.equal(isActiveIngestStage(restarted.stage), true);

  store.dismiss(withoutRaw.id);
  assert.equal(store.getSnapshot().tasks.some((t) => t.id === withoutRaw.id), false);
});

test('persists active tasks and restores them as interrupted after refresh', () => {
  const storage = makeStorage();
  const before = createIngestStore({ storage, now: () => 5000 });
  const running = before.start({ text: '刷新前正在整理的任务', scopeKind: 'home' });
  before.update(running.id, { stage: 'triage', rawId: 'raw_before', runId: 'run_before' });
  const saving = before.start({ text: '还没来得及保存原件', scopeKind: 'type' });
  before.fail(saving.id, '网络错误', { retryable: false });
  const concurrent = before.start({ text: '第二条并发任务' });
  before.update(concurrent.id, { stage: 'triage', rawId: 'raw_concurrent' });

  const persisted = JSON.parse(storage.data[INGEST_STORAGE_KEY]);
  assert.equal(persisted.tasks.length, 3);

  // 刷新：新 store 从同一份 localStorage 启动 → 活动的转 interrupted 可重试。
  const after = createIngestStore({ storage, now: () => 9000 });
  after.hydrate();
  const tasks = after.getSnapshot().tasks;
  assert.equal(tasks.length, 3);
  const restoredRunning = tasks.find((t) => t.rawId === 'raw_before')!;
  assert.equal(restoredRunning.stage, 'interrupted');
  assert.equal(restoredRunning.rawId, 'raw_before');
  assert.equal(restoredRunning.runId, 'run_before');
  assert.equal(restoredRunning.retryable, true);
  assert.equal(restoredRunning.origin, 'storage');
  assert.match(restoredRunning.error ?? '', /页面刷新/);

  const restoredConcurrent = tasks.find((t) => t.rawId === 'raw_concurrent')!;
  assert.equal(restoredConcurrent.stage, 'interrupted');

  // 无原件的旧失败项保持 error / 不可重试（不是新中断）。
  const restoredNoRaw = tasks.find((t) => t.id === saving.id)!;
  assert.equal(restoredNoRaw.stage, 'error');
  assert.equal(restoredNoRaw.retryable, false);
});

test('refresh: active task without a raw entry becomes interrupted but not retryable', () => {
  const storage = makeStorage();
  const before = createIngestStore({ storage });
  before.start({ text: '还没写完原件就刷新了' });
  const after = createIngestStore({ storage });
  after.hydrate();
  const task = after.getSnapshot().tasks[0];
  assert.equal(task.stage, 'interrupted');
  assert.equal(task.rawId, null);
  assert.equal(task.retryable, false);
});

test('hydrate is idempotent and keeps live session tasks', () => {
  const storage = makeStorage();
  const before = createIngestStore({ storage });
  const stored = before.start({ text: '旧会话' });
  before.update(stored.id, { rawId: 'raw_old' });

  const after = createIngestStore({ storage });
  const live = after.start({ text: '新会话进行中' });
  after.hydrate();
  after.hydrate();
  const tasks = after.getSnapshot().tasks;
  assert.equal(tasks.length, 2);
  assert.equal(tasks.find((t) => t.id === live.id)?.stage, 'saving');
  assert.equal(tasks.find((t) => t.id === stored.id)?.stage, 'interrupted');
});

test('reconcileServerRuns recovers unfinished processing runs from raw_entries + processing_runs', () => {
  const store = createIngestStore({ storage: makeStorage(), now: () => 100 });
  const raw = makeRaw('raw_1', '帮我记一条明天的待办');
  const summary = store.reconcileServerRuns({
    rawEntries: [raw],
    processingRuns: [makeRun('run_1', 'raw_1', 'running')],
  });
  assert.deepEqual(summary, { added: 1, updated: 0, removed: 0 });
  const task = store.getSnapshot().tasks[0];
  assert.equal(task.stage, 'interrupted');
  assert.equal(task.rawId, 'raw_1');
  assert.equal(task.runId, 'run_1');
  assert.equal(task.retryable, true);
  assert.equal(task.preview, '帮我记一条明天的待办');
  assert.equal(task.origin, 'server');

  // 幂等：同 raw 再次对齐不重复添加。
  const again = store.reconcileServerRuns({
    rawEntries: [raw],
    processingRuns: [makeRun('run_1', 'raw_1', 'running')],
  });
  assert.deepEqual(again, { added: 0, updated: 0, removed: 0 });
  assert.equal(store.getSnapshot().tasks.length, 1);
});

test('reconcileServerRuns skips runs live in this session and dedupes against hydrated tasks', () => {
  const storage = makeStorage();
  const before = createIngestStore({ storage });
  const persisted = before.start({ text: '刷新前任务' });
  before.update(persisted.id, { stage: 'triage', rawId: 'raw_1', runId: 'run_1' });

  const store = createIngestStore({ storage, now: () => 200 });
  store.hydrate();
  const summary = store.reconcileServerRuns({
    rawEntries: [makeRaw('raw_1', '刷新前任务')],
    processingRuns: [makeRun('run_1', 'raw_1', 'running')],
  });
  assert.deepEqual(summary, { added: 0, updated: 0, removed: 0 });
  assert.equal(store.getSnapshot().tasks.length, 1);
  assert.equal(store.getSnapshot().tasks[0].stage, 'interrupted');

  // 另一个仍在本次会话里执行的 run 不判中断。
  store.start({ text: '本会话正在跑' });
  store.update(store.getSnapshot().tasks[1].id, { stage: 'triage', rawId: 'raw_live' });
  const liveSummary = store.reconcileServerRuns({
    rawEntries: [makeRaw('raw_live', '本会话正在跑')],
    processingRuns: [makeRun('run_live', 'raw_live', 'pending')],
    liveRunIds: new Set(['run_live']),
  });
  assert.deepEqual(liveSummary, { added: 0, updated: 0, removed: 0 });
});

test('reconcileServerRuns: succeeded removes stale placeholder, failed surfaces retryable error', () => {
  const store = createIngestStore({ storage: makeStorage(), now: () => 300 });
  store.reconcileServerRuns({
    rawEntries: [makeRaw('raw_ok', '已完成'), makeRaw('raw_bad', '失败了')],
    processingRuns: [
      makeRun('run_ok', 'raw_ok', 'running'),
      makeRun('run_bad', 'raw_bad', 'failed', {
        error_message: 'AI 服务不可用',
        created_at: '2026-12-29T00:00:02.000Z',
      }),
    ],
  });
  const tasks = store.getSnapshot().tasks;
  assert.equal(tasks.length, 2);
  const bad = tasks.find((t) => t.rawId === 'raw_bad')!;
  assert.equal(bad.stage, 'error');
  assert.equal(bad.error, 'AI 服务不可用');
  assert.equal(bad.retryable, true);

  // 服务端随后把 raw_ok 的 run 标成 succeeded → 本地中断占位被移除。
  const summary = store.reconcileServerRuns({
    rawEntries: [makeRaw('raw_ok', '已完成')],
    processingRuns: [makeRun('run_ok', 'raw_ok', 'succeeded')],
  });
  assert.equal(summary.removed, 1);
  assert.equal(
    store.getSnapshot().tasks.some((t) => t.rawId === 'raw_ok'),
    false
  );
});

test('task list is capped and persisted payload keeps previews only', () => {
  const storage = makeStorage();
  let clock = 1;
  const store = createIngestStore({ storage, now: () => (clock += 1) });
  const ids: string[] = [];
  for (let i = 0; i < 25; i += 1) {
    ids.push(store.start({ text: `任务 ${i} ${'x'.repeat(60)}` }).id);
  }
  assert.equal(store.getSnapshot().tasks.length, 20);
  assert.equal(store.getSnapshot().tasks.some((t) => t.id === ids[0]), false);
  const persisted = JSON.parse(storage.data[INGEST_STORAGE_KEY]);
  assert.equal(persisted.tasks.length, 20);
  for (const task of persisted.tasks) {
    assert.ok(task.preview.length <= MAX_INGEST_PREVIEW_CHARS);
    assert.equal('text' in task, false);
  }
});

test('describeIngestSummary covers active / problem / mixed / empty states', () => {
  assert.equal(describeIngestSummary(0, 0), null);
  assert.deepEqual(describeIngestSummary(2, 0), { text: '正在整理 2 条…', tone: 'active' });
  assert.deepEqual(describeIngestSummary(0, 1), { text: '1 条未完成整理', tone: 'problem' });
  assert.deepEqual(describeIngestSummary(1, 2), {
    text: '正在整理 1 条…另有 2 条未完成',
    tone: 'active',
  });
});

test('R18: 每条任务记录 queued_at / started_at / finished_at / duration_ms + 失败原因，并写入最近整理历史', () => {
  let clock = 1_000;
  const storage = makeStorage();
  const store = createIngestStore({ storage, now: () => clock });

  const ok = store.start({ text: '完成一条待办' });
  assert.equal(ok.queuedAt, 1_000);
  assert.equal(ok.startedAt, null);
  assert.equal(ok.finishedAt, null);
  assert.equal(ok.durationMs, null);

  clock = 1_500;
  store.begin(ok.id);
  assert.equal(store.getSnapshot().tasks[0].startedAt, 1_500);
  // 进行中：从 started_at 计时「已用 3.0s」。
  assert.equal(
    describeIngestTaskTiming(store.getSnapshot().tasks[0], 4_500),
    '已用 3.0s'
  );

  clock = 13_900;
  store.complete(ok.id);
  assert.equal(store.getSnapshot().tasks.length, 0);
  const doneHistory = store.getSnapshot().history[0];
  assert.equal(doneHistory.status, 'done');
  assert.equal(doneHistory.queuedAt, 1_000);
  assert.equal(doneHistory.startedAt, 1_500);
  assert.equal(doneHistory.finishedAt, 13_900);
  assert.equal(doneHistory.durationMs, 12_400);
  assert.equal(describeIngestHistoryTiming(doneHistory), '整理耗时 12.4s');

  const bad = store.start({ text: '失败一条' });
  clock += 500;
  store.begin(bad.id);
  clock += 8_100;
  store.fail(bad.id, '网络不稳定，已保留原件可重试', { retryable: true });
  const failedTask = store.getSnapshot().tasks.find((t) => t.id === bad.id)!;
  assert.equal(failedTask.stage, 'error');
  assert.equal(failedTask.failureReason, '网络不稳定，已保留原件可重试');
  assert.equal(failedTask.finishedAt, clock);
  assert.equal(failedTask.durationMs, 8_100);
  assert.equal(describeIngestTaskTiming(failedTask), '失败 8.1s');
  const failHistory = store.getSnapshot().history.find((h) => h.taskId === bad.id)!;
  assert.equal(failHistory.status, 'error');
  assert.equal(failHistory.error, '网络不稳定，已保留原件可重试');
  assert.equal(describeIngestHistoryTiming(failHistory), '失败 8.1s');

  // 重试：回到 triage，重置 started_at / finished_at / duration_ms，attempts +1。
  clock += 1;
  store.restart(bad.id);
  const retried = store.getSnapshot().tasks.find((t) => t.id === bad.id)!;
  assert.equal(retried.stage, 'triage');
  assert.equal(retried.error, null);
  assert.equal(retried.failureReason, null);
  assert.equal(retried.startedAt, clock);
  assert.equal(retried.durationMs, null);
  assert.equal(retried.attempts, 1);
});

test('R18: 最近整理历史（含失败耗时）持久化到 localStorage 最近 20 条，刷新后可恢复', () => {
  let clock = 1_000;
  const storage = makeStorage();
  const store = createIngestStore({ storage, now: () => clock });
  for (let i = 0; i < 25; i += 1) {
    const task = store.start({ text: `任务 ${i}` });
    store.begin(task.id);
    clock += 1_000 + i;
    if (i % 5 === 0) store.fail(task.id, `失败 ${i}`, { retryable: true });
    else store.complete(task.id);
  }
  const snapshot = store.getSnapshot();
  assert.equal(snapshot.history.length, MAX_INGEST_HISTORY);
  assert.equal(snapshot.history[snapshot.history.length - 1].preview.includes('24'), true);

  const persisted = JSON.parse(storage.data[INGEST_STORAGE_KEY]);
  assert.equal(persisted.version, 2);
  assert.equal(persisted.history.length, MAX_INGEST_HISTORY);
  assert.ok(persisted.history.every((h: { durationMs: number }) => h.durationMs > 0));
  assert.ok(persisted.history.some((h: { status: string }) => h.status === 'error'));

  // 刷新（新 store 从 localStorage hydrate）：历史恢复且继续保留失败条目与耗时。
  const reloaded = createIngestStore({ storage, now: () => clock });
  reloaded.hydrate();
  const restored = reloaded.getSnapshot().history;
  assert.equal(restored.length, MAX_INGEST_HISTORY);
  // 最后 20 条（i=5..24）里落败的任务：i=5/10/15/20 共 4 条。
  assert.equal(restored.filter((h) => h.status === 'error').length, 4);
  assert.equal(restored[0].durationMs, 1_005);
});

test('R18: formatIngestDuration / describeIngestTaskTiming 文案边界', () => {
  assert.equal(formatIngestDuration(null), '—');
  assert.equal(formatIngestDuration(undefined), '—');
  assert.equal(formatIngestDuration(0), '0.0s');
  assert.equal(formatIngestDuration(12_400), '12.4s');
  assert.equal(formatIngestDuration(65_000), '1m 05s');
  assert.equal(
    describeIngestTaskTiming({ stage: 'error', durationMs: 8_100, startedAt: 0, queuedAt: 0 }),
    '失败 8.1s'
  );
  assert.equal(
    describeIngestTaskTiming({ stage: 'interrupted', durationMs: 4_200, startedAt: 0, queuedAt: 0 }),
    '中断 4.2s'
  );
  // 旧任务 / 刷新中断任务无耗时记录时不再重复状态词（阶段标签已展示）
  assert.equal(
    describeIngestTaskTiming({ stage: 'interrupted', durationMs: null, startedAt: null, queuedAt: 1 }),
    ''
  );
  assert.equal(
    describeIngestTaskTiming({ stage: 'error', durationMs: null, startedAt: null, queuedAt: 1 }),
    ''
  );
  assert.equal(
    describeIngestTaskTiming({ stage: 'triage', durationMs: null, startedAt: 1_000, queuedAt: 500 }, 4_000),
    '已用 3.0s'
  );
  assert.equal(
    describeIngestTaskTiming({ stage: 'triage', durationMs: null, startedAt: null, queuedAt: 1_000 }, 4_000),
    '已用 3.0s'
  );
});
