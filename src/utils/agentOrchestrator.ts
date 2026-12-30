/**
 * A1 最小 Agent 客户端 Orchestrator（ADR-007 Phase A）。
 *
 * `/api/ai/agent` 只负责「看工具清单 → 输出 steps[]」（无状态推理）。
 * 本模块在客户端顺序执行这些步骤，写库全部经过注入的原语（App 持有的
 * repository / UndoBatch / field_locks 单一写路径）：
 *
 * - 每步重新按白名单校验（`sanitizeAgentSteps` + 对象引用校验 + spec 作用域）；
 * - `create_object` / `create_task` 返回的真实 object_id 通过 `temp_id` 解析给
 *   后续步骤；
 * - `search_objects` / `get_object` 命中的本机对象 id 加入本轮可引用集合
 *   （模型编造的 id 永远过不了这一关）；
 * - 单步失败/被拒 → 记 correction 并继续后续步骤（不中断安全步）。
 *
 * 纯逻辑、零 DOM/网络依赖：单测用内存实现注入 `AgentPlanContext` 即可。
 */
import {
  AGENT_MAX_OBSERVATION_CHARS,
  AGENT_MAX_ROUNDS,
  AGENT_MAX_STEPS,
  AGENT_RELATION_KINDS,
  AGENT_STEP_TIMEOUT_MS,
  AGENT_TOTAL_TIMEOUT_MS,
  SPEC_URNS,
  getSpec,
  isToolAllowedForScopes,
  isUrlInSourceText,
  decideControlledFetch,
  isCalendarToolName,
  runCalendarTool,
  reclassifyLongTermRecurringItem,
  sanitizeAgentSteps,
  sanitizeAnswer,
  summarizeFetchedPage,
  validateObjectPayload,
  type AgentObservation,
  type AgentRelationKind,
  type AgentToolPermission,
  type AgentToolSpec,
  type AgentStep,
  type AnswerCitation,
  type AnswerPayload,
  type ProcessingOutputRef,
  type ShiguangObject,
} from '@shiguang/core';
import { getObjectTitle, getSpecLabel } from './format';
import type { FetchPageResult } from '../services/clipCaptureClient';

// ---------------------------------------------------------------------------
// Intent detection: only compound / multi-step inputs take the agent route
// ---------------------------------------------------------------------------

/** 复合/多步意图的连接词（单一目标 + 无连接词 → 继续走单轮 triage）。 */
const AGENT_INTENT_MARKERS = [
  '顺便',
  '并把',
  '并且',
  '同时',
  '关联',
  '关联上',
  '关联到',
  '然后',
  '再把',
  '整理',
  '还有',
  '另外',
  '顺便把',
] as const;

/** 对象类型线索词：出现 ≥2 个不同类型线索才算「多对象」。 */
const SPEC_CLUE_KEYWORDS: ReadonlyArray<{ specUrn: string; keywords: readonly string[] }> = [
  {
    specUrn: SPEC_URNS.EVENT,
    keywords: ['会议', '开会', '日程', '预约', '行程', '活动', '体检', '见面', '聚餐', '约会', '面试'],
  },
  {
    specUrn: SPEC_URNS.CONTACT,
    keywords: ['联系人', '电话', '微信', '邮箱', '生日', '纪念日', '朋友', '同事', '同学'],
  },
  {
    specUrn: SPEC_URNS.NOTE,
    keywords: ['笔记', '纪要', '记录', '文章', '总结', '报告', '文档', '草稿', '清单'],
  },
  {
    specUrn: SPEC_URNS.BILL,
    keywords: ['账单', '扣款', '续费', '订阅', '发票', '预算', '块钱', '元', '¥'],
  },
  { specUrn: SPEC_URNS.TODO, keywords: ['待办', '提醒', '别忘', '记得'] },
  { specUrn: SPEC_URNS.TASK, keywords: ['任务', '帮我执行', '自动化'] },
  { specUrn: SPEC_URNS.IDEA, keywords: ['灵感', '想法', '点子'] },
  { specUrn: SPEC_URNS.CLIP, keywords: ['http://', 'https://', 'www.', '链接', '网址'] },
  { specUrn: SPEC_URNS.MEDIA, keywords: ['截图', '照片', '拍照', '录屏', '图片', '语音', '附件'] },
];

export interface IntentCandidateLike {
  object_id: string;
  title: string;
  spec_urn: string;
}

/**
 * 是否值得走多步 Agent（而不是单轮 triage）：
 * 命中复合连接词 **且**（文本覆盖 ≥2 种对象类型线索 **或** 提到了候选对象里的
 * 标题)。简单单目标输入（「明天下午3点和张三开会」「把这个账单金额改成 168」）
 * 一律返回 false，保留既有 `/api/ai/triage` 路径，避免每次输入多一次调用。
 */
/**
 * 受控联网抓取的对话级授权（ADR-013）：直接复用 `@shiguang/core` 的
 * `decideControlledFetch`（单一事实来源）。
 *
 * 三个条件同时成立才授予 `network_read`（`fetch_page`）：
 * 1. 用户原文里有一个 http(s) URL（这里只校协议；完整 SSRF 红线
 *    ——禁内网 / 回环 / 云元数据 / 逐跳重定向复验——在服务端
 *    `server/clip/url-guard.ts` 与 `server/clip/capture.ts` 执行）；
 * 2. 原文明确表达「获取 / 查 / 看 / 总结 / 写笔记」意图；
 * 3. 不是 task 运行时的长任务路径。
 */
function isHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export type ControlledFetchDecision = ReturnType<typeof decideControlledFetch>;

export function decideAgentFetchPermission(
  text: string,
  options: { longTask?: boolean; hasAttachments?: boolean } = {}
): ControlledFetchDecision {
  return decideControlledFetch(text, { ...options, isSafeUrl: isHttpUrl });
}

/** 本次对话是否授权 `fetch_page`（`network_read`）——仅受控对话路径。 */
export function allowsControlledFetch(
  text: string,
  options: { longTask?: boolean; hasAttachments?: boolean } = {}
): boolean {
  return decideAgentFetchPermission(text, options).allowed;
}

/**
 * task 运行时 / 对话路径的权限档位解析（ADR-013）：
 * - `local_read` 长任务 → `local_read`；
 * - 其它长任务 → `local_write`（任务运行**不**联网）；
 * - 对话路径命中受控抓取 → `local_write` + `network_read`（并集授予）；
 * - 带本地附件（含解析出的文档正文）→ 一律不授予 `network_read`。
 */
