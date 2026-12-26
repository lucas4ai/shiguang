/**
 * Event (日程) object-scope deterministic commands for the bottom ScopeComposer:
 * 「标记完成」「开始 / 进行中」「标记为已安排」「取消这条日程」。
 */
import { SPEC_URNS } from '@shiguang/core';
import {
  registerScopeActionHandler,
  type ScopeActionContext,
  type ScopeActionResult,
} from '../../components/shared';
import { getObjectTitle } from '../../utils/format';
import { parseNaturalWhen, formatWhenForMessage } from '../todo/todoDates';

const EVENT_URN = SPEC_URNS.EVENT;
const TAIL = /[。.!！?？\s]+$/u;

function normalize(text: string): string {
  return text.trim().replace(TAIL, '').trim();
}

const DONE_RE =
  /^(?:(?:把|将)\s*)?(?:这(?:条|个)?\s*)?(?:日程|事件)?\s*(?:标记(?:为)?|标为|设为|改为|改成)?\s*(?:已完成|完成)$/u;
const DONE_PREFIX_RE = /^完成(?:这(?:条|个))?(?:日程|事件)?$/u;
const CANCEL_RE =
  /^(?:(?:把|将)\s*)?(?:这(?:条|个)?\s*)?(?:日程|事件)?\s*(?:标记(?:为)?|标为|设为|改为|改成)?\s*(?:已取消|取消掉了?|取消)$/u;
const CANCEL_PREFIX_RE = /^(?:取消|取消掉|作废)(?:这(?:条|个))?(?:日程|事件)?$/u;
const START_RE =
  /^(?:(?:把|将)\s*)?(?:这(?:条|个)?\s*)?(?:日程|事件)?\s*(?:标记(?:为)?|标为|设为|改为|改成)?\s*(?:进行中|开始)$/u;
const START_PREFIX_RE = /^(?:开始|启动)(?:这(?:条|个))?(?:日程|事件)?$/u;
const SCHEDULED_RE =
  /^(?:(?:把|将)\s*)?(?:这(?:条|个)?\s*)?(?:日程|事件)?\s*(?:标记(?:为)?|标为|设为|改为|改成)?\s*(?:已安排|重新安排|待安排)$/u;

export async function handleEventObjectCommand(
  ctx: ScopeActionContext
): Promise<ScopeActionResult | void> {
  if (ctx.scope.kind !== 'object') return { handled: false };
  const target = ctx.target;
  if (!target || target.spec_urn !== EVENT_URN) return { handled: false };
  if (ctx.scope.specUrn && ctx.scope.specUrn !== EVENT_URN) return { handled: false };
  const text = normalize(ctx.text);
  if (!text) return { handled: false };

  const title = getObjectTitle(target);

  if (DONE_RE.test(text) || DONE_PREFIX_RE.test(text)) {
    if (target.payload.status === 'done') {
      return { handled: true, message: `「${title}」已经是已完成状态。`, updatedIds: [] };
    }
    await ctx.patchObjectFields(target, { status: 'done' });
    return {
      handled: true,
      message: `已将日程「${title}」标记为已完成。`,
      updatedIds: [target.object_id],
    };
  }

  if (CANCEL_RE.test(text) || CANCEL_PREFIX_RE.test(text)) {
    if (target.payload.status === 'cancelled') {
      return { handled: true, message: `「${title}」已经是已取消状态。`, updatedIds: [] };
    }
    await ctx.patchObjectFields(target, { status: 'cancelled' });
    return {
      handled: true,
      message: `已取消日程「${title}」。`,
      updatedIds: [target.object_id],
    };
  }

  if (START_RE.test(text) || START_PREFIX_RE.test(text)) {
    await ctx.patchObjectFields(target, { status: 'in_progress' });
    return {
      handled: true,
      message: `已将日程「${title}」标记为进行中。`,
      updatedIds: [target.object_id],
    };
  }

  if (SCHEDULED_RE.test(text)) {
    await ctx.patchObjectFields(target, { status: 'scheduled' });
    return {
      handled: true,
      message: `已将日程「${title}」恢复为已安排。`,
      updatedIds: [target.object_id],
    };
  }

  return { handled: false };
}

/** Type-page deterministic create: 「新建日程 明天下午3点 评审会」/「新建 明天 14:00-16:00 评审会」。 */
export async function handleEventTypeCommand(
  ctx: ScopeActionContext,
  now: Date = new Date()
): Promise<ScopeActionResult | void> {
  if (ctx.scope.kind !== 'type' || ctx.scope.specUrn !== EVENT_URN) return { handled: false };
  const text = ctx.text.trim();
  if (!text) return { handled: false };

  const createMatch =
    /^(?:新建|创建|添加|新增)\s*(?:一个|一场)?\s*(?:日程|事件|会议)\s*[：:、，,]?\s*([\s\S]+)$/u.exec(
      text
    );
  if (!createMatch) return { handled: false };
  const remainder = createMatch[1].trim();
  if (!remainder) return { handled: false };

  // 先解析时间词，剩余部分即标题（splitWhenFromText 会吃掉「明天下午3点」等说法）。
  const parsed = parseNaturalWhen(remainder, now);
  let title = remainder;
  let start: Date | null = null;
  let hasTime = false;
  if (parsed) {
    start = parsed.date;
    hasTime = parsed.hasTime;
    title = remainder;
    for (const fragment of parsed.consumed) title = title.replace(fragment, ' ');
    title = title.replace(/^[，。、,.\s]+|[，。、,.\s]+$/g, '').replace(/\s{2,}/g, ' ').trim();
  }
  if (!title) return { handled: false };

  // 无钟点 → 全天事件（start 当地 00:00，end 次日 00:00；schema: 区间 [start,end)）。
  const startIso = start ? start.toISOString() : null;
  const endIso = start
    ? hasTime
      ? new Date(start.getTime() + 60 * 60 * 1000).toISOString()
      : new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1).toISOString()
    : null;
  const allDay = Boolean(start) && !hasTime;

  const created = await ctx.createObject(EVENT_URN, {
    title,
    content: '',
    status: 'scheduled',
    priority: 'normal',
    start_at: startIso,
    end_at: endIso,
    all_day: allDay,
    location: '',
    reminder_at: null,
    recurrence: null,
    captured_at: now.toISOString(),
    reviewed_at: null,
    key_points: [],
    media_refs: [],
  });
  const whenText = start
    ? `，安排在 ${formatWhenForMessage(start, now, hasTime)}${allDay ? '（全天）' : '，默认 1 小时'}`
    : '，时间待定（可在详情页补上起止时间）';
  return {
    handled: true,
    message: `已新建日程「${title}」${whenText}。`,
    createdIds: [created.object_id],
  };
}

registerScopeActionHandler(`object:${EVENT_URN}`, handleEventObjectCommand);
registerScopeActionHandler(`type:${EVENT_URN}`, handleEventTypeCommand);

export const eventScopeHandlers = { handleEventObjectCommand, handleEventTypeCommand };
