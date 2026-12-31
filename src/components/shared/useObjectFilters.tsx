import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import type { ShiguangObject } from '@shiguang/core';
import { CONTROL_TOKENS } from '../../design/designTokens';

/**
 * 对象列表筛选（R13 / 需求 4）：从「单字段下拉」升级为**筛选条**——
 * 顶部一行可加多个条件（字段 + 操作符 + 值），条件之间 AND/OR 明确；
 * 标签 / 日期 / 枚举 / 文本各有合适控件（标签多选、相对时间「7 天内」、
 * 逾期、枚举下拉、文本包含），输入即时生效；已生效条件以 chips 展示，
 * 可逐个删除 / 一键清空；状态持久化到 `shiguang_filters_<specUrn>`。
 *
 * 纯函数模型（`matchesFilterState` / `normalizeFilterState` / `describeCondition`）
 * 不依赖 React / DOM，便于 node:test 直接单测；旧的单字段 `values` / `setFilter`
 * 接口保持兼容（内部映射为 eq 条件）。
 */

export type ObjectFilterFieldType = 'enum' | 'tags' | 'date' | 'text';

export interface ObjectFilterField {
  key: string;
  label: string;
  options: ReadonlyArray<{ value: string; label: string }>;
  /** 控件类型；缺省按 key / options 自动推断（tags → tags，*_at/birthday → date，有 options → enum，否则 text）。 */
  type?: ObjectFilterFieldType;
}

export type ObjectFilterOperator =
  | 'eq'
  | 'ne'
  | 'contains'
  | 'not_contains'
  | 'has_tag'
  | 'not_has_tag'
  | 'within_days'
  | 'overdue'
  | 'today'
  | 'before'
  | 'after'
  | 'is_empty'
  | 'not_empty';

export interface ObjectFilterCondition {
  id: string;
  field: string;
  op: ObjectFilterOperator;
  value: string;
}

export interface ObjectFilterState {
  combinator: 'and' | 'or';
  conditions: ObjectFilterCondition[];
}

/** 旧接口：单字段枚举筛选（key → value）；与条件模型兼容保留。 */
export type ObjectFilterValues = Record<string, string>;

const STORAGE_PREFIX = 'shiguang_filters_';
const DATE_KEYS = new Set([
  'due_at',
  'start_at',
  'end_at',
  'reminder_at',
  'completed_at',
  'cancelled_at',
  'captured_at',
  'reviewed_at',
  'birthday',
  'created_at',
  'updated_at',
]);

export const RELATIVE_DAY_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: '3', label: '3 天内' },
  { value: '7', label: '7 天内' },
  { value: '14', label: '14 天内' },
  { value: '30', label: '30 天内' },
];

export function fieldTypeOf(field: ObjectFilterField): ObjectFilterFieldType {
  if (field.type) return field.type;
  if (field.key === 'tags') return 'tags';
  if (DATE_KEYS.has(field.key)) return 'date';
  if (field.options.length > 0) return 'enum';
  return 'text';
}

const OPERATOR_LABELS: Record<ObjectFilterOperator, string> = {
  eq: '等于',
  ne: '不等于',
  contains: '包含',
  not_contains: '不包含',
  has_tag: '含标签',
  not_has_tag: '不含标签',
  within_days: '即将到期',
  overdue: '已逾期',
  today: '就在今天',
  before: '早于',
  after: '晚于',
  is_empty: '为空',
  not_empty: '不为空',
};

export function operatorsForField(field: ObjectFilterField): ObjectFilterOperator[] {
  switch (fieldTypeOf(field)) {
    case 'tags':
      return ['has_tag', 'not_has_tag', 'is_empty', 'not_empty'];
    case 'date':
      return ['within_days', 'overdue', 'today', 'before', 'after', 'is_empty', 'not_empty'];
    case 'enum':
      return ['eq', 'ne', 'is_empty', 'not_empty'];
    default:
      return ['contains', 'not_contains', 'eq', 'ne', 'is_empty', 'not_empty'];
  }
}

export function operatorLabel(op: ObjectFilterOperator): string {
  return OPERATOR_LABELS[op];
}

/** 该操作符是否需要输入值。 */
export function conditionNeedsValue(op: ObjectFilterOperator): boolean {
  return op !== 'overdue' && op !== 'today' && op !== 'is_empty' && op !== 'not_empty';
}

