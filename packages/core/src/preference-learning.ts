/**
 * 反馈驱动的偏好学习（ADR-014）纯函数内核。
 *
 * owner 定调：「偏好注入我觉得有点像根据用户行为进行自我学习，现阶段就像是增加的
 * 调试功能一样，我会给你操作以及相应结果反馈，然后你根据其中进行学习提升」。
 *
 * 所以这里做的不是「自动画像」，而是：
 * 1. 只把用户**已经明确写下的反馈**（👎 不对 / 🤔 不确定 + note）当作证据；
 * 2. 提炼出的东西是**候选**，`validated=false`、`enabled=false`，用户逐条采纳才生效；
 * 3. 注入 prompt 时只取 `enabled` 的条目、总字数 ≤300、按 confidence 截断；
 * 4. 每条偏好都带 `evidence_log_ids`，随时能查到「依据哪几条反馈」，也随时能删。
 *
 * 零 DOM / 零网络依赖 —— 离线兜底聚类与单测都在这里。
 */
import { truncateText } from './ai-debug-log';
import type { AiDebugLog } from './types';

export type AssistedPreferenceKind =
  | 'naming'
  | 'format'
  | 'scope'
  | 'timing'
  | 'tone'
  | 'routing';

export const ASSISTED_PREFERENCE_KINDS: readonly AssistedPreferenceKind[] = [
  'naming',
  'format',
  'scope',
  'timing',
  'tone',
  'routing',
];

export const ASSISTED_PREFERENCE_KIND_LABELS: Record<AssistedPreferenceKind, string> = {
  naming: '命名',
  format: '格式',
  scope: '范围',
  timing: '时间',
  tone: '语气',
  routing: '分流',
};

/** 置信度：1 = 偶发反馈，2 = 多条反馈一致，3 = 用户亲手确认/反复确认。 */
export type AssistedPreferenceConfidence = 1 | 2 | 3;

export const ASSISTED_PREFERENCE_LIMITS = {
  /** 单条偏好文本上限（码点）。 */
  text: 120,
  /** 注入 prompt 的偏好块总字数上限。 */
  promptBlock: 300,
  /** 单条偏好最多保留的证据日志 id 数。 */
  evidence: 20,
  /** 偏好列表上限。 */
  list: 50,
} as const;

/**
 * 一条（用户已确认或待确认的）偏好条目。
 * meta key: `assistant_preferences`（`repository.getMeta<AssistedPreference[]>`）。
 */
export interface AssistedPreference {
  id: string;
  kind: AssistedPreferenceKind;
  /** 一句话偏好（中文祈使句，≤120 字）。 */
  text: string;
  /** 这条偏好从哪几条反馈归纳而来（AI 调试日志 id）。 */
  evidence_log_ids: string[];
  confidence: AssistedPreferenceConfidence;
  /** 只有 true 的条目才注入 prompt（默认 false：提炼出来不等于采纳）。 */
  enabled: boolean;
  created_at: string;
  updated_at: string;
}

/** 候选草稿：模型提炼或离线聚类的产物，尚未落库、默认不启用。 */
export interface PreferenceCandidate {
  kind: AssistedPreferenceKind;
  text: string;
  evidence_log_ids: string[];
  /** 可选建议置信度；缺省时按证据条数推导。 */
  confidence?: AssistedPreferenceConfidence;
}

/** IndexedDB / 服务端 meta key：`assistant_preferences`。 */
export const ASSISTED_PREFERENCES_META_KEY = 'assistant_preferences';

export function isAssistedPreferenceKind(value: unknown): value is AssistedPreferenceKind {
  return (
    typeof value === 'string' &&
    (ASSISTED_PREFERENCE_KINDS as readonly string[]).includes(value)
  );
}

/** 按码点截断（emoji 不会被切成半个）。 */
function capText(value: string, max: number): string {
  return truncateText(value, max) ?? '';
}

function charCount(value: string): number {
  return Array.from(value).length;
}

/** 折叠空白并去首尾空格；非字符串 / 空 → undefined。 */
export function foldPreferenceText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const compact = value.replace(/\s+/g, ' ').trim();
  return compact ? compact : undefined;
}

/** 去重键：大小写 / 空白不敏感的偏好文本。 */
export function preferenceTextKey(value: string): string {
  return (foldPreferenceText(value) ?? '').toLowerCase();
}

