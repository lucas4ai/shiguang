/**
 * Bill (账单) scope-command handlers for the bottom `ScopeComposer`.
 *
 * Registered keys:
 * - `type:urn:shiguang:object:bill:1`   → 「新建账单 <名称> <金额> 每月X号」「把 <名称> 标记已付」
 * - `object:urn:shiguang:object:bill:1` → 「标记已付」「改金额为 X」「到期后提醒续费 / 提前 N 天提醒 / 取消提醒」
 *
 * Every write goes through the shared ScopeActionContext primitives so App.tsx
 * stays the single writer. Unmatched text returns `{ handled: false }`.
 */
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import {
  registerScopeActionHandler,
  type ScopeActionContext,
  type ScopeActionResult,
} from '../../components/shared';
import { getObjectTitle } from '../../utils/format';
import { formatReminderLocal, nextMonthlyDue, planBillReminder } from './billingCycle';
import {
  billAmountOf,
  buildBillPaidPatch,
  buildQuickBillPayload,
  formatMoney,
  fuzzyMatchBillTitle,
  fuzzyMatchBillTitles,
} from './billUtils';

const BILL_URN = SPEC_URNS.BILL;
const TAIL = String.raw`[。.!！？?]*`;

const CJK_DAY: Record<string, number> = {
  一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10,
};

function parseDayNumber(raw: string): number | null {
  if (/^\d+$/.test(raw)) {
    const n = Number.parseInt(raw, 10);
    return n >= 1 && n <= 31 ? n : null;
  }
  if (raw.length === 1) return CJK_DAY[raw] ?? null;
  const m = /^(一|二|两|三)?十(一|二|三|四|五|六|七|八|九)?$/.exec(raw);
  if (!m) return null;
  const tens = m[1] ? CJK_DAY[m[1]] : 1;
  const ones = m[2] ? CJK_DAY[m[2]] : 0;
  const n = tens * 10 + ones;
  return n >= 1 && n <= 31 ? n : null;
}

