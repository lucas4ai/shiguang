import { useState } from 'react';
import { SPEC_URNS } from '@shiguang/core';
import { QuickAddShell } from './QuickAddShell';
import { getDefaultPayload } from '../../utils/schemaForm';
import { getSpecLabel } from '../../utils/format';

export interface ObjectQuickAddProps {
  specUrn: string;
  /** 一行式创建（宿主写入仓储，不跳转）。payload 已合并该规格默认值。 */
  onCreate: (payload: Record<string, unknown>, tags: string[]) => void | Promise<void>;
  focusSignal?: number;
  /** 二级入口：完整字段弹窗。 */
  onOpenAdvanced?: () => void;
}

type ExtraFieldKind = 'text' | 'number' | 'date' | 'datetime-local';

interface ExtraField {
  key: string;
  label: string;
  kind: ExtraFieldKind;
  placeholder?: string;
}

/**
 * 各对象页一行式新建的「聚焦展开字段」（最小可行集：标题 + 标签 + 各规格 1–2 个高频字段）。
 * 说明：完整字段始终可从「更多字段」二级入口（ObjectFormModal）填写。
 */
const EXTRA_FIELDS: Record<string, ExtraField[]> = {
  [SPEC_URNS.NOTE]: [{ key: 'category', label: '分类', kind: 'text', placeholder: '分类（可选）' }],
  [SPEC_URNS.IDEA]: [],
  [SPEC_URNS.TASK]: [],
  [SPEC_URNS.MEDIA]: [],
  [SPEC_URNS.CLIP]: [
    { key: 'source_url', label: '来源链接', kind: 'text', placeholder: '来源链接（可选）' },
  ],
  [SPEC_URNS.BILL]: [
    { key: 'amount', label: '金额', kind: 'number', placeholder: '金额' },
    { key: 'due_at', label: '扣款日', kind: 'date' },
  ],
  [SPEC_URNS.EVENT]: [
    { key: 'start_at', label: '开始时间', kind: 'datetime-local' },
    { key: 'location', label: '地点', kind: 'text', placeholder: '地点（可选）' },
  ],
  [SPEC_URNS.CONTACT]: [
    { key: 'phone', label: '电话', kind: 'text', placeholder: '电话（可选）' },
    { key: 'email', label: '邮箱', kind: 'text', placeholder: '邮箱（可选）' },
  ],
};

/** 带本地时区偏移的 ISO 8601（与 SchemaFieldEditor.localInputToIso 同语义）。 */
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

/**
 * 通用对象一行式复合新建（Item 115 / P1-3）：
 * - 与待办 `TodoQuickAdd` 共用 `QuickAddShell` 原语（同一外观 / 聚焦展开 / Enter 创建）；
 * - 展开区 = 标签 + 该对象规格的高频字段（金额/扣款日/开始时间/电话 等）；
 * - 完整字段弹窗（`ObjectFormModal`）保留为「更多字段」二级入口。
 */
export function ObjectQuickAdd({
  specUrn,
  onCreate,
  focusSignal = 0,
  onOpenAdvanced,
}: ObjectQuickAddProps) {
  const label = getSpecLabel(specUrn);
  const extras = EXTRA_FIELDS[specUrn] ?? [];
  const [title, setTitle] = useState('');
  const [tagsRaw, setTagsRaw] = useState('');
  const [extraValues, setExtraValues] = useState<Record<string, string>>({});
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setTitle('');
    setTagsRaw('');
    setExtraValues({});
    setError(null);
  };

  const submit = async () => {
    const text = title.trim();
    if (!text || busy) return;
    setBusy(true);
    setError(null);
    const tags = tagsRaw
      .split(/[,，]/)
      .map((tag) => tag.trim())
      .filter(Boolean);
    const payload: Record<string, unknown> = {
      ...getDefaultPayload(specUrn),
      title: text,
    };
    for (const field of extras) {
      const raw = (extraValues[field.key] ?? '').trim();
      if (!raw) continue;
      if (field.kind === 'number') {
        const parsed = Number(raw);
        if (Number.isFinite(parsed)) payload[field.key] = parsed;
      } else if (field.kind === 'datetime-local') {
        const iso = localInputToIso(raw);
        if (iso) payload[field.key] = iso;
      } else if (field.kind === 'date') {
        payload[field.key] = raw.slice(0, 10);
      } else {
        payload[field.key] = raw;
      }
    }
    try {
      await onCreate(payload, tags);
      reset();
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <QuickAddShell
      value={title}
      onChange={setTitle}
      onSubmit={submit}
      placeholder={`添加${label}，回车创建…`}
      ariaLabel={`快速新建${label}`}
      submitAriaLabel={`创建${label}`}
      submitTitle={`创建${label}（Enter）`}
      focusSignal={focusSignal}
      expanded={expanded}
      onExpandedChange={setExpanded}
      hasDraft={Boolean(
        title.trim() || tagsRaw.trim() || Object.values(extraValues).some((v) => v.trim())
      )}
      onClear={reset}
      busy={busy}
      error={error}
      onOpenAdvanced={onOpenAdvanced}
      advancedLabel="更多字段"
      className="mt-2"
      dataAttrs={{
        root: { 'data-object-quick-add': specUrn },
        input: { 'data-object-quick-add-input': '' },
        submit: { 'data-object-quick-add-submit': '' },
        options: { 'data-object-quick-add-options': '' },
      }}
      options={
        <>
          {extras.map((field) => (
            <input
              key={field.key}
              type={field.kind === 'datetime-local' ? 'datetime-local' : field.kind === 'date' ? 'date' : field.kind === 'number' ? 'number' : 'text'}
              inputMode={field.kind === 'number' ? 'decimal' : undefined}
              value={extraValues[field.key] ?? ''}
              data-object-quick-add-field={field.key}
              aria-label={`新建${label}${field.label}`}
              title={field.label}
              placeholder={field.placeholder ?? field.label}
              onChange={(event) =>
                setExtraValues((prev) => ({ ...prev, [field.key]: event.target.value }))
              }
              className="h-11 min-w-0 rounded-md border border-line bg-surface px-2.5 text-body text-ink tabular-nums placeholder:text-ink-muted focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 sm:h-[var(--control-height-lg)]"
            />
          ))}
          <input
            type="text"
            value={tagsRaw}
            data-object-quick-add-tags
            aria-label={`新建${label}标签（逗号分隔）`}
            placeholder="标签，逗号分隔"
            onChange={(event) => setTagsRaw(event.target.value)}
            className="h-11 min-w-0 flex-1 basis-32 rounded-md border border-line bg-surface px-2.5 text-body text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 sm:h-[var(--control-height-lg)]"
          />
        </>
      }
    />
  );
}
