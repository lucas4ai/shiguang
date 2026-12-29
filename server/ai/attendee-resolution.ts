/**
 * 日程参与者实体解析（AI 功能层，与 triage 同层）。
 *
 * 输入：用户原话（不含注入的上下文块）+ 联系人候选；输出：可落地的参与者解析结果。
 *
 * 三个阶段：
 * 1. 抽取（mention extraction）：确定性中文模式（「和/跟/与/同…吃饭/开会」）为主，
 *    可选 LLM 抽取补充（`extractAttendeeNamesWithLLM`，invoke 可注入 → 独立单测 mock LLM）；
 * 2. 链接（entity linking）：精确 → 昵称 → 同音（集中配置的同音字组）→ 包含 → 模糊（编辑距离）；
 * 3. 决策：唯一高分命中 → 直接加入；多个候选 → `ambiguous` 让用户选择（绝不静默猜）；
 *    无命中 → `unmatched` 提供一键「新建联系人并加入」的建议载荷；默认加入「我」。
 *
 * 所有阈值 / 同音字组 / 触发词 / 提示词集中在 `ATTENDEE_RESOLUTION_CONFIG`。
 * 纯逻辑函数无 IO；只有 LLM 抽取函数接收注入的 `invoke`。
 */
import { extractJsonObject } from './prompt';

// ---------------------------------------------------------------------------
// 集中配置（阈值 / 词表 / 提示词）
// ---------------------------------------------------------------------------

export const ATTENDEE_RESOLUTION_CONFIG = {
  prompt_version: 'attendee-v1',
  /** 单次解析最多保留的 mention 数量（防止长文本误抽爆量）。 */
  max_mentions: 8,
  /** 单个 mention 返回的候选上限。 */
  max_candidates_per_mention: 5,
  /** 联系人候选数量上限（请求体清洗时生效）。 */
  max_contacts: 500,
  /** 直接命中所需的最低分（top1 ≥ accept_score 且领先第二名 ≥ ambiguous_margin）。 */
  accept_score: 0.72,
  /** top1 与 top2 分差小于该值 → 视为命中多个候选，交给用户选择。 */
  ambiguous_margin: 0.08,
  /** 模糊匹配（编辑距离相似度）的准入线。 */
  fuzzy_min_score: 0.6,
  /** 包含匹配要求的最短名字长度（单字不参与包含匹配）。 */
  containment_min_chars: 2,
  /** mention 清洗后的最大长度（超过视为整句误抓）。 */
  max_mention_chars: 12,
  /** 抽取触发前缀：在这些词之后找参与者姓名。 */
  trigger_words: ['和', '跟', '与', '同', '约', '约了', '请', '找', '见', '给', '带上'],
  /** 触发片段在这些动作词 / 虚词处截断，前面才是姓名列表。 */
  action_verbs: [
    '一起',
    '吃饭',
    '开会',
    '聚餐',
    '见面',
    '喝茶',
    '喝咖啡',
    '看电影',
    '逛街',
    '聊聊',
    '聊',
    '出差',
    '面试',
    '约会',
    '体检',
    '拜访',
    '参加',
    '出席',
    '碰头',
    '讨论',
    '商量',
    '旅游',
    '旅行',
    '打电话',
    '电话',
    '视频',
    '去',
    '来',
    '在',
    '的',
  ],
  /** 姓名列表分隔符（正则片段）。 */
  name_separators: ['、', ',', '，', '/', '和', '与', '及', '跟'],
  /** 不是人名的常见词（抽取兜底过滤）。 */
  stop_words: [
    '我',
    '我们',
    '自己',
    '大家',
    '一起',
    '今天',
    '明天',
    '后天',
    '昨天',
    '晚上',
    '上午',
    '下午',
    '中午',
    '早上',
    '傍晚',
    '今晚',
    '明晚',
    '下周',
    '本周',
    '上周',
    '朋友',
    '同事',
    '客户',
    '老板',
    '医生',
    '师傅',
    '老师',
    '同学',
    '家人',
  ],
  /** 同音 / 近音字组（每组视为同一读音；确定性兜底，LLM 抽取也会处理更多同音）。 */
  homophone_groups: [
    ['晓', '小'],
    ['明', '鸣'],
    ['李', '礼'],
    ['张', '章'],
    ['伟', '玮'],
    ['静', '靖'],
    ['丽', '莉'],
    ['琳', '林'],
    ['洋', '阳'],
    ['雨', '宇'],
    ['佳', '嘉'],
    ['婷', '廷', '亭'],
    ['峰', '锋', '丰'],
    ['慧', '惠'],
    ['欣', '心', '新'],
    ['浩', '皓'],
    ['杰', '洁'],
    ['磊', '蕾'],
    ['敏', '闵'],
    ['斌', '彬'],
    ['超', '朝'],
    ['艳', '燕'],
  ],
  /** 自称词：出现即视为「我」（默认参与者），不进入外部 mention。 */
  self_aliases: ['我', '自己', '本人'],
  /** 默认把「我」加入参与者。 */
  include_self_default: true,
  /** LLM 抽取提示词（模板）——真正的 prompt 在 `buildAttendeeExtractionPrompt`。 */
  llm_prompt_preamble:
    '你是拾光（Shiguang）的「日程参与者抽取器」。从用户这句话里找出除了说话人自己（我）以外的所有参与者姓名 / 称呼 / 昵称，包括中文姓名、简称、昵称与同音写法。',
} as const;

