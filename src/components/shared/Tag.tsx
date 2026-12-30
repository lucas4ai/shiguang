/**
 * 标签视觉组件（R13 / 需求 2）：
 * - 统一尺寸胶囊（Item 81：11px 字号 + 紧凑行高）+ 淡色底 + 边框；
 * - 同一标签按名字稳定散列取色（`--sg-tag-h`，CSS 在 index.css `.sg-tag`），
 *   列表 / 表格 / 卡片 / 详情 / 搜索所有出现点同色；
 * - 区分「AI 打的标签」与「用户手动标签」：AI 标签虚线描边 + 小 `AI` 标识 +
 *   悬浮说明；建议态标签可一键采纳 / 移除（不把 AI 建议当既成事实）；
 * - 数量多时收敛（`max` 之后折叠为 `+N`，悬浮列出全部）。
 */
import { Check, Sparkles, X } from 'lucide-react';
import type { ReactNode } from 'react';

/** FNV-1a + 色相映射：同一个 tag 全站永远同一个色相。 */
export function tagHue(tag: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < tag.length; i += 1) {
    hash ^= tag.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % 360;
}

export type TagTone = 'user' | 'ai' | 'suggested';

export interface TagChipProps {
  tag: string;
  tone?: TagTone;
  /** 可移除（用户标签的 × 或建议标签的移除）。 */
  onRemove?: () => void;
  /** 建议标签：一键采纳。 */
  onAccept?: () => void;
  /** 点击标签（如按标签搜索）。 */
  onSelect?: () => void;
  /** 截断最大宽度（默认 120px；表格/卡片内长标签不撑爆布局）。 */
  maxWidth?: number;
  ariaLabel?: string;
  className?: string;
}

export function tagLabel(tag: string): string {
  return `# ${tag}`;
}

export function TagChip({
  tag,
  tone = 'user',
  onRemove,
  onAccept,
  onSelect,
  maxWidth = 120,
  ariaLabel,
  className = '',
}: TagChipProps) {
  const title =
    tone === 'ai'
      ? `#${tag} · AI 自动打的标签（可在标签编辑器移除）`
      : tone === 'suggested'
        ? `#${tag} · AI 建议标签，等待确认`
        : `#${tag}`;
  const body = (
    <>
      {tone !== 'user' && (
        <span className="sg-tag__mark" aria-hidden="true">
          {tone === 'suggested' ? <Sparkles className="h-2.5 w-2.5" /> : 'AI'}
        </span>
      )}
      <span className="truncate">{tagLabel(tag)}</span>
    </>
  );
  const shellClass = `sg-tag ${tone === 'user' ? '' : 'sg-tag--ai'} ${className}`.trim();
  const style = { '--sg-tag-h': tagHue(tag), maxWidth } as React.CSSProperties;
  const label = ariaLabel ?? (tone === 'ai' ? `AI 标签 ${tag}` : tone === 'suggested' ? `AI 建议标签 ${tag}` : `标签 ${tag}`);

  if (onSelect) {
    return (
      <span className={shellClass} style={style} title={title}>
        <button
          type="button"
          onClick={onSelect}
          aria-label={label}
          className="inline-flex min-w-0 items-center"
        >
          {body}
        </button>
        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            aria-label={`移除标签 ${tag}`}
            title="移除标签"
            className="sg-tag__remove"
          >
            <X className="h-2.5 w-2.5" />
          </button>
        )}
      </span>
    );
  }

  return (
    <span className={shellClass} style={style} title={title} role="listitem" aria-label={label}>
      {onAccept && (
        <button
          type="button"
          onClick={onAccept}
          aria-label={`采纳 AI 建议标签 ${tag}`}
          title="采纳这个建议标签"
          className="sg-tag__action"
        >
          <Check className="h-2.5 w-2.5" />
        </button>
      )}
      {body}
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={tone === 'suggested' ? `忽略 AI 建议标签 ${tag}` : `移除标签 ${tag}`}
          title={tone === 'suggested' ? '忽略这个建议' : '移除标签'}
          className="sg-tag__remove"
        >
          <X className="h-2.5 w-2.5" />
        </button>
      )}
    </span>
  );
}

export interface TagListProps {
  tags: readonly string[];
  /** AI 打上的标签（与用户手动标签在同一列表中区分显示）。 */
  aiTags?: readonly string[];
  max?: number;
  onRemove?: (tag: string) => void;
  onSelect?: (tag: string) => void;
  ariaLabel?: string;
  emptyText?: string;
  className?: string;
}

/** 标签行：超长收敛为 `+N`（tooltip 列出剩余标签）。 */
export function TagList({
  tags,
  aiTags,
  max = 3,
  onRemove,
  onSelect,
  ariaLabel = '标签',
  emptyText,
  className = '',
}: TagListProps) {
  if (tags.length === 0) {
    return emptyText ? (
      <span className={`sg-meta ${className}`.trim()}>{emptyText}</span>
    ) : null;
  }
  const aiSet = new Set(aiTags ?? []);
  const visible = tags.slice(0, max);
  const overflow = tags.slice(max);
  return (
    <span
      className={`inline-flex min-w-0 max-w-full items-center gap-1 overflow-hidden ${className}`.trim()}
      role="list"
      aria-label={ariaLabel}
    >
      {visible.map((tag) => (
        <TagChip
          key={tag}
          tag={tag}
          tone={aiSet.has(tag) ? 'ai' : 'user'}
          onRemove={onRemove ? () => onRemove(tag) : undefined}
          onSelect={onSelect ? () => onSelect(tag) : undefined}
        />
      ))}
      {overflow.length > 0 && (
        <span
          role="listitem"
          className="sg-num shrink-0 text-meta leading-4 text-ink-muted"
          title={overflow.map((t) => `#${t}`).join('、')}
        >
          +{overflow.length}
        </span>
      )}
    </span>
  );
}

/** 建议标签行：AI 建议待确认，每个可一键采纳 / 忽略。 */
export function SuggestedTagList({
  tags,
  onAccept,
  onReject,
  className = '',
}: {
  tags: readonly string[];
  onAccept: (tag: string) => void;
  onReject: (tag: string) => void;
  className?: string;
}): ReactNode {
  if (tags.length === 0) return null;
  return (
    <span
      className={`flex min-w-0 flex-wrap items-center gap-1 ${className}`.trim()}
      role="list"
      aria-label="AI 建议标签"
      data-ai-tag-suggestions
    >
      {tags.map((tag) => (
        <TagChip
          key={tag}
          tag={tag}
          tone="suggested"
          onAccept={() => onAccept(tag)}
          onRemove={() => onReject(tag)}
        />
      ))}
    </span>
  );
}
