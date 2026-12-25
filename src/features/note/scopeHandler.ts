/**
 * Note (笔记) scope-command handlers for the bottom `ScopeComposer`.
 *
 * Registered keys (see `src/components/shared/scopeActions.ts`):
 * - `type:urn:shiguang:object:note:1`   → 笔记列表页：「新建笔记 X」「把 <标题> 设为 撰写中」
 *                                         「把 <标题> 置顶 / 取消置顶」「给 <标题> 加标签 X」
 * - `object:urn:shiguang:object:note:1` → 笔记详情页：「追加正文 X」「标题改为 X」「加标签 X」
 *                                         「删除标签 X」「提醒我 明天 9 点」「取消提醒」
 *                                         「置顶 / 取消置顶」「状态改为 已定稿」「摘要：X」
 *                                         「加要点 X」「加别名 X」「分类：X」「标记已回看」
 *                                         「关联 [[双链]]」「切换为纯文本 / Markdown」
 *
 * Every write goes through the shared `ScopeActionContext` primitives
 * (`patchObject` / `createObject`) so App.tsx stays the single writer. Patching
 * `payload.content` also lets App derive `word_count` / `reading_minutes` /
 * `last_edited_at` (system ops) and collect `[[双链]]` → `references` relations
 * to sibling notes — this handler never writes relations itself.
 *
 * Unmatched commands return `{ handled: false }` and fall through to the
 * generic local fallback (`parseLocalObjectCommand`) / AI triage path.
 */
import { SPEC_URNS, formatMention, type NoteStatus, type ShiguangObject } from '@shiguang/core';
import { NOTE_STATUS_LABELS, getObjectTitle } from '../../utils/format';
import {
  registerScopeActionHandler,
  type ScopeActionContext,
  type ScopeActionResult,
} from '../../components/shared';
import { formatWhenForMessage, parseNaturalWhen } from '../todo/todoDates';

const NOTE_URN = SPEC_URNS.NOTE;

/** Trailing sentence punctuation tolerated after bare command verbs (never stripped from content). */
const TAIL = String.raw`[。.!！？?]*`;

const STATUS_VALUES = Object.entries(NOTE_STATUS_LABELS) as Array<[NoteStatus, string]>;

