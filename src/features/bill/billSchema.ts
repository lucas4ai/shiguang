/**
 * 账单对象视图 schema（architecture-v3 §3.2 · design.md §24 · Item 136 / Item 149 阶段 1B）。
 *
 * 纯数据描述 + 声明的展示 hook：
 * - 看板 `boardField: 'status'`：**status 只展示存储态**（`unpaid/paid/cancelled`，
 *   Item 159 口径裁定：与冻结 seed / 分组 / 筛选一致）；派生「已逾期」不再混入 status 显示，
 *   而是以 filterOnlyFields 的派生三态筛选项 `overdue`（`overdue/upcoming/none`，§24.5.1 #5）
 *   + `due_at` 的逾期/临近 tone（`renderFieldAffix`）表达；字段标记
 *   `writable: false` → `DataViewBoard` 为**只读看板**（只展示不可拖、不渲染拖拽手柄）；
 * - 「标记已付」写入口保留在 `createBillSchema({ onMarkPaid })` 的 `writeField`
 *   （仅 status → paid 的 toggle；`writableFields` 与写入口一致：无写入口时为 `[]`）；
 * - 字段：`currency` 进 schema（spec 全字段覆盖）；金额 / 到期日经 `renderFieldAffix` 输出强调
 *   （已取消 → 金额删除线弱化；逾期 danger / 临近 accent），返回 null 回退纯 `fieldDisplay`；
 * - 搜索补充 `searchText`：周期中文 label（如「每月」）+ 原文 + 分类 / 账户 / 备注 / 标签；
 * - 旧键别名：`cycle → billing_cycle`、`due → due_at`、`updated → updated_at`。
 */
import { createElement, type ReactNode } from 'react';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import type { ObjectViewSchema, ViewFieldDef } from '../../components/dataview/types';
import { fieldDisplay, type FieldDef, type FieldDisplayContext } from '../../utils/fieldDisplay';
import { BILLING_CYCLE_LABELS } from '../../utils/format';
import { parseBillDate } from './billingCycle';
import {
  billAmountOf,
  billCurrencyOf,
  billStatusOf,
  formatBillDueMeta,
  formatMoney,
} from './billUtils';

/** 存储态三值（ADR-005：`overdue` 从不落库，只作派生）。 */
export type BillStoredStatus = 'unpaid' | 'paid' | 'cancelled';

const BILL_STATUS_OPTIONS: Array<{ value: BillStoredStatus; label: string; tone: 'warning' | 'success' | 'muted' }> = [
  { value: 'unpaid', label: '未支付', tone: 'warning' },
  { value: 'paid', label: '已支付', tone: 'success' },
  { value: 'cancelled', label: '已取消', tone: 'muted' },
];

/** 派生逾期三态（design.md §24.5.1 #5：`overdue=overdue|upcoming|none` 旧三态口径）。 */
export type BillOverdueState = 'overdue' | 'upcoming' | 'none';

export const BILL_OVERDUE_OPTIONS: Array<{ value: BillOverdueState; label: string; tone: 'danger' | 'success' | 'neutral' }> = [
  { value: 'overdue', label: '已逾期', tone: 'danger' },
  { value: 'upcoming', label: '未逾期', tone: 'success' },
  { value: 'none', label: '无截止', tone: 'neutral' },
];

/** 存储态（item 159：`status` 显示/分组/筛选统一走存储态，不再把派生的 overdue 混入分桶）。 */
export function billStoredStatusOf(obj: ShiguangObject): BillStoredStatus {
  const raw = obj.payload?.status;
  if (raw === 'paid' || raw === 'cancelled') return raw;
  return 'unpaid';
}

