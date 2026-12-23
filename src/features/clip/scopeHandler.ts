/**
 * Clip (剪藏) scope-command handlers for the bottom `ScopeComposer`.
 *
 * Registered keys (see `src/components/shared/scopeActions.ts`):
 * - `type:urn:shiguang:object:clip:1`   → 剪藏列表页：「新建剪藏 <url> [标题]」「把 <标题> 标记已回看」
 * - `object:urn:shiguang:object:clip:1` → 剪藏详情页：「追加高亮 X」「标记已回看」「取消已回看」
 *
 * Everything runs on the shared primitives (`patchObject` / `createObject` /
 * `notify`) so every write lands as a human SyncOp and never touches the
 * server. Unmatched commands return `handled: false` and fall through to the
 * generic local fallback (`追加备注 X` → snapshot_md) / AI triage path.
 */
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import {
  registerScopeActionHandler,
  type ScopeActionContext,
  type ScopeActionResult,
} from '../../components/shared';
import { getObjectTitle } from '../../utils/format';
import {
  appendClipHighlight,
  buildClipCreatePayload,
  clipHighlightsOf,
  extractClipUrl,
  fuzzyMatchClipTitle,
  isClipReviewed,
} from './clipUtils';

const CLIP_URN = SPEC_URNS.CLIP;

/** Trailing sentence punctuation tolerated after bare command verbs (never stripped from content). */
const TAIL = String.raw`[。.!！？?]*`;

/** Pronouns that must never be treated as a real object title. */
const NON_TITLE_TOKENS = new Set(['它', '这个', '该剪藏', '该对象', '这条剪藏', '剪藏']);

