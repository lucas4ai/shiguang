import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SPEC_URNS,
  cropPayloadForWrite,
  cropPayloadToSpec,
  getSpec,
  registerSpec,
  unregisterSpec,
  validateCustomSpecRow,
  validateImportBundle,
} from './index';

function makeObject(specUrn = SPEC_URNS.TODO, payload: Record<string, unknown> = { title: 'x', status: 'open' }) {
  const now = '2026-12-24T00:00:00.000Z';
  return {
    object_id: `obj_${Math.random().toString(36).slice(2, 8)}`,
    spec_urn: specUrn,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: now,
    updated_at: now,
  };
}

function makeLegalBundle() {
  return {
    format: 'shiguang-export-v1',
    exported_at: '2026-12-24T00:00:00.000Z',
    device_id: 'dev_test',
    raw_entries: [],
    blobs: [],
    processing_runs: [],
    objects: [makeObject()],
    relations: [],
    sync_ops: [],
    snapshots: [],
  };
}

function makeLegalCustomSpec() {
  return {
    spec_urn: 'urn:shiguang:object:custom:books:1',
    schema_version: '1.0.0',
    title: '书单',
    description: '用户自定义对象：书单',
    payload_schema: {
      type: 'object',
      required: ['title'],
      properties: {
        title: { type: 'string', title: '标题' },
        author: { type: 'string', title: '作者' },
        rating: { type: 'number', format: 'money', minimum: 0, title: '评分' },
      },
      additionalProperties: true,
    },
    actions: [{ name: 'edit', label: '编辑字段', mode: 'sync', permission: 'local_write' }],
    search_index: {
      title_field: 'title',
      body_fields: ['author'],
      facet_fields: ['rating'],
    },
    merge_rules: { title: 'lww', author: 'lww', rating: 'lww' },
  };
}

test('validateImportBundle accepts a legal bundle', () => {
  const result = validateImportBundle(makeLegalBundle());
  assert.equal(result.ok, true, JSON.stringify(result.issues));
});

test('validateImportBundle accepts legal custom_specs rows', () => {
  const bundle = { ...makeLegalBundle(), custom_specs: [makeLegalCustomSpec()] };
  const result = validateImportBundle(bundle, {
    builtinUrns: [SPEC_URNS.TODO, SPEC_URNS.NOTE],
  });
  assert.equal(result.ok, true, JSON.stringify(result.issues));
});

test('validateImportBundle rejects a malformed bundle (all contract rules)', () => {
  const base = makeLegalBundle() as Record<string, unknown>;
  const bad: Record<string, unknown> = {
    ...base,
    format: 'nope',
    objects: [],
  };
  const empty = validateImportBundle(bad);
  assert.equal(empty.ok, false);
  assert.ok(empty.issues.some((i) => i.path === 'format'));
  assert.ok(empty.issues.some((i) => i.path === 'objects' && /空/.test(i.message)));

  const badObject = {
    ...base,
    objects: [
      { object_id: '', spec_urn: 'not-a-urn', payload: {}, created_at: '', updated_at: '' },
      makeObject(SPEC_URNS.TODO, { title: '缺 status' }),
    ],
  };
  const result = validateImportBundle(badObject);
  assert.equal(result.ok, false);
  assert.ok(result.issues.some((i) => i.path === 'objects[0].object_id'));
  assert.ok(result.issues.some((i) => i.path === 'objects[0].spec_urn'));
  assert.ok(result.issues.some((i) => i.path === 'objects[1].payload' && /status/.test(i.message)));

  const notBundle = validateImportBundle('hello');
  assert.equal(notBundle.ok, false);

  const badCustom = {
    ...base,
    custom_specs: [{ spec_urn: 'urn:shiguang:object:todo:1' }],
  };
  const customResult = validateImportBundle(badCustom, { builtinUrns: [SPEC_URNS.TODO] });
  assert.equal(customResult.ok, false);
  assert.ok(customResult.issues.some((i) => i.path === 'custom_specs[0]'));
});