export function resolveAgentPermissionScopes(input: {
  text: string;
  longTask?: boolean;
  hasAttachments?: boolean;
  base?: readonly AgentToolPermission[];
}): AgentToolPermission[] {
  const base = input.base ?? ['local_write'];
  const scopes = new Set<AgentToolPermission>(base);
  if (!input.longTask && !input.hasAttachments && decideAgentFetchPermission(input.text).allowed) {
    scopes.add('network_read');
  }
  return [...scopes];
}

export function detectAgentIntent(
  text: string,
  candidates: readonly IntentCandidateLike[] = []
): boolean {
  const clean = (text ?? '').trim();
  if (!clean) return false;
  const lower = clean.toLowerCase();
  const hasMarker = AGENT_INTENT_MARKERS.some((marker) => lower.includes(marker.toLowerCase()));
  if (!hasMarker) return false;
  const specs = new Set<string>();
  for (const clue of SPEC_CLUE_KEYWORDS) {
    if (clue.keywords.some((kw) => lower.includes(kw.toLowerCase()))) specs.add(clue.specUrn);
  }
  for (const candidate of candidates) {
    const title = (candidate.title ?? '').trim();
    if (title.length >= 2 && lower.includes(title.toLowerCase())) specs.add(candidate.spec_urn);
  }
  return specs.size >= 2;
}

/**
 * Compact schema digest for the allowed specs (prompt injection, ADR-004 §2.2
 * full-field creation contract). Lists each spec's required + optional field
 * names only — the field semantics stay in the shared system instruction.
 */
export function buildAgentSchemaDigest(allowedSpecUrns: readonly string[]): string {
  const lines: string[] = [];
  for (const urn of allowedSpecUrns) {
    const spec = getSpec(urn);
    if (!spec) continue;
    const properties = spec.payload_schema?.properties ?? {};
    const required = new Set(spec.payload_schema?.required ?? []);
    const fields = Object.keys(properties)
      .map((key) => (required.has(key) ? `${key}*` : key))
      .join(', ');
    lines.push(`- ${urn}（${getSpecLabel(urn)}；* 为必填）: ${fields}`);
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Orchestrator
// ---------------------------------------------------------------------------

export interface AgentCreateObjectInput {
  specUrn: string;
  payload: Record<string, unknown>;
  tags: string[];
  tempId?: string;
}

export interface AgentPatchObjectInput {
  target: ShiguangObject;
  payload: Record<string, unknown>;
  tags: string[];
  summaryPrefix?: string;
}

export interface AgentCreateTaskInput {
  content: string;
  title?: string;
  tags: string[];
  permissionScope?: string;
}

/**
 * 受控联网抓取的单步上限（ADR-013）：服务端抓取本身 15s 超时 + 逐跳重定向，
 * 这里比 20s 的本地工具上限宽一点，避免正常抓取被误判成超时。
 */
export const AGENT_FETCH_STEP_TIMEOUT_MS = 40_000;

/** 一次成功抓取在本地保留的原文（供本轮 create_object(note) 使用，不外发）。 */
export interface FetchedPageRecord {
  url: string;
  finalUrl: string;
  title: string;
  siteName: string;
  contentMarkdown: string;
  fetchedAt: string;
}

/**
 * Write primitives injected by App.tsx (single writer): every method must
 * record undo snapshots into the active UndoBatch and respect `field_locks`.
 */
export interface AgentPlanContext {
  /** Candidate whitelist (+ object-scope target) the model may reference. */
  allowedIds: ReadonlySet<string>;
  /** Scope-locked spec urns for new objects (empty = no extra restriction). */
  allowedSpecUrns?: readonly string[];
  /** L4 task permission scope: tools outside TOOLS_BY_PERMISSION are refused. */
  permissionScope?: AgentToolPermission;
  /**
   * 多档位并集（ADR-013）：对话路径可同时授予 `local_write` + `network_read`。
   * 给定本字段时它与 `permissionScope` 取并集（任一档位放行即通过）。
   */
  permissionScopes?: readonly AgentToolPermission[];
  /**
   * 受控联网抓取执行器（ADR-013）：只有 `network_read` 档位才注入。未注入时
   * `fetch_page` 步骤一律被拒（处理本地数据 / 长任务运行时不联网）。
   */
  fetchPage?: (url: string) => Promise<FetchPageResult>;
  /**
   * 用户原始输入：`fetch_page` 的 url 必须逐字出现在这里（客户端二次校验，
   * 服务端还会再校验一次）。只在本地比对，不外发。
   */
  networkSourceText?: string;
  /** 本轮已抓取的原文本地缓存（跨轮共享；供 create_object(note) 用全文）。 */
  fetchedPages?: Map<string, FetchedPageRecord>;
  /**
 * Shared temp_id → object_id map across observation-loop rounds, so a later
 * round can reference `{temp_id:'ev1'}` created in an earlier round.
 */
  tempIds?: Map<string, string>;
  listObjects(): Promise<ShiguangObject[]>;
  getObject(objectId: string): Promise<ShiguangObject | null>;
  createObject(input: AgentCreateObjectInput): Promise<ShiguangObject>;
  patchObject(input: AgentPatchObjectInput): Promise<{ object: ShiguangObject; changed: boolean }>;
  createTask(input: AgentCreateTaskInput): Promise<ShiguangObject>;
  putRelation(input: { srcId: string; dstId: string; kind: AgentRelationKind }): Promise<void>;
}

/**
 * 把本轮抓取到的原文回填到新建对象里（ADR-013）：
 * - note：`payload.content` 为空时用最近一次抓取的 Markdown 正文（末尾标来源 URL）；
 * - clip：`payload.content` 为空且 `payload.source_url` 命中本次抓取时回填（避免模型
 *   只能看到 ≤600 字摘要而无正文）。
 *
 * 只在正文为空时生效：模型自己写了正文就尊重模型的（不覆盖已有内容）。
 */
export function applyFetchedContentFallback(
  specUrn: string,
  payload: Record<string, unknown>,
  fetchedPages: ReadonlyMap<string, FetchedPageRecord>
): Record<string, unknown> {
  if (fetchedPages.size === 0) return payload;
  const existing = typeof payload.content === 'string' ? payload.content.trim() : '';
  if (existing) return payload;
  const pages = Array.from(fetchedPages.values());
  let page: FetchedPageRecord | undefined;
  if (specUrn === SPEC_URNS.CLIP) {
    const sourceUrl = typeof payload.source_url === 'string' ? payload.source_url.trim() : '';
    page = sourceUrl
      ? pages.find((item) => item.url === sourceUrl || item.finalUrl === sourceUrl)
      : undefined;
  } else if (specUrn === SPEC_URNS.NOTE) {
    page = pages[pages.length - 1];
  }
  if (!page) return payload;
  const body = page.contentMarkdown.trim();
  if (!body) return payload;
  const source = page.finalUrl || page.url;
  return {
    ...payload,
    content: `${body}\n\n---\n来源：${source}`,
  };
}

export interface AgentStepResult {
  /** 1-based global step index (across loop rounds when offset is given). */
  step_index: number;
  tool: string;
  ok: boolean;
  /** Clipped human/model-readable summary (≤600 chars). */
  result_summary: string;
}

export interface AgentPlanOutcome {
  /** created / updated outputs (ProcessingRun.outputs shape). */
  outputs: ProcessingOutputRef[];
  /** Human-readable relation lines for the toast summary. */
  relationNotes: string[];
  /** Refused / failed steps (ProcessingRun.output_corrections). */
  corrections: string[];
  /** Objects created (in creation order). */
  createdIds: string[];
  /** All objects written or referenced (for「查看对象」/ @ 引用串联). */
  affectedIds: string[];
  /**
   * Model-provided answer (ADR-011): `{ text }` or `{ text, citations }`
   * (top-level or `answer` step). **Not** whitelist-filtered here — the
   * client entry (`resolveClientAnswer`) filters citations with allowedIds.
   */
  answer?: AnswerPayload;
  executedSteps: number;
  skippedSteps: number;
  /** Per-step observation records (feed into the next planning round). */
  stepResults: AgentStepResult[];
}

interface ResolvedRef {
  object: ShiguangObject;
}

function isLive(object: ShiguangObject): boolean {
  return !object.deleted_at && !object.purged_at;
}

function pushCorrection(corrections: string[], message: string): void {
  const trimmed = message.trim().slice(0, 160);
  if (trimmed) corrections.push(trimmed);
}

function objectTitleOrId(object: ShiguangObject): string {
  return getObjectTitle(object) || object.object_id;
}

function summarizePayloadFields(payload: Record<string, unknown>): string {
  const keys = Object.keys(payload).filter((key) => key !== 'title');
  if (keys.length === 0) return '';
  return keys.slice(0, 4).join('、');
}

function clipSummary(text: string): string {
  return text.trim().slice(0, AGENT_MAX_OBSERVATION_CHARS);
}

export interface ExecuteAgentPlanInput {
  steps: readonly AgentStep[];
  /** `{ text, citations? }` or legacy plain string (sanitized via `sanitizeAnswer`). */
  answer?: AnswerPayload | string;
  ctx: AgentPlanContext;
  /** Global step index offset when this plan is a later observation-loop round. */
  stepIndexOffset?: number;
  /** Per tool-call timeout (ADR-007 D5: 20s per step). */
  stepTimeoutMs?: number;
}

/**
 * Wraps every async write/read primitive with a per-call timeout so one hung
 * tool call degrades into a `correction` instead of stalling the whole loop.
 */
function withStepTimeouts(ctx: AgentPlanContext, timeoutMs: number): AgentPlanContext {
  const guard = <T>(fn: () => Promise<T>, label: string, budgetMs = timeoutMs): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new Error(`${label} 执行超时（>${Math.round(budgetMs / 1000)}s）`));
      }, budgetMs);
      fn().then(
        (value) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(value);
        },
        (err) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          reject(err);
        }
      );
    });
  return {
    ...ctx,
    listObjects: () => guard(() => ctx.listObjects(), 'listObjects'),
    getObject: (objectId) => guard(() => ctx.getObject(objectId), 'getObject'),
    createObject: (input) => guard(() => ctx.createObject(input), 'createObject'),
    patchObject: (input) => guard(() => ctx.patchObject(input), 'patchObject'),
    createTask: (input) => guard(() => ctx.createTask(input), 'createTask'),
    putRelation: (input) => guard(() => ctx.putRelation(input), 'putRelation'),
    ...(ctx.fetchPage
      ? {
          // 联网抓取比本地工具慢：单独放宽到 AGENT_FETCH_STEP_TIMEOUT_MS
          //（本地默认仍为 min(timeoutMs, AGENT_STEP_TIMEOUT_MS) 语义）。
          fetchPage: (url: string) =>
            guard(
              () => ctx.fetchPage!(url),
              'fetchPage',
              Math.max(timeoutMs, AGENT_FETCH_STEP_TIMEOUT_MS)
            ),
        }
      : {}),
  };
}