/** 证据条数 → 建议置信度（1 / 2 / 3）。 */
export function confidenceForEvidence(count: number): AssistedPreferenceConfidence {
  if (count >= 4) return 3;
  if (count >= 2) return 2;
  return 1;
}

function dedupeEvidence(raw: unknown, max = ASSISTED_PREFERENCE_LIMITS.evidence): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const id = item.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= max) break;
  }
  return out;
}

export interface SanitizeCandidateOptions {
  /**
   * 允许的 evidence_log_ids 白名单（必须来自本次入参日志）。出现白名单外的
   * id（模型编造）→ 整条候选丢弃，绝不悄悄删掉证据保留结论。
   */
  allowedLogIds?: readonly string[];
  /** 已存在的偏好文本：同文本候选视为重复，丢弃。 */
  existingTexts?: readonly string[];
  /** 上限（默认 50）。 */
  max?: number;
}

/**
 * 形状清洗一条候选偏好：拒绝空文本 / 超长 / 未知 kind / 证据为空 / 证据越界。
 * 返回 `{ ok: true, candidate }` 或 `{ ok: false, reason }`（便于日志与单测断言）。
 */
export function validateCandidatePreference(
  raw: unknown,
  options: SanitizeCandidateOptions = {}
):
  | { ok: true; candidate: PreferenceCandidate }
  | { ok: false; reason: 'shape' | 'kind' | 'text' | 'length' | 'evidence' | 'not_allowed' | 'duplicate' } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, reason: 'shape' };
  const record = raw as Record<string, unknown>;
  if (!isAssistedPreferenceKind(record.kind)) return { ok: false, reason: 'kind' };
  const folded = foldPreferenceText(record.text);
  if (!folded) return { ok: false, reason: 'text' };
  // 超长直接拒绝（不静默截断：宁可少一条，也不要话说到一半的偏好）。
  if (charCount(folded) > ASSISTED_PREFERENCE_LIMITS.text) return { ok: false, reason: 'length' };

  const key = preferenceTextKey(folded);
  if ((options.existingTexts ?? []).some((item) => preferenceTextKey(item) === key)) {
    return { ok: false, reason: 'duplicate' };
  }

  const evidence = dedupeEvidence(record.evidence_log_ids);
  if (evidence.length === 0) return { ok: false, reason: 'evidence' };
  if (options.allowedLogIds) {
    const allowed = new Set(options.allowedLogIds);
    for (const id of evidence) {
      if (!allowed.has(id)) return { ok: false, reason: 'not_allowed' };
    }
  }

  const candidate: PreferenceCandidate = {
    kind: record.kind,
    text: folded,
    evidence_log_ids: evidence,
  };
  if (record.confidence === 1 || record.confidence === 2 || record.confidence === 3) {
    candidate.confidence = record.confidence;
  }
  return { ok: true, candidate };
}

/** 批量清洗（模型输出 / 离线聚类统一入口）：保序、去重、按上限截断。 */
export function sanitizePreferenceCandidates(
  raw: unknown,
  options: SanitizeCandidateOptions = {}
): PreferenceCandidate[] {
  if (!Array.isArray(raw)) return [];
  const max = options.max ?? ASSISTED_PREFERENCE_LIMITS.list;
  const existing = [...(options.existingTexts ?? [])];
  const out: PreferenceCandidate[] = [];
  for (const item of raw) {
    if (out.length >= max) break;
    const verdict = validateCandidatePreference(item, {
      ...options,
      existingTexts: existing,
    });
    if (!verdict.ok) continue;
    out.push(verdict.candidate);
    existing.push(verdict.candidate.text);
  }
  return out;
}

/* -------------------------------------------------------------------------- *
 * 离线兜底：按关键词 / 场景聚类（不调模型）
 * -------------------------------------------------------------------------- */

interface FeedbackPattern {
  id: string;
  kind: AssistedPreferenceKind;
  /** 分组标签（写进候选文本前缀，让用户一眼看懂这条从哪来的）。 */
  label: string;
  keywords: readonly string[];
  /** 候选文本模板：`{note}` 替换为用户说明。 */
  template: string;
}

/**
 * 场景表刻意保守：关键词命中才聚类，且只抽取用户**自己写过**的说明作为
 * 候选文本主体 —— 离线路径不做语义发挥，避免"编造偏好"。
 */
