/**
 * v3.0 显示格式化层（design.md §22.8 / §24.5 · architecture-v3 §2.1 · Item 133）。
 *
 * 所有视图（table / board / gallery / list / feed / timeline）与右侧栏字段值读取对象时，
 * **只允许**通过 `fieldDisplay(def, value, ctx)` 得到 `FieldDisplay`；禁止把 raw value
 * 直接输出到 DOM（修 R31 P0-1：原始枚举 / 原始 ISO / `[object Object]` / 逗号标签）。
 *
 * 纯函数：不读 DOM、不读 localStorage、不依赖 React；`ctx = { now, tz, compact }` 注入。
 * 17 个 kind 全覆盖：
 *   text / longtext / enum / priority / status / tags / date / datetime / time /
 *   number / money / percent / progress / subtasks / bool / refs / url
 * （另容忍 `derived`：仅筛选面板用，不作为数据列）。
 */
import type { StatusTone } from '../design/designTokens';

export type FieldKind =
  | 'text'
  | 'longtext'
  | 'enum'
  | 'priority'
  | 'status'
  | 'tags'
  | 'date'
  | 'datetime'
  | 'time'
  | 'number'
  | 'money'
  | 'percent'
  | 'progress'
  | 'subtasks'
  | 'bool'
  | 'refs'
  | 'url';

export const FIELD_KINDS: readonly FieldKind[] = [
  'text',
  'longtext',
  'enum',
  'priority',
  'status',
  'tags',
  'date',
  'datetime',
  'time',
  'number',
  'money',
  'percent',
  'progress',
  'subtasks',
  'bool',
  'refs',
  'url',
] as const;

export interface FieldOption {
  value: string;
  /** 中文标签（表头 / 徽标 / 选项都取它）。 */
  label: string;
  tone?: StatusTone;
}

export interface FieldDef<T = unknown> {
  key: string;
  label: string;
  kind: FieldKind | 'derived';
  options?: FieldOption[];
  align?: 'left' | 'right' | 'center';
  writable?: boolean;
  derived?: boolean;
  width?: number;
  maxChars?: number;
  display?: (obj: T) => unknown;
}

export type FieldAlign = 'left' | 'right' | 'center';

export interface FieldDisplayChip {
  label: string;
  tone?: StatusTone;
}

export interface FieldDisplay {
  /** 已格式化文本（永不为 `[object Object]` / ISO / 英文枚举）。 */
  text: string;
  tone?: StatusTone;
  icon?: 'flag' | 'check' | 'link';
  /** 标签胶囊（Kind=tags 时最多 2 个 + `+N`）。 */
  chips?: FieldDisplayChip[];
  align: FieldAlign;
  /** 空值占位 `—`。 */
  isPlaceholder?: boolean;
  /** 全文 tooltip（截断 / chips 全量时）。 */
  title?: string;
}

export interface FieldDisplayContext {
  /** 当前时间毫秒（默认 Date.now()）；用于今天/明天/昨天与相对年份。 */
  now?: number;
  /** IANA 时区（缺省使用运行环境本地时区）。 */
  tz?: string;
  /** 紧凑（卡片 / 列表 meta）。日期/数字输出保持同一短格式。 */
  compact?: boolean;
}

const PLACEHOLDER = '—';
const UNKNOWN_OPTION = '未设置';
const EMPTY_TAGS = new Set(['', '[]', '{}', 'null', 'undefined']);

/** 各 kind 的默认对齐（design.md §4.3 对齐矩阵：文本/枚举左，数值/日期右）。 */
export function defaultAlignOf(kind: FieldKind | 'derived'): FieldAlign {
  switch (kind) {
    case 'date':
    case 'datetime':
    case 'time':
    case 'number':
    case 'money':
    case 'percent':
    case 'progress':
    case 'subtasks':
      return 'right';
    default:
      return 'left';
  }
}

function isNil(value: unknown): boolean {
  return value === null || value === undefined;
}

