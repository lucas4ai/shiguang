import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { MediaTimestampItem, SubtaskItem, TaskArtifactItem } from '@shiguang/core';
import { formatFieldValue, parseFieldValue, type SchemaField } from '../utils/schemaForm';
import { normalizeTodoPriority } from '@shiguang/core';
import { PriorityFlagPicker } from './shared/PriorityFlag';

/** ISO 8601（带或不带时区）→ datetime-local 本地钟面值；无法解析返回 ''。 */
function isoToLocalInput(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

/** datetime-local 值 → 带本地时区偏移的 ISO 8601；空值 → null。 */
function localInputToIso(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  const offsetMinutes = -date.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMinutes);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}:00${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

export interface SchemaFieldEditorProps {
  field: SchemaField;
  value: unknown;
  disabled?: boolean;
  autoFocus?: boolean;
  onChange: (value: unknown) => void;
}

function StringListEditor({
  items,
  disabled,
  onChange,
}: {
  items: string[];
  disabled?: boolean;
  onChange: (next: string[]) => void;
}) {
  const [drafts, setDrafts] = useState<string[]>(items);

  React.useEffect(() => {
    setDrafts(items);
  }, [items]);

  const commit = (next: string[]) => {
    setDrafts(next);
    onChange(next.filter((s) => s.trim().length > 0));
  };

  return (
    <div className="space-y-1.5">
      {drafts.map((item, idx) => (
        <div key={idx} className="flex items-center gap-1.5">
          <input
            type="text"
            readOnly={disabled}
            value={item}
            onChange={(e) => commit(drafts.map((d, i) => (i === idx ? e.target.value : d)))}
            placeholder="输入一条内容"
            className="w-full rounded-md border border-line bg-canvas px-2.5 py-1.5 text-body text-ink focus:border-accent focus:outline-none read-only:opacity-70"
          />
          {!disabled && (
            <button
              type="button"
              aria-label={`删除第 ${idx + 1} 条`}
              onClick={() => commit(drafts.filter((_, i) => i !== idx))}
              className="rounded-md p-1.5 text-ink-muted hover:text-red-600 hover:bg-surface-muted shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ))}
      {!disabled && (
        <button
          type="button"
          onClick={() => commit([...drafts, ''])}
          className="inline-flex items-center gap-1 text-label font-medium text-accent hover:text-accent-hover"
        >
          <Plus className="w-3 h-3" />
          添加一条
        </button>
      )}
    </div>
  );
}

function SubtasksEditor({
  items,
  disabled,
  onChange,
}: {
  items: SubtaskItem[];
  disabled?: boolean;
  onChange: (next: SubtaskItem[]) => void;
}) {
  const generateId = () => `sub_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

  return (
    <div>
      {items.map((item, idx) => (
        <div key={item.id || idx} className="sg-detail-subtask-row group" data-subtask-edit-row>
          <input
            type="checkbox"
            disabled={disabled}
            checked={Boolean(item.done)}
            onChange={(e) =>
              onChange(items.map((s, i) => (i === idx ? { ...s, done: e.target.checked } : s)))
            }
            className="h-[18px] w-[18px] accent-[var(--sg-accent)] shrink-0"
            aria-label={`完成子任务 ${idx + 1}`}
          />
          <input
            type="text"
            readOnly={disabled}
            value={item.text ?? ''}
            onChange={(e) =>
              onChange(items.map((s, i) => (i === idx ? { ...s, text: e.target.value } : s)))
            }
            placeholder="子任务描述"
            className={item.done ? 'line-through opacity-60' : ''}
          />
          {!disabled && (
            <button
              type="button"
              aria-label={`删除子任务 ${idx + 1}`}
              onClick={() => onChange(items.filter((_, i) => i !== idx))}
              className="sg-detail-subtask-row__remove rounded-md p-1 text-ink-muted hover:bg-surface-muted hover:text-status-danger shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ))}
      {!disabled && (
        <button
          type="button"
          onClick={() => onChange([...items, { id: generateId(), text: '', done: false }])}
          className="mt-1 inline-flex items-center gap-1 text-label font-medium text-accent hover:text-accent-hover"
        >
          <Plus className="w-3 h-3" />
          添加子任务
        </button>
      )}
    </div>
  );
}

function TimestampsEditor({
  items,
  disabled,
  onChange,
}: {
  items: MediaTimestampItem[];
  disabled?: boolean;
  onChange: (next: MediaTimestampItem[]) => void;
}) {
  return (
    <div className="space-y-2">
      {items.map((item, idx) => (
        <div key={idx} className="flex items-center gap-1.5">
          <input
            type="number"
            readOnly={disabled}
            value={item.start_ms ?? 0}
            onChange={(e) =>
              onChange(items.map((ts, i) => (i === idx ? { ...ts, start_ms: Number(e.target.value) } : ts)))
            }
            title="开始毫秒"
            className="w-20 rounded-md border border-line bg-canvas px-2 py-1.5 text-label text-ink tabular-nums focus:border-accent focus:outline-none read-only:opacity-70"
          />
          <span className="text-meta text-ink-muted">–</span>
          <input
            type="number"
            readOnly={disabled}
            value={item.end_ms ?? 0}
            onChange={(e) =>
              onChange(items.map((ts, i) => (i === idx ? { ...ts, end_ms: Number(e.target.value) } : ts)))
            }
            title="结束毫秒"
            className="w-20 rounded-md border border-line bg-canvas px-2 py-1.5 text-label text-ink tabular-nums focus:border-accent focus:outline-none read-only:opacity-70"
          />
          <input
            type="text"
            readOnly={disabled}
            value={item.label ?? ''}
            onChange={(e) =>
              onChange(items.map((ts, i) => (i === idx ? { ...ts, label: e.target.value } : ts)))
            }
            placeholder="片段标签"
            className="w-full rounded-md border border-line bg-canvas px-2.5 py-1.5 text-body text-ink focus:border-accent focus:outline-none read-only:opacity-70"
          />
          {!disabled && (
            <button
              type="button"
              aria-label={`删除时间片段 ${idx + 1}`}
              onClick={() => onChange(items.filter((_, i) => i !== idx))}
              className="rounded-md p-1.5 text-ink-muted hover:text-red-600 hover:bg-surface-muted shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ))}
      {!disabled && (
        <button
          type="button"
          onClick={() => onChange([...items, { start_ms: 0, end_ms: 0, label: '' }])}
          className="inline-flex items-center gap-1 text-label font-medium text-accent hover:text-accent-hover"
        >
          <Plus className="w-3 h-3" />
          添加时间片段
        </button>
      )}
    </div>
  );
}

function ArtifactsEditor({
  items,
  disabled,
  onChange,
}: {
  items: TaskArtifactItem[];
  disabled?: boolean;
  onChange: (next: TaskArtifactItem[]) => void;
}) {
  return (
    <div className="space-y-2">
      {items.map((item, idx) => (
        <div key={idx} className="flex items-center gap-1.5">
          <input
            type="text"
            readOnly={disabled}
            value={item.name ?? ''}
            onChange={(e) =>
              onChange(items.map((a, i) => (i === idx ? { ...a, name: e.target.value } : a)))
            }
            placeholder="产物名称"
            className="w-full rounded-md border border-line bg-canvas px-2.5 py-1.5 text-body text-ink focus:border-accent focus:outline-none read-only:opacity-70"
          />
          <input
            type="text"
            readOnly={disabled}
            value={item.kind ?? ''}
            onChange={(e) =>
              onChange(items.map((a, i) => (i === idx ? { ...a, kind: e.target.value } : a)))
            }
            placeholder="类型"
            className="w-24 rounded-md border border-line bg-canvas px-2 py-1.5 text-label text-ink focus:border-accent focus:outline-none read-only:opacity-70"
          />
          {!disabled && (
            <button
              type="button"
              aria-label={`删除产物 ${idx + 1}`}
              onClick={() => onChange(items.filter((_, i) => i !== idx))}
              className="rounded-md p-1.5 text-ink-muted hover:text-red-600 hover:bg-surface-muted shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ))}
      {!disabled && (
        <button
          type="button"
          onClick={() => onChange([...items, { name: '', kind: 'markdown' }])}
          className="inline-flex items-center gap-1 text-label font-medium text-accent hover:text-accent-hover"
        >
          <Plus className="w-3 h-3" />
          添加产物
        </button>
      )}
    </div>
  );
}

export function SchemaFieldEditor({
  field,
  value,
  disabled,
  autoFocus,
  onChange,
}: SchemaFieldEditorProps) {
  const [jsonDraft, setJsonDraft] = useState(() => formatFieldValue(value));
  const [jsonError, setJsonError] = useState<string | null>(null);

  React.useEffect(() => {
    setJsonDraft(formatFieldValue(value));
    setJsonError(null);
  }, [value]);

  // Item 105 / Item 133（design.md v3.0 §21）：表单字段输入统一到 body 14/24（与详情侧栏字段框同一档）。
  const inputClass =
    'w-full rounded-md border border-line bg-canvas px-2.5 py-1.5 text-body text-ink focus:border-accent focus:outline-none read-only:opacity-70';
  // Markdown 源码编辑与笔记正文源码编辑器（NoteBodyPanel）同一档：等宽 + 14/24 阅读正文档（design.md v3.0 §21）。
  const markdownInputClass =
    'w-full rounded-md border border-line bg-canvas px-3 py-2 font-mono text-reading text-ink focus:border-accent focus:outline-none read-only:opacity-70 resize-y';

  if (field.key === 'priority') {
    return (
      <PriorityFlagPicker
        value={value}
        disabled={disabled}
        onChange={(next) => onChange(normalizeTodoPriority(next))}
      />
    );
  }

  if (field.kind === 'enum' && field.enumOptions) {
    const isBoolean = typeof value === 'boolean';
    return (
      <select
        disabled={disabled}
        autoFocus={autoFocus}
        value={value === undefined || value === null ? '' : String(value)}
        onChange={(e) => onChange(isBoolean ? e.target.value === 'true' : e.target.value)}
        className={inputClass}
      >
        {field.enumOptions.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    );
  }

  if (field.kind === 'enum') {
    return (
      <select
        disabled={disabled}
        autoFocus={autoFocus}
        value={value ? 'true' : 'false'}
        onChange={(e) => onChange(e.target.value === 'true')}
        className={inputClass}
      >
        <option value="true">是</option>
        <option value="false">否</option>
      </select>
    );
  }

  if (field.kind === 'textarea' || field.kind === 'markdown') {
    return (
      <textarea
        readOnly={disabled}
        autoFocus={autoFocus}
        rows={field.rows ?? (field.kind === 'markdown' ? 7 : 4)}
        /* Item 162（§23.7 · 修 R31 P2-7 手机）：空长文本显示淡 placeholder（ink-muted），
           不再留纯空白 108px（高度 token 不变）。 */
        placeholder="—"
        value={typeof value === 'string' ? value : ''}
        onChange={(e) => onChange(e.target.value)}
        className={
          field.kind === 'markdown'
            ? markdownInputClass
            : `${inputClass} leading-relaxed resize-y`
        }
      />
    );
  }

  if (field.kind === 'number' || field.kind === 'money') {
    const display =
      typeof value === 'number' && Number.isFinite(value)
        ? String(value)
        : typeof value === 'string' && value !== '' && Number.isFinite(Number(value))
          ? value
          : '';
    return (
      <input
        type="number"
        inputMode="decimal"
        step={field.kind === 'money' ? '0.01' : 'any'}
        min={field.kind === 'money' ? 0 : undefined}
        readOnly={disabled}
        autoFocus={autoFocus}
        value={display}
        onChange={(e) => {
          const raw = e.target.value;
          if (raw === '') {
            // ADR-005 定稿 §1.3：清空一律写 null，不写 undefined（undefined 的
            // value_json 无法 JSON.stringify，op 会直接崩溃）。
            onChange(null);
            return;
          }
          const parsed = Number(raw);
          if (Number.isFinite(parsed)) onChange(parsed);
        }}
        className={`${inputClass} tabular-nums`}
      />
    );
  }

  if (field.kind === 'datetime') {
    // ISO 8601 带时区 ↔ datetime-local（本地钟面）互转：写入的是带本地偏移的
    // ISO 字符串（如 2027-01-20T09:00:00+08:00），清空即 null。
    const localValue = isoToLocalInput(value);
    return (
      <input
        type="datetime-local"
        readOnly={disabled}
        autoFocus={autoFocus}
        value={localValue}
        onChange={(e) => onChange(localInputToIso(e.target.value))}
        className={`${inputClass} tabular-nums`}
      />
    );
  }

  if (field.kind === 'date') {
    return (
      <input
        type="date"
        readOnly={disabled}
        autoFocus={autoFocus}
        value={typeof value === 'string' ? value.slice(0, 10) : ''}
        onChange={(e) => onChange(e.target.value || null)}
        className={`${inputClass} tabular-nums`}
      />
    );
  }

  if (field.kind === 'blob_ref') {
    return (
      <input
        type="text"
        readOnly={disabled}
        autoFocus={autoFocus}
        value={typeof value === 'string' ? value : ''}
        onChange={(e) => onChange(e.target.value)}
        placeholder="blob_id（附件引用）"
        className={`${inputClass} font-mono text-meta`}
      />
    );
  }

  if (field.kind === 'stringList') {
    return (
      <StringListEditor
        items={Array.isArray(value) ? value.map(String) : []}
        disabled={disabled}
        onChange={onChange}
      />
    );
  }

  if (field.kind === 'subtasks') {
    return (
      <SubtasksEditor
        items={Array.isArray(value) ? (value as SubtaskItem[]) : []}
        disabled={disabled}
        onChange={onChange}
      />
    );
  }

  if (field.kind === 'timestamps') {
    return (
      <TimestampsEditor
        items={Array.isArray(value) ? (value as MediaTimestampItem[]) : []}
        disabled={disabled}
        onChange={onChange}
      />
    );
  }

  if (field.kind === 'artifacts') {
    return (
      <ArtifactsEditor
        items={Array.isArray(value) ? (value as TaskArtifactItem[]) : []}
        disabled={disabled}
        onChange={onChange}
      />
    );
  }

  if (field.kind === 'json') {
    return (
      <div className="space-y-1.5">
        <textarea
          readOnly={disabled}
          rows={5}
          value={jsonDraft}
          onChange={(e) => {
            const next = e.target.value;
            setJsonDraft(next);
            const parsed = parseFieldValue(next, 'json');
            if (parsed.ok) {
              setJsonError(null);
              onChange(parsed.value);
            } else {
              setJsonError(parsed.error);
            }
          }}
          className={`${inputClass} font-mono text-meta`}
        />
        {jsonError && <p className="text-label text-red-600 dark:text-red-400">{jsonError}</p>}
      </div>
    );
  }

  return (
    <input
      type="text"
      readOnly={disabled}
      autoFocus={autoFocus}
      value={typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value)}
      onChange={(e) => onChange(e.target.value)}
      className={inputClass}
    />
  );
}
