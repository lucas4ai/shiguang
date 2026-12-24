/**
 * Todo-specific ScopeActionHandlers for the bottom ScopeComposer.
 *
 * Registered under `type:urn:shiguang:object:todo:1` (todo list page) and
 * `object:urn:shiguang:object:todo:1` (todo detail page). Every handler
 * returns `{ handled: false }` when the text does not match a known todo
 * command so the shared generic fallback (`parseLocalObjectCommand` → AI
 * triage) still runs. Handlers only use the shared ScopeActionContext
 * primitives (patchObject / createObject / notify) — no direct repository
 * access, so App.tsx stays the single writer.
 */
import {
  SPEC_URNS,
  buildTodoStatusPatch,
  normalizeTodoStatus,
  type ShiguangObject,
  type TodoStatus,
} from '@shiguang/core';
import {
  registerScopeActionHandler,
  type ScopeActionContext,
  type ScopeActionResult,
} from '../../components/shared';
import { TODO_STATUS_LABELS } from '../../utils/format';
import { formatWhenForMessage, parseNaturalWhen, parseRelativeDelta, splitWhenFromText } from './todoDates';
import {
  buildTodoCreatePayload,
  fuzzyMatchTodoTitle,
  resolveTodoStatusWord,
} from './todoUtils';

const COMMAND_LEAD = /^(?:新建|新建待办|添加|添加待办|新增|新增待办|创建|创建待办|加个?待办|记个?待办)[：:，,]?\s*/u;

const RESCHEDULE_RE =
  /(?:把|将)?\s*(.+?)\s*(?:改到|改至|移到|移至|调整到|调整至|推迟到|推迟至|延后到|延后至|改时间到)\s*(.+)/u;

const POSTPONE_RE = /(?:把|将)?\s*(.+?)\s*推迟\s*(.+)/u;

const STATUS_RE =
  /(?:把|将)?\s*(.+?)\s*(?:设为|设置为|标记为|标记成|设成|改成|改为|状态改为|状态设为|变成)\s*(.+)/u;

const SUBTASK_RE = /^(?:加子任务|添加子任务|新增子任务)[：:，,]?\s*(.+)/u;

const NOTE_RE = /^(?:追加备注|补充备注|补备注|追加说明|备注)[：:，,]?\s*(.+)/u;

/** Applies a status change plus its derived lifecycle timestamps. */
async function applyTodoStatus(
  ctx: ScopeActionContext,
  obj: ShiguangObject,
  next: TodoStatus
): Promise<void> {
  // Compute the derived lifecycle patch BEFORE writing status: the caller
  // may hand us a live object reference whose payload mutates on the first patch.
  const patch = buildTodoStatusPatch(obj.payload, next, new Date().toISOString());
  await ctx.patchObject(obj, 'payload.status', next);
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'status') continue;
    await ctx.patchObject(obj, `payload.${key}`, value);
  }
}

