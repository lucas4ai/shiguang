/**
 * P1-5 tests: the shared month-grid math (Monday-first, 42 cells, year roll)
 * is implemented once in `buildMonthGrid` and `buildMonthCells` now delegates
 * to it — these tests lock that contract before Todo/Event move onto the
 * shared `Calendar` shell (risk R-6).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMonthGrid, dayKeyOf } from '../../features/todo/todoDates';
import { buildMonthCells, eventsOnLocalDay } from '../../features/event/eventUtils';
import {
  COMPACT_CELL_TYPE_BUDGET,
  groupEntriesBySpec,
  CELL_TYPE_ICON_GAP,
  CELL_TYPE_ICON_W,
  sliceCompactTypeGroups,
  sliceSpecGroups,
  sliceSpecGroupsByWidth,
  sliceVisibleItems,
} from './calendarAdapter';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';

function makeObject(
  id: string,
  payload: Record<string, unknown>,
  specUrn: string = SPEC_URNS.TODO
): ShiguangObject {
  return {
    object_id: id,
    spec_urn: specUrn,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { title: id, status: 'open', ...payload },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-12-25T00:00:00.000Z',
    updated_at: '2026-12-25T00:00:00.000Z',
  };
}

test('buildMonthGrid produces 42 Monday-first cells for any month', () => {
  // 2026-12: Dec 1 is a Tuesday → 1 leading Monday cell (Nov 30).
  const dec = buildMonthGrid(2026, 11);
  assert.equal(dec.length, 42);
  assert.equal(dec[0].getDay(), 1); // Monday
  assert.equal(dayKeyOf(dec[0]), '2026-11-30');
  assert.equal(dec[1].getDate(), 1); // Dec 1 sits in column 1 (Tuesday)
});

test('buildMonthGrid rolls across years (Dec → Jan lead/trail)', () => {
  // 2027-01: Jan 1 is a Friday → 4 leading December cells.
  const jan = buildMonthGrid(2027, 0);
  assert.equal(jan.length, 42);
  assert.equal(jan[0].getDay(), 1);
  assert.equal(dayKeyOf(jan[0]), '2026-12-28');
  assert.equal(jan[4].getDate(), 1);
  // Last cell spills into February.
  assert.equal(jan[41].getMonth(), 1);
});

test('buildMonthCells delegates to buildMonthGrid (single Monday-first implementation)', () => {
  const now = new Date(2026, 11, 25);
  const cells = buildMonthCells(2026, 11, now);
  const grid = buildMonthGrid(2026, 11);
  assert.equal(cells.length, 42);
  cells.forEach((cell: (typeof cells)[number], i: number) => {
    assert.equal(cell.date.getTime(), grid[i].getTime(), `cell ${i} matches buildMonthGrid`);
    assert.equal(cell.inMonth, cell.date.getMonth() === 11);
  });
  assert.equal(cells.some((c: (typeof cells)[number]) => c.isToday && c.date.getDate() === 25), true);
});

test('buildMonthCells keeps the CalendarCell shape over the shared grid', () => {
  // The pre-P1-5 Event grid started on Sunday; the shared grid is Monday-first.
  const cells = buildMonthCells(2026, 11, new Date(2026, 11, 25));
  assert.equal(cells[0].date.getDay(), 1);
  assert.equal(cells.length, 42);
});

test('eventsOnLocalDay still buckets by local start day (legacy behaviour)', () => {
  const today = new Date(2026, 11, 25, 15, 0);
  const e1 = makeObject('e1', { start_at: '2026-12-25T15:00:00+08:00' }, SPEC_URNS.EVENT);
  const e2 = makeObject('e2', { start_at: '2026-12-26T09:00:00+08:00' }, SPEC_URNS.EVENT);
  const hit = eventsOnLocalDay([e1, e2], today);
  assert.deepEqual(hit.map((o: ShiguangObject) => o.object_id), ['e1']);
});

test('sliceVisibleItems splits chips and +N overflow at maxPerDay', () => {
  const items = [1, 2, 3, 4, 5].map((n) => makeObject(`o${n}`, {}));
  assert.deepEqual(
    sliceVisibleItems(items, 3).visible.map((o: ShiguangObject) => o.object_id),
    ['o1', 'o2', 'o3']
  );
  assert.equal(sliceVisibleItems(items, 3).hidden, 2);
  assert.equal(sliceVisibleItems(items, 5).hidden, 0);
  assert.equal(sliceVisibleItems([], 3).hidden, 0);
  assert.equal(sliceVisibleItems(items, 0).visible.length, 0);
  assert.equal(sliceVisibleItems(items, 0).hidden, 5);
});

test('Item 104: groupEntriesBySpec collapses same-spec entries and follows the fixed spec order', () => {
  const entries = [
    { id: 'a', obj: makeObject('t1', {}, SPEC_URNS.TODO) },
    { id: 'b', obj: makeObject('e1', {}, SPEC_URNS.EVENT) },
    { id: 'c', obj: makeObject('t2', {}, SPEC_URNS.TODO) },
    { id: 'd', obj: makeObject('x1', {}, 'urn:shiguang:object:custom:1') },
    { id: 'e', obj: makeObject('b1', {}, SPEC_URNS.BILL) },
  ];
  const groups = groupEntriesBySpec(entries, [SPEC_URNS.TODO, SPEC_URNS.EVENT, SPEC_URNS.BILL]);
  assert.deepEqual(
    groups.map((g) => g.specUrn),
    [SPEC_URNS.TODO, SPEC_URNS.EVENT, SPEC_URNS.BILL, 'urn:shiguang:object:custom:1']
  );
  assert.deepEqual(groups[0].entries.map((e) => e.id), ['a', 'c'], 'same spec grouped in input order');
  assert.equal(groups[0].entries.length, 2);
});

test('Item 104: sliceSpecGroups shows N type icons and folds the rest into +n', () => {
  const entries = [
    ...['t1', 't2', 't3'].map((id) => ({ id, obj: makeObject(id, {}, SPEC_URNS.TODO) })),
    { id: 'e1', obj: makeObject('e1', {}, SPEC_URNS.EVENT) },
    { id: 'b1', obj: makeObject('b1', {}, SPEC_URNS.BILL) },
    { id: 'n1', obj: makeObject('n1', {}, SPEC_URNS.NOTE) },
  ];
  const groups = groupEntriesBySpec(entries, [SPEC_URNS.TODO, SPEC_URNS.EVENT, SPEC_URNS.BILL, SPEC_URNS.NOTE]);
  assert.equal(groups.length, 4);
  const sliced = sliceSpecGroups(groups, 2);
  assert.deepEqual(sliced.visible.map((g) => g.specUrn), [SPEC_URNS.TODO, SPEC_URNS.EVENT]);
  assert.deepEqual(sliced.hiddenGroups.map((g) => g.specUrn), [SPEC_URNS.BILL, SPEC_URNS.NOTE]);
  assert.equal(sliced.hiddenCount, 2);
  // 不溢出时不产生 +n
  assert.equal(sliceSpecGroups(groups, 4).hiddenCount, 0);
  assert.equal(sliceSpecGroups(groups, 0).visible.length, 0);
  assert.equal(sliceSpecGroups(groups, 0).hiddenCount, 4);
});

test('Item 125（方案 A 让位收缩）: sliceSpecGroupsByWidth 按可用内容宽度收纳图标（不换行 / 不裁切）', () => {
  const specs = [SPEC_URNS.TODO, SPEC_URNS.EVENT, SPEC_URNS.CLIP, SPEC_URNS.BILL, SPEC_URNS.CONTACT, SPEC_URNS.MEDIA];
  const groups = groupEntriesBySpec(
    specs.map((urn, i) => ({ id: `o${i}`, obj: makeObject(`o${i}`, {}, urn) })),
    specs
  );
  assert.equal(groups.length, 6);
  // Item 128：桌面图标按钮 24 / 间距 2（图标 16px）→ 默认 1440×900 可用 141px：4 图标 + `+` = 5*24+4*2 = 128 ≤ 141。
  const wide = sliceSpecGroupsByWidth(groups, 141, CELL_TYPE_ICON_W, CELL_TYPE_ICON_GAP);
  assert.equal(wide.visible.length, 4);
  assert.equal(wide.hiddenCount, 2);
  // 1440×900 面板展开（400px）：可用 82px → 2 图标 + `+` = 3*24+2*2 = 76 ≤ 82（3 图标 + `+` = 102 > 82 放不下）。
  const mid = sliceSpecGroupsByWidth(groups, 82, CELL_TYPE_ICON_W, CELL_TYPE_ICON_GAP);
  assert.equal(mid.visible.length, 2);
  assert.equal(mid.hiddenCount, 4);
  // 1024×640 面板展开：可用 54px、图标 24 / gap 2 → 1 图标 + `+` = 2*24+2 = 50 ≤ 54。
  const narrowA = sliceSpecGroupsByWidth(groups, 54, CELL_TYPE_ICON_W, CELL_TYPE_ICON_GAP);
  assert.equal(narrowA.visible.length, 1);
  assert.equal(narrowA.hiddenCount, 5);
  // 768×800 面板展开（面板按 40vw 夹持）：可用 33px、图标 16 / gap 0 → 1 图标 + `+` = 32 ≤ 33。
  const narrowB = sliceSpecGroupsByWidth(groups, 33, 16, 0);
  assert.equal(narrowB.visible.length, 1);
  assert.equal(narrowB.hiddenCount, 5);
  // 25px：仅 1 槽位 → 保留 `+`（当日全部入口）。
  const narrowC = sliceSpecGroupsByWidth(groups, 25, 16, 0);
  assert.equal(narrowC.visible.length, 0);
  assert.equal(narrowC.hiddenCount, 6);
  // 连 1 个图标都放不下（budget < iconPx）→ 空切片（不渲染任何图标，避免裁切）。
  const tooSmall = sliceSpecGroupsByWidth(groups, 10, 16, 0);
  assert.equal(tooSmall.visible.length, 0);
  assert.equal(tooSmall.hiddenCount, 0);
  // 单类型组：1 图标即全部（不产生 `+`）。
  const single = sliceSpecGroupsByWidth(groups.slice(0, 1), 31, 16, 0);
  assert.equal(single.visible.length, 1);
  assert.equal(single.hiddenCount, 0);
});

test('Item 113: sliceCompactTypeGroups fits the 390px compact cell budget (icon + count or +n)', () => {
  // 12-28 场景：待办 3 条 + 日程 1 条 + 剪藏/账单/联系人/视觉 各 1 条 → 6 类 8 条。
  const specs = [
    { urn: SPEC_URNS.TODO, n: 3 },
    { urn: SPEC_URNS.EVENT, n: 1 },
    { urn: SPEC_URNS.CLIP, n: 1 },
    { urn: SPEC_URNS.BILL, n: 1 },
    { urn: SPEC_URNS.CONTACT, n: 1 },
    { urn: SPEC_URNS.MEDIA, n: 1 },
  ];
  const entries = specs.flatMap(({ urn, n }) =>
    Array.from({ length: n }, (_, i) => ({ id: `${urn}-${i}`, obj: makeObject(`${urn}-${i}`, {}, urn) }))
  );
  const order = specs.map((s) => s.urn);
  const groups = groupEntriesBySpec(entries, order);
  const sliced = sliceCompactTypeGroups(groups);
  // 待办(3) 19px + 日程 12px + 间隔 2px + `+4` 14px = 47px ≤ 48px 预算。
  assert.deepEqual(sliced.visible.map((g) => g.specUrn), [SPEC_URNS.TODO, SPEC_URNS.EVENT]);
  assert.equal(sliced.hiddenCount, 4);
  assert.equal(sliced.visible[0].entries.length, 3);
  // 3 类无数量徽标（12×3 + 间隙 4 = 40px）全部显示，不产生 +n。
  const three = groups.slice(0, 3).map((g) => ({ ...g, entries: g.entries.slice(0, 1) }));
  const threeSliced = sliceCompactTypeGroups(three);
  assert.equal(threeSliced.visible.length, 3);
  assert.equal(threeSliced.hiddenCount, 0);
  assert.equal(sliceCompactTypeGroups([]).visible.length, 0);
  // 预算不变量：非空分组永远至少显示 1 个图标；预算单位存在且小于单格宽度（52px）。
  assert.ok(COMPACT_CELL_TYPE_BUDGET <= 48 && COMPACT_CELL_TYPE_BUDGET >= 40);
  const dense = sliceCompactTypeGroups(
    groupEntriesBySpec(
      specs.map(({ urn, n }) => ({
        id: urn,
        obj: makeObject(urn, {}, urn),
        extra: n,
      })),
      order
    ).map((g) => ({ ...g, entries: Array.from({ length: 12 }, () => g.entries[0]) }))
  );
  assert.ok(dense.visible.length >= 1);
  assert.ok(dense.hiddenCount >= 1);
});
