/**
 * DataView 字段单元格渲染（design.md §4.3.1 / §24.5 / §24.8 · Item 134 / Item 151）。
 *
 * 所有视图的唯一字段展示出口：先走 `fieldDisplay` 得到 `{ text, tone, icon, chips, align }`，
 * 再按 kind 渲染（枚举/状态 → 语义色点 + 中文标签；优先级 → 旗标 + 标签；标签 → 胶囊；
 * 日期/数字 → tabular-nums；子任务 → 计数；布尔 → ✓ + 文案）。**禁止** raw 值直出。
 *
 * Item 151（§4.3.1 对齐唯一出口 + §24.5.1 展示扩展）：
 * - `getCellAlign(def)` 为表头（th）与单元格（td）共享的唯一对齐出口
 *   （left → justify-start/text-left；right → justify-end/text-right + tabular-nums；
 *   center → justify-center/text-center；bool / 操作 / 选择列 center）；
 * - 空值占位 `—` 继承同列实值字号档（title 14/500、status/enum/priority 12/500、tags 11/14、
 *   数值/日期 14/24 tabular、meta 12/17），颜色 `text-ink-muted/70`；
 * - 消费 schema 展示扩展：`renderFieldAffix(fieldKey, obj, ctx)` 非 null 时以返回节点为准；
 *   标题单元格额外消费 `renderTitleLeading`（完成勾选 / 头像）与 `renderTitleBadges`（Pin / 我 / 归档）。
 */
import { Check, Flag, Link2 } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import { STATUS_TONE_CLASS, type StatusTone } from '../../design/designTokens';
import { defaultAlignOf, type FieldDisplay, type FieldDisplayContext } from '../../utils/fieldDisplay';
import { tagHue, tagLabel } from '../shared/Tag';
import { displayOf, titleKeyOf } from './dataViewModel';
import type { ObjectViewSchema, ViewFieldDef } from './types';

const TONE_TEXT_CLASS: Record<StatusTone, string> = {
  neutral: 'text-ink-muted',
  muted: 'text-ink-muted',
  info: 'text-status-info',
  success: 'text-status-success',
  warning: 'text-status-warning',
  danger: 'text-status-danger',
};

const TONE_FLAG_FILLED: ReadonlySet<StatusTone> = new Set(['danger', 'warning', 'success', 'info']);

/** 数值 / 日期档 kind（右对齐 + tabular-nums；对齐矩阵与字号档共用单一清单）。 */
const NUMERIC_KINDS: ReadonlySet<string> = new Set([
  'date',
  'datetime',
  'time',
  'number',
  'money',
  'percent',
  'progress',
  'subtasks',
]);

export type CellAlignValue = 'left' | 'right' | 'center';

export interface CellAlignInfo {
  /** 归一化对齐值（写入 `data-column-align`）。 */
  align: CellAlignValue;
  /** 表头 / 单元格根 text-align 工具类。 */
  textAlignClass: string;
  /** flex 包装层 justify-content 工具类。 */
  justifyClass: string;
  /** 是否右对齐数字档（需 tabular-nums）。 */
  tabular: boolean;
  /** `textAlignClass + tabular-nums`（th / td 根直接用）。 */
  rootClass: string;
  /** 兼容旧 `alignClassOf` 输出（text-align + tabular）。 */
  legacyClass: string;
}

export type CellAlignInput = Pick<ViewFieldDef, 'kind' | 'align'> & {
  key?: string;
  label?: string;
};

/**
 * 对齐唯一出口（design.md §4.3.1）：显式 `def.align` 优先；否则按 kind：
 * 数值 / 日期 → right + tabular；bool / 操作 / 选择 → center；其余 left。
 */
