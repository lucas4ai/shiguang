import React, { useMemo, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { listSpecs, validateObjectPayload } from '@shiguang/core';
import { SchemaPayloadForm } from '../components/SchemaPayloadForm';
import {
  buildSchemaFormModel,
  getDefaultPayload,
  normalizePayloadForSpec,
} from '../utils/schemaForm';
import { getSpecLabel } from '../utils/format';

export interface ObjectFormModalProps {
  initialSpecUrn?: string;
  /** 按指定 spec 预填的字段（如看板列头「+」预填 state）；仅 initialSpecUrn 命中时生效。 */
  initialPayload?: Record<string, unknown>;
  onClose: () => void;
  onCreate: (specUrn: string, payload: Record<string, unknown>, tags: string[]) => Promise<void>;
}

/**
 * Create-only dialog. Once an object exists, all editing happens in the
 * ObjectWorkspace; this modal never reopens an existing record.
 */
export function ObjectFormModal({
  initialSpecUrn,
  initialPayload,
  onClose,
  onCreate,
}: ObjectFormModalProps) {
  const specs = useMemo(() => listSpecs(), []);
  const [specUrn, setSpecUrn] = useState(initialSpecUrn ?? specs[0]?.spec_urn ?? '');
  const [payload, setPayload] = useState<Record<string, unknown>>(() => ({
    ...getDefaultPayload(initialSpecUrn ?? specs[0]?.spec_urn ?? ''),
    // 预填字段只在初始 spec 上生效；切换 spec 后回退到默认值。
    ...(initialPayload ?? {}),
  }));
  const [tagsRaw, setTagsRaw] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const model = useMemo(() => buildSchemaFormModel(specUrn), [specUrn]);

  const handleSpecChange = (nextUrn: string) => {
    setSpecUrn(nextUrn);
    setPayload(getDefaultPayload(nextUrn));
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const normalized = normalizePayloadForSpec(specUrn, payload);
    const validation = validateObjectPayload(specUrn, normalized);
    if (!validation.valid) {
      const labels = validation.missingFields.map(
        (field) => model.fields.find((entry) => entry.key === field)?.label ?? field
      );
      setError(`请填写必填字段：${labels.join('、')}`);
      return;
    }

    const tags = tagsRaw
      .split(/[,，]/)
      .map((tag) => tag.trim())
      .filter(Boolean);
    setSaving(true);
    try {
      await onCreate(specUrn, normalized, tags);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/45" onClick={onClose} aria-hidden="true" />
      <form
        onSubmit={handleSubmit}
        role="dialog"
        aria-modal="true"
        aria-label="新建结构化对象"
        className="relative z-10 flex h-[min(90vh,860px)] w-full max-w-2xl flex-col rounded-lg border border-line bg-surface"
      >
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5 shrink-0">
          <div>
            <h2 className="text-strong font-semibold text-ink">新建结构化对象</h2>
            <p className="mt-0.5 text-meta text-ink-muted">
              选择分流协议并填写字段，创建后直接进入内容工作台继续编辑
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="rounded-md p-2 text-ink-muted hover:bg-surface-muted hover:text-ink"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
          <div className="space-y-1.5">
            <label htmlFor="object-spec-select" className="text-meta font-medium text-ink-secondary">
              对象协议（spec_urn）*
            </label>
            <select
              id="object-spec-select"
              value={specUrn}
              onChange={(e) => handleSpecChange(e.target.value)}
              className="w-full rounded-md border border-line bg-canvas px-3 py-2 text-title text-ink focus:border-accent focus:outline-none"
            >
              {specs.map((spec) => (
                <option key={spec.spec_urn} value={spec.spec_urn}>
                  {getSpecLabel(spec.spec_urn)} · {spec.spec_urn}
                </option>
              ))}
            </select>
            {model.spec?.description && (
              <p className="text-meta text-ink-muted">{model.spec.description}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="object-tags-input" className="text-meta font-medium text-ink-secondary">
              标签（逗号分隔）
            </label>
            <input
              id="object-tags-input"
              type="text"
              value={tagsRaw}
              onChange={(e) => setTagsRaw(e.target.value)}
              placeholder="例如：同步内核, 协议文档"
              className="w-full rounded-md border border-line bg-canvas px-3 py-2 text-title text-ink focus:border-accent focus:outline-none"
            />
          </div>

          <div className="border-t border-line pt-4">
            <SchemaPayloadForm
              specUrn={specUrn}
              payload={payload}
              onFieldChange={(field, value) =>
                setPayload((prev) => ({ ...prev, [field.key]: value }))
              }
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-line px-5 py-3 shrink-0">
          <div className="min-w-0 truncate text-meta text-red-600 dark:text-red-400">{error}</div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-line px-3 py-1.5 text-meta font-medium text-ink-secondary hover:bg-surface-muted"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-md bg-accent px-4 py-1.5 text-meta font-medium text-white dark:text-slate-950 hover:bg-accent-hover disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              {saving ? '创建中…' : '创建对象'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
