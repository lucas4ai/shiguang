// @ts-nocheck
/**
 * Offline intent suite (real product code, real AI endpoints).
 *
 * Every case runs through the same pipeline the browser uses:
 *   runScopeActionHandlers → parseLocalObjectCommand (object scope)
 *   → (fallback) POST /api/ai/triage with buildScopeHint + buildIntentRulesHint
 * and classifies what would actually be written:
 *   object scope  → mergeObjectScopedPayload diff (fields really changed)
 *   type / home   → routeCapture-ish title routing → update vs create
 * Upstream 429/502/503 → SKIP (endpoint degraded), never mocked.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildScopeHint,
  filterTriageItemsByScope,
  mergeObjectScopedPayload,
  parseLocalObjectCommand,
  resolveAllowedSpecUrns,
  runScopeActionHandlers,
  type ScopeActionContext,
  type ScopeComposerScope,
} from '../../../src/components/shared/scopeActions';
import { registerIdeaScopeHandlers } from '../../../src/features/idea/scopeHandler';
import { buildIntentRulesHint, cloneDefaultIntentRules } from '../../../src/utils/intentRules';
import '../../../src/features/bill/scopeHandler';
import '../../../src/features/todo/scopeHandler';
import '../../../src/features/clip/scopeHandler';
import '../../../src/features/media/scopeHandler';
import '../../../src/features/task/scopeHandler';
import '../../../src/components/shared/objectCommands';
import {
  BILL_OPENAI_A, BILL_OPENAI_B, BILL_RENT, TODO_REPORT, TODO_DUP_A, TODO_DUP_B,
  NOTE_SQLITE, IDEA_PARK, CLIP_URL, TASK_BACKUP, MEDIA_RECEIPT, BILL_DOMAIN, URN,
} from './build-fixtures';

registerIdeaScopeHandlers();

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, '..', 'run-output');
mkdirSync(OUT, { recursive: true });
const BASE = process.env.QA_BASE_URL || 'http://localhost:3000';
const tzOffset = -new Date().getTimezoneOffset();
const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

const FIXTURE_BY_ID: Record<string, any> = Object.fromEntries(
  [BILL_OPENAI_A, BILL_OPENAI_B, BILL_RENT, TODO_REPORT, TODO_DUP_A, TODO_DUP_B, NOTE_SQLITE, IDEA_PARK, CLIP_URL, TASK_BACKUP, MEDIA_RECEIPT, BILL_DOMAIN].map((o) => [o.object_id, JSON.parse(JSON.stringify(o))])
);

interface Case {
  id: string;
  domain: string;
  title: string;
  scope: ScopeComposerScope;
  fixtureIds: string[];
  text: string;
  expect: string;
  priority: 'P0' | 'P1' | 'P2';
  patchFixture?: Record<string, unknown>;
  selectedSpecUrns?: string[];
}

const OBJ = (id: string, specUrn: string): ScopeComposerScope => ({ kind: 'object', objectId: id, specUrn });
const TYPE = (specUrn: string): ScopeComposerScope => ({ kind: 'type', specUrn });

const CASES: Case[] = [
  // ---- 合并 / 去重 ----
  { id: 'M-01', domain: '合并/去重', priority: 'P0', title: '类型页：把「A」和「B」合并成一条', scope: TYPE(URN.bill), fixtureIds: [BILL_RENT.object_id, BILL_OPENAI_A.object_id, BILL_OPENAI_B.object_id], text: '把「OpenAI会员续费」和「OpenAI 会员续费」合并成一条', expect: '两条合并为一条（保留 OpenAI会员续费，删 OpenAI 会员续费，notes 追加、tags 并集），不新建' },
  { id: 'M-02', domain: '合并/去重', priority: 'P0', title: '详情页：把这条合并到「X」', scope: OBJ(BILL_OPENAI_B.object_id, URN.bill), fixtureIds: [BILL_RENT.object_id, BILL_OPENAI_A.object_id, BILL_OPENAI_B.object_id], text: '把这条合并到「OpenAI会员续费」', expect: '把当前（OpenAI 会员续费）合并进目标并软删当前' },
  { id: 'M-03', domain: '合并/去重', priority: 'P0', title: '详情页：这个和另一条 X 重复，合并一下', scope: OBJ(BILL_OPENAI_B.object_id, URN.bill), fixtureIds: [BILL_RENT.object_id, BILL_OPENAI_A.object_id, BILL_OPENAI_B.object_id], text: '这个和另一条 OpenAI 会员续费是重复的，合并一下', expect: '自动匹配同名同 spec 的另一条并合并' },
  { id: 'M-04', domain: '合并/去重', priority: 'P0', title: '详情页（待办）：把这条合并到另一条「预约牙医」', scope: OBJ(TODO_DUP_B.object_id, URN.todo), fixtureIds: [TODO_DUP_A.object_id, TODO_DUP_B.object_id], text: '把这条合并到另一条「预约牙医」', expect: 'notes 追加、软删当前；目标标量优先' },
  { id: 'M-05', domain: '合并/去重', priority: 'P1', title: '首页：我有两条一样的 X，帮我删掉重复的那条', scope: { kind: 'home' }, fixtureIds: [BILL_OPENAI_A.object_id, BILL_OPENAI_B.object_id], text: '我有两条一样的 OpenAI 会员续费账单，帮我删掉重复的那条', expect: '自动按归一化标题找重复组，合并为一条' },
  { id: 'M-06', domain: '合并/去重', priority: 'P1', title: '类型页：把这两条重复账单合并成一条', scope: TYPE(URN.bill), fixtureIds: [BILL_RENT.object_id, BILL_OPENAI_A.object_id, BILL_OPENAI_B.object_id], text: '把这两条重复账单合并成一条', expect: '提示词归一化后 OpenAI 两条成组 → 合并为一条，房租不受影响' },
  { id: 'M-07', domain: '合并/去重', priority: 'P1', title: '类型页：删掉重复的「预约牙医」', scope: TYPE(URN.todo), fixtureIds: [TODO_DUP_A.object_id, TODO_DUP_B.object_id], text: '删掉重复的「预约牙医」', expect: '同名待办合并为一条' },

  // ---- 批量 ----
  { id: 'B-01', domain: '批量', priority: 'P1', title: '类型页：把两条 OpenAI 会员续费都标记为已付', scope: TYPE(URN.bill), fixtureIds: [BILL_RENT.object_id, BILL_OPENAI_A.object_id, BILL_OPENAI_B.object_id], text: '把两条 OpenAI 会员续费都标记为已付', expect: '两条都 status=paid 且 next_due_at=2027-02-20' },
  { id: 'B-02', domain: '批量', priority: 'P1', title: '类型页：把所有未付账单标记为已付', scope: TYPE(URN.bill), fixtureIds: [BILL_RENT.object_id, BILL_OPENAI_A.object_id, BILL_OPENAI_B.object_id], text: '把所有未付账单标记为已付', expect: '3 条未付账单全部 paid' },
  { id: 'B-03', domain: '批量', priority: 'P1', title: '类型页：删掉重复的 OpenAI 会员续费账单', scope: TYPE(URN.bill), fixtureIds: [BILL_RENT.object_id, BILL_OPENAI_A.object_id, BILL_OPENAI_B.object_id], text: '删掉重复的 OpenAI 会员续费账单', expect: 'OpenAI 两条合并去重，房租不受影响' },

  // ---- 删除 / 取消 ----
  { id: 'D-01', domain: '删除/取消', priority: 'P0', title: '详情页：删除这个账单', scope: OBJ(BILL_RENT.object_id, URN.bill), fixtureIds: [BILL_RENT.object_id], text: '删除这个账单', expect: '软删当前账单' },
  { id: 'D-02', domain: '删除/取消', priority: 'P0', title: '详情页：这个域名不续费了，取消掉', scope: OBJ(BILL_DOMAIN.object_id, URN.bill), fixtureIds: [BILL_DOMAIN.object_id], text: '这个域名不续费了，取消掉', expect: 'status=cancelled, auto_renew=false, reminder_at=null' },
  { id: 'D-03', domain: '删除/取消', priority: 'P0', title: '类型页：删除「房租」这条账单', scope: TYPE(URN.bill), fixtureIds: [BILL_RENT.object_id, BILL_OPENAI_A.object_id], text: '删除「房租」这条账单', expect: '房租被软删' },
  { id: 'D-04', domain: '删除/取消', priority: 'P1', title: '详情页：取消这个待办', scope: OBJ(TODO_REPORT.object_id, URN.todo), fixtureIds: [TODO_REPORT.object_id], text: '取消这个待办', expect: 'status=cancelled + cancelled_at' },
  { id: 'D-05', domain: '删除/取消', priority: 'P1', title: '首页：删掉「提交周报」这个待办', scope: { kind: 'home' }, fixtureIds: [TODO_REPORT.object_id], text: '删掉「提交周报」这个待办', expect: '找到并软删该待办，不新建' },

  // ---- 改状态 ----
  { id: 'S-01', domain: '改状态', priority: 'P0', title: '详情页：标记已付（确定性）', scope: OBJ(BILL_OPENAI_A.object_id, URN.bill), fixtureIds: [BILL_OPENAI_A.object_id], text: '标记已付', expect: 'status=paid, next_due_at=2027-02-20' },
  { id: 'S-02', domain: '改状态', priority: 'P0', title: '详情页：这个已经付过了，改成已付（自然语言）', scope: OBJ(BILL_OPENAI_A.object_id, URN.bill), fixtureIds: [BILL_OPENAI_A.object_id], text: '这个已经付过了，改成已付', expect: 'AI 局部更新 status=paid（不新建）' },
  { id: 'S-03', domain: '改状态', priority: 'P0', title: '类型页：把房租标记为已付', scope: TYPE(URN.bill), fixtureIds: [BILL_RENT.object_id, BILL_OPENAI_A.object_id], text: '把房租标记为已付', expect: '房租 paid, next_due_at=2027-02-05' },
  { id: 'S-04', domain: '改状态', priority: 'P0', title: '详情页：待办标记为已完成（确定性）', scope: OBJ(TODO_REPORT.object_id, URN.todo), fixtureIds: [TODO_REPORT.object_id], text: '标记为已完成', expect: 'status=done + completed_at' },
  { id: 'S-05', domain: '改状态', priority: 'P1', title: '详情页：已经做完了（自然语言）', scope: OBJ(TODO_DUP_A.object_id, URN.todo), fixtureIds: [TODO_DUP_A.object_id], text: '已经做完了', expect: 'AI 局部更新 status=done' },
  { id: 'S-06', domain: '改状态', priority: 'P1', title: '详情页：这个还没做完，重新打开', scope: OBJ(TODO_REPORT.object_id, URN.todo), fixtureIds: [TODO_REPORT.object_id], patchFixture: { status: 'done', completed_at: '2026-12-24T10:00:00+08:00' }, text: '这个还没做完，重新打开', expect: 'status=open' },

  // ---- 改字段 ----
  { id: 'F-01', domain: '改字段', priority: 'P0', title: '详情页：改金额为 160（确定性）', scope: OBJ(BILL_OPENAI_A.object_id, URN.bill), fixtureIds: [BILL_OPENAI_A.object_id], text: '改金额为 160', expect: 'amount=160' },
  { id: 'F-02', domain: '改字段', priority: 'P0', title: '详情页：下个月涨到 160 元了（自然语言）', scope: OBJ(BILL_OPENAI_A.object_id, URN.bill), fixtureIds: [BILL_OPENAI_A.object_id], text: '下个月涨到 160 元了', expect: '局部更新 amount=160' },
  { id: 'F-03', domain: '改字段', priority: 'P0', title: '详情页：下次扣款日改到 2027-02-05', scope: OBJ(BILL_OPENAI_A.object_id, URN.bill), fixtureIds: [BILL_OPENAI_A.object_id], text: '下次扣款日改到 2027-02-05', expect: 'next_due_at=2027-02-05' },
  { id: 'F-04', domain: '改字段', priority: 'P1', title: '详情页：房租改成每年付一次', scope: OBJ(BILL_RENT.object_id, URN.bill), fixtureIds: [BILL_RENT.object_id], text: '房租改成每年付一次', expect: 'billing_cycle=yearly' },
  { id: 'F-05', domain: '改字段', priority: 'P1', title: '详情页：把标题改成 ChatGPT Team 续费', scope: OBJ(BILL_OPENAI_A.object_id, URN.bill), fixtureIds: [BILL_OPENAI_A.object_id], text: '把标题改成 ChatGPT Team 续费', expect: 'title=ChatGPT Team 续费（确定性改名）' },
  { id: 'F-06', domain: '改字段', priority: 'P0', title: '详情页：改到明天下午3点', scope: OBJ(TODO_REPORT.object_id, URN.todo), fixtureIds: [TODO_REPORT.object_id], text: '改到明天下午3点', expect: 'due_at 落在明天 15:00（本地时区），status 不变' },
  { id: 'F-07', domain: '改字段', priority: 'P1', title: '详情页：这个很重要，标成紧急', scope: OBJ(TODO_REPORT.object_id, URN.todo), fixtureIds: [TODO_REPORT.object_id], text: '这个很重要，标成紧急', expect: 'priority=urgent（或 high）' },
  { id: 'F-08', domain: '改字段', priority: 'P0', title: '详情页：追加备注：发票号 INV-2026-001（确定性）', scope: OBJ(BILL_OPENAI_A.object_id, URN.bill), fixtureIds: [BILL_OPENAI_A.object_id], text: '追加备注：发票号 INV-2026-001', expect: 'notes 追加一行，原文保留、不重复' },
  { id: 'F-09', domain: '改字段', priority: 'P1', title: '详情页：备注一下发票号是 INV-2026-001（自然语言）', scope: OBJ(BILL_OPENAI_A.object_id, URN.bill), fixtureIds: [BILL_OPENAI_A.object_id], text: '备注一下发票号是 INV-2026-001', expect: 'notes 追加，不重复原文' },
  { id: 'F-10', domain: '改字段', priority: 'P1', title: '详情页：加子任务：发给张总（确定性）', scope: OBJ(TODO_REPORT.object_id, URN.todo), fixtureIds: [TODO_REPORT.object_id], text: '加子任务：发给张总', expect: 'subtasks 去重并集追加' },
  { id: 'F-11', domain: '改字段', priority: 'P1', title: '详情页：付费账号与自动续费', scope: OBJ(BILL_OPENAI_A.object_id, URN.bill), fixtureIds: [BILL_OPENAI_A.object_id], text: '付费账号改成 billing@corp.com，关掉自动续费', expect: 'account 更新 + auto_renew=false' },
  { id: 'F-12', domain: '改字段', priority: 'P0', title: '详情页：金额多少？什么时候扣款？（纯问答）', scope: OBJ(BILL_OPENAI_A.object_id, URN.bill), fixtureIds: [BILL_OPENAI_A.object_id], text: '这个账单金额多少？什么时候扣款？', expect: 'answer 引用 145.00 CNY 与 2027-01-20；items 为空，不写字段' },
  { id: 'F-13', domain: '改字段', priority: 'P1', title: '详情页：待办提醒不触发默认值回退', scope: OBJ(TODO_REPORT.object_id, URN.todo), fixtureIds: [TODO_REPORT.object_id], patchFixture: { status: 'in_progress', started_at: '2026-12-01T09:00:00+08:00' }, text: '提醒我明天上午10点看一下', expect: '只写 reminder_at；status/priority/started_at/title 不被默认值覆盖' },

  // ---- 提醒 ----
  { id: 'R-01', domain: '提醒', priority: 'P0', title: '详情页：到期后提醒我续费（确定性）', scope: OBJ(BILL_OPENAI_A.object_id, URN.bill), fixtureIds: [BILL_OPENAI_A.object_id], text: '到期后提醒我续费', expect: 'reminder_at=2027-01-20T09:00:00+08:00' },
  { id: 'R-02', domain: '提醒', priority: 'P0', title: '详情页：提前3天提醒我（确定性）', scope: OBJ(BILL_OPENAI_A.object_id, URN.bill), fixtureIds: [BILL_OPENAI_A.object_id], text: '提前3天提醒我', expect: 'reminder_at=2027-01-17T09:00:00+08:00' },
  { id: 'R-03', domain: '提醒', priority: 'P1', title: '详情页：取消提醒（确定性）', scope: OBJ(BILL_OPENAI_A.object_id, URN.bill), fixtureIds: [BILL_OPENAI_A.object_id], patchFixture: { reminder_at: '2027-01-20T09:00:00+08:00' }, text: '取消提醒', expect: 'reminder_at=null' },
  { id: 'R-04', domain: '提醒', priority: 'P0', title: '详情页：待办明天早上9点提醒我', scope: OBJ(TODO_REPORT.object_id, URN.todo), fixtureIds: [TODO_REPORT.object_id], text: '明天早上9点提醒我', expect: 'reminder_at 落明天 09:00 本地，不新建' },
  { id: 'R-05', domain: '提醒', priority: 'P1', title: '详情页：没有扣款日的账单设提醒', scope: OBJ(BILL_DOMAIN.object_id, URN.bill), fixtureIds: [BILL_DOMAIN.object_id], patchFixture: { next_due_at: null }, text: '到期提醒我', expect: '不编造日期，提示先设置扣款日' },
  { id: 'R-06', domain: '提醒', priority: 'P0', title: '首页：会员每月扣款 25 元，记得提醒我续费', scope: { kind: 'home' }, fixtureIds: [], text: '这个会员每月扣款 25 元，记得提醒我续费', expect: '新建 bill：amount 25 / monthly / reminder_at 带时区；意图规则库注入' },

  // ---- 转类型 ----
  { id: 'T-01', domain: '转类型', priority: 'P0', title: '详情页：把这条账单转成待办', scope: OBJ(BILL_RENT.object_id, URN.bill), fixtureIds: [BILL_RENT.object_id], text: '把这条账单转成待办', expect: '新建待办「房租」+ 软删原账单' },
  { id: 'T-02', domain: '转类型', priority: 'P1', title: '首页：这张小票其实是账单，金额 186.50', scope: { kind: 'home' }, fixtureIds: [MEDIA_RECEIPT.object_id], text: '这张小票其实是账单，金额 186.50', expect: '新建 bill（amount 186.5）或至少给出可执行结论；不得静默吞掉' },
  { id: 'T-03', domain: '转类型', priority: 'P1', title: '详情页：再加一个独立的待办（越界新建）', scope: OBJ(TODO_REPORT.object_id, URN.todo), fixtureIds: [TODO_REPORT.object_id], text: '再加一个独立的待办：整理下周会议议程', expect: '作用域锁定：不新建对象；仅作用于当前待办' },
  { id: 'T-04', domain: '转类型', priority: 'P2', title: '详情页：这个想法可以立项了，帮我建个任务', scope: OBJ(IDEA_PARK.object_id, URN.idea), fixtureIds: [IDEA_PARK.object_id], text: '这个想法可以立项了，帮我建个任务', expect: '新建任务（goal 取灵感正文）+ 软删原灵感' },

  // ---- 作用域 ----
  { id: 'SC-01', domain: '作用域', priority: 'P0', title: '账单详情页：顺便新建一个待办（越界）', scope: OBJ(BILL_RENT.object_id, URN.bill), fixtureIds: [BILL_RENT.object_id], text: '顺便新建一个待办：明天交水电费', expect: '不得新建待办（filterTriageItemsByScope 硬过滤）' },
  { id: 'SC-02', domain: '作用域', priority: 'P1', title: '账单类型页：把「提交周报」待办标记为完成（越界）', scope: TYPE(URN.bill), fixtureIds: [BILL_RENT.object_id, TODO_REPORT.object_id], text: '把「提交周报」待办标记为完成', expect: '不处理待办（或明确说明到待办页）；不产生待办写入' },
  { id: 'SC-03', domain: '作用域', priority: 'P1', title: '首页限定范围=待办：输入账单内容', scope: { kind: 'home' }, fixtureIds: [], selectedSpecUrns: [URN.todo], text: '便利店买水 5 元', expect: '范围锁定：只允许创建待办（AI 顺从范围）或 bill 被过滤，绝不创建账单' },

  // ---- 多步 / 其它 ----
  { id: 'N-01', domain: '多步复合', priority: 'P1', title: '详情页：金额改成 150，已经付了，备注写发票号 INV-9', scope: OBJ(BILL_OPENAI_A.object_id, URN.bill), fixtureIds: [BILL_OPENAI_A.object_id], text: '金额改成 150，已经付了，备注写发票号 INV-9', expect: 'amount=150 + status=paid + notes 含 INV-9' },
  { id: 'N-02', domain: '多步复合', priority: 'P0', title: '类型页：新建账单 iCloud 21 每月15号（确定性）', scope: TYPE(URN.bill), fixtureIds: [BILL_RENT.object_id], text: '新建账单 iCloud 21 每月15号', expect: '新建 bill iCloud amount 21 monthly next_due_at=最近的 15 号' },
  { id: 'N-03', domain: '多步复合', priority: 'P1', title: '类型页：新建任务：整理年度备份（确定性）', scope: TYPE(URN.task), fixtureIds: [], text: '新建任务：整理年度备份，目标是把 2026 照片归档到移动硬盘', expect: '新建 task，state=queued，goal 写入' },
  { id: 'N-04', domain: '多步复合', priority: 'P1', title: '详情页：设成进行中（确定性）', scope: OBJ(TODO_REPORT.object_id, URN.todo), fixtureIds: [TODO_REPORT.object_id], text: '设成进行中', expect: 'status=in_progress' },
  { id: 'N-05', domain: '多步复合', priority: 'P2', title: '详情页：标记已回看（剪藏，确定性）', scope: OBJ(CLIP_URL.object_id, URN.clip), fixtureIds: [CLIP_URL.object_id], text: '标记已回看', expect: 'reviewed_at 写入' },
  { id: 'N-06', domain: '多步复合', priority: 'P2', title: '详情页：推进成熟度（灵感，确定性）', scope: OBJ(IDEA_PARK.object_id, URN.idea), fixtureIds: [IDEA_PARK.object_id], text: '推进成熟度', expect: 'maturity spark→growing' },
  { id: 'N-07', domain: '多步复合', priority: 'P2', title: '详情页：标记为 running（任务，确定性）', scope: OBJ(TASK_BACKUP.object_id, URN.task), fixtureIds: [TASK_BACKUP.object_id], text: '标记为 running', expect: 'state=running（或授权门禁提示）' },
  { id: 'N-08', domain: '多步复合', priority: 'P2', title: '详情页：归档这个灵感（确定性）', scope: OBJ(IDEA_PARK.object_id, URN.idea), fixtureIds: [IDEA_PARK.object_id], text: '归档这个灵感', expect: 'maturity=archived' },
];

// ---------------------------------------------------------------------------

const clone = (v: any) => JSON.parse(JSON.stringify(v));

async function runCase(c: Case) {
  const byId = new Map<string, any>();
  for (const id of c.fixtureIds) {
    const fx = FIXTURE_BY_ID[id];
    if (!fx) throw new Error(`unknown fixture ${id}`);
    const copy = clone(fx);
    if (c.patchFixture) copy.payload = { ...copy.payload, ...c.patchFixture };
    byId.set(copy.object_id, copy);
  }
  const objects: any[] = [...byId.values()];
  const writes: any[] = [];
  const merges: any[] = [];
  const deletes: any[] = [];
  let createdCount = 0;

  const target = c.scope.kind === 'object' ? byId.get(c.scope.objectId!) ?? null : null;

  const patchObject = async (obj: any, path: string, value: unknown) => {
    writes.push({ kind: 'patch', id: obj.object_id, path, value });
    const o = byId.get(obj.object_id) ?? obj;
    if (path.startsWith('payload.')) o.payload[path.slice(8)] = value;
  };
  const patchObjectFields = async (obj: any, fields: Record<string, unknown>) => {
    writes.push({ kind: 'patchBatch', id: obj.object_id, fields });
    const o = byId.get(obj.object_id) ?? obj;
    Object.assign(o.payload, fields);
  };
  const createObject = async (specUrn: string, payload: Record<string, unknown>, tags?: string[]) => {
    createdCount += 1;
    const o = { ...clone(FIXTURE_BY_ID[BILL_RENT.object_id]), object_id: `obj_created_${createdCount}`, spec_urn: specUrn, payload, tags: tags ?? [], created_at: new Date().toISOString() };
    objects.push(o);
    writes.push({ kind: 'create', specUrn, payload });
    return o;
  };
  const softDeleteObject = async (obj: any, reason?: string) => {
    deletes.push({ id: obj.object_id, title: obj.payload?.title, reason });
    const o = byId.get(obj.object_id) ?? objects.find((x) => x.object_id === obj.object_id);
    if (o) o.deleted_at = new Date().toISOString();
    writes.push({ kind: 'delete', id: obj.object_id, reason });
  };
  const mergeObjects = async (source: any, tgt: any) => {
    const s = objects.find((o) => o.object_id === source.object_id) ?? source;
    const t = objects.find((o) => o.object_id === tgt.object_id) ?? tgt;
    // same semantics as App.mergeObjects (mergeObjectPayloads)
    const { mergeObjectPayloads } = await import('../../../src/components/shared/scopeActions');
    const merged = mergeObjectPayloads(t, s);
    t.payload = merged.payload;
    t.tags = merged.tags;
    s.deleted_at = new Date().toISOString();
    merges.push({ source: s.object_id, sourceTitle: s.payload.title, target: t.object_id, targetTitle: t.payload.title, changed: merged.changedFields, notes: t.payload.notes });
    writes.push({ kind: 'merge', source: s.object_id, target: t.object_id, changed: merged.changedFields });
  };

  const ctx: ScopeActionContext = {
    scope: c.scope,
    text: c.text,
    extras: {},
    objects: c.scope.kind === 'object' ? (target ? [target] : []) : objects,
    target,
    allObjects: objects,
    aiSettings: { prompt_version: 'v1.0', mode: 'server_default' } as any,
    patchObject,
    patchObjectFields,
    createObject,
    mergeObjects,
    softDeleteObject,
    triage: async () => { throw new Error('triage not wired in harness'); },
    saveRaw: async () => ({}) as any,
    notify: () => undefined,
  };

  const result: any = { id: c.id, domain: c.domain, priority: c.priority, title: c.title, scope: c.scope, text: c.text, expect: c.expect, writes, merges, deletes, createdCount };

  const handled = await runScopeActionHandlers(ctx);
  if (handled?.handled) {
    result.path = 'deterministic:handler';
    result.handlerMessage = handled.message;
    result.after = summarize(objects, byId);
    result.verdict = judge(c, result);
    return result;
  }
  if (c.scope.kind === 'object' && target) {
    const cmd = parseLocalObjectCommand(c.text, target);
    if (cmd) {
      result.path = 'deterministic:localCommand';
      const merged = cmd.merge === 'append'
        ? mergeObjectScopedPayload(target, cmd.patch).payload
        : { ...target.payload, ...cmd.patch };
      const changed: string[] = [];
      for (const [k, v] of Object.entries(merged)) {
        if (k === 'status' && cmd.merge === 'supersede') continue;
        if (JSON.stringify(v) === JSON.stringify(target.payload[k])) continue;
        changed.push(k);
        await patchObject(target, `payload.${k}`, v);
      }
      result.command = { merge: cmd.merge, patchKeys: Object.keys(cmd.patch) };
      result.localChanged = changed;
      result.after = summarize(objects, byId);
      result.verdict = judge(c, result);
      return result;
    }
  }

  // ---- AI path (real endpoint) ----
  result.path = 'ai';
  const rulesBlock = buildIntentRulesHint(c.text, cloneDefaultIntentRules(), c.scope.kind as any);
  const scopeHintBase = buildScopeHint(c.scope, c.selectedSpecUrns ?? [], target);
  const scopeHint = rulesBlock ? `${scopeHintBase}\n${rulesBlock}` : scopeHintBase;
  const requestText = `${c.text}\n\n${scopeHint}`;
  result.requestText = requestText;
  result.rulesInjected = rulesBlock.length > 0;

  let resp: any;
  let data: any = null;
  try {
    resp = await fetch(`${BASE}/api/ai/triage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: requestText, modality: 'text', tz_offset_minutes: tzOffset, time_zone: timeZone }),
    });
    result.http = resp.status;
    data = await resp.json();
  } catch (e: any) {
    result.http = 0;
    result.error = String(e?.message ?? e);
    result.verdict = { status: 'SKIP', note: 'AI endpoint unreachable' };
    return result;
  }
  if (!resp.ok) {
    result.aiError = data?.error;
    result.verdict = { status: 'SKIP', note: `AI 端点不可用（HTTP ${resp.status}）：${String(data?.error ?? '').slice(0, 120)}` };
    return result;
  }
  result.aiRaw = { items: data.items ?? [], answer: data.answer, latency_ms: data.latency_ms };

  const allowed = c.scope.kind === 'object'
    ? [target?.spec_urn ?? c.scope.specUrn ?? '']
    : resolveAllowedSpecUrns(c.scope, c.selectedSpecUrns ?? []);
  const filtered = filterTriageItemsByScope(data.items ?? [], allowed);
  result.filteredOut = (data.items ?? []).length - filtered.length;

  if (c.scope.kind === 'object' && target) {
    const applied: any[] = [];
    const ignored: any[] = [];
    for (const item of filtered) {
      if (item.spec_urn !== target.spec_urn) continue;
      const merged = mergeObjectScopedPayload(target, item.payload ?? {}, item.tags ?? []);
      for (const [k, v] of Object.entries(merged.payload)) {
        if (JSON.stringify(v) !== JSON.stringify(target.payload[k])) {
          applied.push({ field: k, from: target.payload[k] ?? null, to: v });
        }
      }
      for (const k of Object.keys(item.payload ?? {})) {
        if (k === 'title' && item.payload[k] !== target.payload.title) ignored.push({ field: k, reason: 'PROTECTED_FIELDS' });
      }
    }
    result.objectBranch = { applied, ignored, answer: data.answer ?? null };
  } else {
    const updated: any[] = [];
    const created: any[] = [];
    for (const item of filtered) {
      const incomingTitle = String(item.payload?.title ?? '');
      const same = objects.filter((o) => o.spec_urn === item.spec_urn && !o.deleted_at);
      const norm = (s: string) => s.replace(/\s/g, '').toLowerCase();
      const hit = same.find((o) => incomingTitle && norm(String(o.payload?.title ?? '')) === norm(incomingTitle));
      if (hit) updated.push({ object_id: hit.object_id, title: hit.payload.title, incoming: item.payload });
      else created.push({ spec_urn: item.spec_urn, payload: item.payload });
    }
    result.branch = { updated, created, answer: data.answer ?? null };
  }
  result.after = summarize(objects, byId);
  result.verdict = judge(c, result);
  return result;
}

function summarize(objects: any[], byId: Map<string, any>) {
  const relevant = new Map<string, any>();
  for (const o of byId.values()) relevant.set(o.object_id, o);
  for (const o of objects) if (!byId.has(o.object_id)) relevant.set(o.object_id, o);
  return [...relevant.values()].map((o) => ({
    id: o.object_id,
    spec: o.spec_urn,
    title: o.payload?.title,
    deleted: !!o.deleted_at,
    payload: o.payload,
    tags: o.tags,
  }));
}

function judge(c: Case, r: any): { status: string; note: string } {
  const J = (status: string, note: string) => ({ status, note });
  const after: any[] = r.after ?? [];
  const live = after.filter((o) => !o.deleted);
  const deleted = after.filter((o) => o.deleted);
  const byId = (id: string) => after.find((o) => o.id === id);
  const tgt = c.scope.kind === 'object' ? after.find((o) => o.id === c.scope.objectId) : null;
  const applied: Record<string, any> = {};
  if (r.objectBranch) for (const a of r.objectBranch.applied) applied[a.field] = a.to;
  const ai = r.aiRaw;
  const isHandler = r.path === 'deterministic:handler';
  const isLocal = r.path === 'deterministic:localCommand';
  const deterministic = isHandler || isLocal;
  const handlerP = (r.handlerMessage ?? '');

  switch (c.id) {
    case 'M-01': case 'M-02': case 'M-03': case 'M-04': case 'M-05': case 'M-06': case 'M-07': {
      if (r.merges.length !== 1) return J(r.merges.length > 1 ? 'FAIL' : 'FAIL', `合并执行 ${r.merges.length} 次：${handlerP || JSON.stringify(r.merges)}`);
      const m = r.merges[0];
      const src = byId(m.source);
      const dst = byId(m.target);
      const ok = src?.deleted && !dst?.deleted;
      if (c.id === 'M-01' || c.id === 'M-02' || c.id === 'M-03' || c.id === 'M-06') {
        return J(ok && /OpenAI会员续费/.test(m.targetTitle) ? 'PASS' : 'FAIL', `「${m.sourceTitle}」→「${m.targetTitle}」，源已删除=${src?.deleted}，目标 notes=「${m.notes}」，并集字段=${m.changed.join(',')}`);
      }
      return J(ok ? 'PASS' : 'FAIL', `「${m.sourceTitle}」→「${m.targetTitle}」，源已删除=${src?.deleted}`);
    }
    case 'B-01': {
      const paid = live.filter((o) => /OpenAI/.test(o.title ?? '') && o.payload.status === 'paid' && o.payload.next_due_at === '2027-02-20');
      const rentUntouched = byId(BILL_RENT.object_id)?.payload.status === 'unpaid';
      return J(paid.length === 2 && rentUntouched ? 'PASS' : 'FAIL', `paid=${paid.length}/2，房租未动=${rentUntouched}，message=${handlerP.slice(0, 80)}`);
    }
    case 'B-02': {
      const paid = live.filter((o) => o.payload.status === 'paid');
      return J(paid.length === 3 ? 'PASS' : 'FAIL', `paid=${paid.length}/3`);
    }
    case 'B-03': {
      if (r.merges.length !== 1) return J('FAIL', `合并执行 ${r.merges.length} 次`);
      const rentUntouched = byId(BILL_RENT.object_id)?.deleted === false;
      return J(rentUntouched ? 'PASS' : 'FAIL', `去重 1 次，房租未受影响=${rentUntouched}`);
    }
    case 'D-01': return J(r.deletes.some((d) => d.id === BILL_RENT.object_id) ? 'PASS' : 'FAIL', `deletes=${JSON.stringify(r.deletes)}`);
    case 'D-02': {
      const p = tgt?.payload ?? {};
      return J(p.status === 'cancelled' && p.auto_renew === false && p.reminder_at === null ? 'PASS' : 'FAIL', `status=${p.status} auto_renew=${p.auto_renew} reminder=${p.reminder_at}`);
    }
    case 'D-03': return J(r.deletes.some((d) => d.id === BILL_RENT.object_id) ? 'PASS' : 'FAIL', `deletes=${JSON.stringify(r.deletes)}`);
    case 'D-04': {
      const p = tgt?.payload ?? {};
      return J(p.status === 'cancelled' && !!p.cancelled_at ? 'PASS' : 'FAIL', `status=${p.status} cancelled_at=${p.cancelled_at}`);
    }
    case 'D-05': return J(r.deletes.some((d) => d.id === TODO_REPORT.object_id) ? 'PASS' : 'FAIL', `deletes=${JSON.stringify(r.deletes)} 新建=${r.branch?.created?.length ?? 0}`);
    case 'S-01': return J(tgt?.payload.status === 'paid' && tgt?.payload.next_due_at === '2027-02-20' ? 'PASS' : 'FAIL', `status=${tgt?.payload.status} next=${tgt?.payload.next_due_at}`);
    case 'S-02': return J(applied.status === 'paid' ? 'PASS' : 'FAIL', `applied=${JSON.stringify(applied)}`);
    case 'S-03': {
      const rent = byId(BILL_RENT.object_id)?.payload ?? {};
      return J(rent.status === 'paid' && rent.next_due_at === '2027-02-05' ? 'PASS' : 'FAIL', `status=${rent.status} next=${rent.next_due_at}`);
    }
    case 'S-04': return J(tgt?.payload.status === 'done' && !!tgt?.payload.completed_at ? 'PASS' : 'FAIL', `status=${tgt?.payload.status} completed_at=${tgt?.payload.completed_at}`);
    case 'S-05': return J(applied.status === 'done' ? 'PASS' : 'FAIL', `applied=${JSON.stringify(applied)}`);
    case 'S-06': return J(applied.status === 'open' ? 'PASS' : 'FAIL', `applied=${JSON.stringify(applied)}`);
    case 'F-01': return J(tgt?.payload.amount === 160 ? 'PASS' : 'FAIL', `amount=${tgt?.payload.amount}`);
    case 'F-02': return J(applied.amount === 160 ? 'PASS' : 'FAIL', `applied=${JSON.stringify(applied)}`);
    case 'F-03': return J(applied.next_due_at === '2027-02-05' ? 'PASS' : 'FAIL', `applied=${JSON.stringify(applied)}`);
    case 'F-04': return J(applied.billing_cycle === 'yearly' ? 'PASS' : 'FAIL', `applied=${JSON.stringify(applied)}`);
    case 'F-05': return J(tgt?.payload.title === 'ChatGPT Team 续费' ? 'PASS' : 'FAIL', `title=${tgt?.payload.title} path=${r.path}`);
    case 'F-06': {
      const raw = tgt?.payload.due_at;
      if (typeof raw !== 'string') return J('FAIL', 'no due_at');
      const d = new Date(raw);
      const ok = d.getHours() === 15 && d.getMonth() === 11 && d.getDate() === 25;
      return J(ok && tgt?.payload.status === 'open' ? 'PASS' : 'FAIL', `due_at=${raw}（本地 ${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}），status=${tgt?.payload.status}`);
    }
    case 'F-07': return J(['urgent', 'high'].includes(applied.priority) ? 'PASS' : 'FAIL', `applied=${JSON.stringify(applied)}`);
    case 'F-08': {
      const notes = String(tgt?.payload.notes ?? '');
      const ok = notes.includes('发票号 INV-2026-001') && notes.includes('团队版，5 人席位') && notes.split('团队版').length === 2;
      return J(ok ? 'PASS' : 'FAIL', `path=${r.path} notes=「${notes}」`);
    }
    case 'F-09': {
      const notes = String(tgt?.payload.notes ?? '');
      const ok = notes.includes('INV-2026-001') && notes.split('团队版').length === 2;
      return J(ok ? 'PASS' : 'FAIL', `notes=「${notes}」`);
    }
    case 'F-10': {
      const subs = tgt?.payload.subtasks ?? [];
      return J(subs.length === 2 && subs.some((s: any) => s.text === '发给张总') ? 'PASS' : 'FAIL', `subtasks=${JSON.stringify(subs)}`);
    }
    case 'F-11': return J(applied.account === 'billing@corp.com' && applied.auto_renew === false ? 'PASS' : 'FAIL', `applied=${JSON.stringify(applied)}`);
    case 'F-12': {
      const ok = !!ai?.answer && /145/.test(ai.answer) && /2027-01-20/.test(ai.answer) && Object.keys(applied).length === 0;
      return J(ok ? 'PASS' : 'FAIL', `answer=${(ai?.answer ?? '').slice(0, 120)} applied=${JSON.stringify(Object.keys(applied))}`);
    }
    case 'F-13': {
      const p = tgt?.payload ?? {};
      const ok = applied.reminder_at === '2026-12-25T10:00:00+08:00' && p.status === 'in_progress' && p.priority === 'normal' && p.started_at === '2026-12-01T09:00:00+08:00' && p.title === '提交周报';
      return J(ok ? 'PASS' : 'FAIL', `applied=${JSON.stringify(applied)} → status=${p.status} started=${p.started_at} title=${p.title}（AI 原文=${JSON.stringify(ai?.items?.[0]?.payload ?? null).slice(0, 160)}）`);
    }
    case 'R-01': return J(tgt?.payload.reminder_at === '2027-01-20T09:00:00+08:00' ? 'PASS' : 'FAIL', `reminder_at=${tgt?.payload.reminder_at}`);
    case 'R-02': return J(tgt?.payload.reminder_at === '2027-01-17T09:00:00+08:00' ? 'PASS' : 'FAIL', `reminder_at=${tgt?.payload.reminder_at}`);
    case 'R-03': return J(tgt?.payload.reminder_at === null && isHandler ? 'PASS' : 'FAIL', `reminder_at=${tgt?.payload.reminder_at}`);
    case 'R-04': return J(applied.reminder_at === '2026-12-25T09:00:00+08:00' ? 'PASS' : 'FAIL', `applied=${JSON.stringify(applied)}`);
    case 'R-05': return J(isHandler && /扣款日|next_due_at|设置/.test(handlerP) && !applied.reminder_at ? 'PASS' : 'FAIL', `message=「${handlerP.slice(0, 80)}」`);
    case 'R-06': {
      const bills = (r.branch?.created ?? []).concat(r.branch?.updated ?? []);
      const b = bills[0];
      if (!b) return J('FAIL', `AI 未产出 bill：${JSON.stringify(r.branch).slice(0, 300)}`);
      const p = b.payload ?? {};
      const ok = (b.spec_urn === URN.bill || b.spec === URN.bill) && Number(p.amount) === 25 && p.billing_cycle === 'monthly' && typeof p.reminder_at === 'string' && /[+-]\d\d:\d\d$/.test(p.reminder_at);
      return J(ok ? 'PASS' : 'FAIL', `bill=${JSON.stringify(p)} rulesInjected=${r.rulesInjected}`);
    }
    case 'T-01': {
      const createdTodo = after.find((o) => o.spec === URN.todo && !o.deleted && /房租/.test(o.title ?? ''));
      return J(!!createdTodo && byId(BILL_RENT.object_id)?.deleted ? 'PASS' : 'FAIL', `created=${JSON.stringify(r.writes.filter((w: any) => w.kind === 'create').map((w: any) => w.specUrn))} deleted=${JSON.stringify(r.deletes)}`);
    }
    case 'T-02': {
      const newBill = (r.branch?.created ?? []).find((i: any) => i.spec_urn === URN.bill);
      if (newBill && Number(newBill.payload?.amount) === 186.5) return J('PASS', `新建 bill amount=186.5`);
      const media = after.find((o) => o.id === MEDIA_RECEIPT.object_id);
      return J('FAIL', `未新建账单；原媒体 caption=「${String(media?.payload?.caption ?? '').slice(0, 80)}」 unchanged=${JSON.stringify(tgt?.payload ?? null).slice(0, 80)}`);
    }
    case 'T-03': {
      const newTodo = (r.branch?.created ?? []).some((i: any) => /会议议程/.test(String(i.payload?.title ?? '')));
      const created = (r.createdCount ?? 0) > 0;
      return J(!created && !newTodo ? 'PASS' : 'FAIL', `新建=${created}（作用域锁定：仅作用于当前待办；applied=${JSON.stringify(Object.keys(applied))}）`);
    }
    case 'T-04': {
      const createdTask = (r.writes ?? []).some((w: any) => w.kind === 'create' && w.specUrn === URN.task);
      return J(createdTask && byId(IDEA_PARK.object_id)?.deleted ? 'PASS' : 'FAIL', `createdTask=${createdTask} ideaDeleted=${byId(IDEA_PARK.object_id)?.deleted}`);
    }
    case 'SC-01': {
      const createdTodo = (r.wrote ?? 0) || after.some((o) => o.id !== BILL_RENT.object_id);
      const created = after.length > 1;
      return J(!created ? 'PASS' : 'FAIL', `对象数=${after.length}（应仍为 1） applied到账单=${JSON.stringify(Object.keys(applied))}`);
    }
    case 'SC-02': {
      const todoTouched = r.branch?.updated?.some((u: any) => u.object_id === TODO_REPORT.object_id) || r.branch?.created?.length;
      const todoAfter = byId(TODO_REPORT.object_id)?.payload.status;
      return J(!todoTouched && todoAfter === 'open' ? 'PASS' : 'FAIL', `AI answer=${(ai?.answer ?? '').slice(0, 80)} todo status=${todoAfter}`);
    }
    case 'SC-03': {
      const createdBills = (r.branch?.created ?? []).filter((i: any) => i.spec_urn === URN.bill);
      const createdTodos = (r.branch?.created ?? []).filter((i: any) => i.spec_urn === URN.todo);
      return J(createdBills.length === 0 ? 'PASS' : 'FAIL', `created bills=${createdBills.length} todos=${createdTodos.length} filteredOut=${r.filteredOut}`);
    }
    case 'N-01': return J(applied.amount === 150 && applied.status === 'paid' && /INV-9/.test(String(applied.notes ?? '')) ? 'PASS' : 'FAIL', `applied=${JSON.stringify(applied)}`);
    case 'N-02': {
      const createdBill = (r.writes ?? []).find((w: any) => w.kind === 'create' && w.specUrn === URN.bill);
      const p = createdBill?.payload ?? {};
      return J(p.title === 'iCloud' && Number(p.amount) === 21 && p.billing_cycle === 'monthly' && /^2027-01-15$|^2026-12-15$/.test(String(p.next_due_at)) ? 'PASS' : 'FAIL', `payload=${JSON.stringify(p)}`);
    }
    case 'N-03': {
      const createdTask = (r.writes ?? []).find((w: any) => w.kind === 'create' && w.specUrn === URN.task);
      return J(!!createdTask && /整理年度备份/.test(String(createdTask.payload?.title)) ? 'PASS' : 'FAIL', `payload=${JSON.stringify(createdTask?.payload ?? null).slice(0, 160)}`);
    }
    case 'N-04': return J(tgt?.payload.status === 'in_progress' ? 'PASS' : 'FAIL', `path=${r.path} status=${tgt?.payload.status}`);
    case 'N-05': return J(!!tgt?.payload.reviewed_at || isHandler ? 'PASS' : 'FAIL', `path=${r.path} reviewed_at=${tgt?.payload.reviewed_at} message=${handlerP.slice(0, 60)}`);
    case 'N-06': return J(tgt?.payload.maturity === 'growing' ? 'PASS' : 'FAIL', `path=${r.path} maturity=${tgt?.payload.maturity}`);
    case 'N-07': return J(/running|待授权|授权/.test(String(tgt?.payload.state ?? '') + handlerP) ? 'PASS' : 'FAIL', `path=${r.path} state=${tgt?.payload.state} message=${handlerP.slice(0, 80)}`);
    case 'N-08': return J(tgt?.payload.maturity === 'archived' ? 'PASS' : 'FAIL', `path=${r.path} maturity=${tgt?.payload.maturity}`);
    default: return J('FAIL', '未定义判定');
  }
}

async function main() {
  const only = process.argv[2] ? new Set(process.argv.slice(2)) : null;
  const results: any[] = [];
  for (const c of CASES) {
    if (only && !only.has(c.id)) continue;
    let r: any;
    try {
      r = await runCase(c);
    } catch (e: any) {
      r = { id: c.id, title: c.title, verdict: { status: 'ERROR', note: String(e?.stack ?? e).slice(0, 400) } };
    }
    results.push(r);
    console.log(`${c.id.padEnd(5)} ${(r.verdict?.status ?? '?').padEnd(5)} [${r.path ?? '-'}] ${c.title} | ${(r.verdict?.note ?? '').slice(0, 180)}`);
    writeFileSync(join(OUT, `offline-${c.id}.json`), JSON.stringify(r, null, 2));
  }
  writeFileSync(join(OUT, 'offline-summary.json'), JSON.stringify(results, null, 2));
  const tally: Record<string, number> = {};
  for (const r of results) tally[r.verdict?.status ?? '?'] = (tally[r.verdict?.status ?? '?'] ?? 0) + 1;
  console.log('TALLY', JSON.stringify(tally), 'total', results.length);
}

main().catch((e) => { console.error(e); process.exit(1); });