test('validateCustomSpecRow enforces the ADR-005 §4.1 gate', () => {
  const builtinUrns = [SPEC_URNS.TODO, SPEC_URNS.NOTE, SPEC_URNS.BILL];
  assert.equal(validateCustomSpecRow(makeLegalCustomSpec(), builtinUrns).valid, true);

  // URN shape
  const badUrn = { ...makeLegalCustomSpec(), spec_urn: 'urn:shiguang:object:books:1' };
  assert.equal(validateCustomSpecRow(badUrn, builtinUrns).valid, false);
  // 冒用内置 URN：形状合法的 custom URN 出现在内置清单中时拒绝。
  const builtin = {
    ...makeLegalCustomSpec(),
    spec_urn: 'urn:shiguang:object:custom:builtin-alias:1',
  };
  const builtinResult = validateCustomSpecRow(builtin, [
    ...builtinUrns,
    'urn:shiguang:object:custom:builtin-alias:1',
  ]);
  assert.equal(builtinResult.valid, false);
  assert.match(builtinResult.reason ?? '', /内置/);
  // 标题长度
  const longTitle = { ...makeLegalCustomSpec(), title: '长'.repeat(41) };
  assert.equal(validateCustomSpecRow(longTitle, builtinUrns).valid, false);
  // merge_rules 覆盖
  const missingMerge = makeLegalCustomSpec() as Record<string, unknown>;
  missingMerge.merge_rules = { title: 'lww', author: 'lww' };
  const missingResult = validateCustomSpecRow(missingMerge, builtinUrns);
  assert.equal(missingResult.valid, false);
  assert.match(missingResult.reason ?? '', /rating/);
  // 字段数上限 32
  const tooMany = makeLegalCustomSpec() as Record<string, unknown>;
  const props: Record<string, unknown> = { title: { type: 'string' } };
  for (let i = 0; i < 32; i += 1) props[`f${i}`] = { type: 'string' };
  tooMany.payload_schema = {
    type: 'object',
    required: ['title'],
    properties: props,
    additionalProperties: true,
  };
  tooMany.merge_rules = Object.fromEntries(Object.keys(props).map((k) => [k, 'lww']));
  const tooManyResult = validateCustomSpecRow(tooMany, builtinUrns);
  assert.equal(tooManyResult.valid, false);
  assert.match(tooManyResult.reason ?? '', /32/);
  // 非对象输入
  assert.equal(validateCustomSpecRow(null).valid, false);
});

// ---------------------------------------------------------------------------
// cropPayloadToSpec (P0-5)：按已注册 spec 的 properties 白名单裁剪 AI 注入字段。
// ---------------------------------------------------------------------------

test('cropPayloadToSpec drops unknown fields injected into a built-in spec', () => {
  const result = cropPayloadToSpec(SPEC_URNS.NOTE, {
    title: 'WAL 机制',
    content: '正文',
    due_at: '2027-01-01',
    status: 'open', // note 有 status（draft/writing/done/archived），保留
    priority: 'normal',
  });
  assert.deepEqual(result.dropped.sort(), ['due_at', 'priority']);
  assert.deepEqual(Object.keys(result.payload).sort(), ['content', 'status', 'title']);
  assert.equal(result.payload.title, 'WAL 机制');
});

test('cropPayloadToSpec drops todo-shaped fields from a custom object payload', () => {
  const urn = 'urn:shiguang:object:custom:booklist:1';
  const customSpec = {
    spec_urn: urn,
    schema_version: '1.0.0',
    title: '书单',
    description: '读书记录',
    payload_schema: {
      type: 'object',
      required: ['title'],
      properties: {
        title: { type: 'string' },
        author: { type: 'string' },
        rating: { type: 'number' },
      },
      additionalProperties: true,
    },
    actions: [],
    search_index: { title_field: 'title', body_fields: ['author'], facet_fields: ['rating'] },
    merge_rules: { title: 'lww', author: 'lww', rating: 'lww' },
  };
  assert.equal(validateCustomSpecRow(customSpec, Object.values(SPEC_URNS)).valid, true);
  registerSpec(customSpec as never);
  try {
    const injected = {
      title: '设计数据密集型应用',
      author: 'Martin Kleppmann',
      rating: 5,
      status: 'open',
      priority: 'normal',
      started_at: '2026-12-26T14:52:02+08:00',
      due_at: null,
      reminder_at: null,
      notes: '评分 5',
    };
    const result = cropPayloadToSpec(urn, injected);
    assert.deepEqual(Object.keys(result.payload).sort(), ['author', 'rating', 'title']);
    assert.deepEqual(
      result.dropped.sort(),
      ['due_at', 'notes', 'priority', 'reminder_at', 'started_at', 'status']
    );
    // 原对象不被修改（纯函数）。
    assert.equal(Object.keys(injected).length, 9);
  } finally {
    unregisterSpec(urn);
  }
});