/** 条件是否已生效（无值操作符恒生效；有值操作符需填值）。 */
export function isConditionActive(cond: ObjectFilterCondition): boolean {
  if (!cond.field) return false;
  if (!conditionNeedsValue(cond.op)) return true;
  return cond.value.trim().length > 0;
}

function dayKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function parseDateValue(raw: string): Date | null {
  const text = raw.trim();
  if (!text) return null;
  // date-only 按本地日零点处理
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const [y, m, d] = text.split('-').map(Number);
    const date = new Date(y!, (m ?? 1) - 1, d ?? 1);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Extract a comparable string value for a filter field from an object. */
export function objectFieldValue(obj: ShiguangObject, key: string): string {
  if (key === 'tags') return (obj.tags ?? []).join(',');
  if (key === 'spec_urn') return obj.spec_urn;
  const value = obj.payload?.[key];
  return typeof value === 'string' ? value : value == null ? '' : String(value);
}

/** 纯谓词：单个条件求值。 */
export function matchesCondition(
  obj: ShiguangObject,
  cond: ObjectFilterCondition,
  getFieldValue: (obj: ShiguangObject, key: string) => string = objectFieldValue,
  now: Date = new Date()
): boolean {
  if (!isConditionActive(cond)) return true;
  const field = cond.field;
  const value = cond.value.trim();

  // 标签条件走 obj.tags（多选值为逗号分隔：命中任意一个即可）。
  if (cond.op === 'has_tag' || cond.op === 'not_has_tag') {
    const tags = obj.tags ?? [];
    const wanted = value
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const hit = wanted.some((tag) => tags.includes(tag));
    return cond.op === 'has_tag' ? hit : !hit;
  }

  const raw = getFieldValue(obj, field);
  const empty = raw.trim() === '';
  if (cond.op === 'is_empty') return empty;
  if (cond.op === 'not_empty') return !empty;

  if (fieldTypeOf({ key: field, label: field, options: [], type: undefined }) === 'date') {
    const date = parseDateValue(raw);
    if (!date) return false;
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (cond.op === 'overdue') return date.getTime() < today.getTime();
    if (cond.op === 'today') return dayKey(date) === dayKey(today);
    if (cond.op === 'within_days') {
      const days = Number(value);
      if (!Number.isFinite(days) || days < 0) return false;
      const limit = new Date(today.getTime() + days * 86_400_000);
      return date.getTime() >= today.getTime() && date.getTime() <= limit.getTime();
    }
    if (cond.op === 'before' || cond.op === 'after') {
      const bound = parseDateValue(value);
      if (!bound) return false;
      return cond.op === 'before'
        ? date.getTime() < bound.getTime()
        : date.getTime() > bound.getTime();
    }
  }

  switch (cond.op) {
    case 'eq':
      return raw === value;
    case 'ne':
      return raw !== value;
    case 'contains':
      return raw.toLowerCase().includes(value.toLowerCase());
    case 'not_contains':
      return !raw.toLowerCase().includes(value.toLowerCase());
    default:
      return true;
  }
}

/** 纯谓词：整组条件（AND / OR）求值。空条件集恒 true。 */
export function matchesFilterState(
  obj: ShiguangObject,
  state: ObjectFilterState,
  getFieldValue: (obj: ShiguangObject, key: string) => string = objectFieldValue,
  now: Date = new Date()
): boolean {
  const active = state.conditions.filter(isConditionActive);
  if (active.length === 0) return true;
  const evaluate = (cond: ObjectFilterCondition) => matchesCondition(obj, cond, getFieldValue, now);
  return state.combinator === 'or' ? active.some(evaluate) : active.every(evaluate);
}

/** 旧接口兼容：单字段 values（全部 AND）。 */
export function matchesObjectFilters(
  obj: ShiguangObject,
  values: ObjectFilterValues,
  getFieldValue: (obj: ShiguangObject, key: string) => string = objectFieldValue
): boolean {
  for (const [key, selected] of Object.entries(values)) {
    if (!selected || selected === 'all') continue;
    if (key === 'tags') {
      const tags = obj.tags ?? [];
      if (!tags.includes(selected)) return false;
      continue;
    }
    if (getFieldValue(obj, key) !== selected) return false;
  }
  return true;
}

export function fieldLabelOf(fields: readonly ObjectFilterField[], key: string): string {
  return fields.find((field) => field.key === key)?.label ?? key;
}

/** chip 上的人类可读条件文案，例如：`状态 等于 未付`。 */
export function describeCondition(
  cond: ObjectFilterCondition,
  fields: readonly ObjectFilterField[]
): string {
  const field = fields.find((entry) => entry.key === cond.field);
  const label = field?.label ?? cond.field;
  const opLabel = operatorLabel(cond.op);
  if (!conditionNeedsValue(cond.op)) return `${label} ${opLabel}`;
  if (cond.op === 'within_days') {
    const days = RELATIVE_DAY_OPTIONS.find((opt) => opt.value === cond.value)?.label;
    return `${label} ${days ?? `${cond.value} 天内`}`;
  }
  if (cond.op === 'has_tag' || cond.op === 'not_has_tag') {
    const names = cond.value
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .map((t) => `#${t}`);
    return `${label} ${opLabel} ${names.join(' / ')}`;
  }
  const optionLabel = field?.options.find((opt) => opt.value === cond.value)?.label;
  return `${label} ${opLabel} ${optionLabel ?? cond.value}`;
}

/**
 * 旧筛选值兼容（design.md §24.5.1 第 5 条 · item148 遗留）：
 * `overdue` 派生筛选旧 localStorage / 旧视图值兼容 ——
 * 旧布尔 `true` → `overdue`、`false` → `upcoming`；旧三态 `overdue` / `upcoming` / `none` 原样保留。
 * 仅当字段声明三态 options 时映射（否则保持旧布尔语义）。
 */
export function normalizeFilterFieldValue(field: ObjectFilterField, value: string): string {
  if (field.key !== 'overdue') return value;
  const optionValues = field.options.map((opt) => opt.value);
  const threeState = optionValues.includes('overdue') && optionValues.includes('upcoming');
  if (!threeState) return value;
  if (value === 'true') return 'overdue';
  if (value === 'false') return 'upcoming';
  if (value === 'overdue' || value === 'upcoming' || value === 'none') return value;
  return value;
}

function validCondition(raw: unknown, fields: readonly ObjectFilterField[]): ObjectFilterCondition | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const fieldKey = typeof record.field === 'string' ? record.field : '';
  const field = fields.find((entry) => entry.key === fieldKey);
  if (!field) return null;
  const allowed = operatorsForField(field);
  const op =
    typeof record.op === 'string' && (allowed as string[]).includes(record.op)
      ? (record.op as ObjectFilterOperator)
      : allowed[0]!;
  const rawValue = typeof record.value === 'string' ? record.value : '';
  const value = normalizeFilterFieldValue(field, rawValue);
  return {
    id: typeof record.id === 'string' && record.id ? record.id : `f_${fieldKey}_${op}`,
    field: fieldKey,
    op,
    value,
  };
}