function isEmptyValue(value: unknown): boolean {
  if (isNil(value)) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'object') {
    // 空对象（无 key）视作空值；有 key 的对象按字段语义处理。
    return Object.keys(value as Record<string, unknown>).length === 0;
  }
  return false;
}

function collapseWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * 任意值 → 可读标签（永不返回 `[object Object]`）。
 * 支持对象 { label / name / title / text / value / id }。
 */
export function safeLabel(value: unknown, fallback = PLACEHOLDER): string {
  if (isNil(value)) return fallback;
  if (typeof value === 'string') return collapseWhitespace(value) || fallback;
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : fallback;
  if (typeof value === 'boolean') return value ? '是' : '否';
  if (typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    for (const key of ['label', 'name', 'title', 'text', 'value', 'display_name', 'nickname']) {
      const v = rec[key];
      if (typeof v === 'string' && v.trim()) return collapseWhitespace(v);
      if (typeof v === 'number' && Number.isFinite(v)) return String(v);
    }
    if (typeof rec.id === 'string' && rec.id.trim()) return rec.id.trim();
    if (typeof rec.object_id === 'string' && rec.object_id.trim()) return rec.object_id.trim();
    // 最后兜底：列出原始值的可读形式，绝不返回 [object Object]。
    const primitives = Object.values(rec)
      .filter((v) => typeof v === 'string' || typeof v === 'number')
      .map((v) => String(v).trim())
      .filter(Boolean);
    return primitives.length > 0 ? primitives.join(' ') : fallback;
  }
  const str = String(value);
  return str === '[object Object]' ? fallback : collapseWhitespace(str) || fallback;
}

function truncate(text: string, maxChars?: number): { text: string; truncated: boolean } {
  if (!maxChars || maxChars <= 0 || text.length <= maxChars) return { text, truncated: false };
  return { text: `${text.slice(0, maxChars)}…`, truncated: true };
}

// ── 日期 / 时间 ────────────────────────────────────────────────────────────

interface DateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function partsFormatter(tz?: string): Intl.DateTimeFormat {
  const key = tz ?? '__local__';
  let fmt = formatterCache.get(key);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-CA', {
      ...(tz ? { timeZone: tz } : {}),
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    formatterCache.set(key, fmt);
  }
  return fmt;
}

function toDate(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'number' && Number.isFinite(value)) {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof value === 'string') {
    const s = value.trim();
    if (!s) return null;
    // 仅时刻字符串交给 time 分支处理
    if (!/^\d{1,2}:\d{2}/.test(s)) {
      const d = new Date(s);
      if (!Number.isNaN(d.getTime())) return d;
    }
  }
  return null;
}

function datePartsOf(d: Date, tz?: string): DateParts {
  const parts = partsFormatter(tz).formatToParts(d);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour') % 24,
    minute: get('minute'),
  };
}