test('cropPayloadToSpec passes unknown specs through untouched', () => {
  const payload = { title: 'x', anything: 1, nested: { a: 1 } };
  const result = cropPayloadToSpec('urn:shiguang:object:custom:unknown:1', payload);
  assert.deepEqual(result.payload, payload);
  assert.deepEqual(result.dropped, []);
});

// ---------------------------------------------------------------------------
// cropPayloadForWrite (D-4)：写入兑底裁剪 — 未注册 spec 不再原样放行。
// ---------------------------------------------------------------------------

test('cropPayloadForWrite keeps registered-spec behavior identical to cropPayloadToSpec', () => {
  const injected = {
    title: '设计数据密集型应用',
    author: 'Martin Kleppmann',
    rating: 5,
    status: 'completed',
    started_at: '2026-12-26T14:52:02+08:00',
  };
  const registered = cropPayloadForWrite(SPEC_URNS.NOTE, injected);
  const plain = cropPayloadToSpec(SPEC_URNS.NOTE, injected);
  assert.deepEqual(registered.payload, plain.payload);
  assert.deepEqual(registered.dropped, plain.dropped);
  assert.equal(registered.unregisteredFallback, undefined);
});

test('cropPayloadForWrite: 未注册 spec 回退保留 title + 未知字段丢弃 + 标记不静默', () => {
  // 模拟启动时序：custom spec 尚未注册（registry 里没有这个 URN）。
  const urn = 'urn:shiguang:object:custom:qa-timing:1';
  assert.equal(getSpec(urn), undefined);
  const injected = {
    title: '设计数据密集型应用',
    author: 'Martin Kleppmann',
    rating: 5,
    status: 'completed',
    priority: 'normal',
    started_at: '2026-12-27T00:05:20+08:00',
    due_at: null,
    reminder_at: null,
    tags: ['读书'],
    notes: '评分 5',
  };
  const result = cropPayloadForWrite(urn, injected);
  // 只保留 title。
  assert.deepEqual(result.payload, { title: '设计数据密集型应用' });
  assert.deepEqual(
    result.dropped.sort(),
    ['author', 'due_at', 'notes', 'priority', 'rating', 'reminder_at', 'started_at', 'status', 'tags'].sort()
  );
  // unregisteredFallback 标记：调用方必须据此记 correction（不静默）。
  assert.equal(result.unregisteredFallback, true);
  // 纯函数：入参不变。
  assert.equal(Object.keys(injected).length, 10);
  // title 缺失 / 非字符串时 payload 为空对象，但仍标记兜底。
  const noTitle = cropPayloadForWrite(urn, { author: 'x', rating: 3 });
  assert.deepEqual(noTitle.payload, {});
  assert.deepEqual(noTitle.dropped.sort(), ['author', 'rating']);
  assert.equal(noTitle.unregisteredFallback, true);
  const nonStringTitle = cropPayloadForWrite(urn, { title: 42, author: 'x' });
  assert.deepEqual(nonStringTitle.payload, {});
  assert.deepEqual(nonStringTitle.dropped.sort(), ['author', 'title']);
});

test('cropPayloadForWrite: 注册完成后同一 URN 走白名单裁剪（时序自愈）', () => {
  const urn = 'urn:shiguang:object:custom:qa-timing2:1';
  const customSpec = {
    spec_urn: urn,
    schema_version: '1.0.0',
    title: '书单',
    description: '读书记录',
    payload_schema: {
      type: 'object',
      required: ['title'],
      properties: {
        title: { type: 'string' },
        author: { type: 'string' },
        rating: { type: 'number' },
      },
      additionalProperties: true,
    },
    actions: [],
    search_index: { title_field: 'title', body_fields: ['author'], facet_fields: ['rating'] },
    merge_rules: { title: 'lww', author: 'lww', rating: 'lww' },
  };
  registerSpec(customSpec as never);
  try {
    const result = cropPayloadForWrite(urn, {
      title: 'DDIA',
      author: 'Martin Kleppmann',
      rating: 5,
      status: 'completed',
    });
    assert.deepEqual(result.payload, { title: 'DDIA', author: 'Martin Kleppmann', rating: 5 });
    assert.deepEqual(result.dropped, ['status']);
    assert.equal(result.unregisteredFallback, undefined);
  } finally {
    unregisterSpec(urn);
  }
});
