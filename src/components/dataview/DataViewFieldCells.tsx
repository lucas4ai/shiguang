/**
 * DataView 字段单元格渲染（design.md §24.5 / §24.8 · Item 134）。
 *
 * 所有视图的唯一字段展示出口：先走 `fieldDisplay` 得到 `{ text, tone, icon, chips, align }`，
 * 再按 kind 渲染（枚举/状态 → 语义色点 + 中文标签；优先级 → 旗标 + 标签；标签 → 胶囊；
 * 日期/数字 → tabular-nums；子任务 → 计数；布尔 → ✓ + 文案）。**禁止** raw 值直出。
 */
import { Check, Flag, Link2 } from 'lucide-react';
import type { CSSProperties } from 'react';
import type { ShiguangObject } from '@shiguang/core';
import { STATUS_TONE_CLASS, type StatusTone } from '../../design/designTokens';
import { defaultAlignOf, type FieldDisplay, type FieldDisplayContext } from '../../utils/fieldDisplay';
import { tagHue, tagLabel } from '../shared/Tag';
import { displayOf } from './dataViewModel';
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

export function alignClassOf(def: Pick<ViewFieldDef, 'kind' | 'align'>): string {
  const align = def.align ?? defaultAlignOf(def.kind);
  if (align === 'right') return 'text-right tabular-nums';
  if (align === 'center') return 'text-center';
  return 'text-left';
}

function TagChips({ display }: { display: FieldDisplay }) {
  const chips = display.chips ?? [];
  return (
    <span
      className="inline-flex min-w-0 max-w-full items-center gap-1 overflow-hidden"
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
              className="shrink-0 text-tag font-medium tabular-nums text-ink-muted"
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
  if (display.isPlaceholder) {
    return <span className="text-ink-muted/70">{display.text}</span>;
  }
  // 标签胶囊
  if (display.chips && display.chips.length > 0) {
    return <TagChips display={display} />;
  }
  // 优先级：旗标 + 中文标签（不输出 high/medium/low）
  if (kind === 'priority') {
    const tone = display.tone ?? 'neutral';
    const textSize = size === 'title' ? 'text-body' : size === 'meta' ? 'text-meta' : 'text-meta';
    return (
      <span
        className={`inline-flex min-w-0 items-center gap-1 ${textSize} font-medium ${TONE_TEXT_CLASS[tone]}`}
        title={display.title}
      >
        <Flag
          className={`h-3.5 w-3.5 shrink-0 ${TONE_TEXT_CLASS[tone]} ${
            TONE_FLAG_FILLED.has(tone) ? 'fill-current' : ''
          }`}
          aria-hidden="true"
        />
        <span className="truncate">{display.text}</span>
      </span>
    );
  }
  // 枚举 / 状态：6px 语义色点 + 中文标签
  if (kind === 'status' || kind === 'enum') {
    const tone = display.tone ?? 'neutral';
    const textSize = size === 'title' ? 'text-body' : 'text-meta';
    return (
      <span
        className={`inline-flex min-w-0 items-center gap-1.5 ${textSize} font-medium text-ink-secondary`}
        title={display.title}
      >
        <span
          aria-hidden="true"
          className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${STATUS_TONE_CLASS[tone]}`}
        />
        <span className="truncate">{display.text}</span>
      </span>
    );
  }
  // 布尔 / 链接 icon
  if (display.icon === 'check') {
    return (
      <span className="inline-flex items-center gap-1 text-ink-secondary">
        <Check className="h-3.5 w-3.5 shrink-0 text-status-success" aria-hidden="true" />
        <span>{display.text}</span>
      </span>
    );
  }
  if (display.icon === 'link') {
    return (
      <span className="inline-flex min-w-0 items-center gap-1 text-ink-secondary" title={display.title}>
        <Link2 className="h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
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
        : def.kind === 'date' || def.kind === 'datetime' || def.kind === 'time' ||
            def.kind === 'number' || def.kind === 'money' || def.kind === 'percent' ||
            def.kind === 'progress' || def.kind === 'subtasks'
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

/** 字段单元格（调 fieldDisplay；带 `data-field-key` / `data-field-kind` 便于验收扫描）。 */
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
  const alignClass = align === 'field' ? alignClassOf(def) : '';
  return (
    <span
      data-field-key={def.key}
      data-field-kind={def.kind}
      data-field-placeholder={display.isPlaceholder ? 'true' : undefined}
      className={`inline-flex min-w-0 max-w-full items-center ${alignClass} ${className}`.trim()}
    >
      <FieldDisplayBody display={display} def={def} size={size} />
    </span>
  );
}
