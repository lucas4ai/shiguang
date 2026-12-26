/**
 * Media-specific ScopeActionHandlers for the bottom ScopeComposer.
 *
 * Registered under `type:urn:shiguang:object:media:1` (media list page) and
 * `object:urn:shiguang:object:media:1` (media detail page). Handlers only
 * use the shared ScopeActionContext primitives (patchObject / createObject /
 * notify) — no direct repository access. Everything unmatched returns
 * `{ handled: false }` so the generic fallback (追加备注 X → caption merge →
 * AI triage) still runs.
 */
import { SPEC_URNS } from '@shiguang/core';
import {
  explainReminderUnsupported,
  registerScopeActionHandler,
  type ScopeActionContext,
  type ScopeActionResult,
} from '../../components/shared';
import { getObjectTitle } from '../../utils/format';
import {
  buildMediaCreatePayload,
  fuzzyMatchMediaTitle,
  isReviewed,
  mediaKindLabelOf,
  resolveMediaKindWord,
} from './mediaUtils';

const SPEC_URN_MEDIA = SPEC_URNS.MEDIA;

const COMMAND_LEAD =
  /^(?:新建|新建视觉|新建媒体|添加|添加媒体|新增|新增媒体|记录一个?媒体?|记录一张)[：:，,]?\s*/u;

const REVIEW_RE =
  /(?:标记|把|将)?\s*(.+?)\s*(?:标记已回看|设为已回看|标为已回看|已回看|回看过了?|标记为已回看)/u;

const KIND_FILTER_RE =
  /^(?:按|筛选|只看|显示|过滤)\s*(.+?)\s*(?:筛选|过滤|显示|查看)?$/u;

/** Type-page handler: 标记 X 已回看 / 按 kind 新建 / kind 快速新建. */
async function handleMediaTypeScope(ctx: ScopeActionContext): Promise<ScopeActionResult> {
  const text = ctx.text.trim();
  if (!text) return { handled: false };
  const mediaList = ctx.objects.filter((o) => o.spec_urn === SPEC_URN_MEDIA && !o.deleted_at);

  // 1. 「标记 <标题> 已回看」
  const review = REVIEW_RE.exec(text);
  if (review) {
    const rawTitle = review[1].trim();
    const match = fuzzyMatchMediaTitle(mediaList, rawTitle);
    if (match && !isReviewed(match.obj)) {
      await ctx.patchObject(match.obj, 'payload.reviewed_at', new Date().toISOString());
      return {
        handled: true,
        message: `已标记「${getObjectTitle(match.obj)}」为已回看`,
        updatedIds: [match.obj.object_id],
      };
    }
    if (match) {
      return {
        handled: true,
        message: `「${getObjectTitle(match.obj)}」已经是已回看状态`,
      };
    }
  }

  // 2. 「新建白板 X」/「新建票据 X」/「添加一张照片 X」
  const lead = COMMAND_LEAD.exec(text);
  if (lead) {
    const remainder = text.slice(lead[0].length).trim();
    if (!remainder) return { handled: false };
    const kindMatch = /^(白板|票据|小票|发票|收据|照片|图片|相片|音频|录音|声音|语音|视频|录像|影片|文档|文件)\s*(.*)$/u.exec(remainder);
    if (kindMatch) {
      const kind = resolveMediaKindWord(kindMatch[1]);
      const title = kindMatch[2].trim() || remainder;
      if (kind) {
        const created = await ctx.createObject(SPEC_URN_MEDIA, buildMediaCreatePayload(title, kind));
        return {
          handled: true,
          message: `已新建${mediaKindLabelOf(kind)}「${title}」`,
          createdIds: [created.object_id],
        };
      }
    }
    // Plain create without a kind word defaults to photo.
    const created = await ctx.createObject(
      SPEC_URN_MEDIA,
      buildMediaCreatePayload(remainder, 'photo')
    );
    return {
      handled: true,
      message: `已新建照片「${remainder}」`,
      createdIds: [created.object_id],
    };
  }

  // 3. 「按 票据 筛选」→ deterministic hint (no patch); not a write action.
  const kindFilter = KIND_FILTER_RE.exec(text);
  if (kindFilter) {
    const kind = resolveMediaKindWord(kindFilter[1]);
    if (kind) {
      return {
        handled: true,
        message: `请在视图上方的类型筛选中选择「${mediaKindLabelOf(kind)}」`,
      };
    }
  }

  return { handled: false };
}

/** Object-detail handler: operate on the one locked media object. */
async function handleMediaObjectScope(ctx: ScopeActionContext): Promise<ScopeActionResult> {
  const text = ctx.text.trim();
  const target = ctx.target;
  if (!text || !target || target.spec_urn !== SPEC_URN_MEDIA) return { handled: false };

  const title = getObjectTitle(target);

  // 0. 提醒意图 → 统一明确提示（media 无 reminder_at 字段，不静默丢弃，P2-5）。
  const reminderNotice = explainReminderUnsupported(text, '视觉', title);
  if (reminderNotice) return reminderNotice;

  // 1. 「标记已回看 / 回看过了」
  if (/^(?:标记已回看|标记为已回看|标为已回看|设为已回看|回看过了?|已回看)$/u.test(text)) {
    if (isReviewed(target)) {
      return { handled: true, message: `「${title}」已经是已回看状态` };
    }
    await ctx.patchObject(target, 'payload.reviewed_at', new Date().toISOString());
    return {
      handled: true,
      message: `已标记「${title}」为已回看`,
      updatedIds: [target.object_id],
    };
  }

  // 2. 「改为白板 / 类型改为票据」
  const kindChange = /^(?:改为|改成|切换为|类型改为|类型设为|设为|标记为)\s*(.+)/u.exec(text);
  if (kindChange) {
    const kind = resolveMediaKindWord(kindChange[1]);
    if (kind) {
      await ctx.patchObject(target, 'payload.media_kind', kind);
      return {
        handled: true,
        message: `已把「${title}」的类型改为${mediaKindLabelOf(kind)}`,
        updatedIds: [target.object_id],
      };
    }
  }

  // 3. 「追加描述 X」→ caption append（备注 X 走通用兜底不重复实现）
  const caption = /^(?:追加描述|补充描述|描述)[：:，,]?\s*(.+)/u.exec(text);
  if (caption) {
    const existing = typeof target.payload.caption === 'string' ? target.payload.caption.trimEnd() : '';
    const merged = existing ? `${existing}\n\n${caption[1].trim()}` : caption[1].trim();
    await ctx.patchObject(target, 'payload.caption', merged);
    return {
      handled: true,
      message: `已追加描述到「${title}」`,
      updatedIds: [target.object_id],
    };
  }

  return { handled: false };
}

/** Named export for the handler functions (used by unit tests). */
export const mediaScopeHandlers = {
  handleMediaTypeScope,
  handleMediaObjectScope,
} as const;

/**
 * Registers both media scope handlers once at module load.
 *
 * Module-load registration (explicitly allowed by the contract: “对象专属
 * scopeHandler.ts 通过 registerScopeActionHandler 在模块加载或对应视图挂载时
 * 注册、卸载时注销”) is required because the media detail page may replace
 * the list view in App.tsx's keep-alive pane — a view-mount registration
 * would be unregistered exactly when the object-scope handler is needed.
 * The registry stores one handler per key (`Map.set`), so re-imports / HMR
 * simply replace the entry instead of leaking duplicates.
 */
registerScopeActionHandler(`type:${SPEC_URN_MEDIA}`, handleMediaTypeScope);
registerScopeActionHandler(`object:${SPEC_URN_MEDIA}`, handleMediaObjectScope);