const pad2 = (n: number) => String(n).padStart(2, '0');
const hhmm = (p: DateParts) => `${pad2(p.hour)}:${pad2(p.minute)}`;
const mmdd = (p: DateParts) => `${pad2(p.month)}-${pad2(p.day)}`;
const ymd = (p: DateParts) => `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;

function calendarDayNumber(p: DateParts): number {
  return Math.floor(Date.UTC(p.year, p.month - 1, p.day) / 86_400_000);
}

function formatDate(value: unknown, ctx: FieldDisplayContext): string {
  const d = toDate(value);
  if (!d) return safeLabel(value);
  const p = datePartsOf(d, ctx.tz);
  const nowP = datePartsOf(new Date(ctx.now ?? Date.now()), ctx.tz);
  return p.year === nowP.year ? mmdd(p) : ymd(p);
}

function formatDateTime(value: unknown, ctx: FieldDisplayContext): string {
  const d = toDate(value);
  if (!d) return safeLabel(value);
  const p = datePartsOf(d, ctx.tz);
  const nowP = datePartsOf(new Date(ctx.now ?? Date.now()), ctx.tz);
  const diff = calendarDayNumber(p) - calendarDayNumber(nowP);
  if (diff === 0) return `今天 ${hhmm(p)}`;
  if (diff === 1) return `明天 ${hhmm(p)}`;
  if (diff === -1) return `昨天 ${hhmm(p)}`;
  const datePart = p.year === nowP.year ? mmdd(p) : ymd(p);
  return `${datePart} ${hhmm(p)}`;
}

function formatTime(value: unknown, ctx: FieldDisplayContext): string {
  if (typeof value === 'string') {
    const m = /^(\d{1,2}):(\d{2})/.exec(value.trim());
    if (m && !/\d{4}-\d{2}-\d{2}/.test(value)) {
      const h = Number(m[1]);
      const min = Number(m[2]);
      if (h >= 0 && h <= 23 && min >= 0 && min <= 59) return `${pad2(h)}:${pad2(min)}`;
    }
  }
  const d = toDate(value);
  if (!d) return safeLabel(value);
  return hhmm(datePartsOf(d, ctx.tz));
}

// ── 数值 ──────────────────────────────────────────────────────────────────

function toNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const cleaned = value.replace(/[¥￥$,\s]/g, '').replace(/万$/, '');
    if (!cleaned) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function groupNumber(n: number, fractionDigits?: { min: number; max: number }): string {
  const abs = Math.abs(n);
  const max = fractionDigits?.max ?? (Number.isInteger(n) ? 0 : 2);
  const min = fractionDigits?.min ?? 0;
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: min,
    maximumFractionDigits: max,
  }).format(abs);
  return n < 0 ? `-${formatted}` : formatted;
}

function formatNumber(value: unknown): string | null {
  const n = toNumber(value);
  if (n == null) return null;
  return groupNumber(n);
}

function formatMoney(value: unknown): string | null {
  const n = toNumber(value);
  if (n == null) return null;
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  if (abs >= 10_000) {
    const wan = abs / 10_000;
    const rounded = Math.round(wan * 10) / 10;
    const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
    return `${sign}¥${text} 万`;
  }
  if (Number.isInteger(abs)) {
    return `${sign}¥${new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(abs)}`;
  }
  return `${sign}¥${new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(abs)}`;
}

function formatPercent(value: unknown): string | null {
  let n = toNumber(typeof value === 'string' ? value.replace(/%$/, '') : value);
  if (n == null) return null;
  // 0.6 形式（0 < |n| < 1）视为比率，转 60%；否则按百分数直出。
  if (Math.abs(n) < 1 && n !== 0) n *= 100;
  const rounded = Math.round(n * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}%`;
}

function formatProgress(value: unknown): string | null {
  if (Array.isArray(value)) {
    const done = value.filter((v) => v === true || (v && typeof v === 'object' && (v as Record<string, unknown>).done === true)).length;
    return `${done}/${value.length}`;
  }
  if (value && typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    const total = toNumber(rec.total ?? rec.count);
    const done = toNumber(rec.done ?? rec.current ?? rec.completed ?? rec.value);
    if (total != null && total > 0 && done != null) {
      return `${Math.max(0, Math.min(total, Math.round(done)))}/${Math.round(total)}`;
    }
    const pct = toNumber(rec.percent ?? rec.progress);
    if (pct != null) return formatPercent(pct);
  }
  return formatPercent(value);
}

function formatSubtasks(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^\d+\s*\/\s*\d+$/.test(trimmed)) return trimmed.replace(/\s+/g, '');
    if (!trimmed) return null;
    return trimmed;
  }
  if (Array.isArray(value)) {
    const total = value.length;
    const done = value.filter((item) => {
      if (item === true) return true;
      if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        return rec.done === true || rec.completed === true || rec.checked === true || rec.status === 'done';
      }
      return false;
    }).length;
    return `${done}/${total}`;
  }
  if (value && typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    if (Array.isArray(rec.items)) return formatSubtasks(rec.items);
    const total = toNumber(rec.total ?? rec.count);
    const done = toNumber(rec.done ?? rec.completed ?? rec.checked);
    if (total != null && done != null) return `${Math.round(done)}/${Math.round(total)}`;
  }
  const n = toNumber(value);
  if (n != null) return String(Math.round(n));
  return null;
}

