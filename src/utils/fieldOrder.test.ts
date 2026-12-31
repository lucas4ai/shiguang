import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FIELD_ORDER_STORAGE_KEY,
  LOCKED_FIELD_KEYS,
  clearFieldOrder,
  hasFieldOrder,
  isFieldKeyDraggable,
  mergeFieldOrder,
  moveFieldKey,
  parseFieldOrderMap,
  parseLegacyColumnOrder,
  readFieldOrder,
  readFieldOrderMap,
  readLegacyColumnOrder,
  resolveFieldOrder,
  resolveFieldOrderWithSource,
  stepFieldKey,
  writeFieldOrder,
} from './fieldOrder';

/**
 * Item 133（design.md v3.0 §23.6 / §24.4）字段顺序模型回归：
 * 三级优先级合并 / 未知 key 过滤 / 新字段追加末尾 / 视图级覆盖 spec 级 /
 * 历史 columns 种子 / 默认回退 / 恢复默认删键 / 标题不可拖。
 */

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
    dump: () => Object.fromEntries(map.entries()),
  };
}

test('fieldOrder: parseFieldOrderMap — 损坏 / 非对象回退 {}，过滤非字符串与重复', () => {
  assert.deepEqual(parseFieldOrderMap(null), {});
  assert.deepEqual(parseFieldOrderMap('not-json'), {});
  assert.deepEqual(parseFieldOrderMap('[]'), {});
  assert.deepEqual(parseFieldOrderMap('{"urn:a":["status",1,"status","priority"],"urn:b":[]}'), {
    'urn:a': ['status', 'priority'],
  });
});

test('fieldOrder: write / read / clear — 持久化、多 spec 并存、恢复默认删键', () => {
  const store = memoryStorage();
  writeFieldOrder('urn:a', ['status', 'priority', 'due_at'], store);
  writeFieldOrder('urn:b', ['author'], store);
  assert.deepEqual(readFieldOrder('urn:a', store), ['status', 'priority', 'due_at']);
  assert.deepEqual(readFieldOrder('urn:b', store), ['author']);
  assert.equal(hasFieldOrder('urn:a', store), true);
  const map = readFieldOrderMap(store);
  assert.deepEqual(Object.keys(map).sort(), ['urn:a', 'urn:b']);

  clearFieldOrder('urn:a', store);
  assert.equal(hasFieldOrder('urn:a', store), false);
  assert.deepEqual(readFieldOrder('urn:b', store), ['author'], '其它 spec 顺序保留');
  clearFieldOrder('urn:b', store);
  assert.equal(store.getItem(FIELD_ORDER_STORAGE_KEY), null, '空 map 一并移除存储键');

  // 空数组等价于恢复默认
  writeFieldOrder('urn:c', [], store);
  assert.equal(hasFieldOrder('urn:c', store), false);
});

test('fieldOrder: mergeFieldOrder — 未知 key 丢弃 / 去重 / 新字段追加末尾', () => {
  assert.deepEqual(mergeFieldOrder(['status', 'ghost', 'status', 'priority'], ['title', 'status', 'priority', 'due_at']), [
    'status',
    'priority',
    'title',
    'due_at',
  ]);
  // schema 新增字段（notes）追加末尾
  assert.deepEqual(mergeFieldOrder(['status'], ['title', 'status', 'notes']), ['status', 'title', 'notes']);
  assert.deepEqual(mergeFieldOrder(null, ['a', 'b']), ['a', 'b']);
  assert.deepEqual(mergeFieldOrder(['ghost'], ['a', 'b']), ['a', 'b']);
});

