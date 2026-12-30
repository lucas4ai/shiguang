import { useId, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, LayoutDashboard, RotateCcw, X } from 'lucide-react';
import type { TodoStatus } from '@shiguang/core';
import { CONTROL_TOKENS } from '../../design/designTokens';
import { useMobileViewport } from '../../design/useMobileViewport';
import { ObjectCheckbox } from '../shared/ObjectCheckbox';
import { MobileSheet } from '../shared/MobileSheet';
import { Popover } from '../shared/Popover';
import { BOARD_COLUMNS } from '../../features/todo/todoUtils';
import {
  DEFAULT_TODO_BOARD_PREFS,
  TODO_BOARD_COLUMN_WIDTH_PRESETS,
  columnWidthPresetOf,
  isDefaultTodoBoardPrefs,
  moveBoardStatus,
  normalizeTodoBoardPrefs,
  setBoardColumnWidthPreset,
  setBoardDensity,
  setBoardWipLimit,
  toggleBoardCardField,
  toggleBoardStatusHidden,
  type TodoBoardCardFields,
  type TodoBoardColumnWidthPreset,
  type TodoBoardPrefs,
} from '../../features/todo/todoBoardPrefs';

export interface TodoBoardConfigControlProps {
  prefs: TodoBoardPrefs;
  onChange: (next: TodoBoardPrefs) => void;
  /** 各列条目数（列清单里显示，便于判断显隐/上限）。 */
  counts?: Partial<Record<TodoStatus, number>>;
}

const CARD_FIELD_LABELS: ReadonlyArray<{ key: keyof TodoBoardCardFields; label: string }> = [
  { key: 'priority', label: '优先级' },
  { key: 'due', label: '截止时间' },
  { key: 'subtasks', label: '子任务进度' },
  { key: 'tags', label: '标签' },
  { key: 'description', label: '描述摘要' },
];

const DENSITY_OPTIONS: ReadonlyArray<{ value: TodoBoardPrefs['density']; label: string }> = [
  { value: 'comfortable', label: '舒适' },
  { value: 'compact', label: '紧凑' },
];

/** Item 115（P1-1）：列宽预设选项（窄/中/宽）。 */
const COLUMN_WIDTH_OPTIONS: ReadonlyArray<{
  value: TodoBoardColumnWidthPreset;
  label: string;
}> = [
  { value: 'narrow', label: '窄' },
  { value: 'medium', label: '中' },
  { value: 'wide', label: '宽' },
];

