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
 * generic local fallback (`追加备注 X` → content) / AI triage path.
 *
 * ADR-010：新建剪藏（含 URL）后自动调服务端 `/api/clip/capture` 抓取正文，
 * 成功用抓到的 title / site_name / content Markdown 预填（尊重 crdt：只在
 * 空白字段写入），失败写入 content 头部警告行（仅链接降级，不静默）。
 */
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import {
  explainReminderUnsupported,
  registerScopeActionHandler,
  type ScopeActionContext,
  type ScopeActionResult,
} from '../../components/shared';
import { getObjectTitle } from '../../utils/format';
import { emitCompletionEvent } from '../../utils/completionFeedback';
import {
  appendClipKeyPoint,
  buildClipCreatePayload,
  clipKeyPointsOf,
  extractClipUrl,
  fuzzyMatchClipTitle,
  isClipReviewed,
} from './clipUtils';
import { captureClip, buildCaptureFallbackNote, type ClipCaptureSuccess } from '../../services/clipCaptureClient';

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
 * ADR-010：新建剪藏后自动抓取正文并回填（确定性命令链路）。
 * - 抓取成功：title / site_name / content 用服务端提取结果回填空白字段
 *   （content 为 crdt，只填空白不覆盖）；「重新抓取」在详情页由用户触发。
 * - 业务失败（网络 / 404 / 反爬）：content 头部写警告行，不静默。
 * - 请求异常（服务不可达）：警告行 + network_error 原因。
 * 返回回填是否成功，供提示文案区分「已存档」/「仅链接」。
 */
async function enrichClipWithCapture(
  ctx: ScopeActionContext,
  created: ShiguangObject,
  url: string
): Promise<{ outcome: 'archived' | 'link_only'; title: string }> {
  const originalTitle =
    typeof created.payload?.title === 'string' ? created.payload.title.trim() : '';
  let finalTitle = originalTitle;
  let capture: Awaited<ReturnType<typeof captureClip>>;
  try {
    capture = await captureClip(url);
  } catch (err) {
    const message = err instanceof Error ? err.message : '抓取服务不可达';
    await ctx.patchObject(created, 'payload.content', buildCaptureFallbackNote('network_error', message));
    return { outcome: 'link_only', title: finalTitle };
  }
  if (!capture.ok) {
    await ctx.patchObject(
      created,
      'payload.content',
      buildCaptureFallbackNote(capture.reason, capture.message)
    );
    return { outcome: 'link_only', title: finalTitle };
  }
  const data: ClipCaptureSuccess = capture;
  const patch: Record<string, unknown> = {};
  const payload = created.payload ?? {};
  const currentTitle = typeof payload.title === 'string' ? payload.title.trim() : '';
  const currentSite = typeof payload.site_name === 'string' ? payload.site_name.trim() : '';
  const currentContent = typeof payload.content === 'string' ? payload.content : '';
  // 标题：抓到页面标题且当前标题是 hostname 兜底值时替换（用户显式给的标题优先）。
  const hostFallback = (() => {
    try {
      return new URL(url).hostname.replace(/^www\./i, '');
    } catch {
      return null;
    }
  })();
  if (data.title && currentTitle && hostFallback && currentTitle === hostFallback) {
    patch.title = data.title.slice(0, 120);
  } else if (data.title && !currentTitle) {
    patch.title = data.title.slice(0, 120);
  }
  if (data.site_name && !currentSite) patch.site_name = data.site_name.slice(0, 120);
  if (data.content_extracted && data.content_markdown.trim() && !currentContent.trim()) {
    patch.content = data.content_markdown;
  } else if (!currentContent.trim()) {
    // 抓到了页面但正文过短（非文章页）：仍提示未存档。
    patch.content = buildCaptureFallbackNote('no_content', '页面没有可提取的正文（可能是非文章页）');
  }
  if (Object.keys(patch).length > 0) {
    await ctx.patchObjectFields(created, patch);
    if (typeof patch.title === 'string') finalTitle = patch.title;
  }
  return { outcome: data.content_extracted ? 'archived' : 'link_only', title: finalTitle };
}

/**
 * 剪藏列表页（type scope）：
 * - 「新建剪藏 <url> [标题]」/「收藏 <url>」「剪藏 <url>」/ 直接粘贴 URL → 确定性新建 + 自动抓取正文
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
      const { outcome: captureOutcome, title: finalTitle } = await enrichClipWithCapture(ctx, created, url);
      const savedTitle = finalTitle || url;
      // 剪藏成功（已存档正文）→「已收好」微反馈 + 就地脉冲（撤销走结果条自带的 UndoBatch）。
      if (captureOutcome === 'archived') {
        emitCompletionEvent({
          kind: 'object-stowed',
          objectId: created.object_id,
          specUrn: CLIP_URN,
          toStatus: 'archived',
        });
      }
      return {
        handled: true,
        message:
          captureOutcome === 'archived'
            ? `已收藏剪藏「${savedTitle}」，已存档正文（${url}）`
            : `已收藏剪藏「${savedTitle}」，仅存链接（原文抓取失败，可在详情页重新抓取）`,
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
 * - 「追加高亮 X」/「添加摘录 X」→ 追加进 key_points（append 语义，重复文本静默提示）
 * - 「标记已回看」「回看过了」→ reviewed_at = now
 * - 「取消已回看」→ reviewed_at = null
 */
export async function handleClipObjectScope(ctx: ScopeActionContext): Promise<ScopeActionResult> {
  const text = ctx.text.trim();
  const target = ctx.target;
  if (!text || !target || target.spec_urn !== CLIP_URN) return { handled: false };
  if (ctx.scope.specUrn && ctx.scope.specUrn !== CLIP_URN) return { handled: false };

  // 0. 提醒意图 → 统一明确提示（clip 无 reminder_at 字段，不静默丢弃，P2-5）。
  const reminderNotice = explainReminderUnsupported(text, '剪藏', getObjectTitle(target));
  if (reminderNotice) return reminderNotice;

  // 1. 追加高亮 / 摘录（append 进 payload.key_points，写全量数组）。
  const highlightMatch =
    /^(?:追加高亮|添加高亮|新增高亮|加个高亮|加高亮|追加摘录|添加摘录|新增摘录|加条摘录|高亮|摘录)[：:，,、]?\s*([\s\S]+)$/u.exec(
      text
    );
  if (highlightMatch) {
    const addition = highlightMatch[1].trim();
    if (addition) {
      const current = clipKeyPointsOf(target);
      const next = appendClipKeyPoint(current, addition);
      if (!next) {
        return {
          handled: true,
          message: '该摘录已存在，无需重复添加。',
          updatedIds: [],
        };
      }
      await ctx.patchObject(target, 'payload.key_points', next);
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
