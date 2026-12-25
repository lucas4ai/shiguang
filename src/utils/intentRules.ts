/**
 * 意图规则库（Intent Rule Library）。
 *
 * 规则 = 「关键词触发 → 一句处理指令」。命中后由 `buildIntentRulesBlock` 拼成
 * 一个文本块附加到 `/api/ai/triage` 的请求文本末尾（`scopeHint` 之后），
 * 帮助 AI 区分相似说法（例如「额度到期提醒」应落到账单 reminder_at 而不是新建待办）。
 *
 * 与 ADR-004 分层一致：确定性命令（`parseLocalObjectCommand` / scope handlers）
 * 先跑；未命中才把原件 + 规则块交给 AI triage。规则只影响提示，不直接写库。
 *
 * 纯函数、零 DOM 依赖 —— 可直接单测。
 */
import { SPEC_URNS } from '@shiguang/core';

export type IntentRuleScope = 'any' | 'home' | 'type' | 'object' | 'search';

export interface IntentRuleTrigger {
  /** 任一关键词命中即视为命中（大小写不敏感的子串匹配）。 */
  keywords: string[];
  /** 规则生效的作用域；`any`（默认）适用于全部作用域。 */
  scope?: IntentRuleScope;
  /** 限定目标对象类型；命中后规则块里会带上该 spec_urn 作为首选路由。 */
  spec_urn?: string;
}

export interface IntentRule {
  id: string;
  name: string;
  enabled: boolean;
  trigger: IntentRuleTrigger;
  /** 命中后注入 AI 提示的处理指令。 */
  instruction: string;
  /** 预置规则（恢复预置规则时保留用户自定义规则，内置规则还原为默认值）。 */
  builtin: boolean;
}

export interface IntentRuleMatch {
  rule: IntentRule;
  matchedKeywords: string[];
}

/** IndexedDB meta key：`repository.getMeta<IntentRule[]>('intent_rules')`。 */
export const INTENT_RULES_META_KEY = 'intent_rules';

/**
 * 预置规则（10 条）。`spec_urn` 决定首选对象类型，instruction 说明字段落点。
 * 关键词刻意互斥性弱，允许多条同时命中（AI 侧按语义取舍）。
 */
