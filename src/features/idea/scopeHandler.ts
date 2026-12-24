/**
 * Idea (灵感) scope-command handlers for the bottom `ScopeComposer`.
 *
 * Registered keys (see `src/components/shared/scopeActions.ts`):
 * - `type:urn:shiguang:object:idea:1`  → 灵感列表页：「新建灵感 X」「把 <标题> 推进/设为 可立项」
 * - `object:urn:shiguang:object:idea:1` → 灵感详情页：「推进成熟度」「追加 X」「设为 …」「归档」…
 *
 * Everything runs on the shared primitives (`patchObject` / `createObject` /
 * `notify`) so every write lands as a human SyncOp and never touches the
 * server. Unmatched commands return `handled: false` and fall through to the
 * generic local fallback / AI triage path.
 */
import {
  SPEC_URNS,
  IDEA_MATURITY_LABELS,
  advanceIdeaMaturity,
  appendIdeaBody,
  normalizeIdeaMaturity,
  type IdeaMaturity,
  type ShiguangObject,
} from '@shiguang/core';
import { getObjectTitle } from '../../utils/format';
import {
  registerScopeActionHandler,
  type ScopeActionContext,
  type ScopeActionResult,
} from '../../components/shared';

const IDEA_URN = SPEC_URNS.IDEA;

const MATURITY_VALUES = Object.entries(IDEA_MATURITY_LABELS) as Array<[IdeaMaturity, string]>;

/** Trailing sentence punctuation tolerated after bare command verbs (never stripped from content). */
const TAIL = String.raw`[。.!！？?]*`;

/** Resolves a maturity from its Chinese label or raw enum value; null when unknown. */
function maturityFromLabel(text: string): IdeaMaturity | null {
  const value = text.trim();
  if (!value) return null;
  for (const [enumValue, label] of MATURITY_VALUES) {
    if (value === enumValue || value.includes(label)) return enumValue;
  }
  if (/spark/i.test(value)) return 'spark';
  if (/growing/i.test(value)) return 'growing';
  if (/ready/i.test(value)) return 'ready';
  if (/archived/i.test(value)) return 'archived';
  return null;
}

/** Pronouns that must never be treated as a real object title. */
const NON_TITLE_TOKENS = new Set(['成熟度', '它', '这个', '该灵感', '该对象', '这条灵感', '灵感']);

/** Finds an idea in scope by exact title first, then substring match (case-insensitive). */
function findIdeaByTitle(
  objects: readonly ShiguangObject[],
  rawTitle: string
): ShiguangObject | null {
  const title = rawTitle
    .trim()
    .replace(/^[「『“]*/, '')
    .replace(/[」』”]*$/, '')
    .trim();
  if (!title || NON_TITLE_TOKENS.has(title)) return null;
  const ideas = objects.filter((o) => o.spec_urn === IDEA_URN && !o.deleted_at);
  const byUpdated = (a: ShiguangObject, b: ShiguangObject) => b.updated_at.localeCompare(a.updated_at);
  const exact = ideas.filter((o) => getObjectTitle(o) === title);
  if (exact.length > 0) return [...exact].sort(byUpdated)[0];
  const lower = title.toLowerCase();
  const partial = ideas.filter((o) => getObjectTitle(o).toLowerCase().includes(lower));
  if (partial.length > 0) return [...partial].sort(byUpdated)[0];
  return null;
}

/** 「推进」walks the maturity ladder; an explicit target jumps straight to a state. */
async function applyMaturityChange(
  ctx: ScopeActionContext,
  obj: ShiguangObject,
  target: IdeaMaturity | null
): Promise<ScopeActionResult> {
  const title = getObjectTitle(obj);
  const current = normalizeIdeaMaturity(obj.payload.maturity);
  if (target === null) {
    const next = advanceIdeaMaturity(current);
    if (!next) {
      return {
        handled: true,
        message:
          current === 'archived'
            ? `「${title}」已归档；说「把它设为火花」即可恢复孵化。`
            : `「${title}」已可立项，说「孵化为笔记」可沉淀成结构化笔记。`,
        updatedIds: [],
      };
    }
    await ctx.patchObject(obj, 'payload.maturity', next);
    return {
      handled: true,
      message: `已将「${title}」推进到「${IDEA_MATURITY_LABELS[next]}」。`,
      updatedIds: [obj.object_id],
    };
  }
  if (target === current) {
    return {
      handled: true,
      message: `「${title}」已经是「${IDEA_MATURITY_LABELS[current]}」，无需修改。`,
      updatedIds: [],
    };
  }
  await ctx.patchObject(obj, 'payload.maturity', target);
  return {
    handled: true,
    message: `已将「${title}」设为「${IDEA_MATURITY_LABELS[target]}」。`,
    updatedIds: [obj.object_id],
  };
}