/**
 * 解析持久化筛选状态（兼容旧版 `Record<string,string>` 单字段 values）：
 * - 新形状 `{ combinator, conditions }`；
 * - 旧形状 `{ status: 'unpaid', tags: 'work' }` → 转为 AND 下的 eq / has_tag 条件。
 */
export function normalizeFilterState(
  raw: unknown,
  fields: readonly ObjectFilterField[]
): ObjectFilterState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { combinator: 'and', conditions: [] };
  }
  const record = raw as Record<string, unknown>;
  if (Array.isArray(record.conditions)) {
    const conditions = record.conditions
      .map((entry) => validCondition(entry, fields))
      .filter((entry): entry is ObjectFilterCondition => Boolean(entry));
    return { combinator: record.combinator === 'or' ? 'or' : 'and', conditions };
  }
  // 旧版 values 映射迁移。
  const conditions: ObjectFilterCondition[] = [];
  for (const [key, value] of Object.entries(record)) {
    if (typeof value !== 'string' || !value || value === 'all') continue;
    const field = fields.find((entry) => entry.key === key);
    if (!field) continue;
    const type = fieldTypeOf(field);
    conditions.push({
      id: `legacy_${key}`,
      field: key,
      op: type === 'tags' ? 'has_tag' : type === 'date' ? 'eq' : 'eq',
      value: normalizeFilterFieldValue(field, value),
    });
  }
  return { combinator: 'and', conditions };
}

