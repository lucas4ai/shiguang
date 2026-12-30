/**
 * Shared deterministic object lifecycle commands for the bottom ScopeComposer:
 * merge / de-duplicate / delete / convert-type.
 *
 * Registered at the lowest priority key `*` so every spec-specific handler runs
 * first and merge/delete phrasings only land here when nobody else claimed them
 * (e.g. bill's「取消提醒」 is matched by the bill handler before this one).
 *
 * All writes go through the shared ScopeActionContext primitives
 * (`mergeObjects` / `softDeleteObject` / `createObject`) implemented by
 * App.tsx, which stays the single writer.
 */
import { SPEC_URNS, isSelfContactProtected, type ShiguangObject } from '@shiguang/core';
import { formatLocalIsoString, getObjectTitle, getSpecLabel } from '../../utils/format';
import {
  findObjectsByTitle,
  mergeObjectPayloads,
  normalizeObjectTitle,
  parseConvertCommand,
  parseDeleteObjectCommand,
  parseMergeCommand,
  registerScopeActionHandler,
  type MergeConflict,
  type ObjectLifecycleCommand,
  type ScopeActionContext,
  type ScopeActionResult,
} from './scopeActions';

const TAIL = /[。.!！?？\s]+$/u;

function live(objects: readonly ShiguangObject[]): ShiguangObject[] {
  return objects.filter((o) => !o.deleted_at && !o.purged_at);
}

function stripTail(raw: string): string {
  return raw.replace(TAIL, '').trim();
}

function matchHint(o: ShiguangObject, hintNorm: string): boolean {
  const title = normalizeObjectTitle(o.payload?.title);
  const label = normalizeObjectTitle(getSpecLabel(o.spec_urn));
  if (!hintNorm) return true;
  if (!title) return false;
  return (
    title.includes(hintNorm) ||
    hintNorm.includes(title) ||
    label === hintNorm ||
    hintNorm.includes(label)
  );
}

/** Exact raw title wins, then normalized/fuzzy matching (for pair resolution). */
function pickByTitle(pool: readonly ShiguangObject[], title: string): ShiguangObject[] {
  const exact = pool.filter((o) => String(o.payload?.title ?? '').trim() === title.trim());
  return exact.length > 0 ? exact : findObjectsByTitle(pool, title);
}

/** Groups live objects that share the same spec + normalized title (≥ 2 entries). */
export function findDuplicateGroups(
  objects: readonly ShiguangObject[],
  hint?: string
): ShiguangObject[][] {
  const hintNorm = normalizeObjectTitle(hint);
  const byKey = new Map<string, ShiguangObject[]>();
  for (const o of live(objects)) {
    if (hintNorm && !matchHint(o, hintNorm)) continue;
    const title = normalizeObjectTitle(o.payload?.title);
    if (!title) continue;
    const key = `${o.spec_urn}::${title}`;
    const list = byKey.get(key) ?? [];
    list.push(o);
    byKey.set(key, list);
  }
  return Array.from(byKey.values())
    .filter((group) => group.length >= 2)
    .map((group) => [...group].sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? '')));
}

function staleMessage(objects: readonly ShiguangObject[], title?: string): string {
  const names = objects.slice(0, 5).map((o) => `「${getObjectTitle(o)}」`).join('、');
  return `没有找到标题匹配${title ? `「${title}」` : ''}的对象${names ? `（当前有：${names}${objects.length > 5 ? ' 等' : ''}）` : ''}。`;
}

