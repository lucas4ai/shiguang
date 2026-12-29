/**
 * 灵感知识图谱着色规范（docs/design/idea-graph-view.md D8）。
 *
 * 两层着色：状态色阶（spark -> growing -> ready -> archived，由浅到深表达成长）
 * 与主题色相（theme 哈希到色相，同主题同色）。重点强调（pinned / ready /
 * maturity_score）只调尺寸与描边，不改变色相，避免混色。
 */
import type { IdeaMaturity, ShiguangObject } from '@shiguang/core';

/** 主题着色的状态兜底色（无 theme / theme 为空时复用状态色）。 */
export const THEME_FALLBACK_KEY = '__status__';

/**
 * 状态色阶：由浅到深（结构层）。使用现有设计 token（可被主题覆盖），
 * 与 STATUS_SEMANTICS 的 idea 状态语义同源（warning / info / success / muted）。
 */
export const IDEA_STATUS_COLORS: Record<IdeaMaturity, string> = {
  spark: 'var(--sg-status-warning)',
  growing: 'var(--sg-status-info)',
  ready: 'var(--sg-status-success)',
  archived: 'var(--sg-status-muted)',
};

/** 归档节点统一置灰（D8 降噪），不参与主题色相。 */
export const ARCHIVED_COLOR = IDEA_STATUS_COLORS.archived;

/** 归档节点不取主题色相（D8：archived 去色置灰）。 */
export function isArchived(status: IdeaMaturity): boolean {
  return status === 'archived';
}

/**
 * FNV-1a 32-bit：字符串哈希，零依赖且跨平台稳定。
 * 供主题色相与布局种子共用，保证同主题同色、刷新后布局可复现。
 */
export function stableHash(input: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * 主题 -> 色相（0-360）。黄金角分散 + 哈希抖动，相邻主题色相差大；
 * 归档节点不走这里（回退状态灰色）。
 */
export function themeHue(theme: string): number {
  const hash = stableHash(theme.trim() || THEME_FALLBACK_KEY);
  const jitter = (hash % 1000) / 1000;
  return Math.round((137.5 * jitter + 30) % 360);
}

/** 主题节点填充色（强调层）：同主题同色相，饱和度/亮度固定。 */
export function themeColor(theme: string): string {
  return `hsl(${themeHue(theme)} 62% 52%)`;
}

/** 状态节点填充色（结构层）：色阶取值供 canvas 与图例共用。 */
export function statusColor(status: IdeaMaturity): string {
  return IDEA_STATUS_COLORS[status];
}

/** 节点着色结果：由容器按当前模式选择，canvas 不再做判断。 */
export interface GraphNodeColor {
  fill: string;
  stroke: string;
}

export function nodeColor(
  status: IdeaMaturity,
  mode: 'status' | 'theme',
  theme?: string
): GraphNodeColor {
  if (status === 'archived') {
    return { fill: ARCHIVED_COLOR, stroke: 'var(--sg-ink-muted)' };
  }
  const fill =
    mode === 'theme' && typeof theme === 'string' && theme.trim()
      ? themeColor(theme)
      : statusColor(status);
  return { fill, stroke: 'var(--sg-surface)' };
}

/** 成熟度 payload 值（0-100 越高越强调），缺省 0。 */
export function maturityScoreOf(obj: ShiguangObject): number {
  const raw = obj.payload?.maturity_score;
  if (typeof raw !== 'number' || Number.isNaN(raw)) return 0;
  return Math.min(100, Math.max(0, raw));
}

/** ready 节点放大一档（D8 重点强调）。 */
export function isReady(status: IdeaMaturity): boolean {
  return status === 'ready';
}

/**
 * 重点强调判定：pinned 置顶加描边光晕；ready 放大；maturity_score 越高
 * 尺寸 / 亮度再提一档（>40 / >80 两级），形成「重点 > 成长 > 一般」。
 */
export interface GraphNodeEmphasis {
  /** 置顶：描边 + 光晕。 */
  pinned: boolean;
  /** ready：基础尺寸放大。 */
  enlarged: boolean;
  /** 成熟度尺寸档位：0 一般 / 1 成长 / 2 重点。 */
  sizeTier: 0 | 1 | 2;
  /** SVG 描边宽度。 */
  strokeWidth: number;
  /** 节点半径（px）。 */
  radius: number;
}

export function nodeEmphasis(obj: ShiguangObject, status: IdeaMaturity): GraphNodeEmphasis {
  const pinnedAt = obj.payload?.pinned_at;
  const pinned = typeof pinnedAt === 'string' && pinnedAt.trim() !== '';
  const enlarged = isReady(status);
  const score = maturityScoreOf(obj);
  const sizeTier = score > 80 ? 2 : score > 40 ? 1 : 0;
  return {
    pinned,
    enlarged,
    sizeTier,
    strokeWidth: pinned ? 2.5 : enlarged ? 2 : 1.25,
    radius: 10 + (enlarged ? 3 : 0) + sizeTier * 2,
  };
}