function nextConditionId(): string {
  return `fc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

/** 由条件列表派生兼容旧接口的 values（仅 eq 条件）。 */
function legacyValuesFrom(state: ObjectFilterState): ObjectFilterValues {
  const out: ObjectFilterValues = {};
  for (const cond of state.conditions) {
    if (cond.op === 'eq' && isConditionActive(cond)) out[cond.field] = cond.value;
  }
  return out;
}

/** R9 修复重复 key：把字段选项里自带的 `all` 哨兵剔除后，再补统一的「全部X」项。 */
export function withAllOption(field: ObjectFilterField): Array<{ value: string; label: string }> {
  return [
    { value: 'all', label: `全部${field.label}` },
    ...field.options.filter((option) => option.value !== 'all'),
  ];
}

const selectClass = `${CONTROL_TOKENS.field} cursor-pointer`;

export function ValueControl({
  field,
  cond,
  onChange,
}: {
  field: ObjectFilterField;
  cond: ObjectFilterCondition;
  onChange: (value: string) => void;
}) {
  const type = fieldTypeOf(field);
  if (!conditionNeedsValue(cond.op)) return null;
  if (cond.op === 'within_days') {
    return (
      <select
        aria-label={`${field.label}时限`}
        value={cond.value || '7'}
        onChange={(e) => onChange(e.target.value)}
        className={selectClass}
      >
        {RELATIVE_DAY_OPTIONS.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    );
  }
  if (cond.op === 'before' || cond.op === 'after') {
    return (
      <input
        type="date"
        aria-label={`${field.label}日期`}
        value={cond.value}
        onChange={(e) => onChange(e.target.value)}
        className={CONTROL_TOKENS.field}
      />
    );
  }
  const options =
    cond.op === 'has_tag' || cond.op === 'not_has_tag'
      ? field.options
      : type === 'enum'
        ? field.options
        : [];
  if (options.length > 0) {
    return (
      <select
        aria-label={`${field.label}取值`}
        value={cond.value}
        onChange={(e) => onChange(e.target.value)}
        className={selectClass}
      >
        <option value="">选择…</option>
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    );
  }
  return (
    <input
      type="text"
      aria-label={`${field.label}取值`}
      value={cond.value}
      placeholder="输入关键字…"
      onChange={(e) => onChange(e.target.value)}
      className={CONTROL_TOKENS.field}
    />
  );
}

export function useObjectFilters(specUrn: string, fields: readonly ObjectFilterField[]) {
  const storageKey = `${STORAGE_PREFIX}${specUrn}`;
  const fieldsRef = useRef(fields);
  fieldsRef.current = fields;
  const fieldSignature = fields
    .map((f) => `${f.key}:${f.type ?? ''}:${f.options.map((o) => `${o.value}=${o.label}`).join(',')}`)
    .join('|');

  const [state, setState] = useState<ObjectFilterState>(() => {
    if (typeof window === 'undefined') return { combinator: 'and', conditions: [] };
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (!raw) return { combinator: 'and', conditions: [] };
      return normalizeFilterState(JSON.parse(raw), fields);
    } catch {
      return { combinator: 'and', conditions: [] };
    }
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !storageKey) return;
    window.localStorage.setItem(storageKey, JSON.stringify(state));
  }, [storageKey, state]);

  // 字段集合变化（新增/改名）后重新归一化，丢弃失效条件。
  useEffect(() => {
    setState((prev) => {
      const normalized = normalizeFilterState(prev, fieldsRef.current);
      return JSON.stringify(normalized) === JSON.stringify(prev) ? prev : normalized;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fieldSignature]);

  const activeConditions = useMemo(() => state.conditions.filter(isConditionActive), [state]);
  const activeCount = activeConditions.length;

  const values = useMemo(() => legacyValuesFrom(state), [state]);

  const addCondition = useCallback(
    (fieldKey?: string) => {
      setState((prev) => {
        const list = fieldsRef.current;
        const field = (fieldKey ? list.find((f) => f.key === fieldKey) : undefined) ?? list[0];
        if (!field) return prev;
        const ops = operatorsForField(field);
        const op = ops[0]!;
        const id = nextConditionId();
        // 默认值：within_days → 7；其余空。
        const value = op === 'within_days' ? '7' : '';
        return { ...prev, conditions: [...prev.conditions, { id, field: field.key, op, value }] };
      });
    },
    []
  );

  const updateCondition = useCallback((id: string, patch: Partial<ObjectFilterCondition>) => {
    setState((prev) => ({
      ...prev,
      conditions: prev.conditions.map((cond) => {
        if (cond.id !== id) return cond;
        let next = { ...cond, ...patch };
        // 换字段时重置操作符与值（避免携带不匹配的 op/value）。
        if (patch.field && patch.field !== cond.field) {
          const field = fieldsRef.current.find((f) => f.key === patch.field);
          const ops: ObjectFilterOperator[] = field ? operatorsForField(field) : ['eq'];
          const op = ops[0]!;
          next = { ...next, op, value: op === 'within_days' ? '7' : '' };
        }
        // 换操作符时按新操作符重置不合适的值。
        if (patch.op && patch.op !== cond.op) {
          const needs = conditionNeedsValue(patch.op);
          if (!needs) next.value = '';
          else if (patch.op === 'within_days') next.value = cond.value || '7';
          else if (cond.op === 'within_days' || !needs) next.value = '';
        }
        return next;
      }),
    }));
  }, []);

  const removeCondition = useCallback((id: string) => {
    setState((prev) => ({ ...prev, conditions: prev.conditions.filter((cond) => cond.id !== id) }));
  }, []);

  const setCombinator = useCallback((combinator: 'and' | 'or') => {
    setState((prev) => ({ ...prev, combinator }));
  }, []);

  const clearFilters = useCallback(
    () => setState((prev) => ({ combinator: prev.combinator, conditions: [] })),
    []
  );

  // 兼容旧接口：按字段设置单个 eq / has_tag 条件（value 为空或 'all' 即移除该字段条件）。
  const setFilter = useCallback((key: string, value: string) => {
    setState((prev) => {
      const field = fieldsRef.current.find((f) => f.key === key);
      const others = prev.conditions.filter((cond) => cond.field !== key || cond.op !== 'eq');
      if (!value || value === 'all') {
        return {
          ...prev,
          conditions: prev.conditions.filter(
            (cond) => !(cond.field === key && (cond.op === 'eq' || cond.op === 'has_tag'))
          ),
        };
      }
      const op: ObjectFilterOperator =
        field && fieldTypeOf(field) === 'tags' ? 'has_tag' : 'eq';
      const existing = prev.conditions.find((cond) => cond.field === key && cond.op === op);
      if (existing) {
        return {
          ...prev,
          conditions: prev.conditions.map((cond) =>
            cond.id === existing.id ? { ...cond, value } : cond
          ),
        };
      }
      return {
        ...prev,
        conditions: [
          ...others,
          { id: nextConditionId(), field: key, op, value },
        ],
      };
    });
  }, []);

  const matches = useCallback(
    (obj: ShiguangObject, getFieldValue?: (obj: ShiguangObject, key: string) => string) =>
      matchesFilterState(obj, state, getFieldValue),
    [state]
  );

  /** 弹层里的条件构建器（ListTools 的 `extra`）。 */
  const filterNodes: ReactNode = useMemo(
    () => (
      <div className="space-y-1.5" data-filter-builder>
        <div className="flex items-center justify-between gap-1.5">
          <span className="sg-field-label">筛选条件</span>
          <div
            className="inline-flex overflow-hidden rounded-md border border-line"
            role="group"
            aria-label="条件组合方式"
          >
            {(['and', 'or'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setCombinator(mode)}
                aria-pressed={state.combinator === mode}
                title={mode === 'and' ? '全部条件同时满足（AND）' : '任一条件满足即可（OR）'}
                className={`px-1.5 py-1 text-label transition-colors ${
                  state.combinator === mode
                    ? 'bg-accent-solid text-white'
                    : 'text-ink-secondary hover:bg-surface-muted hover:text-ink'
                }`}
              >
                {mode === 'and' ? '全部满足' : '任一满足'}
              </button>
            ))}
          </div>
        </div>

        {state.conditions.length === 0 && (
          <p className="text-meta text-ink-muted">暂无筛选条件</p>
        )}

        {state.conditions.map((cond) => {
          const field = fields.find((entry) => entry.key === cond.field);
          if (!field) return null;
          const ops = operatorsForField(field);
          return (
            <div
              key={cond.id}
              data-filter-condition={cond.id}
              className="flex flex-col gap-1 rounded-md border border-line/70 bg-surface p-1"
            >
              <div className="flex items-center gap-1">
                <select
                  aria-label="筛选字段"
                  value={cond.field}
                  onChange={(e) => updateCondition(cond.id, { field: e.target.value })}
                  className={selectClass}
                >
                  {fields.map((entry) => (
                    <option key={entry.key} value={entry.key}>
                      {entry.label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="筛选操作符"
                  value={cond.op}
                  onChange={(e) =>
                    updateCondition(cond.id, { op: e.target.value as ObjectFilterOperator })
                  }
                  className={selectClass}
                >
                  {ops.map((op) => (
                    <option key={op} value={op}>
                      {operatorLabel(op)}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => removeCondition(cond.id)}
                  aria-label="删除这个筛选条件"
                  title="删除条件"
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-surface-muted hover:text-status-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 max-md:h-11 max-md:w-11"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
              <ValueControl
                field={field}
                cond={cond}
                onChange={(value) => updateCondition(cond.id, { value })}
              />
            </div>
          );
        })}

        <div className="flex items-center justify-between gap-1.5">
          <button
            type="button"
            onClick={() => addCondition()}
            data-filter-add-condition
            className="inline-flex items-center gap-1 rounded-md border border-dashed border-line-strong px-1.5 py-0.5 text-label font-medium text-ink-secondary transition-colors hover:border-accent hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            <Plus className="h-3 w-3" aria-hidden="true" />
            添加条件
          </button>
          {activeCount > 0 && (
            <button
              type="button"
              onClick={clearFilters}
              className="text-label text-accent hover:underline"
            >
              清空筛选
            </button>
          )}
        </div>
      </div>
    ),
    // fieldSignature 覆盖字段/选项结构；state 驱动条件行渲染。
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fieldSignature, state, activeCount, addCondition, updateCondition, removeCondition, setCombinator, clearFilters]
  );

  /** 工具栏下方的已生效筛选 chips（逐个删除 / 一键清空）。 */
  const filterChips: ReactNode = useMemo(() => {
    if (activeConditions.length === 0) return null;
    return (
      <div
        className="flex flex-wrap items-center gap-1"
        data-filter-chips
        role="region"
        aria-label="已生效筛选"
      >
        {activeConditions.length > 1 && (
          <span className="sg-meta rounded-full border border-line bg-surface-muted/70 px-1.5 py-0.5">
            {state.combinator === 'or' ? '任一满足' : '全部满足'}
          </span>
        )}
        {activeConditions.map((cond) => (
          <span
            key={cond.id}
            data-filter-chip={cond.field}
            className="inline-flex max-w-full items-center gap-1 rounded-full border border-accent/40 bg-accent-soft px-1.5 py-0.5 text-label font-medium text-accent"
          >
            <span className="truncate">{describeCondition(cond, fields)}</span>
            <button
              type="button"
              onClick={() => removeCondition(cond.id)}
              aria-label={`移除筛选：${describeCondition(cond, fields)}`}
              title="移除这个条件"
              className="shrink-0 rounded-full p-0.5 transition-colors hover:bg-accent-solid/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
            >
              <X className="h-2.5 w-2.5" aria-hidden="true" />
            </button>
          </span>
        ))}
        <button
          type="button"
          onClick={clearFilters}
          data-filter-clear-all
          className="text-label text-ink-muted transition-colors hover:text-accent hover:underline"
        >
          清除全部
        </button>
      </div>
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fieldSignature, state, activeConditions, removeCondition, clearFilters]);

  return {
    /** 旧接口：单字段 values（仅 eq 条件）。 */
    values,
    setFilter,
    clearFilters,
    activeCount,
    matches,
    filterNodes,
    filterChips,
    /** 完整状态（条件 + 组合方式）。 */
    state,
    addCondition,
    updateCondition,
    removeCondition,
    setCombinator,
  };
}