export type AttendeeResolutionConfig = typeof ATTENDEE_RESOLUTION_CONFIG;

// ---------------------------------------------------------------------------
// 公开类型
// ---------------------------------------------------------------------------

export interface AttendeeContactCandidate {
  object_id: string;
  title: string;
  nicknames?: string[];
  category?: string;
  is_self?: boolean;
}

export type AttendeeMatchKind =
  | 'self'
  | 'exact'
  | 'nickname'
  | 'homophone'
  | 'containment'
  | 'fuzzy';

export interface AttendeeCandidateScore {
  contact_id: string;
  title: string;
  score: number;
  match: AttendeeMatchKind;
}

export interface ResolvedAttendee extends AttendeeCandidateScore {
  mention: string;
}

export interface AmbiguousAttendee {
  mention: string;
  candidates: AttendeeCandidateScore[];
}

export interface UnmatchedAttendee {
  mention: string;
  /** 一键「新建联系人并加入」的建议 payload（客户端创建后写 attendee 关系）。 */
  suggested_contact: Record<string, unknown>;
}

export interface AttendeeAction {
  type: 'join_resolved' | 'choose_candidate' | 'create_contact_and_join';
  mention: string;
  contact_id?: string;
  title?: string;
  self?: boolean;
  candidates?: AttendeeCandidateScore[];
  suggested_contact?: Record<string, unknown>;
}

export interface AttendeeResolution {
  /** 抽取到的参与者称呼（去重、原样顺序）。 */
  mentions: string[];
  /** 唯一命中、可直接写 attendee 关系的联系人。 */
  resolved: ResolvedAttendee[];
  /** 命中多个候选：必须让用户选择，不得静默猜。 */
  ambiguous: AmbiguousAttendee[];
  /** 无命中：提供一键「新建联系人并加入」。 */
  unmatched: UnmatchedAttendee[];
  /** 是否默认加入「我」（默认 true）。 */
  include_self: boolean;
  /** 联系库里「我」的 object_id（不在候选里时回退传入的 selfContactId / null）。 */
  self_contact_id: string | null;
  /** 客户端可直接消费的动作清单（按 resolved → 我 → ambiguous → unmatched 排序）。 */
  actions: AttendeeAction[];
  /** 本次是否用到 LLM 抽取（triage 内嵌解析恒为 false）。 */
  llm_used: boolean;
}

export interface AttendeeLLMExtractionResult {
  names: string[];
  llm_names: string[];
  llm_used: boolean;
  llm_error?: string;
}