/** Type-page handler: create / reschedule / status commands across all todos. */
async function handleTodoTypeScope(ctx: ScopeActionContext): Promise<ScopeActionResult> {
  const text = ctx.text.trim();
  if (!text) return { handled: false };
  const todos = ctx.objects.filter((o) => o.spec_urn === SPEC_URNS.TODO && !o.deleted_at);

  // 1. 「新建 明天下午3点 开会」/「添加 车辆保养」
  const lead = COMMAND_LEAD.exec(text);
  if (lead) {
    const remainder = text.slice(lead[0].length).trim();
    if (!remainder) return { handled: false };
    const { title, when, hasTime } = splitWhenFromText(remainder);
    if (!title) return { handled: false };
    const dueIso = when ? when.toISOString() : null;
    const created = await ctx.createObject(
      SPEC_URNS.TODO,
      buildTodoCreatePayload(title, dueIso)
    );
    const whenText = when
      ? `，安排在 ${formatWhenForMessage(when, new Date(), hasTime)}`
      : '';
    return {
      handled: true,
      message: `已新建待办「${title}」${whenText}`,
      createdIds: [created.object_id],
    };
  }

  // 2. 「把车辆保养改到明天」/「车辆保养改到 下周一 3点」
  const reschedule = RESCHEDULE_RE.exec(text);
  if (reschedule) {
    const [, rawTitle, rawWhen] = reschedule;
    const parsed = parseNaturalWhen(rawWhen);
    if (parsed && rawTitle.trim()) {
      const match = fuzzyMatchTodoTitle(todos, rawTitle);
      if (match) {
        await ctx.patchObject(match.obj, 'payload.due_at', parsed.date.toISOString());
        return {
          handled: true,
          message: `已把「${match.obj.payload.title}」改到 ${formatWhenForMessage(parsed.date, new Date(), parsed.hasTime)}`,
          updatedIds: [match.obj.object_id],
        };
      }
    }
  }

  // 3. 「把车辆保养推迟一天」（无目标时间的相对推迟）
  const postpone = POSTPONE_RE.exec(text);
  if (postpone) {
    const [, rawTitle, rawDelta] = postpone;
    const delta = parseRelativeDelta(rawDelta);
    if (delta && rawTitle.trim()) {
      const match = fuzzyMatchTodoTitle(todos, rawTitle);
      if (match) {
        const baseRaw = match.obj.payload.due_at;
        const base =
          typeof baseRaw === 'string' && baseRaw && !Number.isNaN(new Date(baseRaw).getTime())
            ? new Date(baseRaw)
            : new Date();
        const next = new Date(base.getTime() + delta.days * 24 * 3600 * 1000);
        await ctx.patchObject(match.obj, 'payload.due_at', next.toISOString());
        return {
          handled: true,
          message: `已把「${match.obj.payload.title}」推迟到 ${formatWhenForMessage(next)}`,
          updatedIds: [match.obj.object_id],
        };
      }
    }
  }

  // 4. 「车辆保养 设为已完成」/「把 X 标记为进行中」
  const statusCmd = STATUS_RE.exec(text);
  if (statusCmd) {
    const [, rawTitle, rawStatus] = statusCmd;
    const next = resolveTodoStatusWord(rawStatus);
    if (next && rawTitle.trim()) {
      const match = fuzzyMatchTodoTitle(todos, rawTitle);
      if (match) {
        await applyTodoStatus(ctx, match.obj, next);
        return {
          handled: true,
          message: `已把「${match.obj.payload.title}」设为${TODO_STATUS_LABELS[next]}`,
          updatedIds: [match.obj.object_id],
        };
      }
    }
  }

  return { handled: false };
}