export const DEFAULT_INTENT_RULES: IntentRule[] = [
  {
    id: 'builtin_bill_due_reminder',
    name: '账单到期提醒',
    enabled: true,
    trigger: {
      keywords: ['到期', '续费', '扣款', '会员', '订阅', '自动续'],
      scope: 'any',
      spec_urn: SPEC_URNS.BILL,
    },
    instruction:
      '按账单（bill）处理，不要拆成待办：补充 due_at（下次到期/扣款日，无时区 YYYY-MM-DD）、amount/currency、billing_cycle，并设置 reminder_at 为到期当天 09:00（本地时间）或用户指定的提前天数。',
    builtin: true,
  },
  {
    id: 'builtin_remind_me',
    name: '提醒我',
    enabled: true,
    trigger: {
      keywords: ['提醒我', '提示我', '叫醒', '别忘了提醒'],
      scope: 'any',
      spec_urn: SPEC_URNS.TODO,
    },
    instruction:
      '按待办（todo）处理：title 用动词短语（≤12 字），解析出时间后写 due_at 与 reminder_at（ISO 8601），未指定时间则留空。',
    builtin: true,
  },
  {
    id: 'builtin_amount_bookkeeping',
    name: '金额 / 记账',
    enabled: true,
    trigger: {
      keywords: ['元', '¥', '块钱', '每月', '扣款', '会员', '订阅'],
      scope: 'any',
      spec_urn: SPEC_URNS.BILL,
    },
    instruction:
      '金额相关内容按账单（bill）处理：抽取 amount（数字）+ currency（默认 CNY）+ billing_cycle（one_time/monthly/quarterly/yearly），出现日期则写 due_at（无时区 YYYY-MM-DD）。',
    builtin: true,
  },
  {
    id: 'builtin_url_clip',
    name: '网址 / 链接',
    enabled: true,
    trigger: {
      keywords: ['http://', 'https://', 'www.', '链接', '网址'],
      scope: 'any',
      spec_urn: SPEC_URNS.CLIP,
    },
    instruction:
      '按剪藏（clip）处理：source_url 保留原始链接，title 用页面主题（≤12 字），正文总结放 summary，不要建 note。正文内容以用户输入可见文本为准，严禁凭链接编造网页内容；服务端抓取的正文会由客户端自动回填。',
    builtin: true,
  },
  {
    id: 'builtin_idea',
    name: '灵感 / 想法',
    enabled: true,
    trigger: {
      keywords: ['灵感', '想法', '点子', '突然想到'],
      scope: 'any',
      spec_urn: SPEC_URNS.IDEA,
    },
    instruction:
      '按灵感（idea）处理：title 概括核心点子，content 保留用户原话，可补 tags 主题词；不要拆成待办或任务。',
    builtin: true,
  },
  {
    id: 'builtin_media_capture',
    name: '截图 / 照片',
    enabled: true,
    trigger: {
      keywords: ['截图', '照片', '拍照', '截屏', '录屏'],
      scope: 'any',
      spec_urn: SPEC_URNS.MEDIA,
    },
    instruction:
      '按视觉（media）处理：media_kind 只能取 whiteboard / receipt / photo / audio / video / document（截图 / 照片选 photo，票据选 receipt，白板选 whiteboard，录屏 / 视频选 video），caption 写一句描述，附件引用写 media_refs（blob_id 数组）；ocr_text 只写真实识别到的文字，识别不出就给空串，不得杜撰。',
    builtin: true,
  },
  {
    id: 'builtin_note_article',
    name: '文章 / 笔记',
    enabled: true,
    trigger: {
      keywords: ['文章', '笔记', '总结', '整理一下', '读书'],
      scope: 'any',
      spec_urn: SPEC_URNS.NOTE,
    },
    instruction:
      '按笔记（note）处理：title ≤12 字，content 放结构化正文（要点/小节），status 默认 draft。',
    builtin: true,
  },
  {
    id: 'builtin_task_execute',
    name: '执行 / 任务',
    enabled: true,
    trigger: {
      keywords: ['帮我执行', 'AI任务', 'ai 任务', '跑一下', '自动化'],
      scope: 'any',
      spec_urn: SPEC_URNS.TASK,
    },
    instruction:
      '按任务（task）处理：title 写清目标，content 写可验证的完成标准（执行目标），status 默认 queued；需要 AI 执行时保留原话细节。',
    builtin: true,
  },
  {
    id: 'builtin_event_schedule',
    name: '日程 / 事件',
    enabled: true,
    trigger: {
      keywords: ['日程', '会议', '开会', '预约', '行程', '活动', '体检'],
      scope: 'any',
      spec_urn: SPEC_URNS.EVENT,
    },
    instruction:
      '按日程（event）处理：必填 start_at（ISO 8601 带时区），有时间区间就补 end_at；全天或只给日期时 all_day=true；location 写地点，reminder_at 写提醒时间，status 默认 scheduled，priority 默认 normal；不要把有区间的事件拆成 todo。',
    builtin: true,
  },
  {
    id: 'builtin_contact_profile',
    name: '联系人',
    enabled: true,
    trigger: {
      keywords: ['联系人', '朋友', '同事', '电话', '微信', '生日', '纪念日'],
      scope: 'any',
      spec_urn: SPEC_URNS.CONTACT,
    },
    instruction:
      '按联系人（contact）处理：title 写姓名/称呼，提取 phone/email/organization/category/summary；生日写 birthday（无时区 YYYY-MM-DD，只说月日时用当年或下一年补齐）；纪念日写 anniversaries [{label,date}]；有生日/纪念日时按下一个未来的 MM-DD 当天当地 09:00 派生 reminder_at（ISO 8601 带时区）；status 默认 active。',
    builtin: true,
  },
];

/** 规则作用域中文标签（设置页展示 + 规则块说明用）。 */
export const INTENT_RULE_SCOPE_LABELS: Record<IntentRuleScope, string> = {
  any: '全部作用域',
  home: '首页',
  type: '类型页',
  object: '对象详情页',
  search: '检索页',
};

function normalizeRule(rule: IntentRule): IntentRule {
  return {
    ...rule,
    enabled: rule.enabled !== false,
    trigger: {
      ...rule.trigger,
      keywords: Array.isArray(rule.trigger?.keywords)
        ? rule.trigger.keywords.map((k) => String(k ?? '').trim()).filter(Boolean)
        : [],
      scope: rule.trigger?.scope ?? 'any',
      ...(rule.trigger?.spec_urn ? { spec_urn: rule.trigger.spec_urn } : {}),
    },
  };
}

/**
 * 读取持久化的规则列表时的兜底与清洗：
 * - 无记录 → `DEFAULT_INTENT_RULES` 的副本；
 * - 有记录 → 仅保留结构合法项（id/name 非空），并补齐 scope 默认值。
 */
export function resolveIntentRules(stored: unknown): IntentRule[] {
  if (!Array.isArray(stored)) return cloneDefaultIntentRules();
  const cleaned: IntentRule[] = [];
  const seen = new Set<string>();
  for (const raw of stored) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Partial<IntentRule>;
    const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : '';
    const name = typeof item.name === 'string' && item.name.trim() ? item.name.trim() : '';
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    cleaned.push(
      normalizeRule({
        id,
        name,
        enabled: item.enabled !== false,
        trigger: {
          keywords: Array.isArray(item.trigger?.keywords) ? item.trigger!.keywords : [],
          scope: (item.trigger?.scope ?? 'any') as IntentRuleScope,
          ...(item.trigger?.spec_urn ? { spec_urn: item.trigger.spec_urn } : {}),
        },
        instruction: typeof item.instruction === 'string' ? item.instruction : '',
        builtin: item.builtin === true,
      })
    );
  }
  return cleaned.length > 0 ? cleaned : cloneDefaultIntentRules();
}

