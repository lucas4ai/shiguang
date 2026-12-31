import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import type { ObjectFilterField } from '../../components/shared/useObjectFilters';
import {
  applyAppFlowyView,
  createAppFlowyView,
  dateBucketOf,
  defaultViewSettings,
  groupAppFlowyByDate,
  groupAppFlowyObjects,
  normalizeViewsState,
  orderedVisibleFields,
  type AppFlowyView,
} from './appFlowyViewModel';

const FIELDS: ObjectFilterField[] = [
  { key: 'title', label: '标题', type: 'text', options: [] },
  {
    key: 'status',
    label: '状态',
    type: 'enum',
    options: [
      { value: 'open', label: '未完成' },
      { value: 'done', label: '已完成' },
    ],
  },
  { key: 'priority', label: '优先级', type: 'text', options: [] },
  { key: 'updated_at', label: '更新时间', type: 'date', options: [] },
];

function obj(id: string, title: string, status: string, priority: string, updatedAt: string, tags: string[] = []): ShiguangObject {
  return {
    object_id: id,
    spec_urn: SPEC_URNS.NOTE,
    payload: { title, status, priority, updated_at: updatedAt },
    tags,
    created_at: updatedAt,
    updated_at: updatedAt,
    version: 1,
    field_locks: {},
  } as unknown as ShiguangObject;
}

const OBJECTS = [
  obj('1', 'Alpha', 'open', '2', '2026-01-02T10:00:00Z', ['work']),
  obj('2', 'Beta', 'done', '1', '2026-01-03T10:00:00Z', ['home']),
  obj('3', 'Gamma', 'open', '3', '2026-01-05T10:00:00Z', ['work', 'urgent']),
];

const getFieldValue = (o: ShiguangObject, key: string) => {
  if (key === 'tags') return (o.tags ?? []).join(',');
  return String(o.payload?.[key] ?? '');
};

function view(patch: Partial<AppFlowyView> = {}): AppFlowyView {
  return {
    id: 'af_test',
    name: '测试视图',
    type: 'grid',
    sorts: [],
    filters: [],
    combinator: 'and',
    search: '',
    settings: defaultViewSettings(FIELDS),
    createdAt: '2026-01-01T00:00:00Z',
    ...patch,
  };
}

test('defaultViewSettings picks status group and date field', () => {
  const settings = defaultViewSettings(FIELDS);
  assert.equal(settings.groupBy, 'status');
  assert.equal(settings.dateField, 'updated_at');
  assert.deepEqual(settings.fieldOrder, FIELDS.map((f) => f.key));
  assert.equal(settings.cardSize, 'comfortable');
});

test('createAppFlowyView copies sorts/filters/settings when requested', () => {
  const base = view({
    sorts: [{ id: 's1', field: 'priority', direction: 'desc' }],
    filters: [{ id: 'f1', field: 'status', op: 'eq', value: 'open' }],
    settings: { ...defaultViewSettings(FIELDS), hiddenFields: ['priority'], cardSize: 'compact' },
  });
  const created = createAppFlowyView({ name: '画廊', type: 'gallery', fields: FIELDS, copyFrom: base });
  assert.match(created.id, /^af_/);
  assert.equal(created.name, '画廊');
  assert.equal(created.type, 'gallery');
  assert.equal(created.sorts.length, 1);
  assert.notEqual(created.sorts[0]?.id, base.sorts[0]?.id);
  assert.equal(created.filters.length, 1);
  assert.deepEqual(created.settings.hiddenFields, ['priority']);
  assert.equal(created.settings.cardSize, 'compact');
});

test('applyAppFlowyView filters, searches and multi-sorts', () => {
  const filtered = applyAppFlowyView(
    OBJECTS,
    view({
      filters: [{ id: 'f1', field: 'status', op: 'eq', value: 'open' }],
      sorts: [
        { id: 's1', field: 'priority', direction: 'desc' },
        { id: 's2', field: 'title', direction: 'asc' },
      ],
    }),
    FIELDS,
    getFieldValue
  );
  assert.deepEqual(filtered.map((o) => o.object_id), ['3', '1']);

  const searched = applyAppFlowyView(OBJECTS, view({ search: 'urgent' }), FIELDS, getFieldValue);
  assert.deepEqual(searched.map((o) => o.object_id), ['3']);

  const orFiltered = applyAppFlowyView(
    OBJECTS,
    view({
      combinator: 'or',
      filters: [
        { id: 'f1', field: 'status', op: 'eq', value: 'done' },
        { id: 'f2', field: 'tags', op: 'has_tag', value: 'urgent' },
      ],
    }),
    FIELDS,
    getFieldValue
  );
  assert.deepEqual(orFiltered.map((o) => o.object_id), ['2', '3']);
});

test('orderedVisibleFields hides secondary fields and keeps primary', () => {
  const settings = {
    ...defaultViewSettings(FIELDS),
    fieldOrder: ['updated_at', 'title', 'status', 'priority'],
    hiddenFields: ['title', 'priority'],
  };
  assert.deepEqual(orderedVisibleFields(FIELDS, settings).map((f) => f.key), ['updated_at', 'status']);
});

test('groupAppFlowyObjects follows enum option order and groups empty values', () => {
  const groups = groupAppFlowyObjects(OBJECTS, 'status', FIELDS, getFieldValue);
  assert.deepEqual(groups.map((g) => g.key), ['open', 'done']);
  assert.equal(groups[0]?.label, '未完成');
  assert.equal(groups[0]?.items.length, 2);
});

test('date bucket helpers group feed/timeline by day and month', () => {
  const daily = groupAppFlowyByDate(OBJECTS, 'updated_at', false, getFieldValue);
  assert.deepEqual(daily.map((g) => g.key), ['2026-01-05', '2026-01-03', '2026-01-02']);
  assert.equal(dateBucketOf(OBJECTS[0]!, 'updated_at', true, getFieldValue), '2026-01');
  const monthly = groupAppFlowyByDate(OBJECTS, 'updated_at', true, getFieldValue);
  assert.equal(monthly.length, 1);
  assert.equal(monthly[0]?.items.length, 3);
});

test('normalizeViewsState drops stale fields and invalid view ids', () => {
  const raw = {
    version: 1,
    views: {
      [SPEC_URNS.NOTE]: [
        {
          id: 'af_stale',
          name: '旧视图',
          type: 'board',
          sorts: [{ id: 's1', field: 'deleted_field', direction: 'desc' }],
          filters: [{ id: 'f1', field: 'deleted_field', op: 'eq', value: 'x' }],
          combinator: 'or',
          search: 'abc',
          settings: { groupBy: 'deleted_field', hiddenFields: ['deleted_field'] },
          createdAt: '',
        },
        { id: 'table', name: '默认视图', type: 'grid' },
      ],
    },
  };
  const normalized = normalizeViewsState(raw, { [SPEC_URNS.NOTE]: FIELDS });
  const views = normalized.views[SPEC_URNS.NOTE] ?? [];
  assert.equal(views.length, 1);
  assert.equal(views[0]?.id, 'af_stale');
  assert.equal(views[0]?.combinator, 'or');
  assert.equal(views[0]?.search, 'abc');
  assert.deepEqual(views[0]?.sorts, []);
  assert.deepEqual(views[0]?.filters, []);
  assert.equal(views[0]?.settings.groupBy, 'status');
  assert.deepEqual(views[0]?.settings.hiddenFields, []);
});
