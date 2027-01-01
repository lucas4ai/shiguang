import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import { FIELD_KINDS, fieldDisplay } from '../../utils/fieldDisplay';
import {
  buildDefaultViewFor,
  defaultBuiltinViews,
  displayOf,
  groupableFieldsOf,
  resolveViewFields,
  sanitizeViewForSchema,
  viewTypeAvailability,
} from '../../components/dataview/dataViewModel';
import { normalizeViewConfig } from '../../utils/viewConfig';
import { BILL_FIELDS, billSchema, createBillSchema } from './billSchema';

/**
 * Item 136 账单 schema：字段口径 / 中文映射 / 只读看板（boardField 只读分列）/ 写入口仅 toggle。
 */
function makeBill(payload: Record<string, unknown>, id = 'obj_bill'): ShiguangObject {
  return {
    object_id: id,
    spec_urn: SPEC_URNS.BILL,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: (payload.tags as string[]) ?? [],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: '3000000000001-00001-test',
    created_at: '2026-12-01T02:00:00.000Z',
    updated_at: '2026-12-30T02:00:00.000Z',
  } as ShiguangObject;
}

const CTX = { now: new Date('2026-12-31T10:00:00+08:00').getTime() };

test('billSchema: 字段 kind 合法 / 枚举带中文选项 / derived 不进数据字段', () => {
  assert.equal(billSchema.specUrn, SPEC_URNS.BILL);
  assert.equal(billSchema.label, '账单');
  assert.equal(billSchema.boardField, 'status');
  assert.equal(billSchema.timelineField, 'due_at');
  assert.equal(billSchema.feedField, 'updated_at');
  for (const def of BILL_FIELDS) {
    assert.ok(FIELD_KINDS.includes(def.kind as never), `${def.key} kind=${def.kind} 不受 fieldDisplay 支持`);
    assert.notEqual(def.kind, 'derived');
    assert.ok(def.label.trim().length > 0, `${def.key} 缺中文列名`);
    if (def.kind === 'enum' || def.kind === 'status' || def.kind === 'priority') {
      assert.ok((def.options?.length ?? 0) > 0, `${def.key} 枚举字段缺 options`);
      for (const opt of def.options ?? []) {
        assert.ok(opt.label.trim().length > 0 && opt.label !== opt.value, `${def.key} 选项未中文化: ${opt.value}`);
      }
    }
  }
  // 只读对象：所有字段 writable: false（看板不可写/不可拖）
  for (const def of BILL_FIELDS) assert.notEqual(def.writable, true, `${def.key} 不应可写`);
  // Item 146：分组能力 ≠ 可写能力 —— 只读对象同样可分组（只读 status / billing_cycle 均在分组字段内）
  const billGroupable = groupableFieldsOf(billSchema).map((f) => f.key);
  assert.ok(billGroupable.includes('status'), '只读 status 可作分组维度');
  assert.ok(billGroupable.includes('billing_cycle'), '只读枚举 billing_cycle 可作分组维度');
  assert.equal(viewTypeAvailability(billSchema, 'board').available, true, '只读看板仍可用（按 boardField 分列展示）');
  assert.equal(billSchema.writeField, undefined, '默认 schema 只读（无写入口）');
});

