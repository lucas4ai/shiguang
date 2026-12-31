/**
 * 账单对象视图 schema（architecture-v3 §3.2 · design.md §24 · Item 136）。
 *
 * 纯数据描述（无 JSX / 无副作用），可被单测与页面复用：
 * - 看板 `boardField: 'status'`：状态口径含**派生**的 `overdue`（`billStatusOf`），字段标记
 *   `writable: false` → `DataViewBoard` 为**只读看板**（只展示不可拖、不渲染拖拽手柄）；
 * - 「标记已付」写入口保留在 `createBillSchema({ onMarkPaid })` 的 `writeField`
 *   （仅 status → paid 的 toggle，非通用字段写入，按 architecture-v3 §3.2 口径 → 看板仍只读）；
 * - 金额/日期/标签全部经 `fieldDisplay` 输出中文/短格式（零 raw 枚举 / ISO）。
 */
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import type { ObjectViewSchema, ViewFieldDef } from '../../components/dataview/types';
import { BILLING_CYCLE_LABELS } from '../../utils/format';
import {
  billAmountOf,
  billCurrencyOf,
  billStatusOf,
  formatMoney,
  type BillViewStatus,
} from './billUtils';

const BILL_STATUS_OPTIONS: Array<{ value: BillViewStatus; label: string; tone: 'warning' | 'danger' | 'success' | 'muted' }> = [
  { value: 'unpaid', label: '未支付', tone: 'warning' },
  { value: 'overdue', label: '已逾期', tone: 'danger' },
  { value: 'paid', label: '已支付', tone: 'success' },
  { value: 'cancelled', label: '已取消', tone: 'muted' },
];

const textOf = (obj: ShiguangObject, key: string): string | null => {
  const raw = obj.payload?.[key];
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed ? trimmed : null;
};

/** 金额展示：CNY 走 fieldDisplay 的 money 数值分支（¥1,280 / ¥1.2 万），外币保留币种前缀。 */
function billMoneyDisplay(obj: ShiguangObject): number | string {
  const amount = billAmountOf(obj);
  const currency = billCurrencyOf(obj);
  return currency === 'CNY' ? amount : formatMoney(amount, currency);
}

export const BILL_FIELDS: ViewFieldDef<ShiguangObject>[] = [
  { key: 'title', label: '名称', kind: 'text', width: 220, display: (obj) => textOf(obj, 'title') ?? '未命名账单' },
  {
    key: 'status',
    label: '状态',
    kind: 'status',
    writable: false,
    width: 96,
    options: BILL_STATUS_OPTIONS,
    display: (obj) => billStatusOf(obj as ShiguangObject),
  },
  {
    key: 'amount',
    label: '金额',
    kind: 'money',
    width: 104,
    display: (obj) => billMoneyDisplay(obj as ShiguangObject),
  },
  {
    key: 'billing_cycle',
    label: '周期',
    kind: 'enum',
    writable: false,
    width: 88,
    options: Object.entries(BILLING_CYCLE_LABELS).map(([value, label]) => ({
      value,
      label,
      tone: 'neutral' as const,
    })),
  },
  { key: 'category', label: '分类', kind: 'text', width: 100, display: (obj) => textOf(obj as ShiguangObject, 'category') ?? undefined },
  { key: 'account', label: '账户', kind: 'text', width: 110, display: (obj) => textOf(obj as ShiguangObject, 'account') ?? undefined },
  { key: 'due_at', label: '扣款日', kind: 'date', width: 120 },
  { key: 'tags', label: '标签', kind: 'tags', width: 140 },
  { key: 'auto_renew', label: '自动续费', kind: 'bool', defaultHidden: true, width: 88 },
  { key: 'reminder_at', label: '提醒时间', kind: 'datetime', defaultHidden: true, width: 132 },
  { key: 'notes', label: '备注', kind: 'longtext', maxChars: 60, defaultHidden: true, width: 200 },
  { key: 'updated_at', label: '更新时间', kind: 'datetime', defaultHidden: true, width: 132 },
];

export interface BillSchemaDeps {
  /** 「标记已付」写入口（既有 App 注入的 onMarkPaid；仅 status → paid 的 toggle，看板保持只读）。 */
  onMarkPaid?: (obj: ShiguangObject) => void | Promise<void>;
}

export function createBillSchema(deps: BillSchemaDeps = {}): ObjectViewSchema<ShiguangObject> {
  const base: ObjectViewSchema<ShiguangObject> = {
    specUrn: SPEC_URNS.BILL,
    label: '账单',
    getId: (obj) => obj.object_id,
    getTitle: (obj) => String(obj.payload?.title ?? '未命名账单'),
    getUpdatedAt: (obj) => String(obj.updated_at ?? ''),
    boardField: 'status',
    timelineField: 'due_at',
    feedField: 'updated_at',
    fields: BILL_FIELDS,
  };
  const markPaid = deps.onMarkPaid;
  if (!markPaid) return base;
  return {
    ...base,
    writeField: (obj, fieldKey, value) => {
      // 仅「标记已付」这一确定性 toggle；其余字段不写（状态字段 `writable: false` → 看板只读不可拖）。
      if (fieldKey === 'status' && value === 'paid') return markPaid(obj as ShiguangObject);
      return undefined;
    },
  };
}

/** 默认（只读）账单 schema：供测试 / 快照复用；页面使用 `createBillSchema({ onMarkPaid })`。 */
export const billSchema: ObjectViewSchema<ShiguangObject> = createBillSchema();
