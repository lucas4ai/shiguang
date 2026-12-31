/**
 * AppFlowy 风格视图工具栏与视图管理（item 126）。
 *
 * - `useAppFlowyViewIntegration`：把自定义视图选项追加到对象页既有视图列表，
 *   复用 `useObjectView` 的 `shiguang_view_<specUrn>` 持久化语义；默认视图不变。
 * - `AppFlowyViewActions`：视图栏右侧「+ 新增视图」与「⋯ 视图管理」（重命名/复制/删除）。
 * - `AppFlowyViewToolbar`：排序（多字段升降序）/ 筛选（多条件 + AND/OR）/ 搜索 / 设置
 *   （字段显隐与顺序、分组字段、日期轴字段、卡片尺寸），复用 `ListTools` 弹层与
 *   `SearchInput` / `ValueControl` 等现有控件。
 */
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  MoreHorizontal,
  Plus,
  Settings2,
  Trash2,
  X,
} from 'lucide-react';
import { CONTROL_TOKENS, OBJECT_SPACING } from '../../design/designTokens';
import { useMobileViewport } from '../../design/useMobileViewport';
import { useObjectView, type ObjectViewOption } from '../../design/useObjectView';
import { ObjectCheckbox } from '../../components/shared/ObjectCheckbox';
import { ListTools } from '../../components/shared/ListTools';
import { MobileSheet } from '../../components/shared/MobileSheet';
import { Popover } from '../../components/shared/Popover';
import { SearchInput } from '../../components/shared/SearchInput';
import {
  conditionNeedsValue,
  operatorLabel,
  operatorsForField,
  ValueControl,
  type ObjectFilterCondition,
  type ObjectFilterField,
  type ObjectFilterOperator,
} from '../../components/shared/useObjectFilters';
import {
  APPFLOWY_VIEW_LABELS,
  APPFLOWY_VIEW_TYPES,
  type AppFlowySortRule,
  type AppFlowyView,
  type AppFlowyViewSettings,
  type AppFlowyViewType,
} from './appFlowyViewModel';
import { APPFLOWY_VIEW_ICONS, useAppFlowyViews, type AppFlowyViewsApi } from './useAppFlowyViews';

export interface AppFlowyViewIntegration {
  allViews: readonly ObjectViewOption[];
  viewId: string;
  setViewId: (id: string) => void;
  animationKey: string;
  customView: AppFlowyView | undefined;
  api: AppFlowyViewsApi;
}

/** 一行接入：把自定义视图挂在对象页既有视图列表之后，不改变默认视图。 */
export function useAppFlowyViewIntegration(
  specUrn: string,
  baseViews: readonly ObjectViewOption[],
  fields: readonly ObjectFilterField[]
): AppFlowyViewIntegration {
  const api = useAppFlowyViews(specUrn, fields);
  const allViews = useMemo(() => [...baseViews, ...api.viewOptions], [baseViews, api.viewOptions]);
  const { viewId, setViewId, animationKey } = useObjectView<string>(specUrn, allViews);
  // 自定义视图已从服务端加载但仍不存在 → 已被删除，回退到系统默认视图。
  useEffect(() => {
    if (api.ready && viewId.startsWith('af_') && !api.getView(viewId)) {
      const fallback = baseViews.find((v) => !v.disabled)?.id;
      if (fallback) setViewId(fallback);
    }
  }, [api.ready, api.getView, viewId, baseViews, setViewId]);
  return { allViews, viewId, setViewId, animationKey, customView: api.getView(viewId), api };
}

const selectClass = `${CONTROL_TOKENS.field} cursor-pointer`;
const fieldClass = CONTROL_TOKENS.field;

