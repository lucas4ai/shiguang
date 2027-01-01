/**
 * 对象总览卡（design.md v3.0 §26.3 · Item 142 · 修 R31 P2-5）。
 *
 * 密度：单卡高 ≤88（目标 76–88）、内边距 12/8（§21.1.1 标题 14/24 + 3 行禁止超 88）、
 *       3 行紧凑（meta 12/17 + 标题 14/500/24 + 摘要 14/400/24）；
 * 网格由 `App.tsx` 对象总览页提供：≥1280 三列 / 1024–1279 两列 / <768 单列，gap 12。
 *
 * Anatomy：① meta 行（对象类型 12/400 + 时间 12/400 tabular，单行；标签并入右缘，前 2 个）
 *          ② 标题 14/500/24（单行截断 + title） ③ 摘要 14/400/24 ink-secondary（1 行截断）。
 * 交互：整卡 `role="button" tabIndex=0`，Enter / Space 打开；hover `surface-2` + hairline-strong；
 *      focus-visible 2px accent 50% 环。
 */
import type { KeyboardEvent } from 'react';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import {
  CONTACT_STATUS_LABELS,
  EVENT_STATUS_LABELS,
  MEDIA_KIND_LABELS,
  NOTE_STATUS_LABELS,
  getObjectTitle,
  getSpecLabel,
  formatShortTime,
} from '../utils/format';
import { stripMarkdown } from '../utils/markdown';
import { billAmountOf, billCurrencyOf, formatMoney } from '../features/bill/billUtils';

export interface ObjectOverviewCardProps {
  obj: ShiguangObject;
  onSelect: (obj: ShiguangObject) => void;
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

/** 单行摘要：按对象类型取最有信息量的一句话（无则返回空串 → 不渲染第三行）。 */
export function overviewSummaryOf(obj: ShiguangObject): string {
  const p = obj.payload ?? {};
  switch (obj.spec_urn) {
    case SPEC_URNS.BILL: {
      const amount = formatMoney(billAmountOf(obj), billCurrencyOf(obj));
      const due = textOf(p.due_at);
      return due ? `${amount} · 到期 ${due.slice(0, 10)}` : amount;
    }
    case SPEC_URNS.EVENT: {
      const start = textOf(p.start_at);
      const location = textOf(p.location);
      const parts = [
        p.all_day === true ? '全天' : start ? formatShortTime(start) : '',
        location,
      ].filter(Boolean);
      return parts.join(' · ');
    }
    case SPEC_URNS.CONTACT: {
      const parts = [
        textOf(p.organization),
        textOf(p.phone),
        textOf(p.summary),
      ].filter(Boolean);
      return parts[0] ?? '';
    }
    case SPEC_URNS.NOTE: {
      const summary = textOf(p.summary);
      if (summary) return summary;
      const content = textOf(p.content);
      return content ? stripMarkdown(content).replace(/\s+/g, ' ').trim() : '';
    }
    case SPEC_URNS.MEDIA:
      return textOf(p.caption) || textOf(p.ocr_text);
    default: {
      for (const key of ['notes', 'summary', 'content', 'description', 'caption'] as const) {
        const value = textOf(p[key]);
        if (value) return stripMarkdown(value).replace(/\s+/g, ' ').trim();
      }
      return '';
    }
  }
}

function metaExtraOf(obj: ShiguangObject): string {
  const p = obj.payload ?? {};
  switch (obj.spec_urn) {
    case SPEC_URNS.NOTE: {
      const status = typeof p.status === 'string' ? p.status : 'draft';
      return NOTE_STATUS_LABELS[status] ?? NOTE_STATUS_LABELS.draft;
    }
    case SPEC_URNS.MEDIA: {
      const kind = String(p.media_kind ?? 'photo');
      return MEDIA_KIND_LABELS[kind] ?? '媒体';
    }
    case SPEC_URNS.EVENT: {
      const status = typeof p.status === 'string' ? p.status : 'scheduled';
      return EVENT_STATUS_LABELS[status] ?? status;
    }
    case SPEC_URNS.CONTACT: {
      const status = typeof p.status === 'string' ? p.status : 'active';
      return CONTACT_STATUS_LABELS[status] ?? status;
    }
    case SPEC_URNS.BILL: {
      const status = typeof p.status === 'string' ? p.status : 'unpaid';
      return status === 'paid' ? '已付' : status === 'cancelled' ? '已取消' : '未付';
    }
    default:
      return '';
  }
}

export function ObjectOverviewCard({ obj, onSelect }: ObjectOverviewCardProps) {
  const title = getObjectTitle(obj);
  const specLabel = getSpecLabel(obj.spec_urn);
  const extra = metaExtraOf(obj);
  const timeText = formatShortTime(obj.updated_at);
  const tags = (obj.tags ?? []).filter((tag) => typeof tag === 'string' && tag.trim()).slice(0, 2);
  const summary = overviewSummaryOf(obj);

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect(obj);
    }
  };

  return (
    <article
      data-overview-card={obj.object_id}
      data-object-row={obj.object_id}
      role="button"
      tabIndex={0}
      aria-label={`${specLabel}「${title}」`}
      onClick={() => onSelect(obj)}
      onKeyDown={handleKeyDown}
      className="flex cursor-pointer flex-col gap-0.5 rounded-lg border border-line bg-surface px-3 py-2 transition-colors hover:border-line-strong hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
    >
      <div
        data-overview-meta
        className="flex min-w-0 items-center justify-between gap-2 text-meta text-ink-muted"
      >
        <span className="min-w-0 truncate tabular-nums">
          <span className="font-medium text-ink-secondary">{specLabel}</span>
          {extra && <span> · {extra}</span>}
          <span> · {timeText}</span>
        </span>
        {tags.length > 0 && (
          <span data-overview-tags className="shrink-0 max-w-[45%] truncate text-meta text-ink-muted">
            {tags.join(' / ')}
          </span>
        )}
      </div>
      <h3
        data-overview-title
        title={title}
        className="truncate text-body font-medium text-ink"
      >
        {title}
      </h3>
      {summary && (
        <p
          data-overview-summary
          title={summary}
          className="truncate text-body text-ink-secondary"
        >
          {summary}
        </p>
      )}
    </article>
  );
}