/** Object-detail handler: operate on the one locked todo. */
async function handleTodoObjectScope(ctx: ScopeActionContext): Promise<ScopeActionResult> {
  const text = ctx.text.trim();
  const target = ctx.target;
  if (!text || !target || target.spec_urn !== SPEC_URNS.TODO) return { handled: false };

  // 1. 「改到明天 / 改到下周一3点 / 推迟到周五」（详情页无需重复标题）
  const bareReschedule = /^(?:改到|改至|移到|移至|调整到|调整至|改时间到)\s*(.+)/u.exec(text);
  if (bareReschedule) {
    const parsed = parseNaturalWhen(bareReschedule[1]);
    if (parsed) {
      await ctx.patchObject(target, 'payload.due_at', parsed.date.toISOString());
      return {
        handled: true,
        message: `已把「${target.payload.title}」改到 ${formatWhenForMessage(parsed.date, new Date(), parsed.hasTime)}`,
        updatedIds: [target.object_id],
      };
    }
  }
  const reschedule = RESCHEDULE_RE.exec(text);
  if (reschedule) {
    const parsed = parseNaturalWhen(reschedule[2]);
    if (parsed) {
      await ctx.patchObject(target, 'payload.due_at', parsed.date.toISOString());
      return {
        handled: true,
        message: `已把「${target.payload.title}」改到 ${formatWhenForMessage(parsed.date, new Date(), parsed.hasTime)}`,
        updatedIds: [target.object_id],
      };
    }
  }
  const postpone = /^(?:推迟|延后)\s*(.+)/u.exec(text);
  if (postpone) {
    const delta = parseRelativeDelta(postpone[1]);
    if (delta) {
      const baseRaw = target.payload.due_at;
      const base =
        typeof baseRaw === 'string' && baseRaw && !Number.isNaN(new Date(baseRaw).getTime())
          ? new Date(baseRaw)
          : new Date();
      const next = new Date(base.getTime() + delta.days * 24 * 3600 * 1000);
      await ctx.patchObject(target, 'payload.due_at', next.toISOString());
      return {
        handled: true,
        message: `已把「${target.payload.title}」推迟到 ${formatWhenForMessage(next)}`,
        updatedIds: [target.object_id],
      };
    }
  }

  // 1.5 「取消这个待办 / 取消掉」→ cancelled（带 cancelled_at）
  if (/^(?:取消|取消掉|作废)(?:这个|这条|该)?\s*(?:待办|任务)?\s*[。.!！？?]*$/u.test(text)) {
    const current = normalizeTodoStatus(target.payload.status);
    if (current !== 'cancelled') {
      await applyTodoStatus(ctx, target, 'cancelled');
    }
    return {
      handled: true,
      message: `已把「${target.payload.title}」设为${TODO_STATUS_LABELS.cancelled}`,
      updatedIds: [target.object_id],
    };
  }

  // 2. 「设为进行中 / 标记为已完成 / 改成取消」
  const statusCmd = /^(?:把状态改为|改状态为|状态改为|设为|设置为|标记为|标记成|设成|改成|改为|变成)\s*(.+)/u.exec(text);
  if (statusCmd) {
    const next = resolveTodoStatusWord(statusCmd[1]);
    if (next) {
      const current = normalizeTodoStatus(target.payload.status);
      if (current !== next) {
        await applyTodoStatus(ctx, target, next);
      }
      return {
        handled: true,
        message: `已把「${target.payload.title}」设为${TODO_STATUS_LABELS[next]}`,
        updatedIds: [target.object_id],
      };
    }
  }

  // 3. 「加子任务 买牛奶」
  const subtask = SUBTASK_RE.exec(text);
  if (subtask) {
    const existing = Array.isArray(target.payload.subtasks)
      ? (target.payload.subtasks as Array<Record<string, unknown>>)
      : [];
    const item = { id: `sub_${Date.now().toString(36)}`, text: subtask[1].trim(), done: false };
    await ctx.patchObject(target, 'payload.subtasks', [...existing, item]);
    return {
      handled: true,
      message: `已为「${target.payload.title}」添加子任务「${item.text}」`,
      updatedIds: [target.object_id],
    };
  }

  // 4. 「追加备注 带上充电器」
  const note = NOTE_RE.exec(text);
  if (note) {
    const existing = typeof target.payload.notes === 'string' ? target.payload.notes.trimEnd() : '';
    const merged = existing ? `${existing}\n\n${note[1].trim()}` : note[1].trim();
    await ctx.patchObject(target, 'payload.notes', merged);
    return {
      handled: true,
      message: `已追加备注到「${target.payload.title}」`,
      updatedIds: [target.object_id],
    };
  }

  return { handled: false };
}

/**
 * Registers both todo scope handlers once at module load.
 *
 * Module-load registration (explicitly allowed by the contract) is required
 * because the todo detail page replaces the list view in its keep-alive pane —
 * a view-mount registration would be unregistered exactly when the object-scope
 * handler is needed. The registry stores one handler per key (`Map.set`), so
 * re-imports / HMR simply replace the entry instead of leaking duplicates.
 */
registerScopeActionHandler(`type:${SPEC_URNS.TODO}`, handleTodoTypeScope);
registerScopeActionHandler(`object:${SPEC_URNS.TODO}`, handleTodoObjectScope);