/** 派生逾期三态（已取消 / 无扣款日 → none；扣款日已过 → overdue；否则 upcoming）。 */
export function billOverdueStateOf(obj: ShiguangObject, now: Date = new Date()): BillOverdueState {
  if (billStoredStatusOf(obj) === 'cancelled') return 'none';
  const due = parseBillDate(obj.payload?.due_at);
  if (!due) return 'none';
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  return due.getTime() < today.getTime() ? 'overdue' : 'upcoming';
}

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
    display: (obj) => billStoredStatusOf(obj as ShiguangObject),
  },
  {
    key: 'amount',
    label: '金额',
    kind: 'money',
    width: 104,
    display: (obj) => billMoneyDisplay(obj as ShiguangObject),
  },
  {
    key: 'currency',
    label: '币种',
    kind: 'text',
    width: 72,
    display: (obj) => billCurrencyOf(obj as ShiguangObject),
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

/** 派生筛选项（只进筛选，不进字段配置 / 数据列）：逾期三态（§24.5.1 #5）。 */
export const BILL_FILTER_ONLY_FIELDS: ViewFieldDef<ShiguangObject>[] = [
  {
    key: 'overdue',
    label: '逾期状态',
    kind: 'derived',
    writable: false,
    options: BILL_OVERDUE_OPTIONS,
    display: (obj) => billOverdueStateOf(obj as ShiguangObject),
  },
];

export interface BillSchemaDeps {
  /** 「标记已付」写入口（既有 App 注入的 onMarkPaid；仅 status → paid 的 toggle，看板保持只读）。 */
  onMarkPaid?: (obj: ShiguangObject) => void | Promise<void>;
}

/** 搜索补充：周期中文 label（「每月」等）+ 原文 + 币种 / 分类 / 账户 / 备注 / 标签。 */
export function billSearchTextOf(obj: ShiguangObject): string {
  const p = (obj.payload ?? {}) as Record<string, unknown>;
  const parts: string[] = [];
  const cycle = typeof p.billing_cycle === 'string' ? p.billing_cycle.trim() : '';
  if (cycle) {
    parts.push(cycle);
    const label = BILLING_CYCLE_LABELS[cycle];
    if (label) parts.push(label);
  }
  for (const key of ['category', 'account', 'notes'] as const) {
    const v = p[key];
    if (typeof v === 'string' && v.trim()) parts.push(v.trim());
  }
  parts.push(billCurrencyOf(obj));
  for (const tag of obj.tags ?? []) {
    if (typeof tag === 'string' && tag.trim()) parts.push(tag.trim());
  }
  return parts.join(' ');
}

export function createBillSchema(deps: BillSchemaDeps = {}): ObjectViewSchema<ShiguangObject> {
  const markPaid = deps.onMarkPaid;
  const renderFieldAffix = (
    fieldKey: string,
    obj: ShiguangObject,
    ctx: FieldDisplayContext
  ): ReactNode | null => {
    const raw = obj as ShiguangObject;
    const now = new Date(ctx?.now ?? Date.now());
    if (fieldKey === 'amount') {
      if (billStatusOf(raw, now) !== 'cancelled') return null;
      const def = BILL_FIELDS.find((f) => f.key === 'amount')!;
      const text = fieldDisplay(def as unknown as FieldDef, billMoneyDisplay(raw), ctx).text;
      return createElement(
        'span',
        {
          'data-money-strike': 'true',
          'data-field-affix': 'money-strike',
          className: 'whitespace-nowrap tabular-nums text-ink-muted line-through',
          title: text,
        },
        text
      );
    }
    if (fieldKey === 'due_at') {
      const due = textOf(raw, 'due_at');
      if (!due) return null;
      const status = billStatusOf(raw, now);
      if (status === 'cancelled') return null;
      const meta = formatBillDueMeta(due, now);
      if (!meta) return null;
      const overdue = meta.overdue && status !== 'paid';
      const soon = meta.soon && status !== 'paid';
      if (!overdue && !soon) return null;
      return createElement(
        'span',
        {
          'data-due-tone': overdue ? 'overdue' : 'soon',
          'data-field-affix': 'due-tone',
          className: `whitespace-nowrap tabular-nums text-body ${
            overdue ? 'font-medium text-status-danger' : 'font-medium text-accent'
          }`,
          title: meta.text,
        },
        meta.text
      );
    }
    return null;
  };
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
    filterOnlyFields: BILL_FILTER_ONLY_FIELDS,
    defaultViews: ['table'],
    legacyKeyAliases: { cycle: 'billing_cycle', due: 'due_at', updated: 'updated_at' },
    groupableFields: ['status', 'billing_cycle', 'category', 'account'],
    writableFields: markPaid ? ['status'] : [],
    searchText: billSearchTextOf,
    renderFieldAffix,
  };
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
