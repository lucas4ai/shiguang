import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_DERIVED_FIELD_KEYS,
  VIEWS_V1_META_KEY,
  mergeMigratedViews,
  migrateViewsV1ToV2,
  readViewsV2,
  type MetaRepositoryLike,
} from './viewConfigMigration';
import { VIEWS_V2_META_KEY } from './viewConfig';

/**
 * Item 133（architecture-v3 §4.2 / design.md §24.4）迁移算法回归：
 * grid → table、字段派生过滤、v1 键保留、内置默认视图保留原 id、
 * 读路径 data_views_v2 → appflowy_views_v1 → 迁移 → 写回 v2。
 */

const URN = 'urn:shiguang:object:todo:1';
const KNOWN = ['title', 'status', 'priority', 'due_at', 'notes', 'overdue'];

test('viewConfigMigration: v1 map 形态 → v2 — grid→table / 排序 ≤3 / 筛选 + 搜索 / settings 映射 / 派生剔除', () => {
  const v1 = {
    version: 1,
    views: {
      [URN]: [
        {
          id: 'af_custom_1',
          name: '我的网格',
          type: 'grid',
          sorts: [
            { id: 's1', field: 'status', direction: 'desc' },
            { id: 's2', field: 'priority', direction: 'asc' },
            { id: 's3', field: 'due_at', direction: 'asc' },
            { id: 's4', field: 'notes', direction: 'asc' },
          ],
          filters: [
            { id: 'c1', field: 'status', op: 'eq', value: 'open' },
            { id: 'c2', field: 'overdue', op: 'overdue', value: '' },
          ],
          combinator: 'or',
          search: '  bug ',
          settings: {
            fieldOrder: ['status', 'overdue', 'ghost', 'priority', 'title'],
            hiddenFields: ['notes', 'overdue', 'title'],
            groupBy: 'status',
            dateField: 'due_at',
            cardSize: 'compact',
          },
        },
      ],
    },
  };
  const state = migrateViewsV1ToV2(v1, { knownFields: { [URN]: KNOWN } });
  assert.equal(state.version, 2);
  const view = state.views[URN][0];
  assert.equal(view.id, 'af_custom_1', '原 id（af_ 前缀）保留');
  assert.equal(view.name, '我的网格');
  assert.equal(view.type, 'table', 'grid 归一 table');
  assert.equal(view.schemaUrn, URN);
  assert.deepEqual(view.sort, [
    { field: 'status', direction: 'desc' },
    { field: 'priority', direction: 'asc' },
    { field: 'due_at', direction: 'asc' },
  ]);
  assert.equal(view.filter?.combinator, 'or');
  assert.equal(view.filter?.query, 'bug');
  assert.equal(view.filter?.conditions.length, 2, 'filter 条件保留（overdue 可作筛选）');
  assert.deepEqual(view.fields.order, ['status', 'priority', 'title'], '派生 overdue + 未知 ghost 剔除');
  assert.deepEqual(view.fields.hidden, ['notes'], '派生剔除且 title 不隐藏');
  assert.deepEqual(view.fields.widths, {});
  assert.equal(view.groupBy, 'status');
  assert.equal(view.dateField, 'due_at');
  assert.equal(view.cardSize, 's', 'v1 compact → v2 s');
  assert.equal(view.density, 'default');
  assert.equal(view.manualOrder, undefined);
  assert.equal(view.pageSize, 60);
  assert.deepEqual(DEFAULT_DERIVED_FIELD_KEYS, ['overdue']);
});

test('viewConfigMigration: 字段顺序缺失时由历史 shiguang_columns_<urn>.order 种子；内置默认视图保留原 id', () => {
  const v1 = {
    version: 1,
    views: {
      [URN]: [
        { id: 'table', name: '表格', type: 'table', settings: { hiddenFields: [] } },
        { id: 'board', name: '看板', type: 'board', settings: { groupBy: 'status', cardSize: 'comfortable' } },
        { id: 'af_2', name: '列表', type: 'list', settings: { fieldOrder: ['priority', 'status'] } },
      ],
    },
  };
  const state = migrateViewsV1ToV2(v1, {
    legacyColumns: { [URN]: ['due_at', 'overdue', 'status'] },
    knownFields: { [URN]: KNOWN },
  });
  const list = state.views[URN];
  assert.deepEqual(list.map((v) => v.id), ['table', 'board', 'af_2'], '内置默认视图 id 原样保留');
  assert.deepEqual(list[0].fields.order, ['due_at', 'status'], '历史 columns 种子（派生过滤）');
  assert.equal(list[0].type, 'table');
  assert.equal(list[1].type, 'board');
  assert.equal(list[1].groupBy, 'status');
  assert.equal(list[1].cardSize, 'm');
  assert.deepEqual(list[2].fields.order, ['priority', 'status'], '视图自带 fieldOrder 优先于种子');
});