function formatBool(value: unknown): string | null {
  if (typeof value === 'boolean') return value ? '是' : '否';
  if (typeof value === 'number') return value !== 0 ? '是' : '否';
  if (typeof value === 'string') {
    const s = value.trim().toLowerCase();
    if (['true', '1', 'yes', 'y', '是', 'on'].includes(s)) return '是';
    if (['false', '0', 'no', 'n', '否', 'off'].includes(s)) return '否';
  }
  return null;
}

// ── 集合 ──────────────────────────────────────────────────────────────────

interface RawTag {
  label: string;
  tone?: StatusTone;
}

function normalizeTags(value: unknown): RawTag[] {
  let list: unknown[];
  if (Array.isArray(value)) list = value;
  else if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed || EMPTY_TAGS.has(trimmed)) return [];
    list = trimmed.split(/[,，、]/).map((s) => s.trim()).filter(Boolean);
  } else if (value && typeof value === 'object') list = [value];
  else return [];
  const out: RawTag[] = [];
  for (const item of list) {
    if (item && typeof item === 'object') {
      const rec = item as Record<string, unknown>;
      const label = safeLabel(item, '');
      if (!label) continue;
      const tone = typeof rec.tone === 'string' ? (rec.tone as StatusTone) : undefined;
      out.push({ label, tone });
    } else {
      const label = safeLabel(item, '');
      if (label) out.push({ label });
    }
  }
  return out;
}

function formatTags(value: unknown): { chips: FieldDisplayChip[]; text: string; title?: string } {
  const tags = normalizeTags(value);
  if (tags.length === 0) return { chips: [], text: PLACEHOLDER };
  const maxShown = 2;
  const chips: FieldDisplayChip[] = tags.slice(0, maxShown).map(({ label, tone }) => (tone ? { label, tone } : { label }));
  const rest = tags.length - maxShown;
  if (rest > 0) chips.push({ label: `+${rest}` });
  const text = chips.map((c) => c.label).join(' ');
  return { chips, text, title: tags.map((t) => t.label).join('、') };
}

function formatRefs(value: unknown): { text: string; title?: string } {
  let list: unknown[];
  if (Array.isArray(value)) list = value;
  else if (value && typeof value === 'object') list = [value];
  else if (typeof value === 'string') list = value.split(/[,，、]/).map((s) => s.trim()).filter(Boolean);
  else return { text: PLACEHOLDER };
  const names = list.map((item) => safeLabel(item, '')).filter(Boolean);
  if (names.length === 0) return { text: PLACEHOLDER };
  const title = names.join('、');
  if (names.length <= 3) return { text: title, title };
  return { text: `${names.slice(0, 3).join('、')} +${names.length - 3}`, title };
}