function formatNumber(value: unknown): string | null {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

/**
 * Summarizes the source object's structured fields so a type conversion
 * (bill → todo etc.) does not lose money / due-date / frequency facts even
 * when the target schema has no matching fields.
 */
function describeSourceFields(source: ShiguangObject): string {
  const p = source.payload ?? {};
  const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
  const parts: string[] = [];
  switch (source.spec_urn) {
    case SPEC_URNS.BILL: {
      const amount = formatNumber(p.amount);
      if (amount !== null) parts.push(`金额 ${amount} ${text(p.currency) || 'CNY'}`);
      if (text(p.billing_cycle)) parts.push(`周期 ${text(p.billing_cycle)}`);
      if (text(p.due_at)) parts.push(`下次扣款 ${text(p.due_at)}`);
      if (text(p.status)) parts.push(`状态 ${text(p.status)}`);
      if (p.auto_renew === true) parts.push('自动续费');
      if (text(p.account)) parts.push(`账户 ${text(p.account)}`);
      if (text(p.reminder_at)) parts.push(`提醒 ${text(p.reminder_at)}`);
      return parts.length ? `原账单：${parts.join('｜')}` : '';
    }
    case SPEC_URNS.TODO: {
      if (text(p.status)) parts.push(`状态 ${text(p.status)}`);
      if (text(p.priority)) parts.push(`优先级 ${text(p.priority)}`);
      if (text(p.due_at)) parts.push(`截止 ${text(p.due_at)}`);
      if (text(p.reminder_at)) parts.push(`提醒 ${text(p.reminder_at)}`);
      if (text(p.started_at)) parts.push(`开始 ${text(p.started_at)}`);
      if (Array.isArray(p.subtasks) && p.subtasks.length > 0) {
        parts.push(`子任务 ${p.subtasks.length} 条`);
      }
      return parts.length ? `原待办：${parts.join('｜')}` : '';
    }
    case SPEC_URNS.NOTE:
      if (text(p.status)) parts.push(`状态 ${text(p.status)}`);
      if (text(p.category)) parts.push(`分类 ${text(p.category)}`);
      return parts.length ? `原笔记：${parts.join('｜')}` : '';
    case SPEC_URNS.IDEA:
      if (text(p.status)) parts.push(`成熟度 ${text(p.status)}`);
      if (text(p.trigger_context)) parts.push(`触发场景 ${text(p.trigger_context)}`);
      if (text(p.next_question)) parts.push(`待验证 ${text(p.next_question)}`);
      return parts.length ? `原灵感：${parts.join('｜')}` : '';
    case SPEC_URNS.TASK:
      if (text(p.status)) parts.push(`状态 ${text(p.status)}`);
      if (text(p.permission_scope)) parts.push(`权限 ${text(p.permission_scope)}`);
      return parts.length ? `原任务：${parts.join('｜')}` : '';
    case SPEC_URNS.CLIP:
      if (text(p.source_url)) parts.push(`链接 ${text(p.source_url)}`);
      if (text(p.site_name)) parts.push(`站点 ${text(p.site_name)}`);
      return parts.length ? `原剪藏：${parts.join('｜')}` : '';
    case SPEC_URNS.MEDIA:
      if (text(p.media_kind)) parts.push(`类型 ${text(p.media_kind)}`);
      return parts.length ? `原视觉：${parts.join('｜')}` : '';
    case SPEC_URNS.EVENT: {
      if (text(p.start_at)) parts.push(`开始 ${text(p.start_at)}`);
      if (text(p.end_at)) parts.push(`结束 ${text(p.end_at)}`);
      if (p.all_day === true) parts.push('全天');
      if (text(p.location)) parts.push(`地点 ${text(p.location)}`);
      if (text(p.status)) parts.push(`状态 ${text(p.status)}`);
      if (text(p.recurrence)) parts.push(`重复 ${text(p.recurrence)}`);
      return parts.length ? `原日程：${parts.join('｜')}` : '';
    }
    case SPEC_URNS.CONTACT: {
      if (text(p.category)) parts.push(`关系 ${text(p.category)}`);
      if (text(p.organization)) parts.push(`机构 ${text(p.organization)}`);
      if (text(p.phone)) parts.push(`电话 ${text(p.phone)}`);
      if (text(p.email)) parts.push(`邮箱 ${text(p.email)}`);
      if (text(p.birthday)) parts.push(`生日 ${text(p.birthday)}`);
      if (text(p.status)) parts.push(`状态 ${text(p.status)}`);
      return parts.length ? `原联系人：${parts.join('｜')}` : '';
    }
    default:
      return '';
  }
}

function formatConflictValue(value: unknown): string {
  if (value === undefined || value === null) return '空';
  if (typeof value === 'string') return value.trim() ? value : '空';
  const serialized = JSON.stringify(value);
  if (!serialized) return String(value);
  return serialized.length > 60 ? `${serialized.slice(0, 60)}…` : serialized;
}

/** Formats merge scalar conflicts for the完成 notice（「冲突字段未覆盖：…」）。 */
export function formatMergeConflicts(conflicts: readonly MergeConflict[]): string {
  if (conflicts.length === 0) return '';
  const shown = conflicts
    .slice(0, 6)
    .map(
      (conflict) =>
        `${conflict.field}（保留 ${formatConflictValue(conflict.target)}，源 ${formatConflictValue(conflict.source)}）`
    );
  const suffix = conflicts.length > 6 ? ` 等 ${conflicts.length} 项` : '';
  return `冲突字段未覆盖：${shown.join('、')}${suffix}。`;
}

function convertedPayload(
  targetSpecUrn: string,
  source: ShiguangObject,
  title: string,
  notesText: string
): Record<string, unknown> {
  switch (targetSpecUrn) {
    case SPEC_URNS.TODO:
      return {
        title,
        status: 'open',
        priority: 'medium',
        started_at: new Date().toISOString(),
        notes: notesText,
      };
    case SPEC_URNS.NOTE:
      return { title, content: notesText || title, status: 'draft' };
    case SPEC_URNS.IDEA:
      return { title, content: notesText || title, status: 'spark' };
    case SPEC_URNS.TASK:
      return { title, content: notesText || title, status: 'queued', permission_scope: 'local_read' };
    case SPEC_URNS.CLIP:
      return {
        title,
        source_url:
          typeof source.payload?.source_url === 'string' && source.payload.source_url
            ? source.payload.source_url
            : `shiguang://converted/${source.object_id}`,
        content: notesText,
        key_points: [],
      };
    case SPEC_URNS.MEDIA:
      return { title, media_kind: 'document', caption: notesText };
    case SPEC_URNS.BILL: {
      const amount = Number(source.payload?.amount);
      return {
        title,
        amount: Number.isFinite(amount) && amount >= 0 ? amount : 0,
        currency: 'CNY',
        billing_cycle: 'one_time',
        due_at: null,
        status: 'unpaid',
        category: '',
        account: '',
        auto_renew: false,
        reminder_at: null,
        notes: notesText,
      };
    }
    case SPEC_URNS.EVENT: {
      const startSource =
        typeof source.payload?.start_at === 'string' && source.payload.start_at
          ? source.payload.start_at
          : typeof source.payload?.due_at === 'string' && source.payload.due_at
            ? source.payload.due_at
            : null;
      return {
        title,
        content: notesText,
        status: 'scheduled',
        priority:
          typeof source.payload?.priority === 'string' ? source.payload.priority : 'medium',
        start_at: startSource ?? formatLocalIsoString(new Date()),
        end_at: null,
        all_day: false,
        location: typeof source.payload?.location === 'string' ? source.payload.location : null,
        reminder_at:
          typeof source.payload?.reminder_at === 'string' ? source.payload.reminder_at : null,
        recurrence:
          typeof source.payload?.recurrence === 'string' ? source.payload.recurrence : null,
        captured_at: formatLocalIsoString(new Date()),
        reviewed_at: null,
        key_points: [],
        media_refs: [],
      };
    }
    case SPEC_URNS.CONTACT:
      return {
        title,
        summary: notesText,
        content: notesText,
        status: 'active',
        category: '',
        phone: null,
        email: null,
        organization: null,
        location: typeof source.payload?.location === 'string' ? source.payload.location : null,
        birthday: null,
        anniversaries: [],
        reminder_at: null,
        media_refs: [],
        key_points: [],
      };
    default:
      return { title };
  }
}

function collectText(source: ShiguangObject): string {
  const p = source.payload ?? {};
  const keys = ['notes', 'content', 'caption', 'summary'];
  return keys
    .map((k) => (typeof p[k] === 'string' ? (p[k] as string).trim() : ''))
    .filter(Boolean)
    .join('\n\n')
    .slice(0, 8000);
}

function resolveConvertSpec(cmd: ObjectLifecycleCommand): string | null {
  return cmd.kind === 'convert' ? cmd.targetSpecUrn : null;
}

export interface LifecycleOutcome {
  handled: true;
  message: string;
  updatedIds?: string[];
}

/**
 * Pure-ish resolver: decides what a merge/delete/convert command should do
 * against the current scope. Returns a message-only outcome when the command
 * was recognized but could not be applied (missing title / ambiguous), so the
 * caller never silently falls through to AI creation.
 */
export interface LifecyclePlan {
  action: 'merge' | 'delete' | 'convert' | 'message';
  source?: ShiguangObject;
  /** Additional duplicate sources absorbed into the same target (3+ copies). */
  extraSources?: ShiguangObject[];
  target?: ShiguangObject;
  specUrn?: string;
  message: string;
}

export function planLifecycleCommand(
  ctx: ScopeActionContext,
  cmd: ObjectLifecycleCommand
): LifecyclePlan | null {
  const scopeKind = ctx.scope.kind;
  const current = ctx.target;
  const all = live(ctx.allObjects ?? ctx.objects);
  const pool =
    scopeKind === 'object' && current
      ? all.filter((o) => o.spec_urn === current.spec_urn && o.object_id !== current.object_id)
      : scopeKind === 'type'
        ? live(ctx.objects)
        : all;

  if (cmd.kind === 'merge') {
    // ---- duplicates mode（合并重复 / 删掉重复的 X）----
    if (!cmd.targetTitle && !cmd.sourceTitle) {
      const groups = findDuplicateGroups(
        scopeKind === 'object' && current ? all : pool,
        cmd.duplicatesHint
      );
      if (groups.length === 0) {
        return {
          action: 'message',
          message: `没有找到${cmd.duplicatesHint ? `「${cmd.duplicatesHint}」相关的` : ''}重复对象。可在文本里点名两条，如「把「A」和「B」合并成一条」。`,
        };
      }
      if (groups.length > 1) {
        const names = groups
          .slice(0, 3)
          .map((g) => `「${getObjectTitle(g[0])}」（${g.length} 条）`)
          .join('、');
        return {
          action: 'message',
          message: `发现 ${groups.length} 组重复对象：${names}。请点名要合并的标题，如「把「A」和「B」合并成一条」。`,
        };
      }
      const group = groups[0];
      return {
        action: 'merge',
        source: group[1],
        extraSources: group.slice(2),
        target: group[0],
        message: '',
      };
    }

    // ---- object scope: current object is the source ----
    if (scopeKind === 'object' && current) {
      if (cmd.useCurrent || isCurrentTitle(ctx, current)) {
        if (cmd.targetTitle) {
          const hits = findObjectsByTitle(pool, cmd.targetTitle);
          if (hits.length === 0) {
            return {
              action: 'message',
              message: `没找到要合并到的对象「${cmd.targetTitle}」。当前同类对象有：${pool
                .slice(0, 6)
                .map((o) => `「${getObjectTitle(o)}」`)
                .join('、') || '（无）'}。`,
            };
          }
          if (hits.length > 1) {
            return {
              action: 'message',
              message: `「${cmd.targetTitle}」匹配到多条对象（${hits
                .map((o) => `「${getObjectTitle(o)}」`)
                .join('、')}），请说完整标题。`,
            };
          }
          return { action: 'merge', source: current, target: hits[0], message: '' };
        }
        // 不点名目标：找同名的另一条
        const sameTitle = pool.filter(
          (o) => normalizeObjectTitle(o.payload?.title) === normalizeObjectTitle(current.payload?.title)
        );
        if (sameTitle.length === 1) {
          return { action: 'merge', source: current, target: sameTitle[0], message: '' };
        }
        if (sameTitle.length === 0) {
          return {
            action: 'message',
            message: `没有找到与「${getObjectTitle(current)}」同名的另一条对象，无法自动合并。请点名目标，如「把这条合并到「X」」。`,
          };
        }
        return {
          action: 'message',
          message: `有多条同名对象（${sameTitle
            .map((o) => `「${getObjectTitle(o)}」`)
            .join('、')}），请点名要合并到哪一条。`,
        };
      }
      // object scope but two other titles named
      if (cmd.sourceTitle && cmd.targetTitle) {
        const srcHits = pickByTitle(pool, cmd.sourceTitle);
        const dstHits = pickByTitle(pool, cmd.targetTitle);
        const src = srcHits.find((o) => dstHits.some((d) => d.object_id !== o.object_id)) ?? srcHits[0];
        const dst = dstHits.find((o) => o.object_id !== src?.object_id);
        if (src && dst) {
          return { action: 'merge', source: src, target: dst, message: '' };
        }
      }
      return null;
    }

    // ---- type / home scope: two named titles ----
    if (cmd.sourceTitle && cmd.targetTitle) {
      const srcHits = pickByTitle(pool, cmd.sourceTitle);
      const dstHits = pickByTitle(pool, cmd.targetTitle);
      // Titles that normalize to the same string (「OpenAI会员续费」vs「OpenAI 会员续费」)
      // hit both objects — pick two distinct ones so the merge actually happens.
      const src = srcHits.find((o) => dstHits.some((d) => d.object_id !== o.object_id)) ?? srcHits[0];
      const dst = dstHits.find((o) => o.object_id !== src?.object_id);
      if (!src || !dst) {
        return {
          action: 'message',
          message: staleMessage(
            pool,
            !src ? cmd.sourceTitle : cmd.targetTitle
          ) + ' 可点名两条标题，如「把「A」和「B」合并成一条」。',
        };
      }
      if (src.object_id === dst.object_id) {
        return { action: 'message', message: `「${getObjectTitle(src)}」是同一条对象，无需合并。` };
      }
      if (src.spec_urn !== dst.spec_urn) {
        return {
          action: 'message',
          message: `「${getObjectTitle(src)}」和「${getObjectTitle(dst)}」不是同类型对象，不能合并。`,
        };
      }
      // Honor phrasing「把 A 和 B 合并」→ the first-mentioned title (dst) survives;
      // 「sourceTitle」 is merged into it.
      return { action: 'merge', source: src, target: dst, message: '' };
    }
    return null;
  }

  if (cmd.kind === 'delete') {
    const selfProtectedMessage = '「我」是自我联系人，不能删除；可在联系人详情里编辑资料。';
    if (scopeKind === 'object' && current) {
      if (cmd.useCurrent || !cmd.title) {
        if (isSelfContactProtected(current)) {
          return { action: 'message', message: selfProtectedMessage };
        }
        return { action: 'delete', source: current, message: '' };
      }
      const hits = findObjectsByTitle(pool, cmd.title);
      if (hits.length === 1) {
        if (isSelfContactProtected(hits[0])) {
          return { action: 'message', message: selfProtectedMessage };
        }
        return { action: 'delete', source: hits[0], message: '' };
      }
      if (hits.length === 0) {
        return {
          action: 'message',
          message: `当前对象是「${getObjectTitle(current)}」，没找到同类对象「${cmd.title}」。`,
        };
      }
      return {
        action: 'message',
        message: `「${cmd.title}」匹配到多条对象，请说完整标题。`,
      };
    }
    if (!cmd.title) return null;
    const hits = findObjectsByTitle(pool, cmd.title);
    if (hits.length === 0) {
      return { action: 'message', message: staleMessage(pool, cmd.title) };
    }
    const specSet = new Set(hits.map((o) => o.spec_urn));
    if (hits.length === 1 || specSet.size === 1) {
      // Multiple same-title hits across specs → prefer exact normalized matches.
      const exact = hits.filter(
        (o) => normalizeObjectTitle(o.payload?.title) === normalizeObjectTitle(cmd.title)
      );
      if (hits.length > 1 && exact.length !== 1) {
        return {
          action: 'message',
          message: `「${cmd.title}」匹配到多条对象（${hits
            .map((o) => `${getSpecLabel(o.spec_urn)}「${getObjectTitle(o)}」`)
            .join('、')}），请说完整标题或到对应类型页操作。`,
        };
      }
      const target = exact[0] ?? hits[0];
      if (isSelfContactProtected(target)) {
        return { action: 'message', message: selfProtectedMessage };
      }
      return { action: 'delete', source: target, message: '' };
    }
    return {
      action: 'message',
      message: `「${cmd.title}」匹配到多条对象，请说完整标题或到对应类型页操作。`,
    };
  }

  if (cmd.kind === 'convert') {
    if (scopeKind === 'object' && current) {
      const specUrn = resolveConvertSpec(cmd);
      if (!specUrn) return null;
      if (specUrn === current.spec_urn) {
        return {
          action: 'message',
          message: `「${getObjectTitle(current)}」已经是${getSpecLabel(specUrn)}了。`,
        };
      }
      return { action: 'convert', source: current, specUrn, message: '' };
    }
    return null;
  }
  return null;
}

function isCurrentTitle(ctx: ScopeActionContext, current: ShiguangObject): boolean {
  const raw = ctx.text.trim();
  const own = stripTail(String(current.payload?.title ?? ''));
  if (!own) return false;
  return raw.startsWith(own) || raw.startsWith(`「${own}」`);
}

/** Executes a lifecycle command through the shared ctx primitives. */
export async function handleObjectLifecycleCommand(
  ctx: ScopeActionContext
): Promise<ScopeActionResult | void> {
  if (ctx.scope.kind === 'search') return { handled: false };
  const text = stripTail(ctx.text.trim());
  if (!text) return { handled: false };

  const cmd =
    parseMergeCommand(text) ?? parseDeleteObjectCommand(text) ?? parseConvertCommand(text);
  if (!cmd) return { handled: false };

  const plan = planLifecycleCommand(ctx, cmd);
  if (!plan) return { handled: false };

  if (plan.action === 'message') {
    return { handled: true, message: plan.message };
  }

  if (plan.action === 'merge') {
    if (!plan.source || !plan.target) return { handled: false };
    if (!ctx.mergeObjects) {
      return {
        handled: true,
        message: `识别到合并意图（把「${getObjectTitle(plan.source)}」合并到「${getObjectTitle(plan.target)}」），但当前环境不支持合并写入。`,
      };
    }
    const mergeSources = [plan.source, ...(plan.extraSources ?? [])];
    const conflicts: MergeConflict[] = [];
    for (const source of mergeSources) {
      const result = await ctx.mergeObjects(source, plan.target);
      if (result && Array.isArray(result.conflicts)) conflicts.push(...result.conflicts);
    }
    const sourceNames = mergeSources.map((o) => `「${getObjectTitle(o)}」`).join('、');
    const conflictNote = formatMergeConflicts(conflicts);
    return {
      handled: true,
      message: `已把${sourceNames}合并到「${getObjectTitle(plan.target)}」：字段取并集、备注追加，原对象已移入已删除（可恢复）。${conflictNote}`,
      updatedIds: [plan.target.object_id],
    };
  }

  if (plan.action === 'delete') {
    if (!plan.source) return { handled: false };
    if (!ctx.softDeleteObject) {
      return {
        handled: true,
        message: `识别到删除意图（「${getObjectTitle(plan.source)}」），但当前环境不支持删除写入。`,
      };
    }
    const title = getObjectTitle(plan.source);
    await ctx.softDeleteObject(plan.source, `scope-command: ${ctx.text.trim().slice(0, 80)}`);
    return {
      handled: true,
      message: `已删除「${title}」（写入软删除墓碑，可在「全部对象 → 已删除」恢复）。`,
      updatedIds: [plan.source.object_id],
    };
  }

  if (plan.action === 'convert') {
    if (!plan.source || !plan.specUrn) return { handled: false };
    if (!ctx.createObject || !ctx.softDeleteObject) return { handled: false };
    const title = getObjectTitle(plan.source);
    const sourceMeta = describeSourceFields(plan.source);
    const sourceText = collectText(plan.source);
    const notesText = [sourceMeta, sourceText].filter(Boolean).join('\n\n');
    const payload = convertedPayload(plan.specUrn, plan.source, title, notesText);
    const created = await ctx.createObject(
      plan.specUrn,
      payload,
      plan.source.tags ?? [],
      plan.source.raw_entry_ids ?? []
    );
    await ctx.softDeleteObject(plan.source, `converted_to:${created.object_id}`);
    return {
      handled: true,
      message: `已把「${title}」转为${getSpecLabel(plan.specUrn)}，原对象已移入已删除（可恢复）。`,
      createdIds: [created.object_id],
      updatedIds: [plan.source.object_id],
    };
  }

  return { handled: false };
}

/** Registers the shared lifecycle handler at the lowest-priority `*` key. */
export function registerObjectLifecycleHandlers(): () => void {
  return registerScopeActionHandler('*', handleObjectLifecycleCommand);
}

registerObjectLifecycleHandlers();

// Re-exported for tests / callers that want the pure payload merge.
export { mergeObjectPayloads };