/**
 * Executes a sanitized plan sequentially against the injected primitives.
 * Never throws: every step failure becomes a correction and the remaining
 * safe steps still run.
 */
export async function executeAgentPlan(input: ExecuteAgentPlanInput): Promise<AgentPlanOutcome> {
  const stepTimeoutMs = input.stepTimeoutMs ?? AGENT_STEP_TIMEOUT_MS;
  const ctx = stepTimeoutMs > 0 ? withStepTimeouts(input.ctx, stepTimeoutMs) : input.ctx;
  const outputs: ProcessingOutputRef[] = [];
  const relationNotes: string[] = [];
  const corrections: string[] = [];
  const createdIds: string[] = [];
  const affectedIds: string[] = [];
  const stepResults: AgentStepResult[] = [];
  const stepOffset = input.stepIndexOffset ?? 0;
  const rememberAffected = (id: string) => {
    if (id && !affectedIds.includes(id)) affectedIds.push(id);
  };
  const initialAnswer = sanitizeAnswer(input.answer);
  let answerText = initialAnswer?.text ?? '';
  const answerCitations: AnswerCitation[] = [...(initialAnswer?.citations ?? [])];
  let executedSteps = 0;
  let skippedSteps = 0;

  // Client-side re-validation (defense in depth): the server already ran the
  // same sanitizer, but the client never trusts the wire blindly.
  const sanitized = sanitizeAgentSteps(input.steps);
  for (const message of sanitized.corrections) pushCorrection(corrections, message);

  /** Ids the model is allowed to resolve (candidates ∪ search hits ∪ created). */
  const allowedIds = new Set<string>(ctx.allowedIds);
  const tempIds = input.ctx.tempIds ?? new Map<string, string>();
  /** 本轮抓取到的原文（ADR-013）：create_object(note/clip) 可回填。 */
  const fetchedPages = input.ctx.fetchedPages ?? new Map<string, FetchedPageRecord>();
  const liveObjects = new Map<string, ShiguangObject>();
  const refreshLive = async () => {
    const list = await ctx.listObjects();
    liveObjects.clear();
    for (const object of list) {
      if (isLive(object)) liveObjects.set(object.object_id, object);
    }
  };
  await refreshLive();

  const getFresh = async (objectId: string): Promise<ShiguangObject | null> => {
    const fresh = await ctx.getObject(objectId);
    if (!fresh || !isLive(fresh)) return null;
    liveObjects.set(objectId, fresh);
    return fresh;
  };

  const allowedSpecs = new Set(ctx.allowedSpecUrns ?? []);

  const resolveRef = async (
    raw: unknown,
    label: string
  ): Promise<ResolvedRef | { reason: string }> => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { reason: `${label} 引用形状非法` };
    }
    const record = raw as Record<string, unknown>;
    if (typeof record.temp_id === 'string' && record.temp_id.trim()) {
      const tempKey = record.temp_id.trim();
      const mapped = tempIds.get(tempKey);
      if (!mapped) return { reason: `${label} temp_id=${tempKey} 尚未创建` };
      const fresh = await getFresh(mapped);
      if (!fresh) return { reason: `${label} temp_id=${tempKey} 指向的对象不存在` };
      return { object: fresh };
    }
    if (typeof record.object_id === 'string' && record.object_id.trim()) {
      const objectId = record.object_id.trim();
      if (!allowedIds.has(objectId)) {
        return { reason: `${label} object_id=${objectId} 不在候选/本轮检索结果中（疑似编造）` };
      }
      const fresh = await getFresh(objectId);
      if (!fresh) return { reason: `${label} object_id=${objectId} 对象不存在` };
      return { object: fresh };
    }
    if (typeof record.title === 'string' && record.title.trim()) {
      const title = record.title.trim();
      const specUrn = typeof record.spec_urn === 'string' ? record.spec_urn.trim() : '';
      const matches = Array.from(liveObjects.values()).filter(
        (object) =>
          objectTitleOrId(object).trim() === title &&
          (!specUrn || object.spec_urn === specUrn) &&
          allowedIds.has(object.object_id)
      );
      if (matches.length === 1) return { object: matches[0]! };
      return {
        reason:
          matches.length === 0
            ? `${label} 按标题「${title}」未命中候选对象`
            : `${label} 按标题「${title}」命中多个对象（不猜测）`,
      };
    }
    return { reason: `${label} 缺少 object_id / temp_id / title` };
  };

  for (let index = 0; index < sanitized.steps.length; index += 1) {
    const step = sanitized.steps[index]!;
    const stepLabel = `step#${index + 1} ${step.tool}`;
    const stepIndex = stepOffset + index + 1;
    let stepOk = false;
    let stepSummary = '';
    const correctionsBefore = corrections.length;

    // L4 task permission_scope whitelist (ADR-007 §3.3 / ADR-013): tool must be
    // inside TOOLS_BY_PERMISSION[scope]; `network`/`exec` stay closed, 受控联网
    // 只在 `network_read` 档位（且仅 `fetch_page`）。
    const grantedScopes: AgentToolPermission[] = [
      ...(ctx.permissionScope ? [ctx.permissionScope] : []),
      ...(ctx.permissionScopes ?? []),
    ];
    if (grantedScopes.length > 0 && !isToolAllowedForScopes(step.tool, grantedScopes)) {
      const scopeLabel = grantedScopes.join('+');
      pushCorrection(
        corrections,
        `${stepLabel} 工具 ${step.tool} 超出任务权限范围 ${scopeLabel}，已跳过`
      );
      skippedSteps += 1;
      stepResults.push({
        step_index: stepIndex,
        tool: step.tool,
        ok: false,
        result_summary: clipSummary(`权限不足：${scopeLabel} 不允许 ${step.tool}`),
      });
      continue;
    }

    try {
      switch (step.tool) {
        case 'search_objects': {
          const query = String(step.args.query ?? '').trim().toLowerCase();
          const specUrn = typeof step.args.spec_urn === 'string' ? step.args.spec_urn.trim() : '';
          const limit = Math.min(8, Math.max(1, Number(step.args.limit) || 5));
          if (!query) {
            pushCorrection(corrections, `${stepLabel} 缺少 query`);
            skippedSteps += 1;
            break;
          }
          const hits = Array.from(liveObjects.values())
            .filter((object) => {
              if (specUrn && object.spec_urn !== specUrn) return false;
              const haystack = [
                objectTitleOrId(object),
                ...(Array.isArray(object.tags) ? object.tags : []),
                typeof object.payload?.content === 'string' ? object.payload.content : '',
                typeof object.payload?.summary === 'string' ? object.payload.summary : '',
              ]
                .join('\n')
                .toLowerCase();
              return haystack.includes(query);
            })
            .slice(0, limit);
          for (const hit of hits) {
            allowedIds.add(hit.object_id);
            rememberAffected(hit.object_id);
          }
          if (hits.length === 0) {
            pushCorrection(corrections, `${stepLabel}「${step.args.query}」未检索到已有对象`);
          }
          stepOk = true;
          stepSummary =
            hits.length > 0
              ? `检索「${String(step.args.query ?? '').trim()}」命中 ${hits.length} 条：${hits
                  .map((hit) => `${hit.object_id} ${objectTitleOrId(hit)}`)
                  .join('；')}`
              : `检索「${String(step.args.query ?? '').trim()}」未命中已有对象`;
          executedSteps += 1;
          break;
        }
        case 'get_object': {
          const objectId = String(step.args.object_id ?? '').trim();
          if (!allowedIds.has(objectId)) {
            pushCorrection(
              corrections,
              `${stepLabel} object_id=${objectId} 不在候选/本轮检索结果中（疑似编造）`
            );
            skippedSteps += 1;
            break;
          }
          const fresh = await getFresh(objectId);
          if (!fresh) {
            pushCorrection(corrections, `${stepLabel} object_id=${objectId} 对象不存在`);
            skippedSteps += 1;
            break;
          }
          rememberAffected(fresh.object_id);
          stepOk = true;
          stepSummary = `读取${getSpecLabel(fresh.spec_urn)}「${objectTitleOrId(fresh)}」(${fresh.object_id})`;
          executedSteps += 1;
          break;
        }
        case 'create_object': {
          const requestedSpecUrn = String(step.args.spec_urn ?? '').trim();
          const fetchedPayload = applyFetchedContentFallback(
            requestedSpecUrn,
            step.args.payload as Record<string, unknown>,
            fetchedPages
          );
          // Owner 澄清（ADR-023 §1.6）：长期循环提醒（生日/纪念日/节假日循环/长期定期）
          // 应落日程 event，不是待办 —— 模型给了 todo + 长期循环规则时确定性改判。
          const reclassified = reclassifyLongTermRecurringItem(
            requestedSpecUrn,
            fetchedPayload,
            new Date(),
            -new Date().getTimezoneOffset(),
            { allowedSpecUrns: Array.from(allowedSpecs) }
          );
          const specUrn = reclassified.specUrn;
          const payload = reclassified.payload;
          if (reclassified.converted && reclassified.reason) {
            pushCorrection(corrections, `${stepLabel} ${reclassified.reason}，已改判为日程`);
          }
          const tags = Array.isArray(step.args.tags) ? (step.args.tags as string[]) : [];
          const tempId = typeof step.args.temp_id === 'string' ? step.args.temp_id.trim() : '';
          const spec = getSpec(specUrn);
          if (!spec) {
            pushCorrection(corrections, `${stepLabel} spec_urn=${specUrn} 未注册`);
            skippedSteps += 1;
            break;
          }
          if (allowedSpecs.size > 0 && !allowedSpecs.has(specUrn)) {
            pushCorrection(corrections, `${stepLabel} spec_urn=${specUrn} 超出当前作用域`);
            skippedSteps += 1;
            break;
          }
          if (!validateObjectPayload(specUrn, payload).valid) {
            pushCorrection(corrections, `${stepLabel} 缺少必填字段（已按客户端默认值补齐）`);
          }
          const created = await ctx.createObject({ specUrn, payload, tags, ...(tempId ? { tempId } : {}) });
          if (tempId) tempIds.set(tempId, created.object_id);
          allowedIds.add(created.object_id);
          createdIds.push(created.object_id);
          rememberAffected(created.object_id);
          liveObjects.set(created.object_id, created);
          outputs.push({
            object_id: created.object_id,
            spec_urn: created.spec_urn,
            action: 'created',
            summary: `新建${getSpecLabel(created.spec_urn)}「${objectTitleOrId(created)}」`,
          });
          stepOk = true;
          stepSummary = `新建${getSpecLabel(created.spec_urn)}「${objectTitleOrId(created)}」(${created.object_id})`;
          executedSteps += 1;
          break;
        }
        case 'create_task': {
          const content = String(step.args.content ?? '').trim();
          const title = typeof step.args.title === 'string' ? step.args.title.trim() : undefined;
          const tags = Array.isArray(step.args.tags) ? (step.args.tags as string[]) : [];
          const permissionScope =
            typeof step.args.permission_scope === 'string' ? step.args.permission_scope : undefined;
          const tempId = typeof step.args.temp_id === 'string' ? step.args.temp_id.trim() : '';
          if (allowedSpecs.size > 0 && !allowedSpecs.has(SPEC_URNS.TASK)) {
            pushCorrection(corrections, `${stepLabel} 超出当前作用域（未允许 task）`);
            skippedSteps += 1;
            break;
          }
          const created = await ctx.createTask({
            content,
            ...(title ? { title } : {}),
            tags,
            ...(permissionScope ? { permissionScope } : {}),
          });
          if (tempId) tempIds.set(tempId, created.object_id);
          allowedIds.add(created.object_id);
          createdIds.push(created.object_id);
          rememberAffected(created.object_id);
          liveObjects.set(created.object_id, created);
          outputs.push({
            object_id: created.object_id,
            spec_urn: created.spec_urn,
            action: 'created',
            summary: `新建任务「${objectTitleOrId(created)}」`,
          });
          stepOk = true;
          stepSummary = `新建任务「${objectTitleOrId(created)}」(${created.object_id})`;
          executedSteps += 1;
          break;
        }
        case 'patch_object':
        case 'set_reminder': {
          const rawRef = { object_id: step.args.object_id };
          const resolved = await resolveRef(rawRef, stepLabel);
          if ('reason' in resolved) {
            pushCorrection(corrections, `${stepLabel} ${resolved.reason}`);
            skippedSteps += 1;
            break;
          }
          const target = resolved.object;
          const payload: Record<string, unknown> =
            step.tool === 'patch_object'
              ? ((step.args.payload as Record<string, unknown>) ?? {})
              : { reminder_at: step.args.reminder_at ?? null };
          const tags =
            step.tool === 'patch_object' && Array.isArray(step.args.tags)
              ? (step.args.tags as string[])
              : [];
          const applied = await ctx.patchObject({
            target,
            payload,
            tags,
            summaryPrefix: step.tool === 'set_reminder' ? '设置提醒' : '更新已有对象',
          });
          if (!applied.changed) {
            pushCorrection(corrections, `${stepLabel} 对「${objectTitleOrId(target)}」无字段变更（可能被人工锁拦截）`);
            skippedSteps += 1;
            break;
          }
          liveObjects.set(applied.object.object_id, applied.object);
          rememberAffected(applied.object.object_id);
          const changedFields = summarizePayloadFields(payload);
          const outSummary =
            step.tool === 'set_reminder'
              ? `设置${getSpecLabel(applied.object.spec_urn)}「${objectTitleOrId(applied.object)}」提醒${
                  step.args.reminder_at ? '' : '（取消）'
                }`
              : `更新${getSpecLabel(applied.object.spec_urn)}「${objectTitleOrId(applied.object)}」${
                  changedFields ? `（${changedFields}）` : ''
                }`;
          outputs.push({
            object_id: applied.object.object_id,
            spec_urn: applied.object.spec_urn,
            action: 'updated',
            summary: outSummary,
          });
          stepOk = true;
          stepSummary = `${outSummary}(${applied.object.object_id})`;
          executedSteps += 1;
          break;
        }
        case 'set_relation': {
          const kind = String(step.args.kind ?? '').trim() as AgentRelationKind;
          if (!(AGENT_RELATION_KINDS as readonly string[]).includes(kind)) {
            pushCorrection(corrections, `${stepLabel} kind=${kind || '(空)'} 不在白名单`);
            skippedSteps += 1;
            break;
          }
          const src = await resolveRef(step.args.src, `${stepLabel}.src`);
          const dst = await resolveRef(step.args.dst, `${stepLabel}.dst`);
          if ('reason' in src || 'reason' in dst) {
            pushCorrection(
              corrections,
              `${stepLabel} ${'reason' in src ? src.reason : ''}${
                'reason' in dst ? `${'reason' in src ? '；' : ''}${dst.reason}` : ''
              }`
            );
            skippedSteps += 1;
            break;
          }
          const srcObject = src.object;
          const dstObject = dst.object;
          if (srcObject.object_id === dstObject.object_id) {
            pushCorrection(corrections, `${stepLabel} src 与 dst 是同一对象，已跳过`);
            skippedSteps += 1;
            break;
          }
          if (
            kind === 'attendee' &&
            !(srcObject.spec_urn === SPEC_URNS.EVENT && dstObject.spec_urn === SPEC_URNS.CONTACT)
          ) {
            pushCorrection(
              corrections,
              `${stepLabel} attendee 仅允许 日程(event) → 联系人(contact)，实际 ${getSpecLabel(
                srcObject.spec_urn
              )} → ${getSpecLabel(dstObject.spec_urn)}`
            );
            skippedSteps += 1;
            break;
          }
          await ctx.putRelation({ srcId: srcObject.object_id, dstId: dstObject.object_id, kind });
          rememberAffected(srcObject.object_id);
          rememberAffected(dstObject.object_id);
          const dstTitle = objectTitleOrId(dstObject);
          const note =
            kind === 'attendee'
              ? `关联参与人：${dstTitle}`
              : kind === 'references'
                ? `关联引用「${dstTitle}」`
                : `关联「${dstTitle}」`;
          if (!relationNotes.includes(note)) relationNotes.push(note);
          stepOk = true;
          stepSummary = `写入关系 ${kind}：${objectTitleOrId(srcObject)} → ${dstTitle}`;
          executedSteps += 1;
          break;
        }
        case 'fetch_page': {
          const url = String(step.args.url ?? '').trim();
          if (!url) {
            pushCorrection(corrections, `${stepLabel} 缺少 url`);
            skippedSteps += 1;
            break;
          }
          if (!ctx.fetchPage) {
            pushCorrection(
              corrections,
              `${stepLabel} 本次对话未授予受控联网权限（network_read），已跳过抓取`
            );
            skippedSteps += 1;
            break;
          }
          // 客户端二次校验（服务端在 /api/ai/fetch-page 还会再校验一次）：
          // url 必须逐字出现在用户原文里。
          if (!isUrlInSourceText(url, ctx.networkSourceText ?? '')) {
            pushCorrection(
              corrections,
              `${stepLabel} url=${url} 不在用户原文里（疑似编造），已跳过`
            );
            skippedSteps += 1;
            break;
          }
          const fetched = await ctx.fetchPage(url);
          if (!fetched.ok) {
            pushCorrection(
              corrections,
              `${stepLabel} 抓取失败（${fetched.reason}）：${fetched.message}`
            );
            skippedSteps += 1;
            break;
          }
          const record: FetchedPageRecord = {
            url: fetched.url || url,
            finalUrl: fetched.final_url || fetched.url || url,
            title: fetched.title,
            siteName: fetched.site_name,
            contentMarkdown: fetched.content_markdown,
            fetchedAt: fetched.fetched_at,
          };
          fetchedPages.set(url, record);
          fetchedPages.set(record.finalUrl, record);
          stepOk = true;
          stepSummary = summarizeFetchedPage(
            {
              title: record.title,
              site_name: record.siteName,
              final_url: record.finalUrl,
              content_markdown: record.contentMarkdown,
            },
            AGENT_MAX_OBSERVATION_CHARS
          );
          executedSteps += 1;
          break;
        }
        case 'holiday_calendar':
        case 'lunar_convert':
        case 'lunar_info':
        case 'recurrence_next': {
          if (!isCalendarToolName(step.tool)) {
            pushCorrection(corrections, `${stepLabel} 不在工具白名单，已跳过`);
            skippedSteps += 1;
            break;
          }
          const result = runCalendarTool(step.tool, step.args, {
            now: new Date(),
            tzOffsetMinutes: -new Date().getTimezoneOffset(),
          });
          if (!result) {
            pushCorrection(corrections, `${stepLabel} 工具未注册，已跳过`);
            skippedSteps += 1;
            break;
          }
          if (!result.ok) {
            pushCorrection(corrections, `${stepLabel} ${result.error ?? result.summary}`);
            stepOk = false;
            stepSummary = result.summary;
            executedSteps += 1;
            break;
          }
          stepOk = true;
          stepSummary = result.summary;
          executedSteps += 1;
          break;
        }
        case 'answer': {
          const text = String(step.args.text ?? '').trim();
          if (text) answerText = answerText ? `${answerText}\n${text}` : text;
          stepOk = true;
          stepSummary = text ? `回答：${text}` : '回答（空）';
          executedSteps += 1;
          break;
        }
        default: {
          pushCorrection(corrections, `${stepLabel} 不在工具白名单（C5），已跳过`);
          skippedSteps += 1;
        }
      }
    } catch (err) {
      pushCorrection(
        corrections,
        `${stepLabel} 执行失败：${err instanceof Error ? err.message : String(err)}`
      );
      skippedSteps += 1;
    }

    if (!stepOk && !stepSummary) {
      const lastCorrection = corrections[corrections.length - 1];
      stepSummary =
        corrections.length > correctionsBefore && lastCorrection
          ? lastCorrection
          : `${stepLabel} 未执行`;
    }
    stepResults.push({
      step_index: stepIndex,
      tool: step.tool,
      ok: stepOk,
      result_summary: clipSummary(stepSummary || `${stepLabel} ${stepOk ? '完成' : '未执行'}`),
    });
  }

  if (sanitized.steps.length < input.steps.length) {
    pushCorrection(
      corrections,
      `计划步数 ${input.steps.length} 超过上限 ${AGENT_MAX_STEPS}，多余步骤已丢弃`
    );
  }

  return {
    outputs,
    relationNotes,
    corrections,
    createdIds,
    affectedIds,
    ...(answerText
      ? {
          answer: {
            text: answerText,
            ...(answerCitations.length > 0 ? { citations: answerCitations } : {}),
          },
        }
      : {}),
    executedSteps,
    skippedSteps,
    stepResults,
  };
}

