import { useEffect, useMemo, useState } from 'react';
import { Lock, Unlock } from 'lucide-react';
import type { ShiguangObject } from '@shiguang/core';
import { SchemaFieldEditor } from './SchemaFieldEditor';
import { buildSchemaFormModel, formatFieldValue, type SchemaField } from '../utils/schemaForm';

export interface SchemaPayloadFormProps {
  specUrn: string;
  payload: Record<string, unknown>;
  obj?: ShiguangObject;
  focusKey?: string;
  visibleFieldKeys?: string[];
  onFieldChange: (field: SchemaField, value: unknown) => void;
  onToggleLock?: (fieldPath: string) => void;
}

function valuesEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

export function SchemaPayloadForm({
  specUrn,
  payload,
  obj,
  focusKey,
  visibleFieldKeys,
  onFieldChange,
  onToggleLock,
}: SchemaPayloadFormProps) {
  const model = useMemo(() => buildSchemaFormModel(specUrn), [specUrn]);
  const [drafts, setDrafts] = useState<Record<string, unknown>>(() => ({ ...payload }));
  const visibleFields = useMemo(
    () =>
      visibleFieldKeys
        ? model.fields.filter((field) => visibleFieldKeys.includes(field.key))
        : model.fields,
    [model.fields, visibleFieldKeys]
  );

  useEffect(() => {
    setDrafts({ ...payload });
  }, [payload, obj?.updated_at]);

  const handleLocalChange = (field: SchemaField, value: unknown) => {
    setDrafts((prev) => ({ ...prev, [field.key]: value }));
    onFieldChange(field, value);
  };

  if (!model.spec) {
    return (
      <div className="space-y-3">
        <div className="rounded-md border border-dashed border-line-strong bg-surface-muted p-3 text-xs text-ink-secondary leading-relaxed">
          未注册的扩展协议（{specUrn}），已按只读降级模式渲染并原样保留所有未知字段。
        </div>
        <pre className="font-mono text-xs text-ink-secondary bg-surface-muted rounded-md p-3.5 overflow-x-auto leading-relaxed">
          {JSON.stringify(payload, null, 2)}
        </pre>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {visibleFields.map((field) => {
        const dirty = !valuesEqual(drafts[field.key], payload[field.key]);
        const locked = obj?.field_locks[field.path]?.locked_by === 'human';
        const hint = model.mergeHints[field.key];
        return (
          <div key={field.key} className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor={`schema-field-${field.key}`}
                className="text-xs font-medium text-ink-secondary"
              >
                {field.label}
                {field.required && <span className="ml-1 text-red-500">*</span>}
                <span className="ml-1.5 font-mono text-[11px] font-normal text-ink-muted">
                  {field.key}
                </span>
              </label>
              <div className="flex items-center gap-2 text-[11px] text-ink-muted tabular-nums">
                {hint && (
                  <span className="rounded border border-line px-1.5 py-0.5 font-mono">{hint}</span>
                )}
                {dirty && <span className="text-accent">待保存</span>}
                {obj && onToggleLock && (
                  <button
                    type="button"
                    onClick={() => onToggleLock(field.path)}
                    title={locked ? '解除人工锁' : '锁定字段以阻止 AI 覆盖'}
                    className={`inline-flex items-center gap-1 transition-colors ${
                      locked ? 'text-accent' : 'hover:text-accent'
                    }`}
                  >
                    {locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                    {locked ? '已锁' : '未锁'}
                  </button>
                )}
              </div>
            </div>
            <div id={`schema-field-${field.key}`}>
              <SchemaFieldEditor
                field={field}
                value={drafts[field.key]}
                autoFocus={focusKey === field.key}
                onChange={(value) => handleLocalChange(field, value)}
              />
            </div>
            {field.description && (
              <p className="text-[11px] text-ink-muted">{field.description}</p>
            )}
          </div>
        );
      })}

      {obj && (
        <details className="rounded-md border border-line bg-surface-muted/60 px-3 py-2 text-xs">
          <summary className="cursor-pointer font-medium text-ink-secondary">
            未知字段透传（{Object.keys(obj.payload).filter((k) => !model.fields.some((f) => f.key === k)).length}）
          </summary>
          <pre className="mt-2 font-mono text-[11px] text-ink-muted overflow-x-auto whitespace-pre-wrap">
            {JSON.stringify(
              Object.fromEntries(
                Object.entries(obj.payload).filter((k) => !model.fields.some((f) => f.key === k[0]))
              ),
              null,
              2
            )}
          </pre>
        </details>
      )}

      {obj && (
        <p className="text-[11px] text-ink-muted">
          原始信封：{Object.keys(obj).length} 个字段 · 规范版本 {obj.schema_version} ·{' '}
          {formatFieldValue(obj.payload).length} 字符载荷
        </p>
      )}
    </div>
  );
}
