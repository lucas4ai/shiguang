import React, { useMemo, useState } from 'react';
import { Plus, Sparkles, X } from 'lucide-react';
import { listSpecs, validateObjectPayload } from '@shiguang/core';
import { SchemaPayloadForm } from '../components/SchemaPayloadForm';
import { useObjectFieldConfig } from '../design/fieldConfig';
import {
  getDefaultPayload,
  normalizePayloadForSpec,
} from '../utils/schemaForm';
import { orderedFieldConfigItems } from '../utils/objectFieldConfig';
import { getSpecLabel } from '../utils/format';

export interface ObjectFormModalProps {
  initialSpecUrn?: string;
  /** 按指定 spec 预填的字段（如看板列头「+」预填 state）；仅 initialSpecUrn 命中时生效。 */
  initialPayload?: Record<string, unknown>;
  onClose: () => void;
  onCreate: (specUrn: string, payload: Record<string, unknown>, tags: string[]) => Promise<void>;
  /**
   * R13：新建态同样有 AI 输入框。提交一句话 → 走现有 AI 分流能力
   * （按当前标签页对象类型作用域）落库，成功后关闭弹窗。
   */
  onAICommand?: (text: string, specUrn: string) => Promise<void> | void;
}

/**
 * 新建对象弹窗（R13 / 需求 11）：
 * - 顶部是对象类型胶囊标签页（只显示干净中文名，不出现 URN）；
 * - 字段按对象类型级字段配置渲染（显示名 / 顺序 / 可见性 / 必填），
 *   内部字段与协议元数据默认不出现（折叠进「更多字段」）；
 * - 顶部固定 AI 指令输入框（与现有 AI 分流同一能力），新建态也有 AI 入口。
 */