test('fieldOrder: 三级优先级 — view 级 > spec 级（shiguang_field_order_v1） > 历史 columns > schema 默认', () => {
  const urn = 'urn:shiguang:object:todo:1';
  const schemaKeys = ['title', 'status', 'priority', 'due_at', 'notes'];
  const store = memoryStorage({
    [`shiguang_columns_${urn}`]: JSON.stringify({ order: ['due_at', 'status', 'ghost'], hidden: [] }),
  });

  // 无任何偏好 → schema 默认
  assert.deepEqual(resolveFieldOrderWithSource({ schemaKeys, specUrn: urn, storage: store, ignoreLegacy: true }), {
    order: ['title', 'status', 'priority', 'due_at', 'notes'],
    source: 'schema',
  });

  // 历史 columns 种子（只读）→ 未知 ghost 丢弃、缺失字段追加末尾
  assert.deepEqual(resolveFieldOrderWithSource({ schemaKeys, specUrn: urn, storage: store }), {
    order: ['due_at', 'status', 'title', 'priority', 'notes'],
    source: 'legacy',
  });

  // spec 级写入后覆盖历史
  writeFieldOrder(urn, ['priority', 'status'], store);
  assert.deepEqual(resolveFieldOrderWithSource({ schemaKeys, specUrn: urn, storage: store }), {
    order: ['priority', 'status', 'title', 'due_at', 'notes'],
    source: 'spec',
  });

  // view 级覆盖 spec 级
  assert.deepEqual(
    resolveFieldOrderWithSource({ schemaKeys, specUrn: urn, storage: store, viewOrder: ['notes', 'due_at', 'ghost'] }),
    { order: ['notes', 'due_at', 'title', 'status', 'priority'], source: 'view' }
  );
  // 视图级只有未知 key → 视为缺失，继承 spec 级
  assert.deepEqual(resolveFieldOrderWithSource({ schemaKeys, specUrn: urn, storage: store, viewOrder: ['ghost'] }), {
    order: ['priority', 'status', 'title', 'due_at', 'notes'],
    source: 'spec',
  });

  // 恢复默认（删 spec 键）→ 回退历史 columns，再删历史 → schema
  clearFieldOrder(urn, store);
  assert.equal(resolveFieldOrderWithSource({ schemaKeys, specUrn: urn, storage: store }).source, 'legacy');
  assert.deepEqual(resolveFieldOrder({ schemaKeys, specUrn: urn, storage: store }), [
    'due_at',
    'status',
    'title',
    'priority',
    'notes',
  ]);
  const noLegacy = memoryStorage();
  assert.deepEqual(resolveFieldOrder({ schemaKeys, specUrn: urn, storage: noLegacy }), schemaKeys);
});

test('fieldOrder: 历史 column order 解析（对象 / 裸数组 / 损坏）', () => {
  assert.deepEqual(parseLegacyColumnOrder(JSON.stringify({ order: ['a', 'b'], hidden: [] })), ['a', 'b']);
  assert.deepEqual(parseLegacyColumnOrder(JSON.stringify(['a', 'b'])), ['a', 'b']);
  assert.equal(parseLegacyColumnOrder('bad'), null);
  assert.equal(parseLegacyColumnOrder(JSON.stringify({ order: [] })), null);
  const store = memoryStorage({ 'shiguang_columns_urn:x': JSON.stringify({ order: ['b', 'a'] }) });
  assert.deepEqual(readLegacyColumnOrder('urn:x', store), ['b', 'a']);
});

test('fieldOrder: 标题恒首位不可拖（锁定 key）', () => {
  const order = ['title', 'status', 'priority', 'due_at'];
  assert.deepEqual(LOCKED_FIELD_KEYS, ['title']);
  assert.equal(isFieldKeyDraggable('status'), true);
  assert.equal(isFieldKeyDraggable('title'), false);

  // 拖标题无效
  assert.deepEqual(moveFieldKey(order, 'title', 2), order);
  // 其它字段不能越过标题（吸附到最近允许位置 index 1）
  assert.deepEqual(moveFieldKey(order, 'due_at', 0), ['title', 'due_at', 'status', 'priority']);
  // 正常上下移动
  assert.deepEqual(moveFieldKey(order, 'status', 2), ['title', 'priority', 'status', 'due_at']);
  assert.deepEqual(moveFieldKey(order, 'due_at', 1), ['title', 'due_at', 'status', 'priority']);
  assert.deepEqual(stepFieldKey(order, 'status', 1), ['title', 'priority', 'status', 'due_at']);
  assert.deepEqual(stepFieldKey(order, 'status', -1), order);
  // 未知 key / 越界 no-op
  assert.deepEqual(moveFieldKey(order, 'ghost', 1), order);
  assert.deepEqual(moveFieldKey(order, 'status', 99), ['title', 'priority', 'due_at', 'status']);
});