/** Combines the output list + relation notes into one toast sentence. */
export function formatAgentOutcomeNotice(outcome: AgentPlanOutcome): string {
  const parts: string[] = [];
  if (outcome.outputs.length > 0) {
    const created = outcome.outputs.filter((o) => o.action === 'created');
    const updated = outcome.outputs.filter((o) => o.action === 'updated');
    const describe = (list: ProcessingOutputRef[]) =>
      list
        .map((item) => (item.summary ?? '').trim())
        .filter(Boolean)
        .slice(0, 2)
        .join('；');
    if (created.length > 0) {
      const detail = describe(created);
      parts.push(`新建 ${created.length} 条${detail ? `（${detail}）` : ''}`);
    }
    if (updated.length > 0) {
      const detail = describe(updated);
      parts.push(`更新 ${updated.length} 条${detail ? `（${detail}）` : ''}`);
    }
  }
  if (outcome.relationNotes.length > 0) {
    parts.push(`关联 ${outcome.relationNotes.length} 条（${outcome.relationNotes.join('、')}）`);
  }
  const head = parts.length > 0 ? `已完成 AI 处理：${parts.join('，')}。` : '';
  const answer = (outcome.answer?.text ?? '').trim();
  if (head && answer) return `${head}${answer}`;
  if (head) return head;
  if (answer) return answer;
  return outcome.corrections.length > 0 ? 'AI 计划未产生可执行变更。' : 'AI 未给出可执行的步骤。';
}