const FEEDBACK_PATTERNS: readonly FeedbackPattern[] = [
  {
    id: 'timing_reminder',
    kind: 'timing',
    label: '时间与提醒',
    keywords: ['提醒', '时间', '几点', '时区', '提前', '截止', '迟到', '日期', '日程'],
    template: '时间与提醒：{note}',
  },
  {
    id: 'naming_title',
    kind: 'naming',
    label: '命名',
    keywords: ['标题', '名字', '命名', '重命名', '前缀', '后缀'],
    template: '命名：{note}',
  },
  {
    id: 'format_shape',
    kind: 'format',
    label: '格式',
    keywords: ['格式', '排版', '长度', '太长', '太短', '分段', '列表', 'markdown', '换行'],
    template: '格式：{note}',
  },
  {
    id: 'routing_type',
    kind: 'routing',
    label: '分流',
    keywords: ['分流', '类型', '分类', '误判', '当成', '不该', '应该是', '归到'],
    template: '分流：{note}',
  },
  {
    id: 'scope_objects',
    kind: 'scope',
    label: '处理范围',
    keywords: ['拆成', '拆开', '多条', '合并', '关联', '作用域', '对象'],
    template: '处理范围：{note}',
  },
  {
    id: 'tone_style',
    kind: 'tone',
    label: '语气',
    keywords: ['语气', '说法', '啰嗦', '太正式', '简洁', '口语', '口吻'],
    template: '语气：{note}',
  },
];

const FALLBACK_PATTERN: FeedbackPattern = {
  id: 'general',
  kind: 'scope',
  label: '处理范围',
  keywords: [],
  template: '{note}',
};

function matchFeedbackPattern(note: string): FeedbackPattern {
  const lowered = note.toLowerCase();
  let best: FeedbackPattern = FALLBACK_PATTERN;
  let bestHits = 0;
  for (const pattern of FEEDBACK_PATTERNS) {
    let hits = 0;
    for (const keyword of pattern.keywords) {
      if (keyword && lowered.includes(keyword.toLowerCase())) hits += 1;
    }
    if (hits > bestHits) {
      best = pattern;
      bestHits = hits;
    }
  }
  return best;
}

/**
 * 纯函数离线聚类：取 `verdict ∈ {wrong, unsure}` 且带 `note` 的日志，
 * 按「场景 + 说明文本」聚成候选偏好草稿。
 *
 * - 同一个说明反复出现 → 证据条数增加，置信度提升；
 * - 候选文本 = 场景标签 + 用户原话（≤120 字），不做语义改写；
 * - 不调模型、不落库，调用方拿到候选后仍需用户逐条采纳。
 */
export function groupFeedbackByPattern(logs: readonly AiDebugLog[]): PreferenceCandidate[] {
  if (!logs || logs.length === 0) return [];
  interface Bucket {
    pattern: FeedbackPattern;
    notes: Map<string, { note: string; ids: string[] }>;
  }
  const buckets = new Map<string, Bucket>();

  for (const log of logs) {
    const feedback = log.feedback;
    if (!feedback) continue;
    const verdict = feedback.verdict;
    if (verdict !== 'wrong' && verdict !== 'unsure') continue;
    const note = foldPreferenceText(feedback.note);
    if (!note) continue;
    const pattern = matchFeedbackPattern(note);
    const key = `${pattern.id}::${preferenceTextKey(note)}`;
    const bucket = buckets.get(pattern.id) ?? { pattern, notes: new Map() };
    const entry = bucket.notes.get(key) ?? { note, ids: [] };
    if (entry.ids.length < ASSISTED_PREFERENCE_LIMITS.evidence) {
      if (!entry.ids.includes(log.log_id)) entry.ids.push(log.log_id);
    }
    bucket.notes.set(key, entry);
    buckets.set(pattern.id, bucket);
  }

  const drafts: PreferenceCandidate[] = [];
  for (const bucket of buckets.values()) {
    for (const entry of bucket.notes.values()) {
      const composed = bucket.pattern.template.replace('{note}', entry.note);
      const text = capText(foldPreferenceText(composed) ?? entry.note, ASSISTED_PREFERENCE_LIMITS.text);
      if (!text) continue;
      drafts.push({
        kind: bucket.pattern.kind,
        text,
        evidence_log_ids: [...entry.ids],
        confidence: confidenceForEvidence(entry.ids.length),
      });
    }
  }

  // 置信度降序 → 证据多的优先 → 文本稳定排序（同输入同输出）。
  drafts.sort(
    (a, b) =>
      (b.confidence ?? 1) - (a.confidence ?? 1) ||
      b.evidence_log_ids.length - a.evidence_log_ids.length ||
      a.text.localeCompare(b.text)
  );
  return sanitizePreferenceCandidates(drafts);
}