export function getCellAlign(def: CellAlignInput): CellAlignInfo {
  const key = def.key ?? '';
  const label = def.label ?? '';
  const isAction = key === 'actions' || key === 'selection' || /操作/.test(label);
  const fallback: CellAlignValue = isAction || def.kind === 'bool' ? 'center' : defaultAlignOf(def.kind);
  const align: CellAlignValue = def.align ?? fallback;
  const textAlignClass = align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left';
  const justifyClass =
    align === 'right' ? 'justify-end' : align === 'center' ? 'justify-center' : 'justify-start';
  const tabular = align === 'right';
  const rootClass = `${textAlignClass}${tabular ? ' tabular-nums' : ''}`;
  return { align, textAlignClass, justifyClass, tabular, rootClass, legacyClass: rootClass };
}

/** 兼容旧导出：仅返回 text-align(+tabular) 工具类。 */
export function alignClassOf(def: Pick<ViewFieldDef, 'kind' | 'align'>): string {
  return getCellAlign(def).legacyClass;
}

/**
 * 空值 / 实值共用的字号字重档（Item 151 · §4.2 空值占位同所在列实值档）。
 * 只在 `size` + `kind` 上取值，占位符与实值必须同档（仅颜色 `text-ink-muted/70` 降权）。
 */
export function cellTextClassOf(
  def: Pick<ViewFieldDef, 'kind'> & { key?: string },
  size: 'title' | 'cell' | 'meta'
): string {
  const kind = def.kind;
  // 标签 11/14/500（DataView 内显式声明，不依赖 Tailwind 可能被裁剪的 text-tag 工具类）。
  if (kind === 'tags') return 'sg-dataview-tag-text';
  if (size === 'title') return 'text-body font-medium';
  if (kind === 'status' || kind === 'enum' || kind === 'priority') return 'text-meta font-medium';
  if (size === 'meta') return 'text-meta';
  if (NUMERIC_KINDS.has(kind)) return 'text-body tabular-nums';
  return 'text-body';
}

/** 空值占位 `—` 样式：继承实值档位 + 统一 `text-ink-muted/70`。 */
export function placeholderClassOf(
  def: Pick<ViewFieldDef, 'kind'> & { key?: string },
  size: 'title' | 'cell' | 'meta'
): string {
  return `${cellTextClassOf(def, size)} text-ink-muted/70`;
}

/**
 * 标题前导槽宽度（Item 151）：表头 title label 与单元格标题文字同起点，
 * 前导控件（待办：子任务展开 20 + 勾选 16 + 间距；联系人：头像 20）绝对不挤动文字起点。
 * 无 `renderTitleLeading` 的 schema 为 0（不预留）。
 */
export const TITLE_LEADING_SLOT_BY_URN: Readonly<Record<string, number>> = {
  [SPEC_URNS.TODO]: 46,
  [SPEC_URNS.CONTACT]: 24,
};

export function titleLeadingSlotOf(schema: { specUrn: string; renderTitleLeading?: unknown }): number {
  if (!schema.renderTitleLeading) return 0;
  return TITLE_LEADING_SLOT_BY_URN[schema.specUrn] ?? 28;
}

function TagChips({ display, cellOffset = false }: { display: FieldDisplay; cellOffset?: boolean }) {
  const chips = display.chips ?? [];
  return (
    <span
      className={`inline-flex min-w-0 max-w-full items-center gap-1 overflow-hidden ${
        cellOffset ? '-ml-1.5' : ''
      }`.trim()}
      title={display.title}
      role="list"
      aria-label="标签"
    >
      {chips.map((chip, index) => {
        const isOverflow = /^\+\d+$/.test(chip.label);
        if (isOverflow) {
          return (
            <span
              key={`${chip.label}-${index}`}
              role="listitem"
              className="sg-dataview-tag-text shrink-0 tabular-nums text-ink-muted"
            >
              {chip.label}
            </span>
          );
        }
        const style = { '--sg-tag-h': tagHue(chip.label) } as CSSProperties;
        return (
          <span
            key={`${chip.label}-${index}`}
            role="listitem"
            className="sg-tag shrink-0"
            style={style}
            title={`#${chip.label}`}
          >
            <span className="truncate">{tagLabel(chip.label)}</span>
          </span>
        );
      })}
    </span>
  );
}