function PanelHeader({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="flex shrink-0 items-center justify-between gap-1 border-b border-line/70 px-2 py-1.5">
      <span className="text-label font-semibold text-ink">{title}</span>
      <button
        type="button"
        aria-label={`收起${title}`}
        title="收起"
        onClick={onClose}
        className="sg-side-collapse inline-flex shrink-0 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}

function nextSortId(): string {
  return `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function nextFilterId(): string {
  return `fc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

/** 多字段排序构建器（升序 / 降序，按规则顺序决定优先级）。 */
export function AppFlowySortBuilder({
  view,
  fields,
  onChange,
}: {
  view: AppFlowyView;
  fields: readonly ObjectFilterField[];
  onChange: (sorts: AppFlowySortRule[]) => void;
}) {
  const update = (id: string, patch: Partial<AppFlowySortRule>) =>
    onChange(view.sorts.map((rule) => (rule.id === id ? { ...rule, ...patch } : rule)));
  const remove = (id: string) => onChange(view.sorts.filter((rule) => rule.id !== id));
  const move = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= view.sorts.length) return;
    const next = [...view.sorts];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item!);
    onChange(next);
  };

  return (
    <div className="space-y-1.5" data-appflowy-sort-builder>
      <div className="flex items-center justify-between gap-1">
        <span className="sg-field-label">排序（按优先级）</span>
        <button
          type="button"
          data-appflowy-sort-add
          onClick={() => onChange([...view.sorts, { id: nextSortId(), field: fields[0]?.key ?? 'title', direction: 'asc' }])}
          disabled={fields.length === 0}
          className="inline-flex items-center gap-1 rounded-md border border-dashed border-line-strong px-1.5 py-0.5 text-label font-medium text-ink-secondary transition-colors hover:border-accent hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:opacity-40"
        >
          <Plus className="h-3 w-3" aria-hidden="true" />
          添加排序
        </button>
      </div>
      {view.sorts.length === 0 && <p className="text-meta text-ink-muted">默认顺序</p>}
      {view.sorts.map((rule, index) => (
        <div
          key={rule.id}
          data-appflowy-sort-row={rule.field}
          className="flex items-center gap-1 rounded-md border border-line/70 bg-surface p-1"
        >
          <span className="w-3 shrink-0 text-center text-meta tabular-nums text-ink-muted">
            {index + 1}
          </span>
          <select
            aria-label={`排序字段 ${index + 1}`}
            value={rule.field}
            onChange={(e) => update(rule.id, { field: e.target.value })}
            className={`${selectClass} min-w-0 flex-1`}
          >
            {fields.map((field) => (
              <option key={field.key} value={field.key}>
                {field.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            aria-label={`${rule.direction === 'asc' ? '升序' : '降序'}，点击切换`}
            title={rule.direction === 'asc' ? '升序' : '降序'}
            onClick={() => update(rule.id, { direction: rule.direction === 'asc' ? 'desc' : 'asc' })}
            className="inline-flex h-7 min-w-12 shrink-0 items-center justify-center gap-0.5 rounded-md border border-line bg-surface-muted/60 px-1.5 text-label text-ink-secondary transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            {rule.direction === 'asc' ? (
              <ArrowUp className="h-3 w-3" aria-hidden="true" />
            ) : (
              <ArrowDown className="h-3 w-3" aria-hidden="true" />
            )}
            {rule.direction === 'asc' ? '升序' : '降序'}
          </button>
          <button
            type="button"
            aria-label="上移排序优先级"
            title="上移"
            disabled={index === 0}
            onClick={() => move(index, -1)}
            className="sg-mini-btn inline-flex h-7 w-6 shrink-0 items-center justify-center rounded text-ink-muted hover:bg-surface-muted hover:text-ink disabled:opacity-30"
          >
            <ArrowUp className="h-3 w-3" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="下移排序优先级"
            title="下移"
            disabled={index === view.sorts.length - 1}
            onClick={() => move(index, 1)}
            className="sg-mini-btn inline-flex h-7 w-6 shrink-0 items-center justify-center rounded text-ink-muted hover:bg-surface-muted hover:text-ink disabled:opacity-30"
          >
            <ArrowDown className="h-3 w-3" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="删除排序规则"
            title="删除"
            onClick={() => remove(rule.id)}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-muted hover:bg-surface-muted hover:text-status-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 max-md:h-11 max-md:w-11"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}

/** 多条件筛选构建器（字段 + 操作符 + 值，AND / OR）。 */
export function AppFlowyFilterBuilder({
  view,
  fields,
  onChange,
}: {
  view: AppFlowyView;
  fields: readonly ObjectFilterField[];
  onChange: (patch: { filters: ObjectFilterCondition[]; combinator: 'and' | 'or' }) => void;
}) {
  const update = (id: string, patch: Partial<ObjectFilterCondition>) =>
    onChange({
      ...view,
      filters: view.filters.map((cond) => {
        if (cond.id !== id) return cond;
        let next = { ...cond, ...patch };
        if (patch.field && patch.field !== cond.field) {
          const field = fields.find((f) => f.key === patch.field);
          const ops: ObjectFilterOperator[] = field ? operatorsForField(field) : ['eq'];
          const op = ops[0]!;
          next = { ...next, op, value: op === 'within_days' ? '7' : '' };
        }
        if (patch.op && patch.op !== cond.op) {
          if (!conditionNeedsValue(patch.op)) next.value = '';
          else if (patch.op === 'within_days') next.value = cond.value || '7';
          else if (cond.op === 'within_days' || !conditionNeedsValue(cond.op)) next.value = '';
        }
        return next;
      }),
    });
  const remove = (id: string) =>
    onChange({ ...view, filters: view.filters.filter((cond) => cond.id !== id) });
  const add = () => {
    const field = fields[0];
    if (!field) return;
    const op = operatorsForField(field)[0]!;
    onChange({
      ...view,
      filters: [
        ...view.filters,
        { id: nextFilterId(), field: field.key, op, value: op === 'within_days' ? '7' : '' },
      ],
    });
  };

  return (
    <div className="space-y-1.5" data-appflowy-filter-builder>
      <div className="flex items-center justify-between gap-1.5">
        <span className="sg-field-label">筛选条件</span>
        <div className="inline-flex overflow-hidden rounded-md border border-line" role="group" aria-label="条件组合方式">
          {(['and', 'or'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={view.combinator === mode}
              onClick={() => onChange({ ...view, combinator: mode })}
              className={`px-1.5 py-1 text-label transition-colors ${
                view.combinator === mode
                  ? 'bg-accent-solid text-white dark:text-slate-950'
                  : 'text-ink-secondary hover:bg-surface-muted hover:text-ink'
              }`}
            >
              {mode === 'and' ? '全部满足' : '任一满足'}
            </button>
          ))}
        </div>
      </div>
      {view.filters.length === 0 && <p className="text-meta text-ink-muted">暂无筛选条件</p>}
      {view.filters.map((cond) => {
        const field = fields.find((entry) => entry.key === cond.field);
        if (!field) return null;
        const ops = operatorsForField(field);
        return (
          <div
            key={cond.id}
            data-appflowy-filter-condition={cond.field}
            className="flex flex-col gap-1 rounded-md border border-line/70 bg-surface p-1"
          >
            <div className="flex items-center gap-1">
              <select
                aria-label="筛选字段"
                value={cond.field}
                onChange={(e) => update(cond.id, { field: e.target.value })}
                className={`${selectClass} min-w-0 flex-1`}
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
                onChange={(e) => update(cond.id, { op: e.target.value as ObjectFilterOperator })}
                className={`${selectClass} min-w-0 flex-1`}
              >
                {ops.map((op) => (
                  <option key={op} value={op}>
                    {operatorLabel(op)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                aria-label="删除这个筛选条件"
                title="删除条件"
                onClick={() => remove(cond.id)}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-surface-muted hover:text-status-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 max-md:h-11 max-md:w-11"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
            <ValueControl field={field} cond={cond} onChange={(value) => update(cond.id, { value })} />
          </div>
        );
      })}
      <button
        type="button"
        data-appflowy-filter-add
        onClick={add}
        disabled={fields.length === 0}
        className="inline-flex items-center gap-1 rounded-md border border-dashed border-line-strong px-1.5 py-0.5 text-label font-medium text-ink-secondary transition-colors hover:border-accent hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:opacity-40"
      >
        <Plus className="h-3 w-3" aria-hidden="true" />
        添加条件
      </button>
    </div>
  );
}

/** 视图设置：字段显隐 / 顺序 + 按视图类型补充分组、日期轴、卡片尺寸。 */
export function AppFlowyViewSettingsPanel({
  view,
  fields,
  onChange,
}: {
  view: AppFlowyView;
  fields: readonly ObjectFilterField[];
  onChange: (patch: Partial<AppFlowyViewSettings>) => void;
}) {
  const settings = view.settings;
  const order = settings.fieldOrder;
  const ordered = [...fields].sort((a, b) => {
    const ia = order.indexOf(a.key);
    const ib = order.indexOf(b.key);
    return (ia < 0 ? Number.MAX_SAFE_INTEGER : ia) - (ib < 0 ? Number.MAX_SAFE_INTEGER : ib);
  });
  const hidden = new Set(settings.hiddenFields);
  const toggle = (key: string) =>
    onChange({
      hiddenFields: hidden.has(key)
        ? settings.hiddenFields.filter((k) => k !== key)
        : [...settings.hiddenFields, key],
    });
  const move = (key: string, delta: -1 | 1) => {
    const keys = ordered.map((f) => f.key);
    const idx = keys.indexOf(key);
    const target = idx + delta;
    if (idx < 0 || target < 0 || target >= keys.length) return;
    const [item] = keys.splice(idx, 1);
    keys.splice(target, 0, item!);
    onChange({ fieldOrder: keys });
  };
  const dateFields = fields.filter((f) => f.type === 'date');
  const enumFields = fields.filter((f) => f.type === 'enum' || f.options.length > 0);

  return (
    <div className="space-y-2" data-appflowy-view-settings>
      <section className="space-y-1">
        <span className="block h-6 px-1 text-label font-semibold text-ink-muted">字段显隐与顺序</span>
        <div className="space-y-0.5">
          {ordered.map((field, index) => {
            const visible = index === 0 || !hidden.has(field.key);
            return (
              <div
                key={field.key}
                data-appflowy-field-row={field.key}
                className="group flex min-h-7 items-center gap-1 rounded-md px-1 hover:bg-surface-muted/60"
              >
                <ObjectCheckbox
                  checked={visible}
                  disabled={index === 0}
                  ariaLabel={`显示${field.label}字段`}
                  onChange={() => toggle(field.key)}
                />
                <span className={`min-w-0 flex-1 truncate text-meta ${visible ? 'text-ink' : 'text-ink-muted'}`}>
                  {field.label}
                </span>
                <span className="flex shrink-0 items-center gap-0.5 opacity-60 group-hover:opacity-100 group-focus-within:opacity-100">
                  <button
                    type="button"
                    aria-label={`上移${field.label}`}
                    title="上移"
                    disabled={index === 0}
                    onClick={() => move(field.key, -1)}
                    className="sg-mini-btn inline-flex h-7 w-6 items-center justify-center rounded text-ink-muted hover:bg-surface-muted hover:text-ink disabled:opacity-30"
                  >
                    <ArrowUp className="h-3 w-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={`下移${field.label}`}
                    title="下移"
                    disabled={index === ordered.length - 1}
                    onClick={() => move(field.key, 1)}
                    className="sg-mini-btn inline-flex h-7 w-6 items-center justify-center rounded text-ink-muted hover:bg-surface-muted hover:text-ink disabled:opacity-30"
                  >
                    <ArrowDown className="h-3 w-3" aria-hidden="true" />
                  </button>
                </span>
              </div>
            );
          })}
        </div>
      </section>
      {(view.type === 'board' || view.type === 'timeline') && enumFields.length > 0 && (
        <section className="space-y-1 border-t border-line/60 pt-1.5">
          <label className="sg-field-label block px-1" htmlFor={`af-group-${view.id}`}>
            分组字段{view.type === 'timeline' ? '（泳道）' : '（看板列）'}
          </label>
          <select
            id={`af-group-${view.id}`}
            value={settings.groupBy}
            onChange={(e) => onChange({ groupBy: e.target.value })}
            className={selectClass}
          >
            {enumFields.map((field) => (
              <option key={field.key} value={field.key}>
                {field.label}
              </option>
            ))}
          </select>
        </section>
      )}
      {(view.type === 'feed' || view.type === 'timeline') && dateFields.length > 0 && (
        <section className="space-y-1 border-t border-line/60 pt-1.5">
          <label className="sg-field-label block px-1" htmlFor={`af-date-${view.id}`}>
            日期轴字段
          </label>
          <select
            id={`af-date-${view.id}`}
            value={settings.dateField}
            onChange={(e) => onChange({ dateField: e.target.value })}
            className={selectClass}
          >
            {dateFields.map((field) => (
              <option key={field.key} value={field.key}>
                {field.label}
              </option>
            ))}
          </select>
        </section>
      )}
      {(view.type === 'gallery' || view.type === 'list' || view.type === 'board') && (
        <section className="space-y-1 border-t border-line/60 pt-1.5">
          <span className="sg-field-label block px-1">卡片尺寸</span>
          <div className="inline-flex w-full rounded-md border border-line bg-surface p-0.5" role="group" aria-label="卡片尺寸">
            {(['comfortable', 'compact'] as const).map((size) => (
              <button
                key={size}
                type="button"
                aria-pressed={settings.cardSize === size}
                onClick={() => onChange({ cardSize: size })}
                className={`h-7 flex-1 rounded text-label font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                  settings.cardSize === size
                    ? 'bg-accent-solid text-white dark:text-slate-950'
                    : 'text-ink-secondary hover:bg-surface-muted hover:text-ink'
                }`}
              >
                {size === 'comfortable' ? '标准' : '紧凑'}
              </button>
            ))}
          </div>
        </section>
      )}
      <button
        type="button"
        data-appflowy-settings-reset
        onClick={() =>
          onChange({
            hiddenFields: [],
            fieldOrder: fields.map((f) => f.key),
            cardSize: 'comfortable',
          })
        }
        className="flex h-7 w-full items-center justify-center rounded-md border border-line bg-surface px-2 text-label text-ink-secondary transition-colors hover:border-line-strong hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
      >
        恢复默认字段配置
      </button>
    </div>
  );
}

function usePanelShell({ title, ariaLabel, dataAttributes, width = 288 }: {
  title: string;
  ariaLabel: string;
  dataAttributes?: Record<string, string>;
  width?: number;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const isMobile = useMobileViewport();
  const close = () => setOpen(false);
  const render = (content: ReactNode, extraHeader?: ReactNode) =>
    isMobile ? (
      <MobileSheet
        open={open}
        onClose={close}
        title={title}
        ariaLabel={ariaLabel}
        dataAttributes={dataAttributes}
      >
        {extraHeader}
        {content}
      </MobileSheet>
    ) : (
      <Popover
        open={open}
        onClose={close}
        anchorRef={triggerRef}
        id={panelId}
        role="dialog"
        ariaLabel={ariaLabel}
        side="bottom"
        align="end"
        minWidth={width}
        maxHeight={460}
        dataAttributes={dataAttributes}
        className="sg-popover flex flex-col"
        style={{ width }}
      >
        <PanelHeader title={title} onClose={close} />
        {extraHeader}
        <div className="min-h-0 flex-1 overflow-y-auto p-1.5">{content}</div>
      </Popover>
    );
  return { open, setOpen, triggerRef, panelId, render };
}

/** 视图栏右侧：新增视图 + 当前自定义视图的重命名/复制/删除。 */
export function AppFlowyViewActions({
  specUrn,
  fields,
  activeViewId,
  label,
  onSwitchView,
}: {
  specUrn: string;
  fields: readonly ObjectFilterField[];
  activeViewId: string;
  label: string;
  onSwitchView: (id: string) => void;
}) {
  const api = useAppFlowyViews(specUrn, fields);
  const activeCustom = api.getView(activeViewId);
  const addPanel = usePanelShell({
    title: '新增视图',
    ariaLabel: '新增视图',
    dataAttributes: { 'data-appflowy-add-view-panel': '' },
    width: 300,
  });
  const managePanel = usePanelShell({
    title: '视图管理',
    ariaLabel: '视图管理',
    dataAttributes: { 'data-appflowy-view-menu-panel': '' },
    width: 260,
  });

  const [name, setName] = useState('');
  const [type, setType] = useState<AppFlowyViewType>('grid');
  const [copyConfig, setCopyConfig] = useState(false);

  const submitCreate = () => {
    const created = api.createView({
      name: name.trim() || `${APPFLOWY_VIEW_LABELS[type]}视图`,
      type,
      copyFrom: copyConfig && activeCustom ? activeCustom : null,
    });
    setName('');
    setCopyConfig(false);
    addPanel.setOpen(false);
    onSwitchView(created.id);
  };

  return (
    <div className="flex shrink-0 items-center gap-1" data-appflowy-view-actions>
      <button
        ref={addPanel.triggerRef}
        type="button"
        data-appflowy-add-view
        aria-label={`新增${label}视图`}
        title="新增视图"
        aria-haspopup="dialog"
        aria-expanded={addPanel.open}
        aria-controls={addPanel.panelId}
        onClick={() => addPanel.setOpen((v) => !v)}
        className={`${CONTROL_TOKENS.trigger} !px-2`}
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
        <span className="hidden lg:inline text-label">新增视图</span>
      </button>
      {addPanel.render(
        <form
          data-appflowy-create-view
          onSubmit={(e) => {
            e.preventDefault();
            submitCreate();
          }}
          className="space-y-2"
        >
          <div className="space-y-1">
            <label className="sg-field-label block" htmlFor="af-view-name">
              视图名称
            </label>
            <input
              id="af-view-name"
              data-appflowy-view-name
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={`${APPFLOWY_VIEW_LABELS[type]}视图`}
              className={fieldClass}
            />
          </div>
          <div className="space-y-1">
            <span className="sg-field-label block">视图类型</span>
            <div className="grid grid-cols-3 gap-1" role="radiogroup" aria-label="视图类型">
              {APPFLOWY_VIEW_TYPES.map((option) => {
                const Icon = APPFLOWY_VIEW_ICONS[option];
                const selected = type === option;
                return (
                  <button
                    key={option}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    data-appflowy-view-type={option}
                    onClick={() => setType(option)}
                    className={`flex min-h-11 sm:min-h-9 items-center justify-center gap-1 rounded-md border px-1 text-label font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                      selected
                        ? 'border-accent/60 bg-accent-soft text-accent'
                        : 'border-line bg-surface text-ink-secondary hover:bg-surface-muted hover:text-ink'
                    }`}
                  >
                    {Icon && <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                    {APPFLOWY_VIEW_LABELS[option]}
                  </button>
                );
              })}
            </div>
          </div>
          {activeCustom && (
            <label className="flex items-center gap-1.5 text-meta text-ink-secondary">
              <ObjectCheckbox
                checked={copyConfig}
                onChange={() => setCopyConfig((v) => !v)}
                ariaLabel="复制当前视图配置"
              />
              复制当前视图「{activeCustom.name}」的排序 / 筛选 / 字段配置
            </label>
          )}
          <button
            type="submit"
            data-appflowy-create-submit
            className={`${CONTROL_TOKENS.trigger} w-full !bg-accent-solid !text-white dark:!text-slate-950`}
          >
            <Check className="h-4 w-4" aria-hidden="true" />
            创建视图
          </button>
        </form>
      )}

      {activeCustom && (
        <>
          <button
            ref={managePanel.triggerRef}
            type="button"
            data-appflowy-view-menu
            aria-label="视图管理"
            title="重命名 / 复制 / 删除视图"
            aria-haspopup="dialog"
            aria-expanded={managePanel.open}
            aria-controls={managePanel.panelId}
            onClick={() => managePanel.setOpen((v) => !v)}
            className={`${CONTROL_TOKENS.trigger} !px-2`}
          >
            <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
          </button>
          {managePanel.render(
            <div className="space-y-2" data-appflowy-manage-view>
              <div className="space-y-1">
                <label className="sg-field-label block" htmlFor="af-rename-view">
                  重命名「{activeCustom.name}」
                </label>
                <div className="flex items-center gap-1">
                  <input
                    id="af-rename-view"
                    data-appflowy-rename-input
                    defaultValue={activeCustom.name}
                    key={activeCustom.id}
                    className={fieldClass}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter') return;
                      api.renameView(activeCustom.id, (e.target as HTMLInputElement).value);
                      managePanel.setOpen(false);
                    }}
                  />
                  <button
                    type="button"
                    data-appflowy-rename-submit
                    onClick={() => {
                      const input = document.getElementById('af-rename-view') as HTMLInputElement | null;
                      if (input) api.renameView(activeCustom.id, input.value);
                      managePanel.setOpen(false);
                    }}
                    className={`${CONTROL_TOKENS.trigger} !px-2`}
                    aria-label="保存视图名称"
                  >
                    <Check className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
              <button
                type="button"
                data-appflowy-duplicate-view
                onClick={() => {
                  api.duplicateView(activeCustom.id);
                  managePanel.setOpen(false);
                }}
                className={`${CONTROL_TOKENS.trigger} w-full justify-start`}
              >
                复制当前视图
              </button>
              <button
                type="button"
                data-appflowy-delete-view
                onClick={() => {
                  api.deleteView(activeCustom.id);
                  managePanel.setOpen(false);
                }}
                className={`${CONTROL_TOKENS.trigger} w-full justify-start !text-status-danger`}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                删除当前视图
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** 自定义视图的页头工具条：搜索 / 排序 / 筛选 / 设置。 */
export function AppFlowyViewToolbar({
  specUrn,
  view,
  fields,
  label,
}: {
  specUrn: string;
  view: AppFlowyView;
  fields: readonly ObjectFilterField[];
  label: string;
}) {
  const api = useAppFlowyViews(specUrn, fields);
  const settingsPanel = usePanelShell({
    title: '视图设置',
    ariaLabel: '视图设置',
    dataAttributes: { 'data-appflowy-view-settings-panel': '' },
    width: 270,
  });
  const activeFilterCount = view.filters.filter((cond) => {
    if (!cond.field) return false;
    return !conditionNeedsValue(cond.op) || cond.value.trim().length > 0;
  }).length;
  const activeCount = activeFilterCount + view.sorts.length;

  return (
    <div className={`flex shrink-0 items-center ${OBJECT_SPACING.compactGap}`} data-appflowy-view-toolbar>
      <ListTools
        name={`appflowy-${view.id}`}
        activeCount={activeCount}
        onReset={() => api.updateView(view.id, { filters: [], sorts: [], combinator: 'and' })}
        search={
          <SearchInput
            value={view.search}
            onChange={(search) => api.updateView(view.id, { search })}
            ariaLabel={`在${label}「${view.name}」中搜索`}
            name={`appflowy-${view.id}`}
            resultAnnouncement={`${label}视图：${view.search ? '已即时过滤' : '已清空搜索'}`}
            onClear={() => api.updateView(view.id, { search: '' })}
          />
        }
        sort={
          <AppFlowySortBuilder
            view={view}
            fields={fields}
            onChange={(sorts) => api.updateView(view.id, { sorts })}
          />
        }
        extra={
          <AppFlowyFilterBuilder
            view={view}
            fields={fields}
            onChange={(patch) => api.updateView(view.id, patch)}
          />
        }
      />
      <div className="relative shrink-0">
        <button
          ref={settingsPanel.triggerRef}
          type="button"
          data-appflowy-view-settings
          aria-label="视图设置"
          title="视图设置（字段显隐 / 顺序 / 分组 / 卡片尺寸）"
          aria-haspopup="dialog"
          aria-expanded={settingsPanel.open}
          aria-controls={settingsPanel.panelId}
          onClick={() => settingsPanel.setOpen((v) => !v)}
          className={`${CONTROL_TOKENS.trigger} ${settingsPanel.open ? 'border-accent/60 bg-accent-soft text-accent' : ''}`}
        >
          <Settings2 className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">视图设置</span>
        </button>
        {settingsPanel.render(
          <AppFlowyViewSettingsPanel
            view={view}
            fields={fields}
            onChange={(patch) => api.updateSettings(view.id, patch)}
          />
        )}
      </div>
    </div>
  );
}