test('billSchema: fieldDisplay 中文状态 / 周期 / 金额 / 日期（零 raw 枚举与 ISO）', () => {
  const overdue = makeBill({ title: '房租', amount: 1280.5, currency: 'CNY', billing_cycle: 'monthly', status: 'unpaid', due_at: '2026-12-20', category: '居住', account: '招行', tags: ['月度'] });
  const paid = makeBill({ title: '会员', amount: 12000, currency: 'CNY', billing_cycle: 'yearly', status: 'paid', due_at: null }, 'obj_paid');
  const usd = makeBill({ title: 'SaaS', amount: 20, currency: 'USD', billing_cycle: 'monthly', status: 'unpaid', due_at: '2026-12-31' }, 'obj_usd');
  const cancelled = makeBill({ title: '旧订阅', amount: 9, status: 'cancelled' }, 'obj_cancel');

  const field = (key: string) => BILL_FIELDS.find((f) => f.key === key)!;
  const show = (obj: ShiguangObject, key: string) => displayOf(billSchema, field(key), obj, CTX);

  // Item 159（design.md §24.5.1 #5 / §24.8.1）：status 只展示存储态（unpaid/paid/cancelled）；
  // 逾期不再混入 status（派生「已逾期」走 filterOnlyFields 的 overdue 三态筛选）。
  assert.equal(show(overdue, 'status').text, '未支付');
  assert.equal(show(paid, 'status').text, '已支付');
  assert.equal(show(cancelled, 'status').text, '已取消');
  assert.equal(show(makeBill({ title: 'x', amount: 1, status: 'unpaid' }), 'status').text, '未支付');

  assert.equal(show(overdue, 'billing_cycle').text, '每月');
  assert.equal(show(paid, 'billing_cycle').text, '每年');
  assert.equal(field('billing_cycle').align ?? 'left', 'left');

  assert.equal(show(overdue, 'amount').text, '¥1,280.50');
  assert.equal(show(paid, 'amount').text, '¥1.2 万');
  assert.equal(show(usd, 'amount').text, 'USD 20.00');
  assert.equal(show(overdue, 'amount').align, 'right');

  assert.equal(show(overdue, 'due_at').text, '12-20');
  assert.equal(show(overdue, 'due_at').align, 'right');

  const tags = show(overdue, 'tags');
  assert.deepEqual(tags.chips?.map((c) => c.label), ['月度']);

  // 零 raw 值扫描（状态 / 周期 / 币种 / ISO）
  for (const obj of [overdue, paid, usd, cancelled]) {
    for (const def of BILL_FIELDS) {
      const d = fieldDisplay(def as unknown as Parameters<typeof fieldDisplay>[0], def.display ? def.display(obj) : obj.payload?.[def.key], CTX);
      assert.ok(!/\[object Object\]/.test(d.text));
      assert.ok(!/\d{4}-\d{2}-\d{2}T/.test(d.text));
      assert.ok(!/^(unpaid|paid|overdue|cancelled|monthly|quarterly|yearly|one_time)$/.test(d.text), `${def.key} raw=${d.text}`);
    }
  }
});

test('billSchema: 「标记已付」writeField 仅映射 status→paid toggle', async () => {
  const calls: string[] = [];
  const writable = createBillSchema({ onMarkPaid: (obj) => { calls.push(obj.object_id); } });
  const bill = makeBill({ title: '房租', amount: 1, status: 'unpaid' });
  await Promise.resolve(writable.writeField!(bill, 'status', 'paid'));
  await Promise.resolve(writable.writeField!(bill, 'status', 'cancelled'));
  await Promise.resolve(writable.writeField!(bill, 'amount', '1'));
  assert.deepEqual(calls, [bill.object_id], '仅 status=paid 触发 onMarkPaid');
  // 写入口存在但 status 字段 writable:false → 看板仍只读（不渲染拖拽手柄）
  assert.equal(writable.fields.find((f) => f.key === 'status')!.writable, false);
});

test('billSchema: 视图模型（字段顺序 / 分组字段可清洗 / 分组字段不过滤排序）', () => {
  const views = defaultBuiltinViews(billSchema);
  assert.deepEqual(views.map((v) => v.id), ['table'], 'Item 146：账单默认视图集仅 table');
  // 非默认类型只由「+ 新增视图」创建：默认配置仍由同一 builder 生成
  const board = buildDefaultViewFor(billSchema, 'board');
  assert.equal(board.groupBy, 'status');
  const timeline = buildDefaultViewFor(billSchema, 'timeline');
  assert.equal(timeline.dateField, 'due_at');
  const feed = buildDefaultViewFor(billSchema, 'feed');
  assert.equal(feed.dateField, 'updated_at');
  // 默认可见字段：标题 + 状态 + 金额 + 周期 + 分类 + 账户 + 扣款日 + 标签；隐藏项仅 defaultHidden
  const resolved = resolveViewFields(billSchema, views[0]!);
  assert.equal(resolved.order[0], 'title');
  assert.deepEqual([...resolved.hidden].sort(), ['auto_renew', 'notes', 'reminder_at', 'updated_at']);
  // 未知字段 / 闭合清理
  const dirty = normalizeViewConfig(
    { id: 'x', name: 'x', type: 'table', schemaUrn: SPEC_URNS.BILL, fields: { order: ['title', 'ghost', 'status'], hidden: ['ghost'] } },
    SPEC_URNS.BILL
  )!;
  const clean = sanitizeViewForSchema(billSchema, dirty);
  assert.deepEqual(clean.fields.order, ['title', 'status']);
  assert.deepEqual(clean.fields.hidden, []);
});