export interface FieldDisplayBodyProps {
  display: FieldDisplay;
  def: Pick<ViewFieldDef, 'kind' | 'key'>;
  size: 'title' | 'cell' | 'meta';
}

/** 纯展示（不含字段取值）：按 fieldDisplay 模型渲染。 */
export function FieldDisplayBody({ display, def, size }: FieldDisplayBodyProps) {
  const kind = def.kind;
  // Item 151（§4.3.1）：表格单元格（size=cell）的领先图标/色点/旗标绝对定位到文字左侧 padding，
  // 让首字符 == 内容左起点；卡片/列表（title/meta）保持常规流内图标 + gap，不改变既有卡片视觉。
  const inCell = size === 'cell';
  if (display.isPlaceholder) {
    return (
      <span
        data-size={size}
        data-placeholder="true"
        className={`min-w-0 truncate ${placeholderClassOf(def, size)}`.trim()}
        title={display.title}
      >
        {display.text}
      </span>
    );
  }
  // 标签胶囊
  if (display.chips && display.chips.length > 0) {
    return <TagChips display={display} cellOffset={size === 'cell'} />;
  }
  // 优先级：旗标 + 中文标签（不输出 high/medium/low）。
  // Item 151（§4.3.1 同起点）：视觉图标挂到文字左侧 padding/gutter（绝对定位），让首字符起点 == 内容左起点。
  if (kind === 'priority') {
    const tone = display.tone ?? 'neutral';
    const textSize = size === 'title' ? 'text-body' : size === 'meta' ? 'text-meta' : 'text-meta';
    return (
      <span
        className={`inline-flex min-w-0 items-center ${inCell ? 'relative' : 'gap-1'} ${textSize} font-medium ${TONE_TEXT_CLASS[tone]}`}
        title={display.title}
      >
        <Flag
          className={`${inCell ? 'absolute right-full mr-1' : ''} h-3.5 w-3.5 shrink-0 ${
            TONE_TEXT_CLASS[tone]
          } ${TONE_FLAG_FILLED.has(tone) ? 'fill-current' : ''}`}
          aria-hidden="true"
        />
        <span className="truncate">{display.text}</span>
      </span>
    );
  }
  // 枚举 / 状态：6px 语义色点 + 中文标签（色点绝对定位在文字左侧 6 + 6 gap）
  if (kind === 'status' || kind === 'enum') {
    const tone = display.tone ?? 'neutral';
    const textSize = size === 'title' ? 'text-body' : 'text-meta';
    return (
      <span
        className={`inline-flex min-w-0 items-center ${inCell ? 'relative' : 'gap-1.5'} ${textSize} font-medium text-ink-secondary`}
        title={display.title}
      >
        <span
          aria-hidden="true"
          className={`${
            inCell ? 'absolute right-full mr-1.5 inline-block' : 'inline-block'
          } h-1.5 w-1.5 shrink-0 rounded-full ${STATUS_TONE_CLASS[tone]}`}
        />
        <span className="truncate">{display.text}</span>
      </span>
    );
  }
  // 布尔 / 链接 icon（图标绝对定位：居中列以文字为中心，左列首字符对齐内容左起点）
  if (display.icon === 'check') {
    return (
      <span
        className={`inline-flex items-center ${inCell ? 'relative' : 'gap-1'} text-ink-secondary`}
      >
        <Check
          className={`${inCell ? 'absolute right-full mr-1' : ''} h-3.5 w-3.5 shrink-0 text-status-success`}
          aria-hidden="true"
        />
        <span>{display.text}</span>
      </span>
    );
  }
  if (display.icon === 'link') {
    return (
      <span
        className={`inline-flex min-w-0 items-center ${inCell ? 'relative' : 'gap-1'} text-ink-secondary`}
        title={display.title}
      >
        <Link2
          className={`${inCell ? 'absolute right-full mr-1' : ''} h-3.5 w-3.5 shrink-0 text-ink-muted`}
          aria-hidden="true"
        />
        <span className="truncate">{display.text}</span>
      </span>
    );
  }
  const tone = display.tone ? TONE_TEXT_CLASS[display.tone] : '';
  const base =
    size === 'title'
      ? 'text-body font-medium text-ink'
      : size === 'meta'
        ? 'text-meta text-ink-muted'
        : NUMERIC_KINDS.has(kind)
          ? 'text-body tabular-nums text-ink-secondary'
          : 'text-body text-ink-secondary';
  return (
    <span className={`min-w-0 truncate ${base} ${tone}`.trim()} title={display.title}>
      {display.text}
    </span>
  );
}

