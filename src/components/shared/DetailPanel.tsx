import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Database, MoreHorizontal, RefreshCw, Trash2 } from 'lucide-react';
import { Popover } from './Popover';
import { DragHandle } from '../dataview/DragHandle';
import { DropIndicator } from '../dataview/DropIndicator';
import { useDataViewDrag } from '../dataview/useDataViewDrag';
import {
  LOCKED_FIELD_KEYS,
  clearFieldOrder,
  hasFieldOrder,
  mergeFieldOrder,
  moveFieldKey,
  resolveFieldOrder,
  writeFieldOrder,
} from '../../utils/fieldOrder';

/**
 * Item 89 v3 共享详情面板原语（docs/design/detail-panel.md）。
 *
 * 专家团评审定稿：统一分区（icon + 12/16 600 大写标题 + 计数）、属性行（76px 标签列 /
 * 32px 行高 / hover 整行浅底）、底部 sticky 主操作、顶栏 `⋯` 溢出菜单（元数据 / AI 整理 /
 * 删除等次要操作收进菜单，每屏仅一个实心主 CTA）。所有数值引用 `--sg-detail-*` / `--sg-*` token。
 */
export function DetailPanelBody({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div data-detail-content-card className={`sg-detail-panel ${className}`.trim()}>
      {children}
    </div>
  );
}