function parseAmount(raw: string): number | null {
  const n = Number(raw.replace(/,/g, ''));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** 解析「早上 8 点 / 09:30 / 20点」这类显式时刻；没提到返回 null。 */
function parseExplicitTime(text: string): { hour: number; minute: number } | null {
  const colon = /(\d{1,2})\s*[:：]\s*(\d{2})/.exec(text);
  if (colon) {
    const hour = Number.parseInt(colon[1], 10);
    const minute = Number.parseInt(colon[2], 10);
    if (hour <= 23 && minute <= 59) {
      return { hour, minute };
    }
  }
  const hourMatch =
    /(凌晨|早上|上午|中午|下午|傍晚|晚上|今晚)?\s*([0-9一二两三四五六七八九十]{1,3})\s*[点时時](?:\s*(半|[0-9一-九]{1,3}\s*分?))?/.exec(
      text
    );
  if (!hourMatch) return null;
  const raw = hourMatch[2];
  let hour: number | null = null;
  if (/^\d+$/.test(raw)) hour = Number.parseInt(raw, 10);
  else hour = parseDayNumber(raw);
  if (hour === null || hour > 23) return null;
  const period = hourMatch[1];
  if (period === '下午' || period === '傍晚' || period === '晚上' || period === '今晚') {
    hour = hour < 12 ? hour + 12 : hour;
  }
  const minuteRaw = hourMatch[3]?.trim() ?? '';
  let minute = 0;
  if (minuteRaw) {
    if (minuteRaw === '半') {
      minute = 30;
    } else {
      const digits = minuteRaw.replace(/分/g, '').trim();
      const parsed = /^\d+$/.test(digits) ? Number.parseInt(digits, 10) : parseDayNumber(digits);
      if (parsed !== null && parsed >= 0 && parsed <= 59) minute = parsed;
    }
  }
  return { hour, minute };
}

/** 解析「提前 3 天 / 前 3 天」这类提前量；没提到返回 0。 */
function parseDaysBefore(text: string): number {
  const m = /(?:提前|前)\s*([0-9]{1,3}|[一二两三四五六七八九十]{1,3})\s*天/.exec(text);
  if (!m) return 0;
  const n = /^\d+$/.test(m[1]) ? Number.parseInt(m[1], 10) : parseDayNumber(m[1]);
  if (n === null || n < 0 || n > 60) return 0;
  return n;
}

/** 提醒是否要求清空。 */
function isCancelReminderText(text: string): boolean {
  return /(?:取消|清除|删除|关掉|关闭|不要)\s*(?:到期|续费)?\s*提醒|(?:移除|删掉)提醒/.test(text);
}

/**
 * 是否在说「取消订阅 / 不再续费」。
 * 覆盖「取消订阅」「退订」「不续费了」以及「不再续费」「不自动续费」「到期不续费」
 * 「到期后不再续费」「以后不续费」「停掉自动续费」「关闭自动续费」等表达。
 * 带「提醒」的句子一律不走此分支（留给提醒分支：设置 / 取消提醒）。
 */
function isCancelSubscriptionText(text: string): boolean {
  if (/提醒/u.test(text)) return false;
  const patterns: RegExp[] = [
    // 取消/退订/终止/停掉/关闭 +（自动）续费/订阅/会员
    /(?:取消|退订|终止|停止|停掉|关掉|关闭|干掉|撤掉)(?:掉)?\s*(?:这个|该|当前|本)?\s*(?:自动)?\s*(?:续费|续订|自动续订|订阅|会员)/u,
    // （自动）续费/订阅/会员 + 取消/终止/关闭/不再/不续…（如「把这个自动续费关掉」）
    /(?:自动)?(?:续费|续订|自动续订|订阅|会员)[^，。,.!！?？]{0,8}?(?:取消|退订|终止|停止|停掉|关掉|关闭|不再|不续|不自动)/u,
    // 不再续费 / 不自动续费 / 到期不续费 / 以后不续费 / 不续了
    /(?:不再|不|别|无需|不用|不需要)\s*(?:自动)?\s*(?:续费|续订|订阅|续下去|续了)/u,
    // 裸开头：取消 / 退订 / 终止订阅 / 不续了
    /^(?:取消|退订|终止订阅|不续费|不续了)/u,
  ];
  return patterns.some((re) => re.test(text));
}

/** 提醒是否要求设置。 */
function isSetReminderText(text: string): boolean {
  if (/(?:设置|设定|设个|加个|添加|定个|开个|建个)\s*(?:一个|个)?\s*提醒/.test(text)) return true;
  if (/(?:提醒我|叫我|提示我)/.test(text)) return true;
  if (/提醒|提示/.test(text) && /(?:到期|续费|扣款|扣费|付费|付款)/.test(text)) return true;
  if (/到(?:期|点)(?:后|时)?\s*(?:提醒|提示|通知)/.test(text)) return true;
  // 「提醒时间 2027-01-20 09:00」这类直接给提醒时刻的说法
  if (/(?:提醒|提示)\s*(?:时间|时刻)/.test(text)) return true;
  return /(?:提前\s*[0-9一二两三四五六七八九十]{1,3}\s*天).*(?:提醒|提示)/.test(text);
}

export type BillReminderCommand =
  | { cancel: true }
  | { cancel: false; daysBefore: number; atTime: { hour: number; minute: number } | null };

/**
 * 「提醒」类说法归一：到期后提醒续费 / 到期提醒 / 提前 N 天提醒 / 设置提醒 / 取消提醒。
 * 非提醒类文本返回 null。
 */
export function parseBillReminderCommand(text: string): BillReminderCommand | null {
  if (isCancelReminderText(text)) return { cancel: true };
  if (!isSetReminderText(text)) return null;
  return { cancel: false, daysBefore: parseDaysBefore(text), atTime: parseExplicitTime(text) };
}

/**
 * Applies「标记已付」as ONE atomic batch (ADR-005 定稿 §1.4): the next due
 * date is anchored on the previous `due_at` and the changed fields
 * (status + due_at) land in a single read/write/refresh cycle instead
 * of three interleaved single-field patches.
 */
export async function applyBillMarkPaid(
  ctx: ScopeActionContext,
  obj: ShiguangObject,
  now: Date = new Date()
): Promise<ScopeActionResult> {
  const title = getObjectTitle(obj);
  const patch = buildBillPaidPatch(obj, now);
  await ctx.patchObjectFields(obj, {
    due_at: patch.due_at,
    status: patch.status,
  });
  const dueText = patch.due_at
    ? `，下次扣款日 ${patch.due_at}`
    : '（一次性账单，无下次扣款）';
  return {
    handled: true,
    message: `已将「${title}」标记已付${dueText}。`,
    updatedIds: [obj.object_id],
  };
}

/** Type-page scope: create bills / mark a named bill paid. */
export async function handleBillTypeCommand(
  ctx: ScopeActionContext,
  now: Date = new Date()
): Promise<ScopeActionResult | void> {
  if (ctx.scope.kind !== 'type' || ctx.scope.specUrn !== BILL_URN) return { handled: false };
  const text = ctx.text.trim();
  if (!text) return { handled: false };

  // 1. 「新建账单 <名称> <金额> 每月X号」
  const createMatch =
    /^(?:新建|创建|添加|新增)\s*(?:一个|一条)?\s*(?:账单|bill)\s*[：:，,、]?\s*(.+?)\s+(\d[\d,]*(?:\.\d+)?)\s*(?:元|块|rmb|cny)?\s*(?:[，,。；;]?\s*每(?:个)?月\s*([0-9一二两三四五六七八九十]{1,3})\s*[号日])?\s*[。.!！？?]*$/iu.exec(
      text
    );
  if (createMatch) {
    const title = createMatch[1].trim();
    const amount = parseAmount(createMatch[2]);
    if (!title || amount === null) return { handled: false };
    const dayRaw = createMatch[3];
    let billing_cycle: 'one_time' | 'monthly' = 'one_time';
    let due_at: string | null = null;
    if (dayRaw) {
      const day = parseDayNumber(dayRaw);
      if (day === null) return { handled: false };
      billing_cycle = 'monthly';
      // 无时区 YYYY-MM-DD（ADR-005 定稿 §1.2）。
      due_at = nextMonthlyDue(day, new Date());
    }
    const payload = {
      ...buildQuickBillPayload(title, amount),
      billing_cycle,
      due_at,
    };
    const created = await ctx.createObject(BILL_URN, payload);
    const cycleText =
      billing_cycle === 'monthly'
        ? `，每月 ${parseDayNumber(dayRaw!) } 号扣款`
        : '，一次性';
    return {
      handled: true,
      message: `已新建账单「${title}」${formatMoney(amount)}${cycleText}。`,
      createdIds: [created.object_id],
    };
  }

  // 2. 「把 <名称> 标记已付」/批量「把两条 <名称> 都标记为已付」「把所有未付账单标记为已付」
  if (/(?:标记为?|标为|设为)\s*(?:已付(?:款)?|已支付)\s*[。.!！？?]*$/u.test(text)) {
    const bills = ctx.objects.filter((o) => o.spec_urn === BILL_URN && !o.deleted_at);
    const batch =
      /(?:所有|全部|都|这两条|两条|几条|所有这些)/.test(text) || /未付|未支付/.test(text);
    let targets: ShiguangObject[] = [];
    if (/^(?:把|将)?\s*(?:所有|全部|所有未付|全部未付|未付的?)\s*(?:未付|未支付)?\s*账单?\s*(?:都)?\s*(?:标记为?|标为|设为)\s*(?:已付(?:款)?|已支付)/u.test(text)) {
      targets = bills.filter((b) => b.payload.status !== 'paid' && b.payload.status !== 'cancelled');
    } else {
      const quoted = /^(?:把|将)?\s*[「『"'《]?(.+?)[」』"'》]?\s*(?:都|全部|全)?\s*(?:标记为?|标为|设为)\s*(?:已付(?:款)?|已支付)\s*[。.!！？?]*$/u.exec(text);
      const rawTitle = (quoted?.[1] ?? '').trim();
      if (!rawTitle) return { handled: false };
      const cleaned = rawTitle
        .replace(/^(?:这|那)?(?:两|三|几|\d+)?条?\s*(?:重复的?)?\s*/u, '')
        .trim();
      const matched = batch
        ? fuzzyMatchBillTitles(bills, cleaned || rawTitle)
        : (() => {
            const one = fuzzyMatchBillTitle(bills, rawTitle);
            return one ? [one] : [];
          })();
      targets = matched;
    }
    // 无目标时不落到 AI（QA 观察：空库说「把所有未付账单标记为已付」会走 triage，
    // 端点抖动时弹 503）。命令意图已明确，直接给确定性提示。
    if (targets.length === 0) {
      return { handled: true, message: '没有未付账单需要标记。' };
    }
    if (targets.length === 1) {
      return applyBillMarkPaid(ctx, targets[0], now);
    }
    const summaries: string[] = [];
    for (const bill of targets) {
      await applyBillMarkPaid(ctx, bill, now);
      const patch = buildBillPaidPatch(bill, now);
      summaries.push(
        `「${getObjectTitle(bill)}」${patch.due_at ? `→ ${patch.due_at}` : '（一次性）'}`
      );
    }
    return {
      handled: true,
      message: `已将 ${targets.length} 条账单标记已付：${summaries.join('；')}。`,
      updatedIds: targets.map((b) => b.object_id),
    };
  }

  return { handled: false };
}

/** Object-detail scope: mark paid / change amount. */
export async function handleBillObjectCommand(
  ctx: ScopeActionContext,
  now: Date = new Date()
): Promise<ScopeActionResult | void> {
  if (ctx.scope.kind !== 'object') return { handled: false };
  const target = ctx.target;
  if (!target || target.spec_urn !== BILL_URN) return { handled: false };
  if (ctx.scope.specUrn && ctx.scope.specUrn !== BILL_URN) return { handled: false };
  const text = ctx.text.trim();
  if (!text) return { handled: false };

  // 1. 「标记已付」/「标记为已付」
  const paidRe = new RegExp(
    `^(?:(?:把它|将它)\\s*)?(?:标记为?|标为|设为)?\\s*(?:已付(?:款)?|已支付)\\s*${TAIL}$`,
    'u'
  );
  if (paidRe.test(text)) {
    return applyBillMarkPaid(ctx, target, now);
  }

  // 2. 「改金额为 X」/「金额改为 X」/「把金额改成 X」
  const amountMatch =
    /^(?:(?:把|将)?\s*(?:改|修改|调整|设置)?\s*)?(?:金额|amount)\s*(?:改为|改成|设为|设置为|为|到)?\s*[¥￥]?\s*(\d[\d,]*(?:\.\d+)?)\s*(?:元)?\s*[。.!！？?]*$/iu.exec(
      text
    );
  if (amountMatch) {
    const amount = parseAmount(amountMatch[1]);
    if (amount === null) return { handled: false };
    // 与「标记已付」一致走单次原子 batch 写（ADR-005 定稿 §1.4）。
    await ctx.patchObjectFields(target, { amount });
    return {
      handled: true,
      message: `已将「${getObjectTitle(target)}」金额从 ${formatMoney(billAmountOf(target))} 改为 ${formatMoney(amount)}。`,
      updatedIds: [target.object_id],
    };
  }

  // 3. 「到期后提醒续费」/「提前 3 天提醒我」/「设置提醒」/「取消提醒」
  const reminderCommand = parseBillReminderCommand(text);
  if (reminderCommand) {
    const title = getObjectTitle(target);
    if (reminderCommand.cancel) {
      await ctx.patchObjectFields(target, { reminder_at: null });
      return {
        handled: true,
        message: `已取消「${title}」的续费提醒。`,
        updatedIds: [target.object_id],
      };
    }
    const existingReminder =
      typeof target.payload.reminder_at === 'string' && target.payload.reminder_at
        ? target.payload.reminder_at
        : null;
    // 用户显式给出日期/时刻（「设置提醒 2027-01-19 20:30」）时，用户说的那个日期优先；
    // 否则从 due_at 派生（到期当天 09:00 或提前 N 天）；两者都没有就不瞎猜，提示先设扣款日。
    const explicitDay = /(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})/.exec(text);
    const plan = explicitDay
      ? planBillReminder(
          `${explicitDay[1]}-${explicitDay[2].padStart(2, '0')}-${explicitDay[3].padStart(2, '0')}`,
          { atTime: reminderCommand.atTime ?? undefined }
        )
      : planBillReminder(target.payload.due_at, {
          daysBefore: reminderCommand.daysBefore,
          atTime: reminderCommand.atTime ?? undefined,
        });
    if (!plan) {
      const current = existingReminder ? `（当前提醒：${formatReminderLocal(existingReminder)}）` : '';
      return {
        handled: true,
        message: `「${title}」还没有下次扣款日，无法据此推算提醒时间${current}。请先设置下次扣款日，或直接说「提醒时间 2027-01-20 09:00」。`,
      };
    }
    await ctx.patchObjectFields(target, { reminder_at: plan.reminderAt });
    return {
      handled: true,
      message: `已为「${title}」设置提醒：${plan.localText}`,
      updatedIds: [target.object_id],
    };
  }

  // 4. 「取消订阅」/「不续费了」/「不再续费」/「关闭自动续费」/「退订」
  //    → status=cancelled, auto_renew=false, reminder=null
  if (isCancelSubscriptionText(text)) {
    if (target.payload.status === 'cancelled') {
      return {
        handled: true,
        message: `「${getObjectTitle(target)}」已经是已取消状态。`,
        updatedIds: [],
      };
    }
    await ctx.patchObjectFields(target, {
      status: 'cancelled',
      auto_renew: false,
      reminder_at: null,
    });
    return {
      handled: true,
      message: `已将「${getObjectTitle(target)}」标记为已取消（自动续费关闭、提醒清空）。`,
      updatedIds: [target.object_id],
    };
  }

  return { handled: false };
}

registerScopeActionHandler(`type:${BILL_URN}`, handleBillTypeCommand);
registerScopeActionHandler(`object:${BILL_URN}`, handleBillObjectCommand);

export const billScopeHandlers = {
  handleBillTypeCommand,
  handleBillObjectCommand,
  applyBillMarkPaid,
};