/** Pronouns that must never be treated as a real object title. */
const NON_TITLE_TOKENS = new Set(['标题', '笔记', '它', '这个', '该笔记', '该对象', '这条笔记']);

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** Local-wall-clock ISO 8601 with the local UTC offset (e.g. `2027-01-20T09:00:00+08:00`). */
function localOffsetIso(date: Date): string {
  const offsetMinutes = -date.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMinutes);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(
    date.getHours()
  )}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}${sign}${pad2(
    Math.floor(abs / 60)
  )}:${pad2(abs % 60)}`;
}

function stripQuotes(raw: string): string {
  return raw
    .trim()
    .replace(/^[「『“"'《]*/, '')
    .replace(/[」』”"'》]*$/, '')
    .trim();
}

/** Resolves a note status from its Chinese label or raw enum value; null when unknown. */
function statusFromLabel(text: string): NoteStatus | null {
  const value = text.trim();
  if (!value) return null;
  for (const [enumValue, label] of STATUS_VALUES) {
    if (value === enumValue || value.includes(label)) return enumValue;
  }
  if (/草稿|draft/i.test(value)) return 'draft';
  if (/撰写|写作中|writing|进行中/i.test(value)) return 'writing';
  if (/定稿|已完成|完成|done/i.test(value)) return 'done';
  if (/归档|archived/i.test(value)) return 'archived';
  return null;
}

/** Finds a note in scope by exact title first, then substring match (case-insensitive). */
function findNoteByTitle(
  objects: readonly ShiguangObject[],
  rawTitle: string
): ShiguangObject | null {
  const title = stripQuotes(rawTitle);
  if (!title || NON_TITLE_TOKENS.has(title)) return null;
  const notes = objects.filter((o) => o.spec_urn === NOTE_URN && !o.deleted_at);
  const byUpdated = (a: ShiguangObject, b: ShiguangObject) => b.updated_at.localeCompare(a.updated_at);
  const exact = notes.filter((o) => getObjectTitle(o) === title);
  if (exact.length > 0) return [...exact].sort(byUpdated)[0];
  const lower = title.toLowerCase();
  const partial = notes.filter((o) => getObjectTitle(o).toLowerCase().includes(lower));
  if (partial.length > 0) return [...partial].sort(byUpdated)[0];
  return null;
}

/** Appends one paragraph to a Markdown body with a blank-line separator. */
function appendParagraph(current: unknown, addition: string): string {
  const base = typeof current === 'string' ? current.trimEnd() : '';
  const text = addition.trim();
  if (!text) return base;
  return base ? `${base}\n\n${text}` : text;
}

/** `「 #工作、项目 」` → `['工作', '项目']` (hash prefixes and separators dropped). */
function parseTagList(raw: string): string[] {
  return raw
    .replace(TAIL, '')
    .split(/[,，、;；\s]+/u)
    .map((tag) => tag.trim().replace(/^#+/, '').replace(TAIL, ''))
    .filter(Boolean);
}

/** `「对象矩阵、API 矩阵」` → `['对象矩阵', 'API 矩阵']` (inner spaces kept). */
function parseAliasList(raw: string): string[] {
  return raw
    .replace(TAIL, '')
    .split(/[,，、;；]+/u)
    .map((alias) => alias.trim().replace(TAIL, ''))
    .filter(Boolean);
}

function currentTags(obj: ShiguangObject): string[] {
  return Array.isArray(obj.tags) ? obj.tags.filter((t): t is string => typeof t === 'string') : [];
}

function currentStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

function unionStrings(base: readonly string[], incoming: readonly string[]): string[] {
  const next = [...base];
  for (const item of incoming) {
    if (!next.includes(item)) next.push(item);
  }
  return next;
}

/** Applies a status transition on one note (idempotent when already there). */
async function applyNoteStatus(
  ctx: ScopeActionContext,
  obj: ShiguangObject,
  next: NoteStatus
): Promise<ScopeActionResult> {
  const title = getObjectTitle(obj);
  const current = statusFromLabel(String(obj.payload.status ?? '')) ?? 'draft';
  if (current === next) {
    return {
      handled: true,
      message: `「${title}」已经是「${NOTE_STATUS_LABELS[next]}」，无需修改。`,
      updatedIds: [],
    };
  }
  await ctx.patchObject(obj, 'payload.status', next);
  return {
    handled: true,
    message: `已将「${title}」设为「${NOTE_STATUS_LABELS[next]}」。`,
    updatedIds: [obj.object_id],
  };
}

async function applyNotePin(
  ctx: ScopeActionContext,
  obj: ShiguangObject,
  pinned: boolean
): Promise<ScopeActionResult> {
  const title = getObjectTitle(obj);
  const alreadyPinned = typeof obj.payload.pinned_at === 'string' && obj.payload.pinned_at.trim() !== '';
  if (alreadyPinned === pinned) {
    return {
      handled: true,
      message: pinned
        ? `「${title}」已经置顶。`
        : `「${title}」本来就没有置顶。`,
      updatedIds: [],
    };
  }
  await ctx.patchObject(obj, 'payload.pinned_at', pinned ? new Date().toISOString() : null);
  return {
    handled: true,
    message: pinned ? `已置顶「${title}」。` : `已取消置顶「${title}」。`,
    updatedIds: [obj.object_id],
  };
}

async function addNoteTags(
  ctx: ScopeActionContext,
  obj: ShiguangObject,
  incoming: readonly string[]
): Promise<ScopeActionResult> {
  const title = getObjectTitle(obj);
  const next = unionStrings(currentTags(obj), incoming);
  if (next.length === currentTags(obj).length) {
    return { handled: true, message: `「${title}」已有这些标签，无需修改。`, updatedIds: [] };
  }
  await ctx.patchObject(obj, 'tags', next);
  return {
    handled: true,
    message: `已给「${title}」加上标签：${incoming.join('、')}。`,
    updatedIds: [obj.object_id],
  };
}

async function removeNoteTags(
  ctx: ScopeActionContext,
  obj: ShiguangObject,
  incoming: readonly string[]
): Promise<ScopeActionResult> {
  const title = getObjectTitle(obj);
  const before = currentTags(obj);
  const lowered = new Set(incoming.map((tag) => tag.toLowerCase()));
  const next = before.filter((tag) => !lowered.has(tag.toLowerCase()));
  if (next.length === before.length) {
    return {
      handled: true,
      message: `「${title}」本来就没有这些标签：${incoming.join('、')}。`,
      updatedIds: [],
    };
  }
  await ctx.patchObject(obj, 'tags', next);
  return {
    handled: true,
    message: `已从「${title}」移除标签：${incoming.join('、')}。`,
    updatedIds: [obj.object_id],
  };
}

/**
 * 笔记列表页（type scope）：
 * - 「新建笔记 X」/「记录笔记 X」/「笔记：X」→ 确定性新建（title 取首行）
 * - 「把 <标题> 置顶」/「取消置顶 <标题>」→ 置顶 / 取消置顶
 * - 「给 <标题> 加标签 X」/「删除 <标题> 的标签 X」→ 标签追加 / 删除
 * - 「把 <标题> 设为 撰写中」/「把 <标题> 归档」→ 设置整理状态
 */
export async function handleNoteTypeCommand(
  ctx: ScopeActionContext
): Promise<ScopeActionResult | void> {
  if (ctx.scope.kind !== 'type' || ctx.scope.specUrn !== NOTE_URN) return { handled: false };
  const text = ctx.text.trim();
  if (!text) return { handled: false };

  // 1. 确定性新建（正文保留原有标点）。
  const createMatch =
    /^(?:新建|记录|添加|新增|创建|写|捕捉)\s*(?:一个|一条|一篇)?\s*笔记\s*[：:、，,]?\s*([\s\S]+)$/.exec(
      text
    ) ?? /^笔记[：:]\s*([\s\S]+)$/.exec(text);
  if (createMatch) {
    const content = createMatch[1].trim();
    if (!content) return { handled: false };
    const title = content.split('\n')[0].trim().slice(0, 60) || '未命名笔记';
    const created = await ctx.createObject(NOTE_URN, {
      title,
      content,
      summary: '',
      status: 'draft',
      render_mode: 'markdown',
    });
    return {
      handled: true,
      message: `已新建笔记「${title}」，状态：草稿。`,
      createdIds: [created.object_id],
    };
  }

  // 2. 取消置顶（必须先于置顶匹配）。
  const unpinMatch =
    /^(?:把|将)?\s*[「『]?(.+?)[」』]?\s*(?:的)?(?:取消置顶|取消固定|取消钉住)\s*[。.!！？?]*$/.exec(text) ??
    new RegExp(`^取消置顶\\s*[「『]?(.+?)[」』]?\\s*${TAIL}$`).exec(text);
  if (unpinMatch) {
    const obj = findNoteByTitle(ctx.objects, unpinMatch[1]);
    if (!obj) return { handled: false };
    return applyNotePin(ctx, obj, false);
  }

  // 3. 置顶 / 固定。
  const pinMatch =
    /^(?:把|将)?\s*[「『]?(.+?)[」』]?\s*(?:的)?(?:置顶|固定|钉住)\s*[。.!！？?]*$/.exec(text) ??
    new RegExp(`^(?:置顶|固定)\\s*[「『]?(.+?)[」』]?\\s*${TAIL}$`).exec(text);
  if (pinMatch) {
    const obj = findNoteByTitle(ctx.objects, pinMatch[1]);
    if (!obj) return { handled: false };
    return applyNotePin(ctx, obj, true);
  }

  // 4. 给 <标题> 加标签 X。
  const addTagMatch =
    /^(?:给|把|将)\s*[「『]?(.+?)[」』]?\s*(?:加标签|添加标签|加个标签|打标签|加)\s*标签?\s*[:：]?\s*([\s\S]+)$/.exec(
      text
    );
  if (addTagMatch) {
    const tags = parseTagList(addTagMatch[2]);
    if (tags.length === 0) return { handled: false };
    const obj = findNoteByTitle(ctx.objects, addTagMatch[1]);
    if (!obj) return { handled: false };
    return addNoteTags(ctx, obj, tags);
  }

  // 5. 删除 <标题> 的标签 X。
  const removeTagMatch =
    /^(?:把|将)?\s*[「『]?(.+?)[」』]?\s*(?:的)?(?:删除标签|移除标签|去掉标签|删掉标签|取消标签)\s*[:：]?\s*([\s\S]+)$/.exec(
      text
    ) ??
    /^(?:删除|移除|去掉|删掉|取消)\s*[「『]?(.+?)[」』]?\s*(?:的)?标签\s*[:：]?\s*([\s\S]+)$/.exec(text) ??
    /^(?:把|将)\s*[「『]?(.+?)[」』]?\s*(?:的)?标签\s*[:：]?\s*([\s\S]+?)\s*(?:删除|移除|去掉|删掉|取消)\s*[。.!！？?]*$/.exec(
      text
    ) ??
    /^(?:把|将)?\s*[「『]?(.+?)[」』]?\s*(?:的)?标签\s*[:：]?\s*(?:删除|移除|去掉|删掉|取消)\s*[:：]?\s*([\s\S]+)$/.exec(
      text
    );
  if (removeTagMatch) {
    const tags = parseTagList(removeTagMatch[2]);
    if (tags.length === 0) return { handled: false };
    const obj = findNoteByTitle(ctx.objects, removeTagMatch[1]);
    if (!obj) return { handled: false };
    return removeNoteTags(ctx, obj, tags);
  }

  // 6. 把 <标题> 归档。
  const archiveMatch =
    /^(?:把|将)\s*[「『]?(.+?)[」』]?\s*(?:归档)\s*[。.!！？?]*$/.exec(text) ??
    new RegExp(`^归档\\s*[「『]?(.+?)[」』]?\\s*${TAIL}$`).exec(text);
  if (archiveMatch) {
    const obj = findNoteByTitle(ctx.objects, archiveMatch[1]);
    if (!obj) return { handled: false };
    return applyNoteStatus(ctx, obj, 'archived');
  }

  // 7. 把 <标题> 设为 / 标记为 <状态>。
  const setMatch =
    /^(?:把|将)?\s*[「『]?(.+?)[」』]?\s*(?:的)?(?:整理)?(?:状态)?(?:设为|设置为|标记为|标为|改成|改为)\s*(.+)$/.exec(
      text
    );
  if (setMatch) {
    const target = statusFromLabel(setMatch[2]);
    if (!target) return { handled: false };
    const obj = findNoteByTitle(ctx.objects, setMatch[1]);
    if (!obj) return { handled: false };
    return applyNoteStatus(ctx, obj, target);
  }

  return { handled: false };
}

/**
 * 笔记详情页（object scope）：
 * - 「标题改为 X」/「改名为 X」→ 改标题
 * - 「加标签 X」/「删除标签 X」→ 标签追加 / 删除
 * - 「状态改为 已定稿」/「标记完成」/「归档」→ 整理状态
 * - 「切换为纯文本 / Markdown」→ render_mode
 * - 「置顶」/「取消置顶」→ pinned_at
 * - 「提醒我 <时间>」/「取消提醒」→ reminder_at
 * - 「摘要：X」「分类：X」「加要点 X」「加别名 X」「标记已回看」→ 其它 note 字段
 * - 「关联 [[双链]]」「关联 <对象标题>」→ 在正文追加引用（[[双链]] / @标题 前缀）
 * - 「追加正文 X」/「补一段 X」/「追加 X」→ 追加正文（blank-line）
 */
export async function handleNoteObjectCommand(
  ctx: ScopeActionContext
): Promise<ScopeActionResult | void> {
  if (ctx.scope.kind !== 'object') return { handled: false };
  const target = ctx.target;
  if (!target || target.spec_urn !== NOTE_URN) return { handled: false };
  if (ctx.scope.specUrn && ctx.scope.specUrn !== NOTE_URN) return { handled: false };
  const text = ctx.text.trim();
  if (!text) return { handled: false };
  const title = getObjectTitle(target);

  // 1. 修改标题（用户明确要求改名）。
  const renameMatch =
    /^(?:把)?(?:这条笔记的|这个笔记的|笔记的)?(?:标题|题目|名称|名字|title)\s*(?:改为|改成|设为|设置为|换成)\s*[:：]?\s*(.+?)\s*$/i.exec(
      text
    ) ??
    /^(?:改名为|重命名为|改名为|改标题为|重命名)\s*[:：]?\s*(.+?)\s*$/u.exec(text);
  if (renameMatch) {
    const nextTitle = stripQuotes(renameMatch[1].replace(TAIL, ''));
    if (!nextTitle || nextTitle === title) {
      return { handled: false };
    }
    await ctx.patchObject(target, 'payload.title', nextTitle);
    return {
      handled: true,
      message: `已把标题改为「${nextTitle}」。`,
      updatedIds: [target.object_id],
    };
  }

  // 2. 标签追加 / 删除。
  const addTagMatch =
    /^(?:给|把|将)?\s*(?:这条|这个|该)?(?:笔记)?\s*(?:加标签|添加标签|加个标签|打标签|追加标签|标签追加|新增标签)\s*[:：]?\s*([\s\S]+)$/.exec(
      text
    );
  if (addTagMatch) {
    const tags = parseTagList(addTagMatch[1]);
    if (tags.length === 0) return { handled: false };
    return addNoteTags(ctx, target, tags);
  }
  const removeTagMatch =
    /^(?:删除标签|移除标签|去掉标签|删掉标签|取消标签|删除|移除|去掉)\s*[:：]?\s*([\s\S]+)$/.exec(text);
  if (removeTagMatch && /标签/.test(text)) {
    const tags = parseTagList(removeTagMatch[1]);
    if (tags.length === 0) return { handled: false };
    return removeNoteTags(ctx, target, tags);
  }

  // 3. 整理状态：归档 / 定稿 / 明确状态词。
  if (
    new RegExp(
      `^(?:(?:把它|将它|把这个|把这条|把该笔记|这条|这个)\\s*)?(?:笔记)?\\s*(?:归档)\\s*(?:这条|这个)?(?:笔记)?\\s*${TAIL}$`
    ).test(text)
  ) {
    return applyNoteStatus(ctx, target, 'archived');
  }
  if (
    new RegExp(
      `^(?:(?:把它|将它|把这个|把这条|把该笔记|这条|这个)\\s*)?(?:标记(?:为)?|标为|设为)?\\s*(?:已定稿|定稿|完成|已完成)\\s*${TAIL}$`
    ).test(text)
  ) {
    return applyNoteStatus(ctx, target, 'done');
  }
  const setStatusMatch = new RegExp(
    `^(?:把它|将它|把这个|把这条|把该笔记|把这条笔记)?\\s*(?:的)?(?:整理)?(?:状态)?(?:设为|设置为|标记为|标为|改成|改为)\\s*(.+?)\\s*${TAIL}$`
  ).exec(text);
  if (setStatusMatch) {
    const next = statusFromLabel(setStatusMatch[1]);
    if (next) return applyNoteStatus(ctx, target, next);
  }

  // 4. render_mode 切换。
  if (
    new RegExp(
      `^(?:切换为|切换到|改用|用|设为)?\\s*(?:纯文本|plain)\\s*(?:模式|渲染|显示)?\\s*${TAIL}$`,
      'i'
    ).test(text) ||
    new RegExp(`^(?:render_mode|渲染模式)\\s*[:：]\\s*(?:纯文本|plain)\\s*${TAIL}$`, 'i').test(text)
  ) {
    if (target.payload.render_mode === 'plain') {
      return { handled: true, message: `「${title}」已经是纯文本渲染。`, updatedIds: [] };
    }
    await ctx.patchObject(target, 'payload.render_mode', 'plain');
    return {
      handled: true,
      message: `已将「${title}」切换为纯文本渲染。`,
      updatedIds: [target.object_id],
    };
  }
  if (
    new RegExp(
      `^(?:切换为|切换到|改用|用|设为)?\\s*markdown\\s*(?:模式|渲染|显示)?\\s*${TAIL}$`,
      'i'
    ).test(text) ||
    new RegExp(`^(?:render_mode|渲染模式)\\s*[:：]\\s*markdown\\s*${TAIL}$`, 'i').test(text)
  ) {
    if (target.payload.render_mode !== 'plain') {
      return { handled: true, message: `「${title}」已经是 Markdown 渲染。`, updatedIds: [] };
    }
    await ctx.patchObject(target, 'payload.render_mode', 'markdown');
    return {
      handled: true,
      message: `已将「${title}」切换为 Markdown 渲染。`,
      updatedIds: [target.object_id],
    };
  }

  // 5. 置顶 / 取消置顶。
  if (
    new RegExp(
      `^(?:(?:把它|将它|把这个|把这条|把该笔记|这条|这个)\\s*)?(?:取消置顶|取消固定|取消钉住)\\s*(?:这条|这个)?(?:笔记)?\\s*${TAIL}$`
    ).test(text)
  ) {
    return applyNotePin(ctx, target, false);
  }
  if (
    new RegExp(
      `^(?:(?:把它|将它|把这个|把这条|把该笔记|这条|这个)\\s*)?(?:置顶|固定|钉住)\\s*(?:这条|这个)?(?:笔记)?\\s*${TAIL}$`
    ).test(text)
  ) {
    return applyNotePin(ctx, target, true);
  }

  // 6. 提醒设置 / 取消。
  if (
    new RegExp(
      `^(?:取消|关闭|清除|去掉|删掉)\\s*(?:这个|该|它的|笔记的)?提醒\\s*${TAIL}$`
    ).test(text) ||
    new RegExp(`^提醒取消\\s*${TAIL}$`).test(text)
  ) {
    if (target.payload.reminder_at == null || target.payload.reminder_at === '') {
      return { handled: true, message: `「${title}」本来就没有提醒。`, updatedIds: [] };
    }
    await ctx.patchObject(target, 'payload.reminder_at', null);
    return {
      handled: true,
      message: `已取消「${title}」的提醒。`,
      updatedIds: [target.object_id],
    };
  }
  const remindMatch =
    /^(?:到点提醒我|设置提醒|设个提醒|提醒我|提醒)\s*[：:，,]?\s*([\s\S]+)$/.exec(text);
  if (remindMatch) {
    const now = new Date();
    const parsed = parseNaturalWhen(remindMatch[1], now);
    if (parsed) {
      const reminderAt = localOffsetIso(parsed.date);
      await ctx.patchObject(target, 'payload.reminder_at', reminderAt);
      return {
        handled: true,
        message: `已为「${title}」设置提醒：${formatWhenForMessage(parsed.date, now, parsed.hasTime)}。`,
        updatedIds: [target.object_id],
      };
    }
  }

  // 7. 其它 note 字段（摘要 / 分类 / 要点 / 别名 / 回看）。
  const summaryMatch = /^(?:摘要|总结|简介|summary)\s*[:：]\s*([\s\S]+)$/i.exec(text);
  if (summaryMatch) {
    const summary = summaryMatch[1].trim();
    if (!summary) return { handled: false };
    await ctx.patchObject(target, 'payload.summary', summary);
    return {
      handled: true,
      message: `已更新「${title}」的摘要。`,
      updatedIds: [target.object_id],
    };
  }
  const categoryMatch = /^(?:分类|主题|category)\s*[:：]\s*([\s\S]+)$/i.exec(text);
  if (categoryMatch) {
    const category = categoryMatch[1].trim();
    if (!category) return { handled: false };
    await ctx.patchObject(target, 'payload.category', category);
    return {
      handled: true,
      message: `已把「${title}」的分类设为「${category}」。`,
      updatedIds: [target.object_id],
    };
  }
  const keyPointMatch =
    /^(?:加要点|添加要点|补充要点|要点|记一条要点)\s*[:：，,]?\s*([\s\S]+)$/.exec(text);
  if (keyPointMatch) {
    const points = keyPointMatch[1]
      .split(/[\n；;]+/u)
      .map((p) => p.replace(TAIL, '').trim())
      .filter(Boolean);
    if (points.length === 0) return { handled: false };
    const next = unionStrings(currentStringArray(target.payload.key_points), points);
    await ctx.patchObject(target, 'payload.key_points', next);
    return {
      handled: true,
      message: `已为「${title}」添加 ${points.length} 条要点。`,
      updatedIds: [target.object_id],
    };
  }
  const aliasMatch = /^(?:加别名|添加别名|别名)\s*[:：，,]?\s*([\s\S]+)$/.exec(text);
  if (aliasMatch) {
    const aliases = parseAliasList(aliasMatch[1]);
    if (aliases.length === 0) return { handled: false };
    const next = unionStrings(currentStringArray(target.payload.aliases), aliases);
    await ctx.patchObject(target, 'payload.aliases', next);
    return {
      handled: true,
      message: `已为「${title}」添加别名：${aliases.join('、')}。`,
      updatedIds: [target.object_id],
    };
  }
  if (
    new RegExp(
      `^(?:标记(?:为)?已回看|标记已读|已回看|回看过了?)\\s*${TAIL}$`
    ).test(text)
  ) {
    if (typeof target.payload.reviewed_at === 'string' && target.payload.reviewed_at.trim()) {
      return { handled: true, message: `「${title}」已经是已回看状态。`, updatedIds: [] };
    }
    await ctx.patchObject(target, 'payload.reviewed_at', new Date().toISOString());
    return {
      handled: true,
      message: `已将「${title}」标记为已回看。`,
      updatedIds: [target.object_id],
    };
  }

  // 8. 关联对象：`[[双链]]` 直接进正文（App 收集 references 关系）；
  //    非 note 目标写成 `@标题 前缀` mention（关系由后续引用链路补齐，见 docs/object-api-contract.md）。
  const wikiMatch =
    /^(?:关联|引用|关联对象|添加到笔记)\s*[：:，,]?\s*\[\[([^[\]]{1,120})\]\]\s*[。.!！]*$/u.exec(text) ??
    /^(?:追加|添加)\s*\[\[([^[\]]{1,120})\]\]\s*[。.!！]*$/u.exec(text);
  let linkTarget = wikiMatch ? wikiMatch[1].trim() : '';
  if (!linkTarget) {
    const plainLinkMatch = /^(?:关联|引用)\s*(?:对象)?\s*[：:，,]?\s*(.+?)\s*[。.!！]*$/u.exec(text);
    const candidate = plainLinkMatch ? stripQuotes(plainLinkMatch[1]) : '';
    if (candidate) {
      const pool = (ctx.allObjects ?? ctx.objects).filter((o) => !o.deleted_at);
      const match = pool.find(
        (o) =>
          o.object_id !== target.object_id &&
          getObjectTitle(o).toLowerCase() === candidate.toLowerCase()
      );
      if (match) {
        const mention =
          match.spec_urn === NOTE_URN
            ? `[[${getObjectTitle(match)}]]`
            : formatMention({ object_id: match.object_id, title: getObjectTitle(match) });
        const nextBody = appendParagraph(target.payload.content, mention);
        await ctx.patchObject(target, 'payload.content', nextBody);
        return {
          handled: true,
          message: `已在「${title}」正文关联：${mention}。`,
          updatedIds: [target.object_id],
        };
      }
    }
  }
  if (linkTarget) {
    const mention = `[[${linkTarget}]]`;
    const nextBody = appendParagraph(target.payload.content, mention);
    await ctx.patchObject(target, 'payload.content', nextBody);
    return {
      handled: true,
      message: `已在「${title}」正文关联：${mention}。`,
      updatedIds: [target.object_id],
    };
  }

  // 9. 追加正文 / 段落（放在最后，让更具体的动词优先命中）。
  const appendMatch =
    /^(?:追加正文|追加内容|追加段落|追加笔记|追加|补充正文|补充内容|补充|补一段|补记|加一段|续写|备注)[：:，,、\s]*\s*([\s\S]+)$/.exec(
      text
    );
  if (appendMatch) {
    const addition = appendMatch[1].trim();
    if (addition) {
      const nextBody = appendParagraph(target.payload.content, addition);
      await ctx.patchObject(target, 'payload.content', nextBody);
      return {
        handled: true,
        message: '已追加到笔记正文。',
        updatedIds: [target.object_id],
      };
    }
  }

  return { handled: false };
}

/**
 * Registers both note handlers and returns a combined unregister function.
 * Module load also registers them (App.tsx imports this module once) so the
 * type list page and the object workspace agree on the same handler set.
 */
export function registerNoteScopeHandlers(): () => void {
  const unregisterType = registerScopeActionHandler(`type:${NOTE_URN}`, handleNoteTypeCommand);
  const unregisterObject = registerScopeActionHandler(
    `object:${NOTE_URN}`,
    handleNoteObjectCommand
  );
  return () => {
    unregisterType();
    unregisterObject();
  };
}

/**
 * Module-load registration (same lifecycle as the todo / task handlers).
 *
 * A note detail page may be rendered by `ObjectWorkspace` instead of the note
 * list view, so an object-scope handler registered at view mount would be
 * unregistered exactly when it is needed. The registry stores one handler per
 * key, so re-imports / HMR replace the entry instead of leaking duplicates.
 */
registerScopeActionHandler(`type:${NOTE_URN}`, handleNoteTypeCommand);
registerScopeActionHandler(`object:${NOTE_URN}`, handleNoteObjectCommand);

export const noteScopeHandlers = {
  handleNoteTypeCommand,
  handleNoteObjectCommand,
  registerNoteScopeHandlers,
};