/** 注入式 LLM 调用通道（单测可传 mock；线上由 chat provider 实现）。 */
export type AttendeeLLMInvoke = (prompt: string, systemInstruction: string) => Promise<string>;

// ---------------------------------------------------------------------------
// 入参清洗
// ---------------------------------------------------------------------------

function cleanText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/\s+/g, ' ').slice(0, max);
}

/** 请求体 `contacts` 形状清洗（只留白名单字段，限制数量与长度）。 */
export function sanitizeAttendeeContacts(raw: unknown): AttendeeContactCandidate[] {
  if (!Array.isArray(raw)) return [];
  const out: AttendeeContactCandidate[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    if (out.length >= ATTENDEE_RESOLUTION_CONFIG.max_contacts) break;
    const rec = entry as Record<string, unknown>;
    const objectId = cleanText(rec.object_id, 64);
    const title = cleanText(rec.title, 64);
    if (!objectId || !title || seen.has(objectId)) continue;
    seen.add(objectId);
    const nicknames = Array.isArray(rec.nicknames)
      ? rec.nicknames
          .map((n) => cleanText(n, 32))
          .filter(Boolean)
          .slice(0, 8)
      : [];
    const candidate: AttendeeContactCandidate = { object_id: objectId, title };
    if (nicknames.length > 0) candidate.nicknames = nicknames;
    const category = cleanText(rec.category, 32);
    if (category) candidate.category = category;
    if (rec.is_self === true) candidate.is_self = true;
    out.push(candidate);
  }
  return out;
}

/** 取用户原话：去掉客户端注入的【…】上下文块（首个 `\n\n【` 截断，同 convert 守卫）。 */
export function extractUserUtterance(text: string): string {
  const raw = typeof text === 'string' ? text : '';
  return (raw.split(/\n\s*\n\s*【/)[0] ?? raw).trim();
}

// ---------------------------------------------------------------------------
// 名字规范化与相似度
// ---------------------------------------------------------------------------

const PUNCT_RE = /[\s·•.\-_'"“”‘’()（）\[\]【】]/gu;

export function normalizeAttendeeName(value: string): string {
  return (value ?? '').normalize('NFKC').toLowerCase().replace(PUNCT_RE, '');
}

function homophoneCanonical(value: string, config: typeof ATTENDEE_RESOLUTION_CONFIG): string {
  const map = new Map<string, string>();
  for (const group of config.homophone_groups) {
    for (const ch of group) map.set(ch, group[0]!);
  }
  return Array.from(value)
    .map((ch) => map.get(ch) ?? ch)
    .join('');
}

function levenshteinDistance(a: string, b: string): number {
  const s = Array.from(a);
  const t = Array.from(b);
  if (s.length === 0) return t.length;
  if (t.length === 0) return s.length;
  let prev = Array.from({ length: t.length + 1 }, (_, i) => i);
  for (let i = 1; i <= s.length; i += 1) {
    const cur = [i];
    for (let j = 1; j <= t.length; j += 1) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
    }
    prev = cur;
  }
  return prev[t.length] ?? Math.max(s.length, t.length);
}

function similarityScore(a: string, b: string): number {
  const sa = Array.from(a);
  const sb = Array.from(b);
  const max = Math.max(sa.length, sb.length);
  if (max === 0) return 0;
  return 1 - levenshteinDistance(a, b) / max;
}

// ---------------------------------------------------------------------------
// 1. 抽取（确定性中文模式）
// ---------------------------------------------------------------------------

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const TRIM_EDGE_RE = /^[的了呢吧啊呀\s]+|[的了呢吧啊呀\s]+$/gu;