/* -------------------------------------------------------------------------- *
 * 合并 / 采纳
 * -------------------------------------------------------------------------- */

export interface MergePreferencesResult {
  preferences: AssistedPreference[];
  /** 新增条目 id（调试点采纳时可单独启用）。 */
  addedIds: string[];
  /** 既有条目 id：证据被补充 / 置信度提升（启用状态不变）。 */
  updatedIds: string[];
  /** 重复且无新证据的条目 id。 */
  unchangedIds: string[];
}

export interface MergePreferencesOptions {
  now?: string;
  /** 新条目的 id 生成器（默认 `pref_<n>` 递增，测试可注入）。 */
  idFactory?: (candidate: PreferenceCandidate, index: number) => string;
}

/**
 * 按 text 去重合并候选与既有偏好：
 * - 已有同文本条目 → 并集 evidence_log_ids（≤20 条），有新增证据时 confidence = min(3, +1)，
 *   并把 `updated_at` 刷新；**不**改变 `enabled`（合并 ≠ 采纳）；
 * - 新条目 → `enabled: false`（默认不启用，等用户逐条采纳）。
 */
export function mergePreferences(
  existing: readonly AssistedPreference[],
  candidates: readonly PreferenceCandidate[],
  options: MergePreferencesOptions = {}
): MergePreferencesResult {
  const now = options.now ?? new Date().toISOString();
  const preferences = existing.map((pref) => ({
    ...pref,
    evidence_log_ids: [...pref.evidence_log_ids],
  }));
  const addedIds: string[] = [];
  const updatedIds: string[] = [];
  const unchangedIds: string[] = [];
  const byKey = new Map<string, AssistedPreference>();
  const usedIds = new Set<string>();
  for (const pref of preferences) {
    byKey.set(preferenceTextKey(pref.text), pref);
    usedIds.add(pref.id);
  }

  let sequence = 0;
  const nextId = (candidate: PreferenceCandidate): string => {
    if (options.idFactory) {
      const custom = options.idFactory(candidate, sequence);
      sequence += 1;
      return custom;
    }
    let id = `pref_${Date.parse(now).toString(36)}_${sequence.toString(36)}`;
    while (usedIds.has(id)) {
      sequence += 1;
      id = `pref_${Date.parse(now).toString(36)}_${sequence.toString(36)}`;
    }
    sequence += 1;
    return id;
  };

  for (const candidate of candidates) {
    const verdict = validateCandidatePreference(candidate);
    if (!verdict.ok) continue;
    const clean = verdict.candidate;
    const key = preferenceTextKey(clean.text);
    const hit = byKey.get(key);
    if (hit) {
      const evidence = [...hit.evidence_log_ids];
      let grew = false;
      for (const id of clean.evidence_log_ids) {
        if (evidence.includes(id)) continue;
        if (evidence.length >= ASSISTED_PREFERENCE_LIMITS.evidence) break;
        evidence.push(id);
        grew = true;
      }
      if (!grew) {
        unchangedIds.push(hit.id);
        continue;
      }
      hit.evidence_log_ids = evidence;
      hit.confidence = Math.min(
        3,
        Math.max(hit.confidence, clean.confidence ?? confidenceForEvidence(evidence.length)) + 1
      ) as AssistedPreferenceConfidence;
      hit.updated_at = now;
      updatedIds.push(hit.id);
      continue;
    }
    const id = nextId(clean);
    const pref: AssistedPreference = {
      id,
      kind: clean.kind,
      text: clean.text,
      evidence_log_ids: [...clean.evidence_log_ids],
      confidence: clean.confidence ?? confidenceForEvidence(clean.evidence_log_ids.length),
      // 关键约束：提炼出来的东西默认不启用，用户逐条采纳才注入 prompt。
      enabled: false,
      created_at: now,
      updated_at: now,
    };
    preferences.push(pref);
    byKey.set(key, pref);
    usedIds.add(id);
    addedIds.push(id);
  }

  return {
    preferences: preferences.slice(0, ASSISTED_PREFERENCE_LIMITS.list),
    addedIds,
    updatedIds,
    unchangedIds,
  };
}