/** Re-exported for tests that want to assert the shared tool catalogue. */
export type { AgentToolSpec, AgentStep };

// ---------------------------------------------------------------------------
// Observation loop (ADR-007 §3.2 Plan → Act → Observe, max 3 rounds / 5 steps / 90s)
// ---------------------------------------------------------------------------

export interface AgentLoopPlanResponse {
  steps?: unknown;
  /** `{ text, citations? }` or legacy plain string (sanitized via `sanitizeAnswer`). */
  answer?: AnswerPayload | string;
  done?: boolean;
  corrections?: string[];
  provider?: string;
  model_name?: string;
}

export interface AgentLoopRequestInput {
  /** 1-based round (1 = initial plan, ≥2 = replan with observations). */
  round: number;
  /** Observations from all previous rounds (shape: step_index/tool/ok/result_summary). */
  observations: AgentObservation[];
  /** Remaining total step budget (AGENT_MAX_STEPS minus already consumed steps). */
  remainingSteps: number;
  /** Aborted when the per-round timeout fires. */
  signal?: AbortSignal;
}

export interface AgentLoopRoundRecord {
  round: number;
  steps: AgentStep[];
  outcome: AgentPlanOutcome;
  observations: AgentObservation[];
}

export type AgentLoopStopReason =
  | 'done'
  | 'empty'
  | 'round_limit'
  | 'step_limit'
  | 'timeout'
  | 'failed'
  | 'request_failed';