function isStopMention(
  name: string,
  config: typeof ATTENDEE_RESOLUTION_CONFIG,
  selfTitles: readonly string[]
): boolean {
  const norm = normalizeAttendeeName(name);
  if (!norm) return true;
  if (norm.length > config.max_mention_chars) return true;
  if (config.stop_words.some((w) => normalizeAttendeeName(w) === norm)) return true;
  if (config.self_aliases.some((w) => normalizeAttendeeName(w) === norm)) return true;
  if (selfTitles.some((t) => normalizeAttendeeName(t) === norm)) return true;
  // 纯数字 / 纯时间词不当作人名。
  if (/^[0-9:：\-+./]+$/.test(norm)) return true;
  if (/^(?:周|星期)[一二三四五六日天]$|^\d+[点号日天]/.test(norm)) return true;
  return false;
}

/**
 * 确定性抽取：中文「和/跟/与/同/约/请/找/见/给/带上 + 名单 + 动作词」模式，
 * 以及 `@称呼` 形式。返回去重后的称呼列表（原样大小写/字符）。
 */
export function extractAttendeeMentionsDeterministic(
  text: string,
  options?: { selfTitles?: readonly string[]; config?: typeof ATTENDEE_RESOLUTION_CONFIG }
): string[] {
  const config = options?.config ?? ATTENDEE_RESOLUTION_CONFIG;
  const selfTitles = options?.selfTitles ?? [];
  const utterance = extractUserUtterance(text);
  if (!utterance.trim()) return [];

  const names: string[] = [];
  const seen = new Set<string>();
  const pushName = (raw: string) => {
    let name = raw.trim().replace(TRIM_EDGE_RE, '').trim();
    if (!name) return;
    // 去掉尾部语气/标点（保留原字符）。
    name = name.replace(/[。.!！?？;；:：]+$/gu, '').trim();
    if (!name) return;
    if (isStopMention(name, config, selfTitles)) return;
    const norm = normalizeAttendeeName(name);
    if (!norm || seen.has(norm)) return;
    seen.add(norm);
    names.push(name);
  };

  const triggers = [...config.trigger_words].sort((a, b) => b.length - a.length).map(escapeRegex);
  const triggerRe = new RegExp(`(?:${triggers.join('|')})\\s*([^，。,.!?！？;；\\n]{1,30})`, 'gu');
  const actionSplitRe = new RegExp(`(?:${config.action_verbs.map(escapeRegex).join('|')})`, 'u');
  const sepRe = new RegExp(config.name_separators.map(escapeRegex).join('|'), 'u');

  for (const match of utterance.matchAll(triggerRe)) {
    const segment = (match[1] ?? '').trim();
    if (!segment) continue;
    const head = segment.split(actionSplitRe)[0] ?? segment;
    const parts = head.split(sepRe);
    for (const part of parts) pushName(part);
  }

  // `@称呼` 直接点名（与输入框 @ 引用一致的语义）。
  for (const match of utterance.matchAll(/(?:^|\s)@([^\s@，。,;；!！?？]{1,24})/gu)) {
    pushName(match[1] ?? '');
  }

  return names.slice(0, config.max_mentions);
}

// ---------------------------------------------------------------------------
// 2. LLM 抽取（可注入 invoke → 独立可测；失败降级确定性）
// ---------------------------------------------------------------------------

export function buildAttendeeExtractionPrompt(
  text: string,
  config: typeof ATTENDEE_RESOLUTION_CONFIG = ATTENDEE_RESOLUTION_CONFIG
): string {
  return [
    `用户原话：`,
    text.trim(),
    ``,
    `只抽取「除我以外」的参与者，返回严格 JSON：{"names":["张三","李四"]}。`,
    `规则：`,
    `1. 只出现在「和/跟/与/同/约/请/找/见/给/带上」等词后面的姓名 / 称呼 / 昵称才算参与者；「我/自己」不要放进 names。`,
    `2. 中文姓名保留原样（如「小明」「张三」「李四」）；同音或错别字按原话写法保留，不要擅自改字。`,
    `3. 最多 ${config.max_mentions} 个；没有参与者时返回 {"names":[]}。`,
    `4. 除了 JSON 不要输出任何解释。`,
  ].join('\n');
}