function stripQuotes(raw: string): string {
  return raw
    .trim()
    .replace(/^[「『“"']*/, '')
    .replace(/[」』”"']+$/, '')
    .trim();
}

/** Marks a clip as reviewed; explains when it already was. */
async function markClipReviewed(
  ctx: ScopeActionContext,
  obj: ShiguangObject
): Promise<ScopeActionResult> {
  const title = getObjectTitle(obj);
  if (isClipReviewed(obj)) {
    return { handled: true, message: `「${title}」已经是已回看状态。`, updatedIds: [] };
  }
  await ctx.patchObject(obj, 'payload.reviewed_at', new Date().toISOString());
  return {
    handled: true,
    message: `已标记「${title}」为已回看。`,
    updatedIds: [obj.object_id],
  };
}

/** Cancels a reviewed mark; explains when it was never reviewed. */
async function unmarkClipReviewed(
  ctx: ScopeActionContext,
  obj: ShiguangObject
): Promise<ScopeActionResult> {
  const title = getObjectTitle(obj);
  if (!isClipReviewed(obj)) {
    return { handled: true, message: `「${title}」还未回看，无需取消。`, updatedIds: [] };
  }
  await ctx.patchObject(obj, 'payload.reviewed_at', null);
  return {
    handled: true,
    message: `已取消「${title}」的已回看标记。`,
    updatedIds: [obj.object_id],
  };
}

/**
 * 剪藏列表页（type scope）：
 * - 「新建剪藏 <url> [标题]」/「收藏 <url>」「剪藏 <url>」/ 直接粘贴 URL → 确定性新建
 * - 「把 <标题> 标记已回看」/「标记 <标题> 已回看」→ 标记回看
 */
export async function handleClipTypeScope(ctx: ScopeActionContext): Promise<ScopeActionResult> {
  const text = ctx.text.trim();
  if (!text) return { handled: false };

  // 1. 「把 <标题> 标记已回看」（先于新建检查，两者短语互斥，未命中会继续 fall through）
  const reviewMatch = new RegExp(
    `^(?:把|将|标记)?\\s*[「『]?(.+?)[」』]?\\s*(?:标记已回看|标记为已回看|设为已回看|标为已回看|已回看)\\s*${TAIL}$`
  ).exec(text);
  if (reviewMatch) {
    const rawTitle = stripQuotes(reviewMatch[1]);
    if (rawTitle && !NON_TITLE_TOKENS.has(rawTitle)) {
      const match = fuzzyMatchClipTitle(ctx.objects, rawTitle);
      if (match) return markClipReviewed(ctx, match);
      // Unknown title → fall through to the AI path instead of guessing.
      return { handled: false };
    }
  }

  // 2. 确定性新建：动词前缀（新建/收藏/添加/保存 剪藏|网页|链接|文章）+ URL + 可选标题。
  const createLead =
    /^(?:新建|收藏|添加|保存)\s*(?:一个|一条|一篇)?\s*(?:剪藏|网页|链接|文章)?\s*[：:，,、]?\s*([\s\S]+)$/u.exec(
      text
    ) ?? /^剪藏[：:]\s*([\s\S]+)$/u.exec(text);
  const remainder = createLead ? createLead[1].trim() : /^https?:\/\//iu.test(text) ? text : '';
  if (remainder) {
    const url = extractClipUrl(remainder);
    if (url) {
      const titleSource = remainder.replace(url, ' ').replace(/^[\s，,、：:；;。.]*/u, '');
      const title = stripQuotes(titleSource).replace(/\s+/g, ' ');
      const created = await ctx.createObject(CLIP_URN, buildClipCreatePayload(url, title || null));
      const savedTitle = String(created.payload.title);
      return {
        handled: true,
        message: `已收藏剪藏「${savedTitle}」，来源 ${url}`,
        createdIds: [created.object_id],
      };
    }
    if (createLead) {
      // 前缀动词存在但找不到合法 URL → 交给 AI 兜底（可能想新建别的对象）。
      return { handled: false };
    }
  }

  return { handled: false };
}

/**
 * 剪藏详情页（object scope）：
 * - 「追加高亮 X」/「添加摘录 X」→ 追加进 highlights（append 语义，重复文本静默提示）
 * - 「标记已回看」「回看过了」→ reviewed_at = now
 * - 「取消已回看」→ reviewed_at = null
 */
export async function handleClipObjectScope(ctx: ScopeActionContext): Promise<ScopeActionResult> {
  const text = ctx.text.trim();
  const target = ctx.target;
  if (!text || !target || target.spec_urn !== CLIP_URN) return { handled: false };
  if (ctx.scope.specUrn && ctx.scope.specUrn !== CLIP_URN) return { handled: false };

  // 1. 追加高亮 / 摘录（append 进 payload.highlights，写全量数组）。
  const highlightMatch =
    /^(?:追加高亮|添加高亮|新增高亮|加个高亮|加高亮|追加摘录|添加摘录|新增摘录|加条摘录|高亮|摘录)[：:，,、]?\s*([\s\S]+)$/u.exec(
      text
    );
  if (highlightMatch) {
    const addition = highlightMatch[1].trim();
    if (addition) {
      const current = clipHighlightsOf(target);
      const next = appendClipHighlight(current, addition);
      if (!next) {
        return {
          handled: true,
          message: '该摘录已存在，无需重复添加。',
          updatedIds: [],
        };
      }
      await ctx.patchObject(target, 'payload.highlights', next);
      return {
        handled: true,
        message: '已追加到高亮摘录。',
        updatedIds: [target.object_id],
      };
    }
  }

  // 2. 标记已回看。
  if (new RegExp(`^(?:标记已回看|标记为已回看|设为已回看|标为已回看|回看过了?|已回看过?)\\s*${TAIL}$`).test(text)) {
    return markClipReviewed(ctx, target);
  }

  // 3. 取消已回看。
  if (new RegExp(`^(?:取消已回看|取消回看|标记为未回看|设为未回看)\\s*${TAIL}$`).test(text)) {
    return unmarkClipReviewed(ctx, target);
  }

  return { handled: false };
}

/** Named exports for unit tests (handlers auto-register at module load). */
export const clipScopeHandlers = {
  handleClipTypeScope,
  handleClipObjectScope,
} as const;

/**
 * Registers both clip handlers once at module load (explicitly allowed by the
 * contract: “对象专属 scopeHandler.ts 通过 registerScopeActionHandler 在模块
 * 加载或对应视图挂载时注册、卸载时注销”). Module-load registration is required
 * because the clip detail page may replace the list view in App.tsx's
 * keep-alive pane — a view-mount registration would be unregistered exactly
 * when the object-scope handler is needed. The registry stores one handler
 * per key (`Map.set`), so re-imports / HMR replace instead of leaking.
 */
registerScopeActionHandler(`type:${CLIP_URN}`, handleClipTypeScope);
registerScopeActionHandler(`object:${CLIP_URN}`, handleClipObjectScope);