export interface AgentLoopOutcome extends AgentPlanOutcome {
  roundsRequested: number;
  stopReason: AgentLoopStopReason;
  observations: AgentObservation[];
  roundRecords: AgentLoopRoundRecord[];
  /** True when no usable plan was obtained (caller may fall back to triage). */
  unavailable: boolean;
}

export interface ExecuteAgentLoopInput {
  requestPlan: (req: AgentLoopRequestInput) => Promise<AgentLoopPlanResponse | null>;
  ctx: AgentPlanContext;
  maxRounds?: number;
  maxSteps?: number;
  /** Whole-loop budget (ADR-007 D5: 90s). */
  totalTimeoutMs?: number;
  /** Per tool-call timeout (ADR-007 D5: 20s). */
  stepTimeoutMs?: number;
  /** Per planning request timeout; clamped to the remaining loop budget. */
  planTimeoutMs?: number;
  now?: () => number;
  /** Called after each round executes (used by task runtime to append logs/artifacts). */
  onPlanExecuted?: (record: AgentLoopRoundRecord) => Promise<void> | void;
}

class AgentLoopTimeoutError extends Error {}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
    .join(',')}}`;
}

/** Stable call signature for cross-round duplicate detection. */
export function agentCallSignature(tool: string, args: unknown): string {
  return `${tool}:${stableStringify(args ?? {})}`;
}

async function withRoundTimeout<T>(
  fn: (signal?: AbortSignal) => Promise<T>,
  timeoutMs: number
): Promise<{ timedOut: true } | { timedOut: false; value: T }> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const value = await Promise.race([
      fn(controller?.signal),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller?.abort();
          reject(new AgentLoopTimeoutError('agent round timeout'));
        }, timeoutMs);
      }),
    ]);
    return { timedOut: false, value };
  } catch (err) {
    if (err instanceof AgentLoopTimeoutError) return { timedOut: true };
    throw err;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * Plan → Act → Observe loop (client side):
 * - each round calls `requestPlan({round, observations, remainingSteps})`;
 * - a round with `done: true` or empty steps ends the loop;
 * - whole loop shares the injected `AgentPlanContext` (hence one UndoBatch);
 * - total steps ≤ maxSteps (default 5), rounds ≤ maxRounds (default 3),
 *   per-round timeout 20s, whole-loop timeout 90s;
 * - duplicate (tool,args) calls from earlier rounds are skipped with a correction;
 * - a round where every step failed stops the loop (`failed`).
 */
export async function executeAgentLoop(input: ExecuteAgentLoopInput): Promise<AgentLoopOutcome> {
  const maxRounds = Math.max(
    1,
    Math.min(AGENT_MAX_ROUNDS, input.maxRounds ?? AGENT_MAX_ROUNDS)
  );
  const maxSteps = Math.max(1, Math.min(AGENT_MAX_STEPS, input.maxSteps ?? AGENT_MAX_STEPS));
  const totalTimeoutMs = input.totalTimeoutMs ?? AGENT_TOTAL_TIMEOUT_MS;
  const stepTimeoutMs = input.stepTimeoutMs ?? AGENT_STEP_TIMEOUT_MS;
  // One planning request may take tens of seconds (real endpoints do); it is
  // bounded by the remaining part of the whole-loop budget instead of 20s.
  const planTimeoutMs = input.planTimeoutMs ?? AGENT_TOTAL_TIMEOUT_MS;
  const now = input.now ?? (() => Date.now());
  const startedAt = now();

  const outputs: ProcessingOutputRef[] = [];
  const relationNotes: string[] = [];
  const corrections: string[] = [];
  const createdIds: string[] = [];
  const affectedIds: string[] = [];
  const stepResults: AgentStepResult[] = [];
  const observations: AgentObservation[] = [];
  const roundRecords: AgentLoopRoundRecord[] = [];
  const priorSignatures = new Set<string>();
  const baseAllowedIds = new Set(input.ctx.allowedIds);
  // Shared with every round so `{temp_id}` created earlier still resolves.
  const sharedTempIds = input.ctx.tempIds ?? new Map<string, string>();
  // Shared with every round so a `fetch_page` in round 1 is visible to a
  // `create_object(note)` in round 2 (ADR-013).
  const sharedFetchedPages = input.ctx.fetchedPages ?? new Map<string, FetchedPageRecord>();
  let answerText = '';
  const answerCitations: AnswerCitation[] = [];
  let executedSteps = 0;
  let skippedSteps = 0;
  let consumed = 0;
  let roundsRequested = 0;
  let stopReason: AgentLoopStopReason = 'round_limit';

  const appendAnswer = (answer: AnswerPayload | undefined) => {
    const clean = (answer?.text ?? '').trim();
    if (clean) {
      if (!answerText) {
        answerText = clean;
      } else if (!answerText.includes(clean)) {
        answerText = `${answerText}\n${clean}`;
      }
    }
    for (const citation of answer?.citations ?? []) {
      if (!citation) continue;
      if (answerCitations.some((item) => item.object_id === citation.object_id)) continue;
      answerCitations.push(citation);
    }
  };

  for (let round = 1; round <= maxRounds; round += 1) {
    if (now() - startedAt > totalTimeoutMs) {
      stopReason = 'timeout';
      break;
    }
    const remainingSteps = maxSteps - consumed;
    if (remainingSteps <= 0) {
      stopReason = 'step_limit';
      break;
    }

    roundsRequested += 1;
    let response: AgentLoopPlanResponse | null = null;
    const roundDeadline = Math.max(
      1,
      Math.min(planTimeoutMs, totalTimeoutMs - (now() - startedAt))
    );
    try {
      const result = await withRoundTimeout(
        (signal) =>
          input.requestPlan({
            round,
            observations: observations.map((item) => ({ ...item })),
            remainingSteps,
            ...(signal ? { signal } : {}),
          }),
        roundDeadline
      );
      if (result.timedOut) {
        pushCorrection(corrections, `第 ${round} 轮规划超时（>${Math.round(roundDeadline / 1000)}s）`);
        stopReason = 'timeout';
        break;
      }
      response = result.value;
    } catch (err) {
      pushCorrection(
        corrections,
        `第 ${round} 轮规划失败：${err instanceof Error ? err.message : String(err)}`
      );
      stopReason = 'request_failed';
      break;
    }
    if (!response) {
      stopReason = roundsRequested === 1 ? 'empty' : 'request_failed';
      break;
    }
    if (Array.isArray(response.corrections)) {
      for (const message of response.corrections) {
        if (typeof message === 'string' && message.trim()) pushCorrection(corrections, message);
      }
    }
    // ADR-011：每轮 answer 先经 core 清洗（字符串 / {text,citations} 兼容），
    // 白名单过滤由 App 的 `resolveClientAnswer` 统一做。
    const responseAnswer = sanitizeAnswer(response.answer);

    const rawHadSteps = Array.isArray(response.steps) && response.steps.length > 0;
    const doneFlag = response.done === true;
    const sanitized = sanitizeAgentSteps(response.steps ?? [], remainingSteps);
    for (const message of sanitized.corrections) pushCorrection(corrections, message);
    const validSteps = sanitized.steps;

    if (validSteps.length === 0) {
      appendAnswer(responseAnswer);
      if (rawHadSteps) {
        stopReason = 'failed';
      } else {
        stopReason = doneFlag ? 'done' : 'empty';
      }
      break;
    }

    // Cross-round duplicate call dedup (within one round the same call may be
    // intentional, e.g. a batch of patch_object on several fields).
    const stepsToRun: AgentStep[] = [];
    for (const step of validSteps) {
      const signature = agentCallSignature(step.tool, step.args);
      if (priorSignatures.has(signature)) {
        pushCorrection(corrections, `第 ${round} 轮 ${step.tool} 与上一轮重复调用，已跳过`);
        skippedSteps += 1;
        continue;
      }
      stepsToRun.push(step);
    }
    if (stepsToRun.length === 0) {
      appendAnswer(responseAnswer);
      stopReason = doneFlag ? 'done' : 'empty';
      break;
    }

    const roundCtx: AgentPlanContext = {
      ...input.ctx,
      allowedIds: new Set<string>([
        ...baseAllowedIds,
        ...createdIds,
        ...affectedIds,
      ]),
      tempIds: sharedTempIds,
      fetchedPages: sharedFetchedPages,
    };
    const planOutcome = await executeAgentPlan({
      steps: stepsToRun,
      answer: responseAnswer,
      ctx: roundCtx,
      stepIndexOffset: consumed,
      stepTimeoutMs,
    });

    for (const step of stepsToRun) {
      priorSignatures.add(agentCallSignature(step.tool, step.args));
    }
    consumed += validSteps.length;
    executedSteps += planOutcome.executedSteps;
    skippedSteps += planOutcome.skippedSteps;
    for (const output of planOutcome.outputs) outputs.push(output);
    for (const note of planOutcome.relationNotes) {
      if (!relationNotes.includes(note)) relationNotes.push(note);
    }
    for (const correction of planOutcome.corrections) pushCorrection(corrections, correction);
    for (const id of planOutcome.createdIds) {
      if (!createdIds.includes(id)) createdIds.push(id);
    }
    for (const id of planOutcome.affectedIds) {
      if (!affectedIds.includes(id)) affectedIds.push(id);
    }
    for (const result of planOutcome.stepResults) stepResults.push(result);
    const roundObservations: AgentObservation[] = planOutcome.stepResults.map((result) => ({
      step_index: result.step_index,
      tool: result.tool,
      ok: result.ok,
      result_summary: result.result_summary,
    }));
    observations.push(...roundObservations);
    appendAnswer(planOutcome.answer);

    const record: AgentLoopRoundRecord = {
      round,
      steps: stepsToRun,
      outcome: planOutcome,
      observations: roundObservations,
    };
    roundRecords.push(record);
    if (input.onPlanExecuted) {
      try {
        await input.onPlanExecuted(record);
      } catch {
        // Progress persistence must never abort the execution loop itself.
      }
    }

    if (planOutcome.stepResults.length > 0 && planOutcome.stepResults.every((item) => !item.ok)) {
      stopReason = 'failed';
      break;
    }
    if (doneFlag) {
      stopReason = 'done';
      break;
    }
    if (consumed >= maxSteps) {
      stopReason = 'step_limit';
      break;
    }
    if (round >= maxRounds) {
      stopReason = 'round_limit';
      break;
    }
  }

  const unavailable =
    roundsRequested === 0 ||
    stopReason === 'request_failed' ||
    (stopReason === 'empty' && roundsRequested <= 1 && roundRecords.length === 0 && !answerText);

  return {
    outputs,
    relationNotes,
    corrections,
    createdIds,
    affectedIds,
    ...(answerText
      ? {
          answer: {
            text: answerText,
            ...(answerCitations.length > 0 ? { citations: answerCitations } : {}),
          },
        }
      : {}),
    executedSteps,
    skippedSteps,
    stepResults,
    roundsRequested,
    stopReason,
    observations,
    roundRecords,
    unavailable,
  };
}