/**
 * 采纳：把 `mergePreferences` 的结果里被本次采纳的条目（新增 / 证据强化）
 * 置为 `enabled: true`。用户取消勾选的条目保持原样（不会被这里打开）。
 */
export function adoptPreferences(
  existing: readonly AssistedPreference[],
  adopted: readonly PreferenceCandidate[],
  options: MergePreferencesOptions = {}
): MergePreferencesResult {
  const merged = mergePreferences(existing, adopted, options);
  const touched = new Set([...merged.addedIds, ...merged.updatedIds]);
  const now = options.now ?? new Date().toISOString();
  return {
    ...merged,
    preferences: merged.preferences.map((pref) =>
      touched.has(pref.id) ? { ...pref, enabled: true, updated_at: now } : pref
    ),
  };
}

/** 开关一条偏好（返回新数组；未变更时返回同样内容的新数组）。 */
export function setPreferenceEnabled(
  preferences: readonly AssistedPreference[],
  id: string,
  enabled: boolean,
  now: string = new Date().toISOString()
): AssistedPreference[] {
  return preferences.map((pref) =>
    pref.id === id ? { ...pref, enabled, updated_at: now } : pref
  );
}

/** 编辑一条偏好的文本（折叠空白 + ≤120 字截断；空文本则忽略）。 */
export function updatePreferenceText(
  preferences: readonly AssistedPreference[],
  id: string,
  text: string,
  now: string = new Date().toISOString()
): AssistedPreference[] {
  const folded = foldPreferenceText(text);
  if (!folded) return preferences.map((pref) => ({ ...pref }));
  const capped = capText(folded, ASSISTED_PREFERENCE_LIMITS.text);
  return preferences.map((pref) =>
    pref.id === id ? { ...pref, text: capped, updated_at: now } : { ...pref }
  );
}

/** 删除一条偏好。 */
export function removePreference(
  preferences: readonly AssistedPreference[],
  id: string
): AssistedPreference[] {
  return preferences.filter((pref) => pref.id !== id).map((pref) => ({ ...pref }));
}

/* -------------------------------------------------------------------------- *
 * 注入 prompt
 * -------------------------------------------------------------------------- */

export const PREFERENCE_PROMPT_HEADER = '【偏好】';

export interface PreferencePromptSelection {
  block: string;
  ids: string[];
  /** 因 300 字上限被截掉的条目 id（便于日志说明「本轮没注入哪些」）。 */
  skippedIds: string[];
  chars: number;
}

/**
 * 组装注入块：按 confidence 降序 → 证据多者优先 → 原顺序，
 * 逐条累加直到 300 字上限，超出即截断（低置信 / 靠后的条目被丢弃）。
 */
export function selectPreferencesForPrompt(
  preferences: readonly AssistedPreference[]
): PreferencePromptSelection {
  const eligible = preferences
    .map((pref, index) => ({ pref, index }))
    .filter(({ pref }) => pref.enabled === true)
    .filter(({ pref }) => Boolean(foldPreferenceText(pref.text)))
    .filter(({ pref }) => isAssistedPreferenceKind(pref.kind))
    .sort(
      (a, b) =>
        (b.pref.confidence ?? 1) - (a.pref.confidence ?? 1) ||
        b.pref.evidence_log_ids.length - a.pref.evidence_log_ids.length ||
        a.index - b.index
    );

  const lines: string[] = [];
  const ids: string[] = [];
  const max = ASSISTED_PREFERENCE_LIMITS.promptBlock;
  let used = charCount(PREFERENCE_PROMPT_HEADER);
  for (let i = 0; i < eligible.length; i += 1) {
    const { pref } = eligible[i];
    const text = capText(
      foldPreferenceText(pref.text) ?? '',
      ASSISTED_PREFERENCE_LIMITS.text
    );
    if (!text) continue;
    const line = `- ${text}`;
    const cost = 1 + charCount(line); // '\n' + line
    if (used + cost > max) {
      const skippedIds = eligible.slice(i).map((entry) => entry.pref.id);
      return {
        block: lines.length > 0 ? `${PREFERENCE_PROMPT_HEADER}\n${lines.join('\n')}` : '',
        ids,
        skippedIds,
        chars: used,
      };
    }
    used += cost;
    lines.push(line);
    ids.push(pref.id);
  }
  if (lines.length === 0) return { block: '', ids: [], skippedIds: [], chars: 0 };
  return {
    block: `${PREFERENCE_PROMPT_HEADER}\n${lines.join('\n')}`,
    ids,
    skippedIds: [],
    chars: used,
  };
}

