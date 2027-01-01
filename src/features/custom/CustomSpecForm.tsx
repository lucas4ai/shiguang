import { useState, type FormEvent } from 'react';
import { Plus, X } from 'lucide-react';
import type { SpecDefinition } from '@shiguang/core';
import {
  CUSTOM_FIELD_TYPES,
  CUSTOM_FIELD_TYPE_LABELS,
  generateCustomSpec,
  type CustomFieldType,
} from './customSpec';

interface FieldRow {
  id: number;
  name: string;
  label: string;
  type: CustomFieldType;
  options: string;
}

export interface CustomSpecFormProps {
  existingSpecUrns: string[];
  onCreateCustomSpec: (spec: SpecDefinition) => Promise<void>;
  submitLabel?: string;
  /** Called after a successful creation (e.g. close the wizard modal). */
  onCreated?: (spec: SpecDefinition) => void;
}

let rowSeq = 0;
function newRow(): FieldRow {
  rowSeq += 1;
  return { id: rowSeq, name: '', label: '', type: 'text', options: '' };
}

/**
 * 自定义对象配方创建表单（ADR-005 定稿 §4.5）：显示名 + 逐行字段
 * （text / number / money / date / enum / boolean 六类）。
 * 设置页「自定义对象」面板（`CustomObjectPanel`）内嵌使用。
 */
export function CustomSpecForm({
  existingSpecUrns,
  onCreateCustomSpec,
  submitLabel = '创建自定义对象',
  onCreated,
}: CustomSpecFormProps) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [rows, setRows] = useState<FieldRow[]>(() => [newRow()]);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const updateRow = (id: number, patch: Partial<FieldRow>) => {
    setRows((prev) => prev.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      const spec = generateCustomSpec(
        {
          name,
          slug: slug.trim() || undefined,
          fields: rows.map((row) => ({
            name: row.name,
            label: row.label,
            type: row.type,
            options: row.type === 'enum' ? row.options.split(/[,，]/) : undefined,
          })),
        },
        existingSpecUrns
      );
      setSaving(true);
      await onCreateCustomSpec(spec);
      setFeedback(`已创建自定义对象「${spec.title}」，已出现在侧边栏「对象」二级菜单与作用域范围中。`);
      setName('');
      setSlug('');
      setRows([newRow()]);
      onCreated?.(spec);
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="custom-object-name" className="text-label font-medium text-ink-secondary">
            对象显示名 *（≤40 字）
          </label>
          <input
            id="custom-object-name"
            type="text"
            value={name}
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
            placeholder="例如：书单"
            className="w-full rounded-md border border-line bg-canvas px-3 py-2 text-body text-ink focus:border-accent focus:outline-none"
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="custom-object-slug" className="text-label font-medium text-ink-secondary">
            标识 slug（可选）
          </label>
          <input
            id="custom-object-slug"
            type="text"
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            placeholder="留空自动生成，如 books"
            className="w-full rounded-md border border-line bg-canvas px-3 py-2 font-mono text-body text-ink focus:border-accent focus:outline-none"
          />
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-label font-medium text-ink-secondary">字段列表 *（最多 31 个）</p>
          <button
            type="button"
            onClick={() => setRows((prev) => [...prev, newRow()])}
            className="inline-flex items-center gap-1 rounded-md border border-line px-2.5 py-1 text-label font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors"
          >
            <Plus className="w-3 h-3" aria-hidden="true" />
            添加字段
          </button>
        </div>
        <div className="space-y-2">
          {rows.map((row, index) => (
            <div
              key={row.id}
              className="grid grid-cols-1 gap-2 rounded-md border border-line bg-canvas/50 p-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_110px_minmax(0,1fr)_auto]"
            >
              <input
                type="text"
                value={row.name}
                onChange={(e) => updateRow(row.id, { name: e.target.value })}
                placeholder={`字段名 #${index + 1}（如 author）`}
                aria-label={`字段 ${index + 1} 字段名`}
                className="rounded-md border border-line bg-surface px-2.5 py-1.5 font-mono text-body text-ink focus:border-accent focus:outline-none"
              />
              <input
                type="text"
                value={row.label}
                onChange={(e) => updateRow(row.id, { label: e.target.value })}
                placeholder="标签（如 作者）"
                aria-label={`字段 ${index + 1} 标签`}
                className="rounded-md border border-line bg-surface px-2.5 py-1.5 text-body text-ink focus:border-accent focus:outline-none"
              />
              <select
                value={row.type}
                onChange={(e) =>
                  updateRow(row.id, { type: e.target.value as CustomFieldType })
                }
                aria-label={`字段 ${index + 1} 类型`}
                className="rounded-md border border-line bg-surface px-2 py-1.5 text-body text-ink focus:border-accent focus:outline-none"
              >
                {CUSTOM_FIELD_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {CUSTOM_FIELD_TYPE_LABELS[type]}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={row.options}
                onChange={(e) => updateRow(row.id, { options: e.target.value })}
                disabled={row.type !== 'enum'}
                placeholder={row.type === 'enum' ? '选项，逗号分隔：想读,在读,已读' : '仅枚举类型需要选项'}
                aria-label={`字段 ${index + 1} 枚举选项`}
                className="rounded-md border border-line bg-surface px-2.5 py-1.5 text-body text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none disabled:opacity-45"
              />
              <button
                type="button"
                onClick={() => setRows((prev) => (prev.length > 1 ? prev.filter((r) => r.id !== row.id) : prev))}
                disabled={rows.length <= 1}
                aria-label={`删除字段 ${index + 1}`}
                title="删除字段"
                className="rounded-md p-1.5 text-ink-muted hover:text-red-600 hover:bg-surface-muted disabled:opacity-30"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 rounded-md bg-accent-solid px-3.5 py-2 text-label font-medium text-white transition-colors hover:bg-accent-hover disabled:opacity-50"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          {saving ? '创建中…' : submitLabel}
        </button>
        {error && <span className="text-label text-red-600 dark:text-red-400">{error}</span>}
        {feedback && <span className="text-label text-accent">{feedback}</span>}
      </div>
    </form>
  );
}
