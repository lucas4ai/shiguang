/**
 * Bill (账单) scope-command handlers for the bottom `ScopeComposer`.
 *
 * Registered keys:
 * - `type:urn:shiguang:object:bill:1`   → 「新建账单 <名称> <金额> 每月X号」「把 <名称> 标记已付」
 * - `object:urn:shiguang:object:bill:1` → 「标记已付」「改金额为 X」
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
import { nextMonthlyDue } from './billingCycle';
import {
  billAmountOf,
  buildBillPaidPatch,
  buildQuickBillPayload,
  formatMoney,
  fuzzyMatchBillTitle,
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

/**
 * Applies「标记已付」as ONE atomic batch (ADR-005 定稿 §1.4): the next due
 * date is anchored on the previous `next_due_at` and the changed fields
 * (status + next_due_at) land in a single read/write/refresh cycle instead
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
    next_due_at: patch.next_due_at,
    status: patch.status,
  });
  const dueText = patch.next_due_at
    ? `，下次扣款日 ${patch.next_due_at}`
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
    let next_due_at: string | null = null;
    if (dayRaw) {
      const day = parseDayNumber(dayRaw);
      if (day === null) return { handled: false };
      billing_cycle = 'monthly';
      // 无时区 YYYY-MM-DD（ADR-005 定稿 §1.2）。
      next_due_at = nextMonthlyDue(day, new Date());
    }
    const payload = {
      ...buildQuickBillPayload(title, amount),
      billing_cycle,
      next_due_at,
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

  // 2. 「把 <名称> 标记已付」
  const paidMatch = new RegExp(
    `^(?:把|将)?\\s*[「『"'《]?(.+?)[」』"'》]?\\s*(?:标记为?|标为|设为)\\s*(?:已付(?:款)?|已支付)\\s*${TAIL}$`,
    'u'
  ).exec(text);
  if (paidMatch) {
    const bills = ctx.objects.filter((o) => o.spec_urn === BILL_URN && !o.deleted_at);
    const obj = fuzzyMatchBillTitle(bills, paidMatch[1]);
    if (!obj) return { handled: false };
    return applyBillMarkPaid(ctx, obj, now);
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

  return { handled: false };
}

registerScopeActionHandler(`type:${BILL_URN}`, handleBillTypeCommand);
registerScopeActionHandler(`object:${BILL_URN}`, handleBillObjectCommand);

export const billScopeHandlers = {
  handleBillTypeCommand,
  handleBillObjectCommand,
  applyBillMarkPaid,
};