/** 解析 LLM 返回的 `{"names":[...]}`（形状清洗）。 */
export function parseLLMAttendeeNames(raw: string): string[] {
  let parsed: { names?: unknown } | null = null;
  try {
    parsed = extractJsonObject(raw) as { names?: unknown } | null;
  } catch {
    return [];
  }
  if (!parsed || !Array.isArray(parsed.names)) return [];
  return parsed.names
    .filter((n): n is string => typeof n === 'string')
    .map((n) => n.trim())
    .filter((n) => n.length > 0 && n.length <= ATTENDEE_RESOLUTION_CONFIG.max_mention_chars)
    .slice(0, ATTENDEE_RESOLUTION_CONFIG.max_mentions);
}

/**
 * LLM 抽取 + 确定性兜底。任一环节失败都不抛错（返回确定性结果）。
 * 测试时可传 mock invoke；线上由 chat provider 注入。
 */
export async function extractAttendeeNamesWithLLM(
  text: string,
  invoke: AttendeeLLMInvoke | null | undefined,
  options?: { selfTitles?: readonly string[]; config?: typeof ATTENDEE_RESOLUTION_CONFIG }
): Promise<AttendeeLLMExtractionResult> {
  const config = options?.config ?? ATTENDEE_RESOLUTION_CONFIG;
  const deterministic = extractAttendeeMentionsDeterministic(text, options);
  const utterance = extractUserUtterance(text);
  if (!invoke || !utterance) {
    return { names: deterministic, llm_names: [], llm_used: false };
  }
  try {
    const raw = await invoke(buildAttendeeExtractionPrompt(utterance, config), config.llm_prompt_preamble);
    const llmNames = parseLLMAttendeeNames(raw);
    const selfTitles = options?.selfTitles ?? [];
    const merged: string[] = [];
    const seen = new Set<string>();
    for (const name of [...deterministic, ...llmNames]) {
      if (isStopMention(name, config, selfTitles)) continue;
      const norm = normalizeAttendeeName(name);
      if (!norm || seen.has(norm)) continue;
      seen.add(norm);
      merged.push(name);
    }
    return {
      names: merged.slice(0, config.max_mentions),
      llm_names: llmNames,
      llm_used: true,
    };
  } catch (err) {
    return {
      names: deterministic,
      llm_names: [],
      llm_used: false,
      llm_error: err instanceof Error ? err.message : String(err),
    };
  }
}

// ---------------------------------------------------------------------------
// 3. 实体链接（精确 → 昵称 → 同音 → 包含 → 模糊）
// ---------------------------------------------------------------------------

function scoreNameAgainstContact(
  mentionNorm: string,
  mentionHomophone: string,
  contact: AttendeeContactCandidate,
  config: typeof ATTENDEE_RESOLUTION_CONFIG
): AttendeeCandidateScore | null {
  const labels: string[] = [contact.title, ...(contact.nicknames ?? [])];
  let best: AttendeeCandidateScore | null = null;
  const consider = (score: number, match: AttendeeMatchKind) => {
    const rounded = Math.round(score * 1000) / 1000;
    if (!best || rounded > best.score) {
      best = { contact_id: contact.object_id, title: contact.title, score: rounded, match };
    }
  };

  for (let index = 0; index < labels.length; index += 1) {
    const labelRaw = labels[index] ?? '';
    const labelNorm = normalizeAttendeeName(labelRaw);
    if (!labelNorm) continue;
    const isNickname = index > 0;
    if (labelNorm === mentionNorm) {
      consider(isNickname ? 0.96 : 1, isNickname ? 'nickname' : 'exact');
      continue;
    }
    const labelHomophone = homophoneCanonical(labelNorm, config);
    if (mentionHomophone && labelHomophone === mentionHomophone) {
      consider(0.88, 'homophone');
      continue;
    }
    const shorter = mentionNorm.length <= labelNorm.length ? mentionNorm : labelNorm;
    const longer = mentionNorm.length <= labelNorm.length ? labelNorm : mentionNorm;
    if (shorter.length >= config.containment_min_chars && longer.includes(shorter)) {
      consider(0.84, 'containment');
      continue;
    }
    // 同音 + 包含（如「小明」↔「张小鸣」：鸣/明 同音，且「小明」包含在「张小明」里）。
    const hShorter =
      mentionHomophone.length <= labelHomophone.length ? mentionHomophone : labelHomophone;
    const hLonger =
      mentionHomophone.length <= labelHomophone.length ? labelHomophone : mentionHomophone;
    if (hShorter.length >= config.containment_min_chars && hLonger.includes(hShorter)) {
      consider(0.82, 'homophone');
      continue;
    }
    const sim = similarityScore(mentionNorm, labelNorm);
    if (sim >= config.fuzzy_min_score) {
      // 0.6（刚过准入线）→ 0.8（几乎相同，但不等同精确）。
      const span = 1 - config.fuzzy_min_score;
      const score = 0.6 + (span > 0 ? ((sim - config.fuzzy_min_score) / span) * 0.2 : 0);
      consider(Math.min(0.8, score), 'fuzzy');
    }
  }
  return best;
}