function BoardConfigPanel({
  prefs,
  onChange,
  counts,
  onClose,
}: TodoBoardConfigControlProps & { onClose?: () => void }) {
  const normalized = normalizeTodoBoardPrefs(prefs);
  const visibleCount = normalized.columns.length - normalized.hiddenColumns.length;

  return (
    <div data-board-config className="space-y-2">
      <section data-board-config-section="columns" className="space-y-1">
        <span className="block h-6 px-1 text-meta leading-4 font-semibold text-ink-muted">
          列（显隐 / 顺序 / WIP 上限）
        </span>
        <div className="space-y-0.5">
          {normalized.columns.map((status) => {
            const meta = BOARD_COLUMNS.find((col) => col.status === status);
            const label = meta?.label ?? status;
            const visible = !normalized.hiddenColumns.includes(status);
            const lockedVisible = visible && visibleCount <= 1;
            const wip = normalized.wipLimit[status];
            const canMoveUp = moveBoardStatus(normalized, status, -1) !== null;
            const canMoveDown = moveBoardStatus(normalized, status, 1) !== null;
            return (
              <div
                key={status}
                data-board-config-column={status}
                className="group flex min-h-7 items-center gap-1 rounded-md px-1 transition-colors hover:bg-surface-muted/60"
              >
                <ObjectCheckbox
                  checked={visible}
                  disabled={lockedVisible}
                  ariaLabel={`显示${label}列`}
                  onChange={() => onChange(toggleBoardStatusHidden(normalized, status))}
                />
                <span
                  className={`min-w-0 flex-1 truncate text-meta leading-4 ${
                    visible ? 'text-ink' : 'text-ink-muted'
                  }`}
                >
                  {label}
                  {typeof counts?.[status] === 'number' && (
                    <span className="ml-1 tabular-nums text-ink-muted">{counts[status]}</span>
                  )}
                </span>
                <input
                  type="number"
                  min={1}
                  max={99}
                  inputMode="numeric"
                  aria-label={`${label}列 WIP 上限`}
                  title="WIP 上限（留空 = 不限；仅提示，不阻止拖拽）"
                  data-board-config-wip={status}
                  value={wip ?? ''}
                  placeholder="∞"
                  onChange={(event) => {
                    const raw = event.target.value.trim();
                    onChange(
                      setBoardWipLimit(normalized, status, raw === '' ? null : Number(raw))
                    );
                  }}
                  className="h-6 w-11 shrink-0 rounded-md border border-line bg-surface px-1 text-center text-meta leading-4 text-ink tabular-nums placeholder:text-ink-muted focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
                />
                <span className="flex shrink-0 items-center gap-0.5 opacity-60 transition-opacity group-hover:opacity-100">
                  <button
                    type="button"
                    aria-label={`上移${label}列`}
                    title="上移"
                    disabled={!canMoveUp}
                    onClick={() => {
                      const next = moveBoardStatus(normalized, status, -1);
                      if (next) onChange(next);
                    }}
                    className="sg-mini-btn inline-flex shrink-0 items-center justify-center rounded text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink disabled:opacity-30"
                  >
                    <ArrowUp className="h-3 w-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={`下移${label}列`}
                    title="下移"
                    disabled={!canMoveDown}
                    onClick={() => {
                      const next = moveBoardStatus(normalized, status, 1);
                      if (next) onChange(next);
                    }}
                    className="sg-mini-btn inline-flex shrink-0 items-center justify-center rounded text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink disabled:opacity-30"
                  >
                    <ArrowDown className="h-3 w-3" aria-hidden="true" />
                  </button>
                </span>
              </div>
            );
          })}
        </div>
      </section>

      <section
        data-board-config-section="column-widths"
        className="space-y-1 border-t border-line/60 pt-1.5"
      >
        <span className="block h-6 px-1 text-meta leading-4 font-semibold text-ink-muted">
          列宽（也可拖拽列边界）
        </span>
        <div className="space-y-0.5">
          {normalized.columns.map((status) => {
            const meta = BOARD_COLUMNS.find((col) => col.status === status);
            const label = meta?.label ?? status;
            const preset = columnWidthPresetOf(normalized, status);
            const custom = normalized.columnWidths[status];
            return (
              <div
                key={status}
                data-board-config-width={status}
                className="flex min-h-7 items-center gap-1 rounded-md px-1 transition-colors hover:bg-surface-muted/60"
              >
                <span className="min-w-0 flex-1 truncate text-meta leading-4 text-ink">
                  {label}
                  {typeof custom === 'number' && (
                    <span className="ml-1 tabular-nums text-ink-muted">{custom}px</span>
                  )}
                </span>
                <span
                  role="group"
                  aria-label={`${label}列宽预设`}
                  className="inline-flex shrink-0 overflow-hidden rounded-md border border-line"
                >
                  {COLUMN_WIDTH_OPTIONS.map((option) => {
                    const active = preset === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        data-board-config-width-preset={option.value}
                        aria-pressed={active}
                        title={`${label}列宽：${option.label}（${TODO_BOARD_COLUMN_WIDTH_PRESETS[option.value]}px）`}
                        onClick={() =>
                          onChange(setBoardColumnWidthPreset(normalized, status, option.value))
                        }
                        className={`h-6 px-1.5 text-meta leading-4 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 ${
                          active
                            ? 'bg-accent-solid text-white dark:text-slate-950'
                            : 'text-ink-secondary hover:bg-surface-muted hover:text-ink'
                        }`}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    data-board-config-width-preset="auto"
                    aria-pressed={typeof custom !== 'number'}
                    title={`${label}列宽：自适应（默认）`}
                    onClick={() => onChange(setBoardColumnWidthPreset(normalized, status, null))}
                    className={`h-6 px-1.5 text-meta leading-4 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 ${
                      typeof custom !== 'number'
                        ? 'bg-accent-solid text-white dark:text-slate-950'
                        : 'text-ink-secondary hover:bg-surface-muted hover:text-ink'
                    }`}
                  >
                    自动
                  </button>
                </span>
              </div>
            );
          })}
        </div>
      </section>

      <section
        data-board-config-section="card-fields"
        className="space-y-1 border-t border-line/60 pt-1.5"
      >
        <span className="block h-6 px-1 text-meta leading-4 font-semibold text-ink-muted">
          卡片显示
        </span>
        <div className="space-y-0.5">
          {CARD_FIELD_LABELS.map((field) => (
            <div
              key={field.key}
              data-board-config-field={field.key}
              className="flex min-h-7 items-center gap-1 rounded-md px-1 transition-colors hover:bg-surface-muted/60"
            >
              <ObjectCheckbox
                checked={normalized.cardFields[field.key]}
                ariaLabel={`在卡片显示${field.label}`}
                onChange={() => onChange(toggleBoardCardField(normalized, field.key))}
              />
              <span
                className={`min-w-0 flex-1 truncate text-meta leading-4 ${
                  normalized.cardFields[field.key] ? 'text-ink' : 'text-ink-muted'
                }`}
              >
                {field.label}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section
        data-board-config-section="density"
        className="space-y-1 border-t border-line/60 pt-1.5"
      >
        <span className="block h-6 px-1 text-meta leading-4 font-semibold text-ink-muted">
          卡片密度
        </span>
        <div
          className="inline-flex w-full overflow-hidden rounded-md border border-line"
          role="group"
          aria-label="卡片密度"
        >
          {DENSITY_OPTIONS.map((option) => {
            const active = normalized.density === option.value;
            return (
              <button
                key={option.value}
                type="button"
                data-board-config-density={option.value}
                aria-pressed={active}
                onClick={() => onChange(setBoardDensity(normalized, option.value))}
                className={`h-7 flex-1 px-2 text-meta leading-4 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 ${
                  active
                    ? 'bg-accent-solid text-white dark:text-slate-950'
                    : 'text-ink-secondary hover:bg-surface-muted hover:text-ink'
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </section>

      <section className="space-y-1 border-t border-line/60 pt-1.5">
        <button
          type="button"
          data-board-config-reset
          disabled={isDefaultTodoBoardPrefs(normalized)}
          onClick={() => {
            onChange(normalizeTodoBoardPrefs(DEFAULT_TODO_BOARD_PREFS));
            onClose?.();
          }}
          className="flex h-7 w-full items-center gap-1.5 rounded-md border border-line bg-surface px-2 text-meta leading-4 text-ink-secondary transition-colors hover:border-line-strong hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          恢复默认看板设置
        </button>
      </section>
    </div>
  );
}

/**
 * 待办看板设置入口（Item 105）：
 * - 与表格设置（`TableConfigControl`）独立并存 —— 偏好写入 `shiguang_board_todo`；
 * - 桌面为共享 Popover 弹层，手机为共享底部 MobileSheet；
 * - 只在看板视图下由 TodoView 渲染（表格视图下不显示）。
 */
export function TodoBoardConfigControl({ prefs, onChange, counts }: TodoBoardConfigControlProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const isMobile = useMobileViewport();
  const active = !isDefaultTodoBoardPrefs(prefs);
  const close = () => setOpen(false);

  return (
    <div className="relative shrink-0" data-board-config-control>
      <button
        ref={triggerRef}
        type="button"
        data-board-config-trigger
        aria-label="看板设置"
        title="看板设置（列 / 列宽 / 卡片字段 / 密度）"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
        className={`${CONTROL_TOKENS.trigger} ${open ? 'border-accent/60 bg-accent-soft text-accent' : ''}`}
      >
        <LayoutDashboard className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="hidden sm:inline">看板设置</span>
        {active && <span className="h-1.5 w-1.5 rounded-full bg-accent-solid" aria-hidden="true" />}
      </button>
      {isMobile ? (
        <MobileSheet
          open={open}
          onClose={close}
          title="看板设置"
          ariaLabel="看板设置"
          dataAttributes={{ 'data-board-config-panel': '', 'data-board-config-sheet': '' }}
        >
          <BoardConfigPanel
            prefs={prefs}
            onChange={onChange}
            counts={counts}
            onClose={close}
          />
        </MobileSheet>
      ) : (
        <Popover
          open={open}
          onClose={close}
          anchorRef={triggerRef}
          id={panelId}
          role="dialog"
          ariaLabel="看板设置"
          side="bottom"
          align="end"
          minWidth={240}
          maxHeight={480}
          dataAttributes={{ 'data-board-config-panel': '' }}
          className="sg-popover flex w-64 flex-col"
        >
          <div className="flex shrink-0 items-center justify-between gap-1 border-b border-line/70 px-2 py-1.5">
            <span className="text-meta leading-4 font-semibold text-ink">看板设置</span>
            <button
              type="button"
              data-board-config-collapse
              aria-label="收起看板设置"
              title="收起"
              onClick={close}
              className="sg-side-collapse inline-flex shrink-0 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
            <BoardConfigPanel prefs={prefs} onChange={onChange} counts={counts} />
          </div>
        </Popover>
      )}
    </div>
  );
}