export function ObjectFormModal({
  initialSpecUrn,
  initialPayload,
  onClose,
  onCreate,
  onAICommand,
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
  const [aiText, setAiText] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [showMore, setShowMore] = useState(false);

  const { config } = useObjectFieldConfig(specUrn);
  const fieldItems = useMemo(() => orderedFieldConfigItems(config), [config]);
  const primaryKeys = useMemo(
    () => fieldItems.filter((item) => item.visible !== false).map((item) => item.key),
    [fieldItems]
  );
  const hiddenKeys = useMemo(
    () => fieldItems.filter((item) => item.visible === false).map((item) => item.key),
    [fieldItems]
  );
  const fieldLabels = useMemo(
    () => Object.fromEntries(fieldItems.map((item) => [item.key, item.label])),
    [fieldItems]
  );
  const fieldRequired = useMemo(
    () => Object.fromEntries(fieldItems.map((item) => [item.key, item.required === true])),
    [fieldItems]
  );

  const handleSpecChange = (nextUrn: string) => {
    setSpecUrn(nextUrn);
    setPayload(getDefaultPayload(nextUrn));
    setError(null);
    setShowMore(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const normalized = normalizePayloadForSpec(specUrn, payload);
    const validation = validateObjectPayload(specUrn, normalized);
    if (!validation.valid) {
      const labels = validation.missingFields.map(
        (field) => fieldLabels[field] ?? field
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

  const handleAI = async () => {
    const text = aiText.trim();
    if (!text || !onAICommand || aiBusy) return;
    setAiBusy(true);
    setError(null);
    try {
      await onAICommand(text, specUrn);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI 处理失败');
    } finally {
      setAiBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div className="fixed inset-0 bg-black/45" onClick={onClose} aria-hidden="true" />
      <form
        onSubmit={handleSubmit}
        role="dialog"
        aria-modal="true"
        aria-label={`新建${getSpecLabel(specUrn)}`}
        className="relative z-10 flex h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-xl border-0 border-line bg-surface shadow-[var(--sg-shadow-sheet)] sm:h-[min(90vh,860px)] sm:rounded-xl sm:border"
      >
        {/* 手机：iOS 底部 sheet 拖拽指示条。 */}
        <div className="sg-mobile-sheet__handle shrink-0 sm:hidden" aria-hidden="true" />
        {/* 固定头部：标题 + 对象类型胶囊标签页（不出现内部 URN） */}
        <div className="shrink-0 border-b border-line px-2.5 pt-1 pb-1.5 sm:px-5 sm:pt-4 sm:pb-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-section font-semibold text-ink">新建{getSpecLabel(specUrn)}</h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭"
              className="rounded-md p-1.5 text-ink-muted hover:bg-surface-muted hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div
            role="tablist"
            aria-label="对象类型"
            className="no-scrollbar mt-2 flex gap-1.5 overflow-x-auto md:mt-3 md:flex-wrap md:overflow-visible"
          >
            {specs.map((spec) => {
              const active = spec.spec_urn === specUrn;
              return (
                <button
                  key={spec.spec_urn}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleSpecChange(spec.spec_urn)}
                  className={`shrink-0 rounded-full border px-2.5 py-1 text-meta leading-5 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 md:shrink ${
                    active
                      ? 'border-accent bg-accent-solid text-white dark:text-slate-950'
                      : 'border-line bg-surface text-ink-secondary hover:border-line-strong hover:bg-surface-muted hover:text-ink'
                  }`}
                >
                  {getSpecLabel(spec.spec_urn)}
                </button>
              );
            })}
          </div>
        </div>

        {/* 固定 AI 指令输入框：新建态同样可用（回车或按钮提交，交互与底部 composer 一致） */}
        {onAICommand && (
          <div className="shrink-0 border-b border-line bg-surface-muted/30 px-2.5 py-1.5 sm:px-5 sm:py-2.5">
            <div className="flex items-center gap-2">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
              <input
                type="text"
                value={aiText}
                onChange={(e) => setAiText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void handleAI();
                  }
                }}
                autoFocus
                placeholder={`用一句话描述，让 AI 直接创建${getSpecLabel(specUrn)}…`}
                aria-label="AI 指令输入框"
                data-object-form-ai-input
                className="min-w-0 flex-1 rounded-md border border-line bg-surface px-2.5 py-1.5 text-body leading-5 text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
              />
              <button
                type="button"
                onClick={() => void handleAI()}
                disabled={!aiText.trim() || aiBusy}
                className="shrink-0 rounded-md border border-accent/50 bg-accent-soft px-2.5 py-1.5 text-meta leading-5 font-medium text-accent transition-colors hover:border-accent disabled:opacity-40"
              >
                {aiBusy ? 'AI 处理中…' : 'AI 创建'}
              </button>
            </div>
          </div>
        )}

        <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-2.5 py-2.5 sm:space-y-3 sm:px-5 sm:py-3">
          <div className="space-y-1">
            <label htmlFor="object-tags-input" className="sg-field-label">
              标签（逗号分隔）
            </label>
            <input
              id="object-tags-input"
              type="text"
              value={tagsRaw}
              onChange={(e) => setTagsRaw(e.target.value)}
              placeholder="例如：工作, 会议"
              className="w-full rounded-md border border-line bg-canvas px-2.5 py-1.5 text-body leading-5 text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
            />
          </div>

          <div className="border-t border-line pt-3">
            <SchemaPayloadForm
              specUrn={specUrn}
              payload={payload}
              visibleFieldKeys={primaryKeys}
              fieldLabels={fieldLabels}
              fieldRequired={fieldRequired}
              fieldOrder={primaryKeys}
              hideFieldKeys
              onFieldChange={(field, value) =>
                setPayload((prev) => ({ ...prev, [field.key]: value }))
              }
            />
          </div>

          {hiddenKeys.length > 0 && (
            <div className="border-t border-line pt-3">
              <button
                type="button"
                onClick={() => setShowMore((v) => !v)}
                aria-expanded={showMore}
                className="text-meta leading-4 font-medium text-ink-muted transition-colors hover:text-ink"
              >
                {showMore ? '收起更多字段' : `更多字段（${hiddenKeys.length}）`}
              </button>
              {showMore && (
                <div className="mt-3">
                  <SchemaPayloadForm
                    specUrn={specUrn}
                    payload={payload}
                    visibleFieldKeys={hiddenKeys}
                    fieldLabels={fieldLabels}
                    fieldRequired={fieldRequired}
                    fieldOrder={hiddenKeys}
                    hideFieldKeys
                    onFieldChange={(field, value) =>
                      setPayload((prev) => ({ ...prev, [field.key]: value }))
                    }
                  />
                </div>
              )}
            </div>
          )}
        </div>

        <div
          className="flex shrink-0 items-center justify-between gap-2 border-t border-line px-2.5 py-1.5 sm:gap-3 sm:px-5 sm:py-3"
          style={{ paddingBottom: 'max(8px, env(safe-area-inset-bottom, 0px))' }}
        >
          <div className="min-w-0 truncate text-meta text-red-600 dark:text-red-400">{error}</div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-line px-3 py-1.5 text-meta leading-4 font-medium text-ink-secondary hover:bg-surface-muted"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-md bg-accent-solid px-4 py-1.5 text-meta leading-4 font-medium text-white hover:bg-accent-hover disabled:opacity-50 dark:text-slate-950"
            >
              <Plus className="h-3.5 w-3.5" />
              {saving ? '创建中…' : `创建${getSpecLabel(specUrn)}`}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