test('viewConfigMigration: 数组形态 v1（architecture §4.2 伪代码）与 v2 幂等', () => {
  const arrayV1 = {
    views: [
      {
        id: 'af_x',
        name: '画廊',
        type: 'gallery',
        schemaUrn: URN,
        settings: { fieldOrder: ['notes', 'title'], cardSize: 'comfortable' },
      },
    ],
  };
  const state = migrateViewsV1ToV2(arrayV1);
  assert.equal(state.views[URN][0].type, 'gallery');
  assert.equal(state.views[URN][0].cardSize, 'm');
  assert.deepEqual(state.views[URN][0].fields.order, ['notes', 'title']);

  // 幂等：已是 v2 结构原样归一化
  const again = migrateViewsV1ToV2(state);
  assert.deepEqual(again, state);
  // 空 / 损坏输入 → 空状态
  assert.deepEqual(migrateViewsV1ToV2(null), { version: 2, views: {} });
  assert.deepEqual(migrateViewsV1ToV2({ version: 1, views: { [URN]: [] } }), { version: 2, views: {} });
});

test('viewConfigMigration: mergeMigratedViews 幂等合并（同 id 不覆盖）', () => {
  const existing = migrateViewsV1ToV2({
    version: 1,
    views: { [URN]: [{ id: 'af_1', name: '旧', type: 'table' }] },
  });
  const extra = migrateViewsV1ToV2({
    version: 1,
    views: { [URN]: [{ id: 'af_1', name: '重复', type: 'board' }, { id: 'af_2', name: '新增', type: 'list' }] },
  });
  const merged = mergeMigratedViews(existing, extra);
  assert.deepEqual(merged.views[URN].map((v) => v.id), ['af_1', 'af_2']);
  assert.equal(merged.views[URN][0].name, '旧');
});

test('viewConfigMigration: readViewsV2 读路径 — v2 优先；缺失时读 v1 → 迁移 → 写回 v2，v1 键保留', async () => {
  const store = new Map<string, unknown>();
  const calls: { op: string; key: string }[] = [];
  const repo: MetaRepositoryLike = {
    getMeta: async <T,>(key: string) => {
      calls.push({ op: 'get', key });
      return (store.get(key) ?? null) as T | null;
    },
    setMeta: async (key: string, value: unknown) => {
      calls.push({ op: 'set', key });
      store.set(key, value);
    },
  };
  store.set(VIEWS_V1_META_KEY, {
    version: 1,
    views: {
      [URN]: [
        { id: 'af_1', name: '网格', type: 'grid', settings: { fieldOrder: ['status', 'overdue'], hiddenFields: [] } },
        { id: 'table', name: '表格', type: 'table', settings: {} },
      ],
    },
  });

  const first = await readViewsV2(repo, { knownFields: { [URN]: KNOWN } });
  assert.equal(first.source, 'v1');
  assert.equal(first.migrated, true);
  assert.equal(first.persisted, true);
  assert.equal(first.state.version, 2);
  assert.deepEqual(first.state.views[URN].map((v) => v.type), ['table', 'table']);
  assert.equal(first.state.views[URN][1].id, 'table', '内置 id 保留');
  assert.deepEqual(calls.map((c) => `${c.op}:${c.key}`), [
    `get:${VIEWS_V2_META_KEY}`,
    `get:${VIEWS_V1_META_KEY}`,
    `set:${VIEWS_V2_META_KEY}`,
  ]);
  assert.ok(store.has(VIEWS_V1_META_KEY), 'v1 键保留不删（回滚用）');
  assert.equal((store.get(VIEWS_V2_META_KEY) as { version: number }).version, 2);

  calls.length = 0;
  const second = await readViewsV2(repo);
  assert.equal(second.source, 'v2');
  assert.equal(second.migrated, false);
  assert.equal(second.persisted, false);
  assert.deepEqual(calls.map((c) => `${c.op}:${c.key}`), [`get:${VIEWS_V2_META_KEY}`]);
});

test('viewConfigMigration: readViewsV2 — 空 v1 不写 v2；setMeta 失败不影响内存结果', async () => {
  const emptyRepo: MetaRepositoryLike & { writes: number } = {
    writes: 0,
    getMeta: async () => null,
    setMeta: async () => {
      emptyRepo.writes += 1;
    },
  };
  const emptyResult = await readViewsV2(emptyRepo);
  assert.equal(emptyResult.source, 'empty');
  assert.equal(emptyResult.migrated, false);
  assert.equal(emptyRepo.writes, 0, '空 v1 不写 data_views_v2');

  const failingRepo: MetaRepositoryLike = {
    getMeta: async <T,>(key: string): Promise<T | null> => {
      if (key === VIEWS_V1_META_KEY) {
        return { version: 1, views: { [URN]: [{ id: 'af_1', name: '网格', type: 'grid', settings: {} }] } } as T;
      }
      return null;
    },
    setMeta: async () => {
      throw new Error('quota');
    },
  };
  const result = await readViewsV2(failingRepo);
  assert.equal(result.source, 'v1');
  assert.equal(result.persisted, false);
  assert.equal(result.state.views[URN].length, 1, '写失败仍返回迁移结果');
});