export interface LinkMentionResult {
  status: 'matched' | 'ambiguous' | 'unmatched';
  candidates: AttendeeCandidateScore[];
}

/**
 * 把一个称呼链接到联系人库：
 * - matched：top1 ≥ accept_score 且领先 top2 ≥ ambiguous_margin；
 * - ambiguous：命中多个候选（top1 与 top2 太接近，含同名/同名昵称）→ 让用户选择；
 * - unmatched：无足够可信的候选 → 建议新建联系人并加入。
 */
export function linkAttendeeMention(
  mention: string,
  contacts: readonly AttendeeContactCandidate[],
  config: typeof ATTENDEE_RESOLUTION_CONFIG = ATTENDEE_RESOLUTION_CONFIG
): LinkMentionResult {
  const mentionNorm = normalizeAttendeeName(mention);
  if (!mentionNorm) return { status: 'unmatched', candidates: [] };
  const mentionHomophone = homophoneCanonical(mentionNorm, config);

  const scored: AttendeeCandidateScore[] = [];
  for (const contact of contacts) {
    if (!contact || !contact.object_id || !contact.title) continue;
    if (contact.is_self === true) continue; // 「我」由 include_self 统一处理
    const hit = scoreNameAgainstContact(mentionNorm, mentionHomophone, contact, config);
    if (hit) scored.push(hit);
  }
  scored.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title) || a.contact_id.localeCompare(b.contact_id));
  const candidates = scored.slice(0, config.max_candidates_per_mention);
  if (candidates.length === 0) return { status: 'unmatched', candidates: [] };

  const top = candidates[0]!;
  if (top.score < config.accept_score) return { status: 'unmatched', candidates: [] };

  const second = candidates[1];
  if (second && top.score - second.score < config.ambiguous_margin) {
    // 多个候选都足够可信 → 交给用户选择（不要静默猜）。
    return {
      status: 'ambiguous',
      candidates: candidates.filter((c) => c.score >= config.fuzzy_min_score),
    };
  }
  return { status: 'matched', candidates: [top] };
}

// ---------------------------------------------------------------------------
// 4. 组合解析
// ---------------------------------------------------------------------------

function suggestedContactPayload(mention: string): Record<string, unknown> {
  return {
    title: mention,
    is_self: false,
    nicknames: [],
    summary: '',
    content: '',
    status: 'active',
    category: '',
    phone: null,
    email: null,
    organization: null,
    location: null,
    birthday: null,
    anniversaries: [],
    reminder_at: null,
    media_refs: [],
    key_points: [],
  };
}

export interface ResolveAttendeesInput {
  /** 用户原话（可含注入块，内部会剥离）。 */
  text: string;
  contacts: readonly AttendeeContactCandidate[];
  /** 已抽取好的称呼（如 LLM + 确定性合并结果）；省略时内部走确定性抽取。 */
  names?: readonly string[];
  /** 默认 true：把「我」加进参与者。 */
  includeSelf?: boolean;
  /** 联系库「我」不在 contacts 时的回退 id。 */
  selfContactId?: string | null;
  config?: typeof ATTENDEE_RESOLUTION_CONFIG;
}