/**
 * 注入用的偏好块：仅 enabled 条目，总字数 ≤300，超出按 confidence 降序截断。
 * 没有可注入条目时返回空串（调用方不需要分支）。
 */
export function buildPreferencePromptBlock(preferences: readonly AssistedPreference[]): string {
  return selectPreferencesForPrompt(preferences).block;
}

/* -------------------------------------------------------------------------- *
 * 读取清洗（meta / 旧数据）
 * -------------------------------------------------------------------------- */

/**
 * 清洗从 meta 读到的任意值：丢弃坏行、未知 kind、空文本、超长文本，
 * 去重（同文本保第一条），补齐时间戳与默认值。
 */
export function sanitizeAssistedPreferences(
  raw: unknown,
  now: string = new Date().toISOString()
): AssistedPreference[] {
  if (!Array.isArray(raw)) return [];
  const out: AssistedPreference[] = [];
  const seenTexts: string[] = [];
  const seenIds = new Set<string>();
  for (const item of raw) {
    if (out.length >= ASSISTED_PREFERENCE_LIMITS.list) break;
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    if (!isAssistedPreferenceKind(record.kind)) continue;
    const folded = foldPreferenceText(record.text);
    if (!folded) continue;
    if (charCount(folded) > ASSISTED_PREFERENCE_LIMITS.text) continue;
    const key = preferenceTextKey(folded);
    if (seenTexts.includes(key)) continue;
    const rawId = typeof record.id === 'string' ? record.id.trim() : '';
    let id = rawId || `pref_loaded_${out.length}`;
    while (seenIds.has(id)) id = `${id}_${out.length}`;
    const createdAt =
      typeof record.created_at === 'string' && record.created_at.trim()
        ? record.created_at
        : now;
    const updatedAt =
      typeof record.updated_at === 'string' && record.updated_at.trim()
        ? record.updated_at
        : createdAt;
    out.push({
      id,
      kind: record.kind,
      text: folded,
      evidence_log_ids: dedupeEvidence(record.evidence_log_ids),
      confidence:
        record.confidence === 1 || record.confidence === 2 || record.confidence === 3
          ? record.confidence
          : confidenceForEvidence(dedupeEvidence(record.evidence_log_ids).length),
      // 脏数据里 enabled 非 true 一律视为未启用（安全默认）。
      enabled: record.enabled === true,
      created_at: createdAt,
      updated_at: updatedAt,
    });
    seenTexts.push(key);
    seenIds.add(id);
  }
  return out;
}

/** 设置页统计行：总数 / 已启用 / 待确认（enabled=false 的候选）。 */
export function summarizePreferences(preferences: readonly AssistedPreference[]): {
  total: number;
  enabled: number;
  disabled: number;
  evidenceLogs: number;
} {
  let enabled = 0;
  const logs = new Set<string>();
  for (const pref of preferences) {
    if (pref.enabled) enabled += 1;
    for (const id of pref.evidence_log_ids) logs.add(id);
  }
  return {
    total: preferences.length,
    enabled,
    disabled: preferences.length - enabled,
    evidenceLogs: logs.size,
  };
}

/** 「依据哪几条反馈」展示：按 id 找到对应日志的输入摘要。 */
export function describePreferenceEvidence(
  preference: Pick<AssistedPreference, 'evidence_log_ids'>,
  logs: readonly AiDebugLog[]
): Array<{ logId: string; summary: string; createdAt?: string; note?: string }> {
  const byId = new Map(logs.map((log) => [log.log_id, log]));
  return preference.evidence_log_ids.map((logId) => {
    const log = byId.get(logId);
    if (!log) return { logId, summary: '（这条反馈已删除）' };
    const summary = capText(foldPreferenceText(log.input_text) ?? '（空输入）', 60);
    return {
      logId,
      summary,
      ...(log.created_at ? { createdAt: log.created_at } : {}),
      ...(log.feedback?.note ? { note: capText(log.feedback.note, 120) } : {}),
    };
  });
}