export interface FieldCellProps<T extends ShiguangObject> {
  schema: ObjectViewSchema<T>;
  def: ViewFieldDef<T>;
  obj: T;
  ctx?: FieldDisplayContext;
  size?: 'title' | 'cell' | 'meta';
  className?: string;
  /** meta 场景不强制对齐（卡片内成对展示）。 */
  align?: 'inherit' | 'field';
}

/**
 * 字段单元格（调 fieldDisplay；带 `data-field-key` / `data-field-kind` / `data-size` 便于验收扫描）。
 *
 * Item 151：`renderFieldAffix` 非 null → 以返回节点为准（保留 data-* 锚点）；标题单元格额外消费
 * `renderTitleLeading` / `renderTitleBadges`。前导节点在 DOM 中排在标题之后、通过 `order: -1`
 * 视觉前置（避免首字符被头像首字抢占，保证表头与标题文字同起点可测）。
 */
export function FieldCell<T extends ShiguangObject>({
  schema,
  def,
  obj,
  ctx,
  size = 'cell',
  className = '',
  align = 'field',
}: FieldCellProps<T>) {
  const display = displayOf(schema, def, obj, ctx);
  const alignInfo = align === 'field' ? getCellAlign(def) : null;
  const alignClass = alignInfo?.legacyClass ?? '';
  const isTitle = def.key === titleKeyOf(schema);
  const affix = schema.renderFieldAffix ? schema.renderFieldAffix(def.key, obj, ctx ?? {}) : null;
  const leading = isTitle && schema.renderTitleLeading ? schema.renderTitleLeading(obj, ctx ?? {}) : null;
  const badges = isTitle && schema.renderTitleBadges ? schema.renderTitleBadges(obj, ctx ?? {}) : null;
  const leadingSlot = leading ? titleLeadingSlotOf(schema) : 0;

  return (
    <span
      data-field-key={def.key}
      data-field-kind={def.kind}
      data-field-placeholder={display.isPlaceholder ? 'true' : undefined}
      data-size={size}
      className={`inline-flex min-w-0 max-w-full items-center ${alignClass} ${className}`.trim()}
    >
      {affix !== null && affix !== undefined ? (
        affix
      ) : (
        <FieldDisplayBody display={display} def={def} size={size} />
      )}
      {badges ? <span className="sg-dataview-title-badges">{badges}</span> : null}
      {leading ? (
        <span
          data-title-leading-wrap="true"
          className="sg-dataview-title-leading"
          style={{ width: `${leadingSlot}px` }}
        >
          {leading}
        </span>
      ) : null}
    </span>
  );
}

/** 供 DataViewTable 表头复用同一字号档判断（导出避免重复 kind 清单）。 */
export function isNumericOrDateKind(kind: string): boolean {
  return NUMERIC_KINDS.has(kind);
}

/** 供验收 / 单测读取：占位符是否需 tabular-nums。 */
export function placeholderIsTabular(def: Pick<ViewFieldDef, 'kind' | 'align'>): boolean {
  return getCellAlign(def).tabular;
}

/** 兼容 re-export 类型：ReactNode 用于 hooks 返回值。 */
export type FieldAffixNode = ReactNode;