/**
 * 灵感列表页（type scope）：
 * - 「新建灵感 X」/「记录灵感 X」/「灵感：X」→ 确定性新建（title 取首行）
 * - 「把 <标题> 推进」「把 <标题> 推进到孵化中」→ 沿成熟度阶梯推进
 * - 「把 <标题> 设为/标记为 可立项」→ 直接设置成熟度
 * - 「把 <标题> 归档」→ 归档
 */
export async function handleIdeaTypeCommand(
  ctx: ScopeActionContext
): Promise<ScopeActionResult | void> {
  if (ctx.scope.kind !== 'type' || ctx.scope.specUrn !== IDEA_URN) return { handled: false };
  const text = ctx.text.trim();
  if (!text) return { handled: false };

  // 1. 确定性新建（内容保留原有标点）。
  const createMatch =
    /^(?:新建|记录|添加|捕捉)\s*(?:一个|一条)?\s*灵感\s*[：:、，,]?\s*([\s\S]+)$/.exec(text) ??
    /^灵感[：:]\s*([\s\S]+)$/.exec(text);
  if (createMatch) {
    const content = createMatch[1].trim();
    if (!content) return { handled: false };
    const title = content.split('\n')[0].trim().slice(0, 60) || '未命名灵感';
    const created = await ctx.createObject(IDEA_URN, {
      title,
      body: content,
      maturity: 'spark',
    });
    return {
      handled: true,
      message: `已新建灵感「${title}」，成熟度：火花。`,
      createdIds: [created.object_id],
    };
  }

  // 2. 把 <标题> 推进 [到 X]（目标状态解析容错尾标点）。
  const advanceMatch =
    /^(?:把|将)\s*(.+?)\s*(?:的)?(?:成熟度)?(?:推进|升级)(?:到|至|为)?\s*(.*)$/.exec(text) ??
    new RegExp(
      `^(?:推进|升级)\\s*[「『]?([^\\s「」』]+)[」』]?\\s*(?:的)?(?:成熟度)?\\s*${TAIL}$`
    ).exec(text);
  if (advanceMatch) {
    const obj = findIdeaByTitle(ctx.objects, advanceMatch[1]);
    if (!obj) return { handled: false };
    const target = maturityFromLabel(advanceMatch[2] ?? '');
    return applyMaturityChange(ctx, obj, target);
  }

  // 3. 把 <标题> 设为 / 标记为 / 改为 <成熟度>。
  const setMatch =
    /^(?:把|将)?\s*[「『]?(.+?)[」』]?\s*(?:的)?(?:成熟度)?(?:设为|设置为|标记为|标为|改成|改为)\s*(.+)$/.exec(
      text
    );
  if (setMatch) {
    const target = maturityFromLabel(setMatch[2]);
    if (!target) return { handled: false };
    const obj = findIdeaByTitle(ctx.objects, setMatch[1]);
    if (!obj) return { handled: false };
    return applyMaturityChange(ctx, obj, target);
  }

  // 4. 把 <标题> 归档。
  const archiveMatch = new RegExp(
    `^(?:把|将)\\s*(.+?)\\s*(?:的)?(?:成熟度)?(?:归档)\\s*${TAIL}$`
  ).exec(text);
  if (archiveMatch) {
    const obj = findIdeaByTitle(ctx.objects, archiveMatch[1]);
    if (!obj) return { handled: false };
    return applyMaturityChange(ctx, obj, 'archived');
  }

  return { handled: false };
}

/**
 * 灵感详情页（object scope）：
 * - 「推进成熟度」「推进」「推进到可立项」→ 沿阶梯推进 / 直接设置
 * - 「设为 孵化中」/「归档」→ 设置成熟度
 * - 「追加 X」「补充 X」→ 追加到灵感正文（append 语义）
 * - 「触发场景：X」「触发来源：X」「下一步问题：X」→ 补全灵感特有字段
 * - 「孵化为笔记」→ 用共享 createObject 生成结构化笔记
 */
