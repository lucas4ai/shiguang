import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, RotateCcw } from 'lucide-react';
import { Dialog } from '../ui/Dialog';
import { ObjectCheckbox } from './ObjectCheckbox';
import { getSpecLabel } from '../../utils/format';
import {
  buildObjectFieldConfig,
  orderedFieldConfigItems,
  saveObjectFieldConfig,
  type ObjectFieldConfig,
} from '../../utils/objectFieldConfig';

export interface FieldConfigDialogProps {
  open: boolean;
  onClose: () => void;
  specUrn: string;
  config: ObjectFieldConfig;
  onChange: (next: ObjectFieldConfig) => void;
}

/**
 * 对象类型级字段配置编辑器（R13 / 需求 5）：
 * 显示名 / 显示顺序 / 可见性 / 必填 / 详情展示 —— 一份配置写回服务端 meta，
 * 表格、列表、卡片、日历、详情页、新建表单统一读取。表格的列顺序/列宽仍属于
 * 表格视图自身偏好（在表格「字段」面板里调整），不会覆盖这里的显示名。
 */
export function FieldConfigDialog({
  open,
  onClose,
  specUrn,
  config,
  onChange,
}: FieldConfigDialogProps) {
  const [draft, setDraft] = useState<ObjectFieldConfig>(config);

  useEffect(() => {
    if (open) setDraft(config);
    // 只在打开时同步一次草稿，避免父级重渲染冲掉正在编辑的显示名。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, specUrn]);

  const items = orderedFieldConfigItems(draft);
  const spec = getSpecLabel(specUrn);

  const patchItem = (key: string, patch: Partial<ObjectFieldConfig[string]>) => {
    setDraft((prev) => ({
      ...prev,
      [key]: { ...prev[key]!, ...patch },
    }));
  };

  const move = (key: string, delta: -1 | 1) => {
    const ordered = orderedFieldConfigItems(draft).map((item) => item.key);
    const idx = ordered.indexOf(key);
    const target = idx + delta;
    if (idx <= 0 || target <= 0 || target >= ordered.length) return;
    const nextOrder = [...ordered];
    const [moved] = nextOrder.splice(idx, 1);
    nextOrder.splice(target, 0, moved!);
    setDraft((prev) => {
      const out = { ...prev };
      nextOrder.forEach((itemKey, index) => {
        out[itemKey] = { ...out[itemKey]!, order: index };
      });
      return out;
    });
  };

  const apply = () => {
    onChange(saveObjectFieldConfig(specUrn, draft));
    onClose();
  };

  const reset = () => {
    setDraft(buildObjectFieldConfig(specUrn, null));
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`${spec} · 字段配置`}
      description="字段的显示名、顺序、可见性与必填规则对所有视图生效"
      contentClassName="max-w-xl"
      dataAttributes={{ 'data-field-config-dialog': specUrn }}
    >
      <p className="mb-3 sg-meta">
        这份配置属于对象类型（数据级）：表格 / 列表 / 卡片 / 详情 / 新建表单统一读取。
        表格列的顺序和宽度仍可在表格「字段」面板里单独调整。
      </p>
      <div className="max-h-[60vh] space-y-1 overflow-y-auto pr-1">
        {items.map((item, index) => (
          <div
            key={item.key}
            data-field-config-row={item.key}
            className="flex flex-wrap items-center gap-2 rounded-md border border-line/70 bg-surface px-2 py-1.5"
          >
            <div className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                aria-label={`上移${item.label}`}
                disabled={index <= 1}
                onClick={() => move(item.key, -1)}
                className="rounded p-0.5 text-ink-muted hover:text-ink disabled:opacity-30"
              >
                <ArrowUp className="h-3 w-3" />
              </button>
              <button
                type="button"
                aria-label={`下移${item.label}`}
                disabled={index === items.length - 1}
                onClick={() => move(item.key, 1)}
                className="rounded p-0.5 text-ink-muted hover:text-ink disabled:opacity-30"
              >
                <ArrowDown className="h-3 w-3" />
              </button>
            </div>
            <input
              aria-label={`${item.key} 显示名`}
              value={item.label}
              onChange={(e) => patchItem(item.key, { label: e.target.value })}
              className="min-w-0 flex-1 rounded-md border border-line bg-surface px-2 py-1 text-body leading-5 text-ink focus:border-accent focus:outline-none"
            />
            <span className="sg-subtle hidden max-w-[110px] truncate font-mono sm:inline" title={item.key}>
              {item.key}
            </span>
            <label className="inline-flex shrink-0 items-center gap-1 text-meta leading-4 text-ink-secondary">
              <ObjectCheckbox
                checked={item.visible !== false}
                disabled={item.key === 'title'}
                ariaLabel={`${item.label} 在列表与视图可见`}
                onChange={(next) => patchItem(item.key, { visible: next })}
              />
              可见
            </label>
            <label className="inline-flex shrink-0 items-center gap-1 text-meta leading-4 text-ink-secondary">
              <ObjectCheckbox
                checked={item.detail !== false}
                disabled={item.key === 'title'}
                ariaLabel={`${item.label} 在详情展示`}
                onChange={(next) => patchItem(item.key, { detail: next })}
              />
              详情
            </label>
            <label className="inline-flex shrink-0 items-center gap-1 text-meta leading-4 text-ink-secondary">
              <ObjectCheckbox
                checked={item.required === true}
                disabled={item.key === 'title'}
                ariaLabel={`${item.label} 必填`}
                onChange={(next) => patchItem(item.key, { required: next })}
              />
              必填
            </label>
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-3">
        <button
          type="button"
          onClick={reset}
          className="inline-flex items-center gap-1 text-meta leading-4 text-ink-secondary transition-colors hover:text-accent"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          恢复默认字段配置
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-line px-3 py-1.5 text-meta leading-4 font-medium text-ink-secondary hover:bg-surface-muted"
          >
            取消
          </button>
          <button
            type="button"
            onClick={apply}
            className="rounded-md bg-accent-solid px-3 py-1.5 text-meta leading-4 font-medium text-white hover:bg-accent-hover dark:text-slate-950"
          >
            保存字段配置
          </button>
        </div>
      </div>
    </Dialog>
  );
}