export function DetailPanelSection({
  title,
  icon,
  count,
  actions,
  divided = false,
  children,
  className = '',
  ariaLabel,
  dataAttributes,
}: {
  title?: ReactNode;
  /** 分组语义图标（14px）；全站分组标题统一 icon + title + count。 */
  icon?: ReactNode;
  count?: number | string;
  actions?: ReactNode;
  /** 与前一个分区之间的 hairline 分隔。 */
  divided?: boolean;
  children: ReactNode;
  className?: string;
  ariaLabel?: string;
  /** Item 128：可选 `data-*` 透传（日历右栏分组复用本原语，不改默认行为）。 */
  dataAttributes?: Record<string, string | undefined>;
}) {
  return (
    <section
      {...dataAttributes}
      aria-label={ariaLabel ?? (typeof title === 'string' ? title : undefined)}
      className={`sg-detail-section ${divided ? 'sg-detail-section--divided' : ''} ${className}`.trim()}
    >
      {(title || actions) && (
        <div className={`sg-detail-section__head ${icon ? 'sg-detail-section__head--icon' : ''}`.trim()}>
          {title ? (
            <h4 className="sg-detail-section__title">
              {icon}
              {title}
              {count !== undefined && <span className="sg-detail-section__count">{count}</span>}
            </h4>
          ) : (
            <span />
          )}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function DetailPanelProps({ children }: { children: ReactNode }) {
  return <div className="sg-detail-props">{children}</div>;
}

export function DetailPanelProp({
  label,
  htmlFor,
  children,
}: {
  label: ReactNode;
  htmlFor?: string;
  children: ReactNode;
}) {
  // design.md v3.0 §23.5：`layout='stack'`（label 上置）行已废除；字段行恒 label 左置 76 + 值列，
  // 两列并排由外层 `[data-detail-panel-two-col='true'] .sg-detail-prop-grid` 控制（两列仍 label 左置）。
  const labelClass = 'sg-detail-prop__label';
  return (
    <div className="sg-detail-prop" data-detail-prop>
      {htmlFor ? (
        <label htmlFor={htmlFor} className={labelClass}>
          {label}
        </label>
      ) : (
        <span className={labelClass}>{label}</span>
      )}
      <div className="sg-detail-prop__value">{children}</div>
    </div>
  );
}

/** 底部 sticky 主操作栏（PC / 移动同一套；每屏仅一个实心主 CTA）。 */
export function DetailPanelStickyFooter({ children }: { children: ReactNode }) {
  return (
    <div className="sg-detail-sticky-footer" data-detail-sticky-footer>
      {children}
    </div>
  );
}

export interface DetailMenuItem {
  key: string;
  label: string;
  icon?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

/**
 * Item 112（P0-1）：所有对象侧边栏统一的右上角三图标操作组
 * `元数据 / AI 整理 / 删除`（删除为 danger 红 + 二次确认 popover）。
 *
 * - 三个图标形态固定（不因对象类型或数据缺失而隐藏/降级成 `⋯` 菜单）；
 * - `hasRawEntry=false`（无 raw_entry_ids）时 AI 整理保持可见但禁用置灰，
 *   `title` 说明原因；
 * - 回调缺失时对应按钮同样禁用并带 `title`，保证所有侧边栏形态一致。
 */
export interface DetailPanelActionsProps {
  metaPanelOpen?: boolean;
  onOpenMetadata?: () => void;
  /** AI 重新整理（仅 raw_entry_ids 非空时可点）。 */
  onReparse?: () => void;
  reparseBusy?: boolean;
  hasRawEntry?: boolean;
  /** 删除（点击先弹二次确认 popover）。 */
  onDelete?: () => void | Promise<void>;
  /** 对象类型中文名（用于「删除待办」等语义文案）。 */
  specLabel?: string;
  deleted?: boolean;
}

export function DetailPanelActions({
  metaPanelOpen = false,
  onOpenMetadata,
  onReparse,
  reparseBusy = false,
  hasRawEntry = false,
  onDelete,
  specLabel = '对象',
  deleted = false,
}: DetailPanelActionsProps) {
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const deleteBtnRef = useRef<HTMLButtonElement>(null);

  const metaLabel = metaPanelOpen ? '收起元数据' : '元数据';
  const metaTitle = onOpenMetadata ? metaLabel : '当前视图不支持查看元数据';
  const reparseDisabled = reparseBusy || !hasRawEntry || !onReparse;
  const reparseTitle = reparseBusy
    ? '重新整理中…'
    : !hasRawEntry
      ? '该对象没有原始输入，无法用 AI 重新整理'
      : !onReparse
        ? '当前视图不支持 AI 重新整理'
        : '用 AI 重新整理';
  const reparseAriaLabel = reparseBusy ? '重新整理中' : '用 AI 重新整理';
  const deleteDisabled = deleted || !onDelete;
  const deleteTitle = deleted
    ? `${specLabel}已删除`
    : onDelete
      ? `删除${specLabel}`
      : '当前视图不支持删除';

  return (
    <>
      <button
        type="button"
        data-detail-action="metadata"
        aria-label={metaLabel}
        title={metaTitle}
        aria-pressed={metaPanelOpen}
        disabled={!onOpenMetadata}
        onClick={() => onOpenMetadata?.()}
        className="sg-detail-icon-btn disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Database className="h-4 w-4" aria-hidden="true" />
      </button>
      <button
        type="button"
        data-detail-action="reparse"
        aria-label={reparseAriaLabel}
        title={reparseTitle}
        aria-disabled={reparseDisabled}
        disabled={reparseDisabled}
        onClick={() => onReparse?.()}
        className="sg-detail-icon-btn disabled:cursor-not-allowed disabled:opacity-50"
      >
        <RefreshCw
          className={`h-4 w-4 ${reparseBusy ? 'animate-spin' : ''}`}
          aria-hidden="true"
        />
      </button>
      <button
        ref={deleteBtnRef}
        type="button"
        data-detail-action="delete"
        aria-label={deleteTitle}
        title={deleteTitle}
        aria-haspopup="menu"
        aria-expanded={deleteConfirmOpen}
        disabled={deleteDisabled}
        onClick={() => setDeleteConfirmOpen(true)}
        className="sg-detail-icon-btn sg-detail-icon-btn--danger disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Trash2 className="h-4 w-4" aria-hidden="true" />
      </button>
      <Popover
        open={deleteConfirmOpen}
        onClose={() => setDeleteConfirmOpen(false)}
        anchorRef={deleteBtnRef}
        side="bottom"
        align="end"
        className="sg-popover sg-detail-menu"
        ariaLabel="确认删除"
        dataAttributes={{ 'data-detail-delete-confirm': '' }}
      >
        <div className="space-y-2 p-1">
          <p className="text-meta text-ink">
            删除{specLabel}？30 秒内可撤销，也可在回收站恢复。
          </p>
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              className="sg-detail-btn sg-detail-btn--ghost"
              onClick={() => setDeleteConfirmOpen(false)}
            >
              取消
            </button>
            <button
              type="button"
              className="sg-detail-btn sg-detail-btn--danger"
              onClick={() => {
                setDeleteConfirmOpen(false);
                void onDelete?.();
              }}
            >
              删除
            </button>
          </div>
        </div>
      </Popover>
    </>
  );
}

/**
 * Item 112（P0-2）：详情侧边栏标题 —— 非聚焦态可读展示（最多 2 行、`title` 全量提示），
 * 点击进入编辑态（单行输入可完整编辑，blur 提交语义保持）。
 * PC 抽屉与手机 Sheet 共用同一组件。
 */
export interface DetailTitleFieldProps {
  id: string;
  value: string;
  placeholder: string;
  ariaLabel: string;
  onChange: (next: string) => void;
  onCommit: () => void;
  className?: string;
}

export function DetailTitleField({
  id,
  value,
  placeholder,
  ariaLabel,
  onChange,
  onCommit,
  className = '',
}: DetailTitleFieldProps) {
  const [editing, setEditing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!editing) return;
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [editing]);

  const commitAndExit = () => {
    onCommit();
    setEditing(false);
  };

  if (!editing) {
    const hasValue = value.trim().length > 0;
    const display = hasValue ? value : placeholder;
    return (
      <button
        type="button"
        data-detail-title-display
        title={display}
        aria-label={`${ariaLabel}：${display}（点击编辑）`}
        onClick={() => setEditing(true)}
        className={`sg-detail-panel__title sg-detail-panel__title--read ${
          hasValue ? '' : 'text-ink-muted'
        } ${className}`.trim()}
      >
        {display}
      </button>
    );
  }

  return (
    <input
      ref={inputRef}
      id={id}
      aria-label={ariaLabel}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      onBlur={commitAndExit}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
        if (e.key === 'Escape') {
          // 取消编辑同时避免 DetailScaffold 的 Esc 关闭侧边栏。
          e.preventDefault();
          e.stopPropagation();
          e.currentTarget.blur();
        }
      }}
      className={`sg-detail-panel__title w-full border-b border-transparent bg-transparent pb-0.5 placeholder:text-ink-muted transition-colors hover:border-line focus:border-accent focus:outline-none ${className}`.trim()}
    />
  );
}

/**
 * 顶栏 `⋯` 溢出菜单：把元数据 / AI 重新整理 / 删除等次要与破坏性操作收进菜单，
 * 常驻视线只留「关闭 + ⋯」，每屏主操作放底部 sticky footer。
 * Item 112 起对象侧边栏统一改用 `DetailPanelActions` 三图标，本原语保留备用。
 */
export function DetailOverflowMenu({
  items,
  label = '更多操作',
}: {
  items: DetailMenuItem[];
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLButtonElement>(null);
  if (items.length === 0) return null;
  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        className="sg-detail-menu-btn"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        data-detail-overflow-menu
        onClick={() => setOpen((v) => !v)}
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
      </button>
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={anchorRef}
        side="bottom"
        align="end"
        className="sg-popover sg-detail-menu"
        ariaLabel={label}
        role="menu"
        dataAttributes={{ 'data-detail-menu': '' }}
      >
        {items.map((item) => (
          <button
            key={item.key}
            type="button"
            role="menuitem"
            disabled={item.disabled}
            className={`sg-detail-menu__item ${item.danger ? 'sg-detail-menu__item--danger' : ''}`.trim()}
            onClick={() => {
              setOpen(false);
              item.onClick();
            }}
          >
            {item.icon}
            {item.label}
          </button>
        ))}
      </Popover>
    </>
  );
}

export function DetailPanelDangerZone({
  label = '危险操作',
  children,
}: {
  label?: string;
  children: ReactNode;
}) {
  return (
    <div className="sg-detail-danger-zone" data-detail-danger-zone>
      <span className="sg-detail-danger-zone__label">{label}</span>
      <div className="flex items-center gap-1.5">{children}</div>
    </div>
  );
}


/** DetailPanelFieldList 单行（父级提供已渲染的 DetailPanelProp 作为 content）。 */
export interface DetailPanelFieldItem {
  key: string;
  content: ReactNode;
  /** 拖拽 aria-label / 播报名称（缺省用 key）。 */
  label?: string;
  /** 锁定字段（恒首位、不可拖；title 默认锁定）。 */
  locked?: boolean;
  /** 两列态（面板 ≥520）行跨列：2 = 长字段整行跨越两列（§23.5 两列实现）。 */
  span?: 1 | 2;
}

export interface DetailPanelFieldListProps {
  fields: DetailPanelFieldItem[];
  /** 显式顺序（缺省读 `shiguang_field_order_v1[specUrn]` / 历史 columns / fields 声明顺序）。 */
  order?: string[];
  onReorder: (keys: string[]) => void;
  /** 默认 true；false = 无手柄只读列表。 */
  draggable?: boolean;
  /** 提供 specUrn 时自动读写 `shiguang_field_order_v1[specUrn]`（§23.6 持久化键）。 */
  specUrn?: string;
  /** 恢复默认顺序回调（缺省：清除持久化键并回退默认顺序）。 */
  onResetOrder?: () => void;
  /** 覆盖「恢复默认顺序」按钮显隐（缺省：存在持久化顺序时显示）。 */
  showReset?: boolean;
  className?: string;
  ariaLabel?: string;
}

interface FieldRowLayout {
  key: string;
  top: number;
  bottom: number;
}

interface FieldListLayout {
  width: number;
  rows: FieldRowLayout[];
}

/**
 * design.md v3.0 §23.6 DetailPanelFieldList（Item 133）：
 * 字段行拖拽排序 —— DragHandle（GripVertical 14）+ 实时 DropIndicator 横线 +
 * 持久化 `shiguang_field_order_v1[specUrn]` + 恢复默认 + 键盘可达（Space 拿起 / ↑↓ 移动 / Space 放下 / Esc 取消）。
 * 标题（title）恒首位不可拖；字段内容恒由 DetailPanelProp 渲染（label 左置 76 / 行 min-h 32）。
 */
export function DetailPanelFieldList({
  fields,
  order,
  onReorder,
  draggable = true,
  specUrn,
  onResetOrder,
  showReset,
  className = '',
  ariaLabel = '字段列表',
}: DetailPanelFieldListProps) {
  const fieldKeys = useMemo(() => fields.map((f) => f.key), [fields]);
  const itemByKey = useMemo(() => {
    const map = new Map<string, DetailPanelFieldItem>();
    for (const item of fields) map.set(item.key, item);
    return map;
  }, [fields]);
  const lockedKeys = useMemo(() => {
    const locked = fields
      .filter((f) => f.locked === true || LOCKED_FIELD_KEYS.includes(f.key))
      .map((f) => f.key);
    return Array.from(new Set(locked));
  }, [fields]);

  const [pendingOrder, setPendingOrder] = useState<string[] | null>(null);
  const [resetTick, setResetTick] = useState(0);

  // Item 140：父级受控 `order` 变化（拖拽落库 / 恢复默认）时清空本地 pendingOrder，
  // 保证「恢复默认顺序」立即回退默认顺序（不再残留上一次拖拽后的本地顺位）。
  const orderKey = order ? order.join('|') : '';
  const prevOrderKeyRef = useRef(orderKey);
  useEffect(() => {
    if (prevOrderKeyRef.current === orderKey) return;
    prevOrderKeyRef.current = orderKey;
    setPendingOrder(null);
  }, [orderKey]);

  const propOrder = useMemo(() => {
    if (order && order.length > 0) return order;
    if (specUrn) return resolveFieldOrder({ schemaKeys: fieldKeys, specUrn });
    return fieldKeys;
  }, [order, specUrn, fieldKeys]);

  const displayKeys = useMemo(() => {
    const base = pendingOrder ?? propOrder;
    const merged = mergeFieldOrder(base, fieldKeys);
    const lockedPresent = lockedKeys.filter((k) => fieldKeys.includes(k));
    return [...lockedPresent, ...merged.filter((k) => !lockedPresent.includes(k))];
  }, [pendingOrder, propOrder, fieldKeys, lockedKeys]);

  const keysRef = useRef<string[]>(displayKeys);
  keysRef.current = displayKeys;
  const lockedRef = useRef<string[]>(lockedKeys.filter((k) => fieldKeys.includes(k)));
  lockedRef.current = lockedKeys.filter((k) => fieldKeys.includes(k));
  const labelsRef = useRef<Record<string, string>>({});
  labelsRef.current = Object.fromEntries(fields.map((f) => [f.key, f.label ?? f.key]));

  const containerRef = useRef<HTMLDivElement | null>(null);
  const rowElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const layoutRef = useRef<FieldListLayout | null>(null);
  const dragKeyRef = useRef<string | null>(null);
  const targetIndexRef = useRef<number>(0);
  const keyboardRef = useRef<{ key: string; from: number; target: number } | null>(null);
  const [indicator, setIndicator] = useState<{ pos: number; span: number } | null>(null);
  const announceRef = useRef<(message: string) => void>(() => {});

  const measure = useCallback((): FieldListLayout | null => {
    const container = containerRef.current;
    if (!container) return null;
    const cRect = container.getBoundingClientRect();
    const rows: FieldRowLayout[] = [];
    for (const key of keysRef.current) {
      const el = rowElsRef.current.get(key);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      rows.push({ key, top: rect.top - cRect.top, bottom: rect.bottom - cRect.top });
    }
    const layout: FieldListLayout = { width: cRect.width, rows };
    layoutRef.current = layout;
    return layout;
  }, []);

  const indicatorAt = useCallback((index: number): { pos: number; span: number } | null => {
    const layout = layoutRef.current;
    if (!layout || layout.rows.length === 0) return null;
    const clamped = Math.max(0, Math.min(layout.rows.length, index));
    const pos = clamped >= layout.rows.length ? layout.rows[layout.rows.length - 1].bottom : layout.rows[clamped].top;
    return { pos, span: layout.width };
  }, []);

  const commitOrder = useCallback(
    (next: string[]) => {
      setPendingOrder(next);
      if (specUrn) writeFieldOrder(specUrn, next);
      onReorder(next);
      setResetTick((v) => v + 1);
    },
    [specUrn, onReorder]
  );

  const updateIndicatorForPointer = useCallback(
    (clientY: number) => {
      const layout = measure();
      if (!layout || layout.rows.length === 0) return;
      const lockedCount = lockedRef.current.length;
      const from = keysRef.current.indexOf(dragKeyRef.current ?? '');
      let insertion = layout.rows.length;
      for (let i = 0; i < layout.rows.length; i += 1) {
        const mid = (layout.rows[i].top + layout.rows[i].bottom) / 2;
        if (clientY - (containerRef.current?.getBoundingClientRect().top ?? 0) < mid) {
          insertion = i;
          break;
        }
      }
      const boundedInsertion = Math.max(lockedCount, Math.min(layout.rows.length, insertion));
      const finalTarget = Math.max(
        lockedCount,
        Math.min(layout.rows.length - 1, boundedInsertion > from ? boundedInsertion - 1 : boundedInsertion)
      );
      targetIndexRef.current = finalTarget;
      setIndicator(indicatorAt(boundedInsertion));
    },
    [measure, indicatorAt]
  );

  const drag = useDataViewDrag({
    axis: 'y',
    onDragStart: (info) => {
      const key = info.id ?? '';
      dragKeyRef.current = key;
      measure();
      const from = keysRef.current.indexOf(key);
      targetIndexRef.current = from >= 0 ? from : 0;
      if (from >= 0) setIndicator(indicatorAt(from));
    },
    onDragMove: (info) => {
      updateIndicatorForPointer(info.clientY);
    },
    onDrop: (info) => {
      setIndicator(null);
      const key = info.id ?? dragKeyRef.current ?? '';
      dragKeyRef.current = null;
      if (!key) return;
      const next = moveFieldKey(keysRef.current, key, targetIndexRef.current, lockedRef.current);
      if (next.join('|') !== keysRef.current.join('|')) commitOrder(next);
    },
    onCancel: () => {
      dragKeyRef.current = null;
      setIndicator(null);
    },
    onKeyboardGrab: (id) => {
      const key = id ?? '';
      measure();
      const from = keysRef.current.indexOf(key);
      if (from < 0) return;
      keyboardRef.current = { key, from, target: from };
      targetIndexRef.current = from;
      setIndicator(indicatorAt(from));
    },
    onKeyboardMove: (step, id) => {
      const kb = keyboardRef.current;
      if (!kb) return;
      measure();
      const lockedCount = lockedRef.current.length;
      const maxIndex = keysRef.current.length - 1;
      const nextTarget = Math.max(lockedCount, Math.min(maxIndex, kb.target + step));
      kb.target = nextTarget;
      targetIndexRef.current = nextTarget;
      setIndicator(indicatorAt(nextTarget));
      // 落位指示线在目标位置（行间）：用最终下标与 +1 行线均可视；此处以目标下标行顶为准。
      announceRef.current(
        `字段 ${labelsRef.current[kb.key] ?? kb.key} 移动到第 ${nextTarget + 1} 位`
      );
      void id;
    },
    onKeyboardDrop: (id) => {
      const kb = keyboardRef.current;
      keyboardRef.current = null;
      setIndicator(null);
      if (!kb || kb.key !== (id ?? kb.key)) return;
      const next = moveFieldKey(keysRef.current, kb.key, kb.target, lockedRef.current);
      if (next.join('|') !== keysRef.current.join('|')) commitOrder(next);
      announceRef.current(`字段 ${labelsRef.current[kb.key] ?? kb.key} 已放到第 ${kb.target + 1} 位`);
    },
    onKeyboardCancel: () => {
      keyboardRef.current = null;
      setIndicator(null);
    },
  });
  announceRef.current = drag.announceMessage;

  const canReorder = draggable && displayKeys.length > 1;
  const persisted = Boolean(specUrn && hasFieldOrder(specUrn));
  const showResetButton = showReset ?? (specUrn ? persisted : pendingOrder !== null);
  void resetTick;

  const resetOrder = () => {
    if (specUrn) clearFieldOrder(specUrn);
    const base = mergeFieldOrder(null, fieldKeys);
    const lockedPresent = lockedKeys.filter((k) => fieldKeys.includes(k));
    const next = [...lockedPresent, ...base.filter((k) => !lockedPresent.includes(k))];
    setPendingOrder(next);
    if (onResetOrder) onResetOrder();
    else onReorder(next);
    setResetTick((v) => v + 1);
  };

  return (
    <div
      ref={containerRef}
      data-detail-field-list="true"
      data-draggable={canReorder ? 'true' : undefined}
      aria-label={ariaLabel}
      className={`sg-detail-field-list ${className}`.trim()}
    >
      {displayKeys.map((key) => {
        const item = itemByKey.get(key);
        if (!item) return null;
        const locked = lockedKeys.includes(key);
        const rowDraggable = canReorder && !locked;
        const label = item.label ?? key;
        const dragging = drag.dragging && drag.session?.id === key;
        const keyboardActive = drag.keyboardActive && drag.keyboardId === key;
        return (
          <div
            key={key}
            ref={(el) => {
              if (el) rowElsRef.current.set(key, el);
              else rowElsRef.current.delete(key);
            }}
            data-detail-field-row="true"
            data-field-key={key}
            data-field-span={item.span === 2 ? '2' : undefined}
            data-draggable={rowDraggable ? 'true' : 'false'}
            data-dragging={dragging || keyboardActive ? 'true' : undefined}
            className="sg-detail-field-row"
            onClickCapture={(event) => {
              if (drag.consumeClickGuard()) {
                event.preventDefault();
                event.stopPropagation();
              }
            }}
          >
            {canReorder &&
              (rowDraggable ? (
                <DragHandle
                  label={label}
                  dragging={dragging || keyboardActive}
                  onPointerDown={(event) => drag.startPointerDrag(event, key)}
                  onKeyDown={(event) => drag.handleHandleKeyDown(event, key, label)}
                />
              ) : (
                <span className="sg-drag-handle-spacer" aria-hidden="true" />
              ))}
            {item.content}
          </div>
        );
      })}
      {indicator && <DropIndicator axis="y" position={indicator.pos} span={indicator.span} />}
      {drag.liveRegion}
      {canReorder && showResetButton && (
        <div className="flex justify-end">
          <button type="button" className="sg-detail-field-list__reset" data-detail-field-reset onClick={resetOrder}>
            恢复默认顺序
          </button>
        </div>
      )}
    </div>
  );
}

export interface DetailPanelFieldSectionProps {
  title: ReactNode;
  icon?: ReactNode;
  divided?: boolean;
  /** 提供 specUrn 时读写 `shiguang_field_order_v1[specUrn]`（§23.6 持久化键）。 */
  specUrn?: string;
  fields: DetailPanelFieldItem[];
  onReorder?: (keys: string[]) => void;
  /** 显式顺序（缺省走 resolveFieldOrder：spec 级 > 历史 columns > fields 顺序）。 */
  order?: string[];
  className?: string;
  ariaLabel?: string;
}

/**
 * design.md v3.0 §23.6（Item 140）：字段分区 = `DetailPanelSection` + `DetailPanelFieldList`，
 * 「恢复默认顺序」放在**字段分区标题右侧**（`DetailPanelSection actions` 槽，12/17/500 ghost），
 * 仅在该 spec 有持久化顺序时显示；点击 = `clearFieldOrder(specUrn)` 并立即回退默认顺序。
 * 任务 / 灵感 / 媒体 / 通用抽屉共用本组件（唯一实现，不得各自写恢复默认入口）。
 */
export function DetailPanelFieldSection({
  title,
  icon,
  divided = false,
  specUrn,
  fields,
  onReorder,
  order,
  className = '',
  ariaLabel,
}: DetailPanelFieldSectionProps) {
  const fieldKeys = useMemo(() => fields.map((f) => f.key), [fields]);
  const [revision, setRevision] = useState(0);
  const resolvedOrder = useMemo(() => {
    if (order && order.length > 0) return order;
    if (specUrn) return resolveFieldOrder({ schemaKeys: fieldKeys, specUrn });
    return fieldKeys;
    // revision 用于恢复默认后强制重算（读 localStorage）。
  }, [order, specUrn, fieldKeys, revision]);
  const persisted = Boolean(specUrn && hasFieldOrder(specUrn));
  const reset = () => {
    if (specUrn) clearFieldOrder(specUrn);
    setRevision((v) => v + 1);
  };
  const actions = persisted ? (
    <button
      type="button"
      className="sg-detail-field-reset"
      data-detail-field-reset
      title="恢复默认字段顺序"
      onClick={reset}
    >
      恢复默认顺序
    </button>
  ) : undefined;
  return (
    <DetailPanelSection
      title={title}
      icon={icon}
      divided={divided}
      actions={actions}
      className={className}
      ariaLabel={ariaLabel}
    >
      <DetailPanelFieldList
        fields={fields}
        order={resolvedOrder}
        specUrn={specUrn}
        showReset={false}
        onReorder={(keys) => {
          setRevision((v) => v + 1);
          onReorder?.(keys);
        }}
      />
    </DetailPanelSection>
  );
}