export async function handleIdeaObjectCommand(
  ctx: ScopeActionContext
): Promise<ScopeActionResult | void> {
  if (ctx.scope.kind !== 'object') return { handled: false };
  const target = ctx.target;
  if (!target || target.spec_urn !== IDEA_URN) return { handled: false };
  if (ctx.scope.specUrn && ctx.scope.specUrn !== IDEA_URN) return { handled: false };
  const text = ctx.text.trim();
  if (!text) return { handled: false };

  // 1. 推进成熟度（可带目标状态）。
  const advanceMatch = new RegExp(
    `^(?:推进成熟度|成熟度推进|推进一下|推进|升级一下|升级)(?:到|至|为)?\\s*(火花|孵化中|可立项|已归档|spark|growing|ready|archived)?\\s*${TAIL}$`,
    'i'
  ).exec(text);
  if (advanceMatch) {
    return applyMaturityChange(ctx, target, maturityFromLabel(advanceMatch[1] ?? ''));
  }

  // 2. 设为 / 标记为 / 改为 <成熟度>。
  const setMatch = new RegExp(
    `^(?:把它|将它|把这个|把该对象|把该灵感)?\\s*(?:的)?(?:成熟度)?(?:设为|设置为|标记为|标为|改成|改为)\\s*(.+?)\\s*${TAIL}$`
  ).exec(text);
  if (setMatch) {
    const targetMaturity = maturityFromLabel(setMatch[1]);
    if (targetMaturity) return applyMaturityChange(ctx, target, targetMaturity);
  }

  // 3. 归档（容忍「归档这个灵感 / 把这条归档 / 归档」等说法）。
  if (
    new RegExp(
      `^(?:(?:把它|将它|把这个|把该对象|把该灵感|把这条|这条|这个)\\s*)?(?:对象|灵感)?归档(?:这个|这条|该|它)?\\s*(?:灵感|对象)?\\s*${TAIL}$`
    ).test(text) ||
    new RegExp(`^归档(?:这个|这条|该)?(?:灵感|对象)?\\s*${TAIL}$`).test(text)
  ) {
    return applyMaturityChange(ctx, target, 'archived');
  }

  // 4. 追加到灵感正文。
  const appendMatch =
    /^(?:追加(?:备注|内容|想法)?|补充(?:备注|内容|想法)?|补一句|加一句|补记|备注)[：:，,、]?\s*([\s\S]+)$/.exec(
      text
    );
  if (appendMatch) {
    const addition = appendMatch[1].trim();
    if (addition) {
      const nextBody = appendIdeaBody(target.payload.body, addition);
      await ctx.patchObject(target, 'payload.body', nextBody);
      return {
        handled: true,
        message: '已追加到灵感正文。',
        updatedIds: [target.object_id],
      };
    }
  }

  // 5. 补全灵感特有字段（内容保留原有标点）。
  const fieldMatch =
    /^(?:触发场景|触发情景|触发来源|下一步问题|待验证问题)[：:]\s*([\s\S]+)$/.exec(text);
  if (fieldMatch) {
    const value = fieldMatch[1].trim();
    if (!value) return { handled: false };
    const field = /^(?:触发场景|触发情景)/.test(text)
      ? 'trigger_context'
      : /^触发来源/.test(text)
        ? 'source_trigger'
        : 'next_question';
    await ctx.patchObject(target, `payload.${field}`, value);
    return {
      handled: true,
      message: `已更新「${getObjectTitle(target)}」的${
        field === 'trigger_context'
          ? '触发场景'
          : field === 'source_trigger'
            ? '触发来源'
            : '下一步问题'
      }。`,
      updatedIds: [target.object_id],
    };
  }

  // 6. 孵化为笔记（与 App 的 handlePromoteIdeaToNote 字段结构保持一致）。
  if (
    new RegExp(`^(?:孵化为笔记|孵化成笔记|转化为笔记|转为笔记|生成笔记)\\s*${TAIL}$`).test(text)
  ) {
    const title = getObjectTitle(target);
    const bodyMd =
      `${String(target.payload.body ?? '')}` +
      (String(target.payload.next_question ?? '').trim()
        ? `\n\n### 待验证问题\n\n${String(target.payload.next_question).trim()}`
        : '');
    const note = await ctx.createObject(SPEC_URNS.NOTE, {
      title,
      body_md: bodyMd.trim(),
      summary: String(target.payload.trigger_context ?? '由灵感对象孵化生成的结构化笔记。'),
      category: '灵感孵化',
      note_status: 'draft',
    });
    return {
      handled: true,
      message: `已孵化为笔记「${title}」，可在笔记页查看。`,
      createdIds: [note.object_id],
    };
  }

  return { handled: false };
}

/**
 * Registers both idea handlers and returns a combined unregister function.
 * Call inside a `useEffect` (mount → register, cleanup → unregister) so hot
 * reloads never leave stale duplicates behind.
 */
export function registerIdeaScopeHandlers(): () => void {
  const unregisterType = registerScopeActionHandler(`type:${IDEA_URN}`, handleIdeaTypeCommand);
  const unregisterObject = registerScopeActionHandler(
    `object:${IDEA_URN}`,
    handleIdeaObjectCommand
  );
  return () => {
    unregisterType();
    unregisterObject();
  };
}