/**
 * 完整解析：抽取 → 链接 → 分类 + 默认「我」+ 客户端动作清单。
 * 纯函数（无 IO）；triage 内嵌解析与独立端点共用同一套逻辑。
 */
export function resolveAttendees(input: ResolveAttendeesInput): AttendeeResolution {
  const config = input.config ?? ATTENDEE_RESOLUTION_CONFIG;
  const contacts = input.contacts ?? [];
  const selfContact = contacts.find((c) => c.is_self === true);
  const selfTitles = selfContact
    ? [selfContact.title, ...(selfContact.nicknames ?? [])]
    : [];
  const mentions =
    input.names !== undefined
      ? input.names.map((n) => n.trim()).filter(Boolean).slice(0, config.max_mentions)
      : extractAttendeeMentionsDeterministic(input.text, { selfTitles, config });

  const resolved: ResolvedAttendee[] = [];
  const ambiguous: AmbiguousAttendee[] = [];
  const unmatched: UnmatchedAttendee[] = [];
  const resolvedIds = new Set<string>();

  for (const mention of mentions) {
    const linked = linkAttendeeMention(mention, contacts, config);
    if (linked.status === 'matched') {
      const hit = linked.candidates[0]!;
      if (resolvedIds.has(hit.contact_id)) continue;
      resolvedIds.add(hit.contact_id);
      resolved.push({ mention, ...hit });
    } else if (linked.status === 'ambiguous') {
      ambiguous.push({ mention, candidates: linked.candidates });
    } else {
      unmatched.push({ mention, suggested_contact: suggestedContactPayload(mention) });
    }
  }

  const includeSelf = input.includeSelf ?? config.include_self_default;
  const selfContactId = selfContact?.object_id ?? input.selfContactId ?? null;

  const actions: AttendeeAction[] = [];
  for (const item of resolved) {
    actions.push({
      type: 'join_resolved',
      mention: item.mention,
      contact_id: item.contact_id,
      title: item.title,
    });
  }
  if (includeSelf && selfContactId) {
    actions.push({
      type: 'join_resolved',
      mention: selfContact?.title ?? '我',
      contact_id: selfContactId,
      title: selfContact?.title ?? '我',
      self: true,
    });
  }
  for (const item of ambiguous) {
    actions.push({
      type: 'choose_candidate',
      mention: item.mention,
      candidates: item.candidates,
    });
  }
  for (const item of unmatched) {
    actions.push({
      type: 'create_contact_and_join',
      mention: item.mention,
      suggested_contact: item.suggested_contact,
    });
  }

  return {
    mentions,
    resolved,
    ambiguous,
    unmatched,
    include_self: includeSelf,
    self_contact_id: selfContactId,
    actions,
    llm_used: false,
  };
}

/** LLM 抽取 + 链接的一站式入口（独立端点使用；invoke 为空时退化为确定性）。 */
export async function resolveAttendeesWithLLM(input: {
  text: string;
  contacts: readonly AttendeeContactCandidate[];
  invoke?: AttendeeLLMInvoke | null;
  includeSelf?: boolean;
  selfContactId?: string | null;
  config?: typeof ATTENDEE_RESOLUTION_CONFIG;
}): Promise<AttendeeResolution> {
  const config = input.config ?? ATTENDEE_RESOLUTION_CONFIG;
  const selfContact = input.contacts.find((c) => c.is_self === true);
  const selfTitles = selfContact ? [selfContact.title, ...(selfContact.nicknames ?? [])] : [];
  const extraction = await extractAttendeeNamesWithLLM(input.text, input.invoke, {
    selfTitles,
    config,
  });
  const resolution = resolveAttendees({
    text: input.text,
    contacts: input.contacts,
    names: extraction.names,
    includeSelf: input.includeSelf,
    selfContactId: input.selfContactId,
    config,
  });
  return { ...resolution, llm_used: extraction.llm_used };
}