export function cloneDefaultIntentRules(): IntentRule[] {
  return DEFAULT_INTENT_RULES.map((rule) => normalizeRule(rule));
}

/**
 * 恢复预置规则：保留用户自定义规则（builtin === false），内置规则还原为默认值。
 * 用户删掉的内置规则会重新出现（「恢复预置规则」的语义）。
 */
export function restoreDefaultIntentRules(current: readonly IntentRule[] = []): IntentRule[] {
  const custom = current.filter((rule) => !rule.builtin);
  return [...cloneDefaultIntentRules(), ...custom];
}

/** 规则是否适用于当前作用域：`any` 恒真，其余精确匹配；无 scope 视为 `any`。 */
export function ruleAppliesToScope(rule: IntentRule, scope: IntentRuleScope = 'any'): boolean {
  const ruleScope = rule.trigger?.scope ?? 'any';
  return ruleScope === 'any' || ruleScope === scope;
}

/**
 * 文本是否命中规则：关键词大小写不敏感子串匹配。空关键词的规则永不命中。
 * 返回命中的关键词列表（用于提示里说明「为什么命中」）。
 */
export function matchRuleKeywords(text: string, rule: IntentRule): string[] {
  const haystack = (text ?? '').toLowerCase();
  if (!haystack.trim()) return [];
  const hits: string[] = [];
  for (const raw of rule.trigger?.keywords ?? []) {
    const kw = String(raw ?? '').trim();
    if (!kw) continue;
    if (haystack.includes(kw.toLowerCase()) && !hits.includes(kw)) hits.push(kw);
  }
  return hits;
}

/**
 * 在启用的规则集合里按当前作用域求命中：禁用规则跳过、作用域不匹配跳过、
 * 同一规则只保留一次（即使多个关键词命中）。返回顺序与 `rules` 顺序一致。
 */
export function matchIntentRules(
  text: string,
  rules: readonly IntentRule[] = DEFAULT_INTENT_RULES,
  scope: IntentRuleScope = 'any'
): IntentRuleMatch[] {
  const matches: IntentRuleMatch[] = [];
  const seen = new Set<string>();
  for (const rule of rules) {
    if (!rule || rule.enabled === false) continue;
    if (seen.has(rule.id)) continue;
    if (!ruleAppliesToScope(rule, scope)) continue;
    const matchedKeywords = matchRuleKeywords(text, rule);
    if (matchedKeywords.length === 0) continue;
    seen.add(rule.id);
    matches.push({ rule, matchedKeywords });
  }
  return matches;
}

/**
 * 构造注入 triage 请求文本的规则块。无命中返回 ''（调用方据此决定是否追加）。
 * 格式固定以「【意图规则库命中】」开头，便于人工核对与服务端日志检索。
 */
export function buildIntentRulesBlock(matches: readonly IntentRuleMatch[]): string {
  if (matches.length === 0) return '';
  const lines: string[] = [
    '【意图规则库命中】用户输入命中了以下预置/自定义意图规则，请优先按规则约束分流与字段处理（与当前作用域冲突时以作用域为准）：',
  ];
  matches.forEach(({ rule, matchedKeywords }, idx) => {
    const parts = [
      `${idx + 1}. 「${rule.name}」`,
      `命中关键词：${matchedKeywords.join('、') || '（无）'}`,
      rule.trigger?.spec_urn ? `首选对象类型：${rule.trigger.spec_urn}` : '',
      `处理指令：${rule.instruction.trim() || '（未填写）'}`,
    ].filter(Boolean);
    lines.push(parts.join('；'));
  });
  return lines.join('\n');
}

/** 一步到位：按文本 + 规则 + 作用域构造规则块（无命中返回 ''）。 */
export function buildIntentRulesHint(
  text: string,
  rules: readonly IntentRule[] = DEFAULT_INTENT_RULES,
  scope: IntentRuleScope = 'any'
): string {
  return buildIntentRulesBlock(matchIntentRules(text, rules, scope));
}

/** 关键词输入的解析/序列化：用户在设置页用「、」或逗号分隔。 */
export function parseKeywordsInput(input: string): string[] {
  return String(input ?? '')
    .split(/[、,，\n]/)
    .map((k) => k.trim())
    .filter(Boolean)
    .filter((k, i, arr) => arr.indexOf(k) === i);
}

export function formatKeywordsInput(keywords: readonly string[] | undefined): string {
  return (keywords ?? []).join('、');
}

/** 新增自定义规则的空白模板（id 由调用方用随机 id 覆盖）。 */
export function makeCustomIntentRule(id: string): IntentRule {
  return {
    id,
    name: '新规则',
    enabled: true,
    trigger: { keywords: [], scope: 'any' },
    instruction: '',
    builtin: false,
  };
}