function formatUrl(value: unknown, def: FieldDef): { text: string; title: string } {
  const raw = typeof value === 'string' ? value.trim() : safeLabel(value);
  let host = raw;
  try {
    const parsed = new URL(raw.includes('://') ? raw : `https://${raw}`);
    host = parsed.hostname.replace(/^www\./i, '');
  } catch {
    host = raw.replace(/^https?:\/\//i, '').replace(/^www\./i, '');
  }
  if (!host) host = raw;
  const { text, truncated } = truncate(host, def.maxChars ?? 32);
  return { text: truncated ? text : text, title: raw };
}

function formatEnum(def: FieldDef, value: unknown, kind: 'enum' | 'priority' | 'status'): FieldDisplay {
  const raw = String(value).trim();
  const options = def.options ?? [];
  const isDev = typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production';
  if (options.length === 0 && isDev && typeof console !== 'undefined' && console.warn) {
    console.warn(`[fieldDisplay] ${kind} 字段 ${def.key} 缺少 options（design.md §24.5）`);
  }
  const matched = options.find((opt) => opt.value === raw);
  if (!matched) {
    return {
      text: UNKNOWN_OPTION,
      align: def.align ?? 'left',
      isPlaceholder: true,
      ...(kind === 'priority' ? { icon: 'flag' as const } : {}),
    };
  }
  return {
    text: matched.label,
    tone: matched.tone,
    align: def.align ?? 'left',
    ...(kind === 'priority' ? { icon: 'flag' as const } : {}),
  };
}

/**
 * 字段值 → 展示模型（design.md §22.8 / §24.5）。
 */
export function fieldDisplay(def: FieldDef, value: unknown, ctx: FieldDisplayContext = {}): FieldDisplay {
  const align = def.align ?? defaultAlignOf(def.kind);
  const placeholder = (): FieldDisplay => ({ text: PLACEHOLDER, align, isPlaceholder: true });

  if (isEmptyValue(value)) return placeholder();

  switch (def.kind) {
    case 'text': {
      const full = collapseWhitespace(safeLabel(value));
      if (!full) return placeholder();
      const { text, truncated } = truncate(full, def.maxChars);
      return truncated ? { text, align, title: full } : { text, align };
    }
    case 'longtext': {
      const full = collapseWhitespace(safeLabel(value));
      if (!full) return placeholder();
      const { text, truncated } = truncate(full, def.maxChars ?? 80);
      return truncated ? { text, align, title: full } : { text, align, title: full };
    }
    case 'enum':
    case 'priority':
    case 'status':
      return formatEnum(def, value, def.kind);
    case 'tags': {
      const tags = formatTags(value);
      if (tags.chips.length === 0) return placeholder();
      return { text: tags.text, chips: tags.chips, align, title: tags.title };
    }
    case 'date': {
      const text = formatDate(value, ctx);
      return text === PLACEHOLDER ? placeholder() : { text, align };
    }
    case 'datetime': {
      const text = formatDateTime(value, ctx);
      return text === PLACEHOLDER ? placeholder() : { text, align };
    }
    case 'time': {
      const text = formatTime(value, ctx);
      return text === PLACEHOLDER ? placeholder() : { text, align };
    }
    case 'number': {
      const text = formatNumber(value);
      return text == null ? (isEmptyValue(value) ? placeholder() : { text: safeLabel(value), align }) : { text, align };
    }
    case 'money': {
      const text = formatMoney(value);
      return text == null ? (isEmptyValue(value) ? placeholder() : { text: safeLabel(value), align }) : { text, align };
    }
    case 'percent': {
      const text = formatPercent(value);
      return text == null ? placeholder() : { text, align };
    }
    case 'progress': {
      const text = formatProgress(value);
      return text == null ? placeholder() : { text, align };
    }
    case 'subtasks': {
      const text = formatSubtasks(value);
      return text == null ? placeholder() : { text, align };
    }
    case 'bool': {
      const text = formatBool(value);
      if (text == null) return placeholder();
      return { text, align, ...(text === '是' ? { icon: 'check' as const } : {}) };
    }
    case 'refs': {
      const refs = formatRefs(value);
      if (refs.text === PLACEHOLDER) return placeholder();
      return { text: refs.text, align, title: refs.title };
    }
    case 'url': {
      const url = formatUrl(value, def);
      return { text: url.text, align, title: url.title, icon: 'link' as const };
    }
    default: {
      // 'derived'（仅筛选面板）或未知 kind：安全文本，绝不输出 [object Object]。
      const text = typeof value === 'boolean' ? (value ? '是' : '否') : truncate(collapseWhitespace(safeLabel(value)), def.maxChars ?? 80).text;
      return text ? { text, align } : placeholder();
    }
  }
}

/** 便捷：只取格式化文本（调用方不关心 tone/chips 时用）。 */
export function fieldDisplayText(def: FieldDef, value: unknown, ctx?: FieldDisplayContext): string {
  return fieldDisplay(def, value, ctx).text;
}
