/**
 * Scope action contract + generic shared handlers for the bottom
 * `ScopeComposer`. Object workers register their own command handlers here;
 * the shared layer only provides the registry, scope hints and a safe
 * generic fallback built on the existing `/api/ai/triage` write chain.
 */
import {
  SPEC_URNS,
  getSpec,
  normalizeTodoPriority,
  normalizeTodoStatus,
  type AISettings,
  type BlobRecord,
  type Modality,
  type RawEntry,
  type ShiguangObject,
  type SyncOp,
} from '@shiguang/core';
import { getObjectTitle, getSpecLabel } from '../../utils/format';
import { BUILTIN_SPEC_URNS, listScopeSpecUrns } from '../../utils/objectMenu';
import { STATUS_FIELD_BY_SPEC } from '../../design/statusSemantics';
import { STATUS_SEMANTICS } from '../../design/statusSemantics';
import type { ToastLine } from './toastState';

export type ScopeKind = 'home' | 'type' | 'object' | 'search';

export interface ScopeComposerScope {
  kind: ScopeKind;
  /** Required for `type` and `object`; for `object` it identifies the object's spec. */
  specUrn?: string;
  /** Required for `object`; the concrete object being addressed. */
  objectId?: string;
}

export interface ScopeComposerExtras {
  blobs?: BlobRecord[];
  modality?: Modality;
  localOnly?: boolean;
  runTriage?: boolean;
  /** Home scope only: empty array means 全部. */
  selectedSpecUrns?: string[];
}

export const SCOPE_SPEC_URNS: readonly string[] = [...BUILTIN_SPEC_URNS];

/** 7 built-in specs + custom specs currently registered (ADR-005 §2.3). */
export function getScopeSpecUrns(): string[] {
  return listScopeSpecUrns();
}

export interface ScopeActionContext {
  scope: ScopeComposerScope;
  text: string;
  extras: ScopeComposerExtras;
  /** All live objects within the current scope (type page: all of that type; object page: [target]). */
  objects: ShiguangObject[];
  /** Concrete target object for `scope.kind === 'object'`. */
  target: ShiguangObject | null;
  aiSettings: AISettings;
  /** Shared primitive: patch one field with a human OpLog entry. */
  patchObject: (obj: ShiguangObject, path: string, value: unknown) => Promise<void>;
  /**
   * All live objects of the workspace (optional). Object-scope handlers only
   * receive `[target]` in `objects`, so cross-object commands (merge / delete
   * a sibling by title) read this list when App provides it.
   */
  allObjects?: ShiguangObject[];
  /**
   * Shared primitive: merge `source` into `target` (field union, text append,
   * lineage) and soft-delete the source. Provided by App.tsx (single writer).
   * Resolves with the scalar conflicts the target kept over the source.
   */
  mergeObjects?: (
    source: ShiguangObject,
    target: ShiguangObject
  ) => Promise<{ conflicts?: MergeConflict[] } | void>;
  /** Shared primitive: soft-delete an object (restorable tombstone). */
  softDeleteObject?: (obj: ShiguangObject, reason?: string) => Promise<void>;
  /**
   * Shared primitive: patch several payload fields of one object as a single
   * atomic batch (one read, ascending HLCs, one object write + one slice
   * refresh). Used by「标记已付」style multi-field transitions.
   */
  patchObjectFields: (obj: ShiguangObject, fields: Record<string, unknown>) => Promise<void>;
  /** Shared primitive: create a structured object with an OpLog entry. */
  createObject: (
    specUrn: string,
    payload: Record<string, unknown>,
    tags?: string[],
    rawEntryIds?: string[]
  ) => Promise<ShiguangObject>;
  /** Shared primitive: call `/api/ai/triage` using the current AI settings. */
  triage: (text: string) => Promise<Array<{ spec_urn: string; tags?: string[]; payload: Record<string, unknown> }>>;
  /** Shared primitive: persist a RawEntry for the user's original input. */
  saveRaw: (text: string, modality?: Modality) => Promise<RawEntry>;
  notify: (message: string, kind?: 'info' | 'error') => void;
}

export interface ScopeActionResult {
  handled: boolean;
  message?: string;
  createdIds?: string[];
  updatedIds?: string[];
}

export type ScopeActionHandler = (
  ctx: ScopeActionContext
) => Promise<ScopeActionResult | void> | ScopeActionResult | void;

/**
 * Registration keys:
 * - `home`                     — home capture page
 * - `type:<specUrn>`           — an object type list page
 * - `object:<objectId>`        — one concrete object detail page (highest priority)
 * - `object:<specUrn>`         — detail page of any object of that type
 * - `object:*`                 — detail page of any object type
 * - `*`                        — final fallback for every scope
 */
const HANDLERS = new Map<string, ScopeActionHandler>();

export function registerScopeActionHandler(
  key: string,
  handler: ScopeActionHandler
): () => void {
  HANDLERS.set(key, handler);
  return () => {
    if (HANDLERS.get(key) === handler) HANDLERS.delete(key);
  };
}

export function unregisterScopeActionHandler(key: string): void {
  HANDLERS.delete(key);
}

export function getScopeActionKeys(scope: ScopeComposerScope): string[] {
  if (scope.kind === 'home') return ['home', '*'];
  if (scope.kind === 'type') return [`type:${scope.specUrn ?? ''}`, '*'];
  const keys = [
    ...(scope.objectId ? [`object:${scope.objectId}`] : []),
    ...(scope.specUrn ? [`object:${scope.specUrn}`] : []),
    'object:*',
    '*',
  ];
  return keys;
}

export function getScopeActionHandlers(scope: ScopeComposerScope): ScopeActionHandler[] {
  return getScopeActionKeys(scope)
    .map((key) => HANDLERS.get(key))
    .filter((h): h is ScopeActionHandler => Boolean(h));
}

/** Runs registered handlers in priority order until one reports `handled: true`. */
export async function runScopeActionHandlers(
  ctx: ScopeActionContext
): Promise<ScopeActionResult | null> {
  for (const handler of getScopeActionHandlers(ctx.scope)) {
    const result = await handler(ctx);
    if (result?.handled) return result;
  }
  return null;
}

/** Effective object types allowed by the current scope and home selection. */
export function resolveAllowedSpecUrns(
  scope: ScopeComposerScope,
  selectedSpecUrns: readonly string[] = []
): string[] {
  if (scope.kind === 'home') {
    const all = getScopeSpecUrns();
    return selectedSpecUrns.length > 0 ? [...selectedSpecUrns] : all;
  }
  // object 作用域 = 默认目标可切换 + 允许跨对象：不再把输出硬锁在 target.spec_urn，
  // 默认目标仍由 `targetObjectId` 指定（同 spec 且无独立 object_id 的 items 合并到它）。
  if (scope.kind === 'object') return getScopeSpecUrns();
  return scope.specUrn ? [scope.specUrn] : getScopeSpecUrns();
}

/**
 * Resolves the concrete target object for an object-scoped input.
 * `scope.objectId` wins (the client can switch the input target to a sibling
 * object); the page's current object is only the fallback when the scope
 * carries no id. Non-object scopes never resolve a target.
 */
export function resolveScopeTarget(
  scope: ScopeComposerScope,
  objectsById: Record<string, ShiguangObject>,
  fallback?: ShiguangObject | null
): ShiguangObject | null {
  if (scope.kind !== 'object') return null;
  const direct = scope.objectId ? objectsById[scope.objectId] : undefined;
  return direct ?? fallback ?? null;
}

/**
 * Builds the 「当前对象完整信息」 block for object-scoped input (ADR-004 §2).
 *
 * The AI must answer questions about the object and produce partial updates
 * against it from its real values, so the full payload (plus spec_urn, title
 * and tags) is serialized into the request text. Returns '' when there is no
 * concrete target object.
 */
export function buildObjectContextBlock(target: ShiguangObject | null | undefined): string {
  if (!target) return '';
  const payload = target.payload ?? {};
  const title =
    typeof payload.title === 'string' && payload.title.trim() ? payload.title.trim() : null;
  try {
    const json = JSON.stringify(payload, null, 2);
    const tags = Array.isArray(target.tags) && target.tags.length > 0
      ? target.tags.join('、')
      : '（无）';
    return [
      '【当前对象完整信息】用户正在下面这条已有对象的详情页说话，请以这些真实字段值为准：',
      `spec_urn: ${target.spec_urn}`,
      `title: ${title ?? getObjectTitle(target)}`,
      `tags: ${tags}`,
      `payload: ${json}`,
    ].join('\n');
  } catch {
    return '';
  }
}

/**
 * Appends the client-built 【候选对象】 block after a scope hint (ADR-006 §2.0).
 * An empty block is a no-op so old callers stay byte-identical.
 */
export function appendCandidateBlock(hint: string, candidateBlock?: string | null): string {
  const block = (candidateBlock ?? '').trim();
  if (!block) return hint;
  return hint ? `${hint}\n${block}` : block;
}

/**
 * Builds a client-side scope instruction appended to the triage request text.
 * The stored RawEntry keeps the user's original text untouched; no server
 * changes are required.
 *
 * `candidateBlock` (optional, ADR-006 §6 P0) is appended AFTER the scope lock
 * hint — home / type scopes only; object scope already injects the full object.
 */
export function buildScopeHint(
  scope: ScopeComposerScope,
  selectedSpecUrns: readonly string[] = [],
  target: ShiguangObject | null = null,
  candidateBlock = ''
): string {
  return appendCandidateBlock(
    buildScopeHintCore(scope, selectedSpecUrns, target),
    candidateBlock
  );
}

function buildScopeHintCore(
  scope: ScopeComposerScope,
  selectedSpecUrns: readonly string[] = [],
  target: ShiguangObject | null = null
): string {
  if (scope.kind === 'search') {
    return '【检索优先】用户正在检索页输入：若是在查找已有内容请返回空 items（客户端会先做词法检索）；若明确是新内容或创建意图，请按全部对象类型自主分流创建新对象。';
  }
  if (scope.kind === 'object') {
    const urn = scope.specUrn ?? target?.spec_urn ?? '';
    const label = getSpecLabel(urn);
    const title = target?.payload?.title;
    const name = typeof title === 'string' && title.trim() ? `「${title.trim()}」` : '';
    // 自定义对象同样需要把 spec_urn 注入提示，AI 输出才能命中目标对象。
    // 默认目标对象（旧称「作用域锁定」）：客户端可切换输入目标；且默认目标 != 硬锁定，
    // 用户明确提到其他对象/跨对象关系时可以跨对象处理（owner：系统始终是跨对象操作的）。
    const lockHint = `【默认目标对象】本次输入默认优先针对当前这一条${label}对象${name}（spec_urn 为 "${urn}"）处理（用户通常是在给它追加/修改，请直接输出需要变更的 payload 字段，不要改写 title，除非用户明确要求改名）；但用户明确提到其他对象或跨对象关系时（如提到别的对象名称、要给别的对象加字段、关联笔记/联系人/日程、新建另一类对象、合并/删除/转类型等），可以跨对象处理：输出对应的 items（含其他 spec_urn，或 object_id 命中【候选对象】里已有对象）与 relations；只更新/新建用户确实提到的对象，不要无依据改动其他对象，也不要重复创建已有对象（优先命中候选里的同义对象）。`;
    const questionHint =
      '如果用户是在提问而不是要求修改，请基于【当前对象完整信息】的真实字段用顶层 answer 回答（引用具体字段值），纯问答时 items 返回空数组；提问与修改兼有时可同时返回 answer 与 items。';
    const contextBlock = buildObjectContextBlock(target);
    return contextBlock ? `${lockHint}\n${questionHint}\n${contextBlock}` : `${lockHint}\n${questionHint}`;
  }
  if (scope.kind === 'type') {
    const urn = scope.specUrn ?? '';
    // 自定义对象没有专属 scope handler，AI 需要确切的 spec_urn 才能把输出
    // 路由到用户的配方（ADR-005 定稿 §4.6）。
    return `【默认范围】本次输入默认只针对${getSpecLabel(urn)}（spec_urn 必须为 "${urn}"）对象处理：可修改现有对象，或新建该类型对象；不要输出其它 spec_urn。`;
  }
  if (selectedSpecUrns.length > 0) {
    const names = selectedSpecUrns.map(getSpecLabel).join('、');
    return `【范围选择】本次输入只允许生成或处理以下对象类型：${names}；禁止输出其它对象类型。`;
  }
  return '【范围选择：全部】本次输入可以按内容在全部已支持对象类型中自主分流。';
}

/** Defensive client-side guard: triage items outside the active scope are dropped. */
export function filterTriageItemsByScope<T extends { spec_urn: string }>(
  items: readonly T[],
  allowedSpecUrns: readonly string[]
): T[] {
  if (allowedSpecUrns.length === 0) return [...items];
  const allowed = new Set(allowedSpecUrns);
  return items.filter((item) => allowed.has(item.spec_urn));
}

const APPEND_TEXT_FIELDS = new Set([
  'notes',
  'content',
  'caption',
  'summary',
  'ocr_text',
  'trigger_context',
  'next_question',
]);
const UNION_ARRAY_FIELDS = new Set([
  'subtasks',
  'key_points',
  'aliases',
  'media_refs',
  'timestamps',
  'artifacts',
  'logs',
]);
const PROTECTED_FIELDS = new Set(['title', 'object_id', 'spec_urn', 'source_url']);

/**
 * Merges AI-supplied fields into an existing object without clobbering text,
 * user tags or human-locked fields — used for the generic object-detail path.
 *
 * Explicit `null` clears a nullable field (e.g.「到期不再续费」→ `reminder_at: null`),
 * except for required / human-locked fields and unknown specs (conservative skip).
 */
export function mergeObjectScopedPayload(
  target: ShiguangObject,
  incoming: Record<string, unknown>,
  incomingTags: readonly string[] = []
): { payload: Record<string, unknown>; tags: string[] } {
  const payload: Record<string, unknown> = { ...target.payload };
  const nowMs = Date.now();
  const spec = getSpec(target.spec_urn);
  const requiredFields = new Set(spec?.payload_schema?.required ?? []);
  for (const [key, value] of Object.entries(incoming)) {
    if (PROTECTED_FIELDS.has(key)) continue;
    if (value === undefined) continue;
    if (value === null) {
      // 显式 null = 清空可空字段（如「到期不再续费 → reminder_at 置空」）。
      // 未知 spec 保守跳过；required 字段与 human-locked 字段永不清空。
      if (!spec) continue;
      if (requiredFields.has(key)) continue;
      if (target.field_locks?.[`payload.${key}`]?.locked_by === 'human') continue;
      const existingNull = payload[key] === null || payload[key] === undefined;
      if (existingNull) continue;
      payload[key] = null;
      continue;
    }
    if (target.field_locks?.[`payload.${key}`]?.locked_by === 'human') continue;
    // The triage server sanitizes every todo item with defaults (`status: open`,
    // `priority: normal`, `started_at: now`). For object-scope partial updates
    // those injected defaults must never reopen/downgrade an existing todo.
    if (target.spec_urn === SPEC_URNS.TODO) {
      if (
        key === 'status' &&
        value === 'open' &&
        normalizeTodoStatus(target.payload.status) !== 'open'
      ) {
        continue;
      }
      if (
        key === 'priority' &&
        (value === 'medium' || value === 'normal') &&
        typeof target.payload.priority === 'string' &&
        target.payload.priority !== 'medium' &&
        target.payload.priority !== 'normal'
      ) {
        continue;
      }
      if (
        key === 'started_at' &&
        typeof value === 'string' &&
        typeof target.payload.started_at === 'string'
      ) {
        const incomingMs = Date.parse(value);
        if (!Number.isNaN(incomingMs) && Math.abs(incomingMs - nowMs) < 120_000) continue;
      }
    }
    const existing = payload[key];

    if (UNION_ARRAY_FIELDS.has(key) && Array.isArray(existing) && Array.isArray(value)) {
      const union = [...existing];
      const seen = new Set(union.map((item) => JSON.stringify(item)));
      for (const item of value) {
        const serialized = JSON.stringify(item);
        if (!seen.has(serialized)) {
          seen.add(serialized);
          union.push(item);
        }
      }
      payload[key] = union;
      continue;
    }
    if (
      APPEND_TEXT_FIELDS.has(key) &&
      typeof existing === 'string' &&
      existing.trim() &&
      typeof value === 'string' &&
      value.trim() &&
      JSON.stringify(existing) !== JSON.stringify(value)
    ) {
      const prev = existing.trim();
      const next = value.trim();
      // AI often echoes the existing text before appending (or re-sends it), so
      // never concatenate when one side already contains the other.
      if (next.includes(prev)) payload[key] = next;
      else if (prev.includes(next)) payload[key] = existing;
      else payload[key] = `${existing.trimEnd()}\n\n${next}`;
      continue;
    }
    if (JSON.stringify(existing) !== JSON.stringify(value)) {
      payload[key] = value;
    }
  }
  const tags = Array.from(new Set([...(target.tags ?? []), ...incomingTags]));
  return { payload, tags };
}

export interface LocalObjectCommand {
  patch: Record<string, unknown>;
  merge: 'append' | 'supersede';
}

/** Common spoken status words → canonical enum value (validated against the spec). */
const STATUS_LABEL_ALIASES: Record<string, string> = {
  已付: 'paid',
  已支付: 'paid',
  未付: 'unpaid',
  未支付: 'unpaid',
  取消: 'cancelled',
  已完成: 'done',
  完成: 'done',
  完成不了: 'failed',
  进行中: 'in_progress',
  未开始: 'open',
  已归档: 'archived',
  已回看: 'reviewed',
  已安排: 'scheduled',
  活跃: 'active',
};

const APPEND_FIELD_BY_SPEC: Record<string, string> = {
  [SPEC_URNS.TODO]: 'notes',
  [SPEC_URNS.NOTE]: 'content',
  [SPEC_URNS.IDEA]: 'content',
  [SPEC_URNS.MEDIA]: 'caption',
  [SPEC_URNS.TASK]: 'summary',
  [SPEC_URNS.CLIP]: 'content',
  [SPEC_URNS.BILL]: 'notes',
  [SPEC_URNS.EVENT]: 'content',
  [SPEC_URNS.CONTACT]: 'content',
};

/**
 * 提醒意图的统一显式提示（P2-5 / matrix §3.3 补 3）。
 *
 * Media / Clip 的 schema 没有 `reminder_at` 字段（`object-api-contract.md` §7），
 * 用户说「提醒我…」时**绝不静默丢弃**：识别到提醒意图就返回 `handled: true` +
 * 同一句文案说明为什么不支持、该用什么替代。其余对象（有字段的处理程序自己处理）
 * 传 `supportsReminder: true` 不走这里。
 */
export function explainReminderUnsupported(
  text: string,
  specLabel: string,
  title?: string
): { handled: true; message: string } | null {
  const REMINDER_INTENT_RE =
    /(?:提醒我|设个提醒|设置提醒|到点提醒|加个提醒|定个提醒|取消提醒|关掉提醒|提醒时间)/u;
  if (!REMINDER_INTENT_RE.test(text)) return null;
  const where = title ? `「${title}」` : `${specLabel}对象`;
  return {
    handled: true,
    message: `${where}不支持提醒：${specLabel}没有提醒字段。可以把要点或描述补进去回看，或为相关待办 / 日程设提醒。`,
  };
}

/**
 * Tiny deterministic local-command fallback for object-detail scopes before an
 * object worker registers its own `ScopeActionHandler`.
 * Recognizes: 改状态为 X / 追加备注 X / 加子任务 X.
 */
export function parseLocalObjectCommand(
  text: string,
  target: ShiguangObject
): LocalObjectCommand | null {
  const clean = text.trim();
  if (!clean) return null;

  // 0. Explicit title rename（用户明确要改名；AI 路径的 title 仍被 PROTECTED_FIELDS 保护）。
  const renameMatch = /^(?:把)?(?:标题|title|名称|名字)\s*(?:改为|改成|设为|设置为|换成|为)\s*[:：]?\s*(.+?)\s*$/i.exec(clean);
  if (renameMatch) {
    const nextTitle = renameMatch[1].replace(/[。.!！?]+$/u, '').trim();
    if (nextTitle) return { patch: { title: nextTitle }, merge: 'supersede' };
  }

  // 1. Status change by Chinese label or raw enum value.
  const statusMatch = /^(?:把状态改为|改状态为|状态改为|标记为|标记成|设为|设置为|设成|改成|改为|变成|变更为)\s*([^\s，。！？]+)/.exec(clean);
  if (statusMatch) {
    const raw = statusMatch[1];
    const semantics = STATUS_SEMANTICS[target.spec_urn] ?? {};
    const alias = STATUS_LABEL_ALIASES[raw];
    const hit = Object.entries(semantics).find(
      ([value, meta]) => value === raw || value === alias || meta.label === raw
    );
    if (hit) {
      const field = STATUS_FIELD_BY_SPEC[target.spec_urn];
      if (field) return { patch: { [field]: hit[0] }, merge: 'supersede' };
    }
  }

  // 2. Append note / content / caption to the object's primary text field.
  const appendMatch = /^(?:追加备注|补备注|补充备注|追加正文|补内容|备注)[：:\s]+([\s\S]+)$/.exec(clean);
  if (appendMatch) {
    const field = APPEND_FIELD_BY_SPEC[target.spec_urn];
    if (field) return { patch: { [field]: appendMatch[1].trim() }, merge: 'append' };
  }

  // 2.5 「取消这个待办 / 取消这个账单 / 取消这条」→ status=cancelled（该 spec 有 cancelled 语义时）。
  if (/^(?:取消|取消掉|作废)(?:这(?:个|条)|该|当前)?\s*(?:对象|账单|待办|笔记|灵感|任务|剪藏|视觉)?\s*[。.!！？?]*$/u.test(clean)) {
    const semantics = STATUS_SEMANTICS[target.spec_urn] ?? {};
    const field = STATUS_FIELD_BY_SPEC[target.spec_urn];
    if (field && 'cancelled' in semantics) {
      return { patch: { [field]: 'cancelled' }, merge: 'supersede' };
    }
  }

  // 3. Add a subtask to a todo object.
  const subtaskMatch = /^(?:加子任务|添加子任务|新增子任务)[：:\s]+([\s\S]+)$/.exec(clean);
  if (subtaskMatch && target.spec_urn === SPEC_URNS.TODO) {
    return {
      patch: {
        subtasks: [{ id: `sub_${Date.now().toString(36)}`, text: subtaskMatch[1].trim(), done: false }],
      },
      merge: 'append',
    };
  }
  return null;
}

export interface TriageOutputSummaryLike {
  action?: string;
  summary?: string;
  spec_urn?: string;
}

/**
 * Formats the runAITriageForRaw `outputs` list into one explicit toast line:
 * e.g. 「已完成 AI 处理：新建 1 条（新建待办「提交周报」），更新 1 条（追加到已有对象「车辆保养」）。」
 */
export function formatTriageOutputsNotice(
  outputs: readonly TriageOutputSummaryLike[]
): string {
  if (outputs.length === 0) return '';
  const created = outputs.filter((item) => item.action === 'created');
  const updated = outputs.filter((item) => item.action === 'updated');
  const describe = (list: readonly TriageOutputSummaryLike[]): string => {
    const details = list
      .map((item) => (item.summary ?? '').trim())
      .filter((text) => text.length > 0);
    if (details.length === 0) return '';
    const head = details.slice(0, 2).join('；');
    return details.length > 2 ? `${head} 等 ${details.length} 项` : head;
  };
  const parts: string[] = [];
  if (created.length > 0) {
    const detail = describe(created);
    parts.push(`新建 ${created.length} 条${detail ? `（${detail}）` : ''}`);
  }
  if (updated.length > 0) {
    const detail = describe(updated);
    parts.push(`更新 ${updated.length} 条${detail ? `（${detail}）` : ''}`);
  }
  const others = outputs.length - created.length - updated.length;
  if (others > 0) parts.push(`其它 ${others} 条`);
  return `已完成 AI 处理：${parts.join('，')}。`;
}

export interface TriageOutputToastSource {
  /** 'created' | 'updated' | 'deleted' (ProcessingOutputRef.action). */
  action?: string;
  spec_urn?: string;
  object_id?: string;
  /** Applied object after the write (preferred: title + payload for the summary). */
  object?: ShiguangObject | null;
  payload?: Record<string, unknown> | null;
  title?: string;
  /** P1-12：本行时间由口语时段推断时附「按口语时段推断（晚上 → 19:00）」。 */
  timeOfDayAnnotation?: string;
}

const TOAST_LINE_MAX_CHARS = 60;
const TOAST_SUMMARY_FIELD_MAX = 18;
const WEEKDAY_LABELS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;

const PRIORITY_TOAST_LABELS: Record<string, string> = {
  high: '高优先级',
  medium: '中优先级',
  low: '低优先级',
};

const MEDIA_KIND_TOAST_LABELS: Record<string, string> = {
  whiteboard: '白板',
  receipt: '票据',
  photo: '照片',
  audio: '音频',
  video: '视频',
  document: '文档',
};

function truncateToastText(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, Math.max(0, max - 1))}…`;
}

function weekdayLabelOf(year: number, month: number, day: number): string {
  const date = new Date(Date.UTC(year, month - 1, day));
  return WEEKDAY_LABELS[date.getUTCDay()] ?? '';
}

/** `YYYY-MM-DD` → `MM-DD 周X` (keeps the written date, no timezone conversion). */
export function formatToastDateShort(raw: string): string {
  const clean = (raw ?? '').trim();
  if (!clean) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(clean);
  if (!m) return truncateToastText(clean, TOAST_SUMMARY_FIELD_MAX);
  const [, y, mo, d] = m;
  const weekday = weekdayLabelOf(Number(y), Number(mo), Number(d));
  return `${mo}-${d}${weekday ? ` ${weekday}` : ''}`;
}

/** ISO datetime → `MM-DD HH:mm` (date-only falls back to formatToastDateShort). */
export function formatToastDateTimeShort(raw: string): string {
  const clean = (raw ?? '').trim();
  if (!clean) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(clean);
  if (!m) return formatToastDateShort(clean);
  return `${m[2]}-${m[3]} ${m[4]}:${m[5]}`;
}

function compactText(value: unknown): string {
  return typeof value === 'string' ? truncateToastText(value, TOAST_SUMMARY_FIELD_MAX) : '';
}

function statusLabelOf(specUrn: string, value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) return '';
  const key = value.trim();
  return STATUS_SEMANTICS[specUrn]?.[key]?.label ?? key;
}

/** Concise per-spec key-field summary for one toast line (no title). */
export function summarizeToastPayload(
  specUrn: string,
  payload: Record<string, unknown>
): string[] {
  const parts: string[] = [];
  const push = (value: string) => {
    if (value) parts.push(value);
  };
  switch (specUrn) {
    case SPEC_URNS.TODO: {
      const due = formatToastDateTimeShort(String(payload.due_at ?? ''));
      if (due) push(`截止 ${due}`);
      const priority = payload.priority
        ? PRIORITY_TOAST_LABELS[normalizeTodoPriority(payload.priority)] ?? ''
        : '';
      if (priority) push(priority);
      const status =
        typeof payload.status === 'string' && payload.status !== 'open'
          ? statusLabelOf(specUrn, payload.status)
          : '';
      if (status) push(status);
      break;
    }
    case SPEC_URNS.CONTACT: {
      const birthday = formatToastDateShort(String(payload.birthday ?? ''));
      if (birthday) push(`生日 ${birthday}`);
      const phone = compactText(payload.phone);
      if (phone) push(`电话 ${phone}`);
      const category = compactText(payload.category);
      if (category) push(category);
      break;
    }
    case SPEC_URNS.BILL: {
      const amount = payload.amount;
      if (typeof amount === 'number' && Number.isFinite(amount)) {
        const currency = typeof payload.currency === 'string' && payload.currency.trim()
          ? payload.currency.trim()
          : 'CNY';
        push(`${amount} ${currency}`);
      }
      const due = formatToastDateShort(String(payload.due_at ?? ''));
      if (due) push(`到期 ${due}`);
      break;
    }
    case SPEC_URNS.EVENT: {
      const start = formatToastDateTimeShort(String(payload.start_at ?? ''));
      if (start) push(`开始 ${start}`);
      const location = compactText(payload.location);
      if (location) push(location);
      break;
    }
    case SPEC_URNS.NOTE: {
      const summary = compactText(payload.summary);
      if (summary) push(summary);
      else if (typeof payload.content === 'string' && payload.content.trim()) {
        push(`${payload.content.trim().length} 字`);
      }
      break;
    }
    case SPEC_URNS.IDEA:
    case SPEC_URNS.TASK: {
      const status = statusLabelOf(specUrn, payload.status);
      if (status) push(status);
      break;
    }
    case SPEC_URNS.CLIP: {
      const url = compactText(payload.source_url);
      if (url) push(url);
      break;
    }
    case SPEC_URNS.MEDIA: {
      const raw = typeof payload.media_kind === 'string' ? payload.media_kind : '';
      if (raw) push(MEDIA_KIND_TOAST_LABELS[raw] ?? raw);
      break;
    }
    default: {
      const summary = compactText(payload.summary);
      if (summary) push(summary);
      else {
        const content = compactText(payload.content);
        if (content) push(content);
      }
    }
  }
  return parts;
}

/**
 * Builds one per-object toast line per output (ADR-004 §6):
 * `{新增|更新} {specLabel} {标题}（关键字段摘要）` — ≤60 chars per line.
 * Each line keeps its `objectId` so the toast can show per-line「查看」.
 */
/**
 * One toast line per output, keyed by action (created / updated / deleted) so
 * the renderer can group them into「新增：/更新：/删除：」sections.
 */
export function formatTriageOutputLines(
  sources: readonly TriageOutputToastSource[]
): ToastLine[] {
  const lines: ToastLine[] = [];
  for (const source of sources) {
    const object = source.object ?? null;
    const specUrn = source.spec_urn ?? object?.spec_urn ?? '';
    const payload = (object?.payload ?? source.payload ?? {}) as Record<string, unknown>;
    const specLabel = getSpecLabel(specUrn) || '对象';
    const rawTitle =
      object ? getObjectTitle(object) : typeof source.title === 'string' ? source.title : '';
    const title = truncateToastText(
      rawTitle || (typeof payload.title === 'string' ? payload.title : '') || specLabel,
      18
    );
    const summary = summarizeToastPayload(specUrn, payload).join('、');
    // P1-12：仅在有口语推断时行尾附标注；行超长时优先保证标注完整可读。
    const baseText = summary ? `${title}（${summary}）` : title;
    const annotation = source.timeOfDayAnnotation ?? '';
    const text = annotation
      ? truncateToastText(baseText, TOAST_LINE_MAX_CHARS - annotation.length - 1)
      : truncateToastText(baseText, TOAST_LINE_MAX_CHARS);
    const objectId = source.object_id ?? object?.object_id;
    const action: ToastLine['action'] =
      source.action === 'created' || source.action === 'deleted'
        ? source.action
        : 'updated';
    lines.push({
      action,
      specLabel,
      text: annotation ? `${text} ${annotation}` : text,
      ...(objectId ? { objectId } : {}),
    });
  }
  return lines;
}

export interface TriageLineMessageResult {
  /** Lines extracted from a message (de-duplicated by objectId + action). */
  lines: ToastLine[];
  /** The message with all recognized line sentences removed ('' when fully consumed). */
  remainingMessage: string;
}

const LINE_SENTENCE_RE =
  /(新增|更新|删除)(?:了)?(?:(待办|笔记|灵感|任务|剪藏|视觉|账单|日程|联系人))?[「]([^」]+)[」]/gu;
const MERGE_SENTENCE_RE =
  /已把((?:[「][^」]+[」][、\s]?)+)合并到[「]([^」]+)[」]/u;
const CONVERT_SENTENCE_RE = /已把[「]([^」]+)[」]转为(待办|笔记|灵感|任务|剪藏|视觉|账单|日程|联系人)/u;

/**
 * Best-effort parse of deterministic scope-command messages into per-object
 * toast lines（动作分组）：「删除「房租」这条账单」→ 删除组；「已把「A」合并到「B」」
 * → 更新(B) + 删除(A)；「已把「X」转为任务」→ 新增(任务) + 删除(X)。
 * Unrecognized sentences stay in `remainingMessage` and render as plain text.
 */
export function parseTriageMessageLines(message: string): TriageLineMessageResult {
  const clean = (message ?? '').trim();
  if (!clean) return { lines: [], remainingMessage: '' };
  const lines: ToastLine[] = [];
  const seen = new Set<string>();
  let remaining = clean;
  const pushLine = (action: ToastLine['action'], specLabel: string, title: string) => {
    const cleanTitle = title.trim();
    if (!cleanTitle) return;
    const key = `${action}::${specLabel}::${cleanTitle}`;
    if (seen.has(key)) return;
    seen.add(key);
    lines.push({
      action,
      specLabel: specLabel || '对象',
      text: truncateToastText(cleanTitle, TOAST_LINE_MAX_CHARS),
    });
  };
  const stripLine = (fragment: string) => {
    remaining = remaining.replace(fragment, '');
  };

  // 合并：「已把「A」（和「B」…）合并到「B」」→ 更新目标 + 删除来源。
  const mergeMatch = MERGE_SENTENCE_RE.exec(clean);
  if (mergeMatch) {
    const names = Array.from(mergeMatch[1].matchAll(/[「]([^」]+)[」]/gu)).map((m) => m[1] ?? '');
    const targetTitle = mergeMatch[2] ?? '';
    pushLine('updated', '对象', targetTitle);
    stripLine(mergeMatch[0]);
    for (const name of names) {
      if (name !== targetTitle) pushLine('deleted', '对象', name);
    }
  }

  // 转类型：「已把「X」转为任务」→ 新增(任务 X) + 删除(X)。
  const convertMatch = CONVERT_SENTENCE_RE.exec(clean);
  if (convertMatch) {
    pushLine('created', convertMatch[2] ?? '对象', convertMatch[1] ?? '');
    pushLine('deleted', '对象', convertMatch[1] ?? '');
    stripLine(convertMatch[0]);
  }

  for (const match of clean.matchAll(LINE_SENTENCE_RE)) {
    const verb = match[1] ?? '';
    const specLabel = match[2] ?? '';
    const title = (match[3] ?? '').trim();
    if (!title) continue;
    const action: ToastLine['action'] =
      verb === '新增' ? 'created' : verb === '删除' ? 'deleted' : 'updated';
    pushLine(action, specLabel, title);
    stripLine(match[0]);
  }
  remaining = remaining
    .replace(/[。．\s]+/gu, (part) => (part.trim() ? '，' : ' '))
    .replace(/^，+|，+$/gu, '')
    .trim();
  return { lines, remainingMessage: remaining };
}

/**
 * Placeholder copy for the bottom ScopeComposer: names the locked scope and
 * advertises the AI capability; attachment count tweaks the prompt.
 */
export const MOBILE_SCOPE_PLACEHOLDER = '说点什么，AI 帮你处理';

export function buildScopePlaceholder(input: {
  kind: 'type' | 'object';
  specLabel: string;
  lockedLabel: string;
  attachmentCount?: number;
  /** 手机端短占位（≤20 字），桌面端保持完整说明。 */
  mobile?: boolean;
}): string {
  const count = input.attachmentCount ?? 0;
  if (input.mobile) {
    if (count > 0) return `说明怎么处理这 ${count} 个附件`;
    return MOBILE_SCOPE_PLACEHOLDER;
  }
  if (input.kind === 'type') {
    if (count > 0) {
      return `描述要如何处理这 ${count} 个附件，AI 会识别内容并写入${input.specLabel}…`;
    }
    return `对全部${input.specLabel}说点什么，AI 会规划时间、状态并更新，如「把车辆保养改到明天」或「新建 明天下午3点 开会」…`;
  }
  if (count > 0) {
    return `说明要如何把这 ${count} 个附件加到「${input.lockedLabel}」…`;
  }
  return `对这条${input.specLabel}说点什么，AI 会帮你追加、修改、规划，如「追加备注：先查 SQLite 文档」…`;
}

/* ------------------------------------------------------------------ *
 * Object lifecycle commands: merge / de-duplicate / delete / convert
 * (pure parsers + payload merge; executed by App.tsx / the lifecycle
 *  scope handler through the shared `mergeObjects` / `softDeleteObject`
 *  primitives so App.tsx stays the single writer).
 * ------------------------------------------------------------------ */

const TITLE_PUNCT_RE = /[\s，。！？、：；·…—（）()【】\[\]{}"'`~!@#$%^&*+=|\\/<>?「」『』《》]/gu;
const COMMAND_TAIL_RE = /[。.!！?？\s]+$/u;

/** Normalizes a title for fuzzy comparison: lowercase + punctuation/space stripped. */
export function normalizeObjectTitle(raw: unknown): string {
  return String(raw ?? '').toLowerCase().replace(TITLE_PUNCT_RE, '');
}

/**
 * Fuzzy-matches user-supplied titles against a pool of objects.
 * Exact normalized match wins; otherwise substring containment (either way,
 * only for titles of length ≥ 2 so a single character never matches everything).
 */
export function findObjectsByTitle<T extends ShiguangObject>(
  objects: readonly T[],
  rawTitle: string
): T[] {
  const needle = normalizeObjectTitle(rawTitle);
  if (!needle) return [];
  const exact = objects.filter((o) => normalizeObjectTitle(o.payload?.title) === needle);
  if (exact.length > 0) return exact;
  if (needle.length < 2) return [];
  const partial = objects.filter((o) => {
    const title = normalizeObjectTitle(o.payload?.title);
    if (!title) return false;
    if (title.includes(needle)) return true;
    return title.length >= 2 && needle.includes(title);
  });
  // Prefer the longest contained title (more specific match) before falling back.
  if (partial.length <= 1) return partial;
  const longest = Math.max(...partial.map((o) => normalizeObjectTitle(o.payload?.title).length));
  return partial.filter((o) => normalizeObjectTitle(o.payload?.title).length === longest);
}

export type ObjectLifecycleCommand =
  | {
      kind: 'merge';
      /** Named source to be merged away (undefined when the current object is the source). */
      sourceTitle?: string;
      /** Named survivor object. */
      targetTitle?: string;
      /** Object scope: merge the object currently open on the detail page. */
      useCurrent?: boolean;
      /** 「合并/删掉重复的 X」 — auto-detect same-title duplicates (optional title hint). */
      duplicatesHint?: string;
      /** true when the phrasing was 「删掉重复的…」 (delete duplicates, fields still unioned). */
      deleteDuplicates?: boolean;
    }
  | { kind: 'delete'; title?: string; useCurrent?: boolean }
  | { kind: 'convert'; targetSpecUrn: string };

const CONVERT_SPEC_WORDS: Array<[RegExp, string]> = [
  [/待办|todo/i, SPEC_URNS.TODO],
  [/笔记|note/i, SPEC_URNS.NOTE],
  [/灵感|idea/i, SPEC_URNS.IDEA],
  [/任务|task/i, SPEC_URNS.TASK],
  [/剪藏|收藏|clip/i, SPEC_URNS.CLIP],
  [/视觉|媒体|media/i, SPEC_URNS.MEDIA],
  [/账单|bill/i, SPEC_URNS.BILL],
  [/日程|事件|event/i, SPEC_URNS.EVENT],
  [/联系人|contact/i, SPEC_URNS.CONTACT],
];

function stripQuotes(raw: string): string {
  return raw.replace(/^[「『"'《]+|[」』"'》]+$/g, '').trim();
}

/** 「这个/这条/它/当前…」 → refers to the object currently open (object scope). */
function isCurrentRef(raw: string): boolean {
  const t = stripQuotes(raw).replace(/\s+/g, '');
  return /^(?:这(?:个|条|个对象|条对象)?|当前(?:对象|这条|这个)?|它|该(?:对象|条|个)|此(?:条|对象))$/.test(t);
}

/**
 * Parses merge / de-duplicate intents.
 *
 * Recognized shapes:
 *  - 「把这条合并到「X」」「合并到 X」「把它并入 X」（object scope, useCurrent）
 *  - 「这个和另一条 X 是重复的，合并一下」「这个和另一条是重复的，合并一下」
 *  - 「把「A」和「B」合并成一条」「把 A 和 B 合并」
 *  - 「把这两条重复账单合并」「合并重复的 X」「合并重复的账单」「去重」
 *  - 「删掉重复的 X 账单」「删掉重复的那条」
 */
export function parseMergeCommand(text: string): ObjectLifecycleCommand | null {
  const clean = text.trim().replace(COMMAND_TAIL_RE, '');
  if (!clean) return null;
  if (!/合并|并入|并到|去重|重复/.test(clean)) return null;

  // 1. 「把这条合并到 X」/「合并到 X」/「把它并入 X」
  let m = /^(?:把|将)?\s*(?:这(?:条|个)?|它|当前(?:这条|这个)?|该(?:账单|对象|待办|笔记|灵感|任务|剪藏|视觉)?)?\s*(?:合并|并|并入|并到|并进)(?:到|进|入|至)?\s*(?:另(?:一)?条\s*)?(.+)$/u.exec(clean);
  if (m && !/^(?:成|为|一下|起来|在一起)/.test(m[1].trim())) {
    const target = stripQuotes(m[1].replace(/(?:里去|里面|中)$/u, '').trim());
    if (target && !/^(?:重复|一起|一下|成一条)/.test(target)) {
      return { kind: 'merge', useCurrent: true, targetTitle: target };
    }
  }

  // 2. 「这个和另一条 X 是重复的，合并一下」 → current vs sibling
  m = /^(?:这(?:个|条)?|它)?\s*(?:和|与|跟|同)\s*(?:另(?:一)?条|另(?:一)?个|别的|其他)?\s*[「『"'《]?(.*?)[」』"'》]?\s*(?:是重复的|重复了|重复|一样|相同的)[，,、\s]*(?:请|帮我|那就)?\s*(?:合并|并|去重)(?:一下|起来|成一条)?$/u.exec(clean);
  if (m) {
    const other = stripQuotes(m[1].trim());
    return { kind: 'merge', useCurrent: true, targetTitle: other || undefined };
  }

  // 3. 「把 A 和 B 合并成一条」/「A 与 B 合并」
  m = /^(?:把|将)?\s*[「『"'《]?(.+?)[」』"'》]?\s*(?:和|与|跟|同)\s*[「『"'《]?(.+?)[」』"'》]?\s*(?:这?两?条?)?\s*(?:都|一起|全部)?\s*(?:合并|并)(?:成一条|为一条|在一起|起来|一下)?$/u.exec(clean);
  if (m) {
    const a = stripQuotes(m[1].trim());
    const b = stripQuotes(m[2].trim());
    if (a && b && a !== b) {
      if (isCurrentRef(a)) return { kind: 'merge', useCurrent: true, targetTitle: b };
      if (isCurrentRef(b)) return { kind: 'merge', useCurrent: true, targetTitle: a };
      // Keep the first mentioned object as the survivor; merge the second into it.
      return { kind: 'merge', targetTitle: a, sourceTitle: b };
    }
  }

  // 4. 「删掉/去掉/清理 重复的 X」 → dedupe (fields unioned into the survivor)
  m = /^(?:删掉|删除|去掉|清理|合并)\s*(?:这?两?条?)?\s*(?:重复的?|多余的?|相同的)\s*(.*)$/u.exec(clean);
  if (m) {
    const hint = stripQuotes(m[1].trim());
    return {
      kind: 'merge',
      duplicatesHint: hint || undefined,
      deleteDuplicates: /^(?:删掉|删除|去掉|清理)/.test(clean),
    };
  }

  // 5. 「把这两条/重复账单合并(成一条)」「合并重复的账单」
  m = /^(?:把|将)?\s*(?:这?两?条?|几?条?)?\s*(?:重复的?|多余的?|相同的)\s*(.*?)\s*(?:都)?\s*(?:合并|去重)(?:成一条|为一条|一下|起来)?$/u.exec(clean);
  if (m) {
    const hint = stripQuotes(m[1].trim());
    return { kind: 'merge', duplicatesHint: hint || undefined, deleteDuplicates: false };
  }

  // 6. 裸「合并重复」「去重」「合并一下」 → dedupe of the scope's objects
  if (/^(?:合并重复的?|去重|重复的去重|合并一下|合并)$/u.test(clean)) {
    return { kind: 'merge', duplicatesHint: undefined, deleteDuplicates: false };
  }

  // 7. 句中表达（如「我有两条一样的 OpenAI 会员续费账单，帮我删掉重复的那条」）
  if (/(?:删掉|删除|去掉|清理|合并|去重)/.test(clean) && /(?:重复|一样|相同|多余)/.test(clean)) {
    const after = /(?:重复的?|多余的?|相同的?)\s*(.*)$/u.exec(clean)?.[1] ?? '';
    let hint = stripQuotes(after).replace(/(?:那?[条个]|的)?[。.!！?]*$/u, '').trim();
    if (/^(?:那?[条个]|的)?$/u.test(hint)) hint = '';
    return {
      kind: 'merge',
      duplicatesHint: hint || undefined,
      deleteDuplicates: /(?:删掉|删除|去掉|清理)/.test(clean),
    };
  }
  return null;
}

/**
 * Parses delete intents. Must run AFTER merge parsing (「删掉重复的X」 is a merge).
 *  - 「删除这个账单」「删掉这条」「删除当前对象」 → useCurrent (object scope)
 *  - 「删除「房租」这条账单」「删掉「提交周报」这个待办」 → title
 */
export function parseDeleteObjectCommand(text: string): ObjectLifecycleCommand | null {
  const clean = text.trim().replace(COMMAND_TAIL_RE, '');
  if (!clean) return null;
  const TYPE_WORD = '(?:账单|待办|笔记|灵感|任务|剪藏|视觉|媒体|日程|事件|联系人|对象|条目|订阅)';
  if (/重复|多余/.test(clean)) return null;

  // 「删除这个账单」「删掉这条」「删除」
  if (
    new RegExp(
      `^(?:删除|删掉|移除|去掉|干掉)\\s*(?:这(?:个|条)|当前|它|该)?\\s*(?:${TYPE_WORD})?$`,
      'u'
    ).test(clean)
  ) {
    return { kind: 'delete', useCurrent: true };
  }
  // 「把这个账单删掉」
  if (new RegExp(`^(?:把|将)\\s*这(?:个|条)\\s*${TYPE_WORD}?\\s*(?:删除|删掉|移除|去掉)$`, 'u').test(clean)) {
    return { kind: 'delete', useCurrent: true };
  }

  // 「删除「房租」这条账单」「删掉 提交周报 这个待办」
  const m = new RegExp(
    `^(?:删除|删掉|移除|去掉)\\s*[「『"'《]?(.+?)[」』"'》]?\\s*(?:这?[条个]?)?\\s*${TYPE_WORD}?$`,
    'u'
  ).exec(clean);
  if (m) {
    const title = stripQuotes(m[1].trim());
    if (title) return { kind: 'delete', title };
  }
  return null;
}

/** 「把这条账单转成待办」「转为任务」 → spec conversion (object scope). */
export function parseConvertCommand(text: string): ObjectLifecycleCommand | null {
  const clean = text.trim().replace(COMMAND_TAIL_RE, '');
  // 「这个想法可以立项了，帮我建个任务」→ idea 立项 = 转成任务
  if (/立项/.test(clean) && /任务|task/i.test(clean)) {
    return { kind: 'convert', targetSpecUrn: SPEC_URNS.TASK };
  }
  if (!/转成|转为|变成|改为|改成/.test(clean)) return null;
  const m =
    /^(?:把|将)?\s*(?:这(?:条|个)|它|当前(?:这条|这个)?)?\s*(?:账单|待办|笔记|灵感|任务|剪藏|视觉|媒体|日程|事件|联系人|记录|对象|条目)?\s*(?:转成|转为|转成一条|变成|改为|改成)\s*(?:一?条|一?个)?\s*(待办|笔记|灵感|任务|剪藏|视觉|媒体|账单|日程|事件|联系人)(?:吧|了)?$/u.exec(clean);
  if (!m) return null;
  for (const [re, urn] of CONVERT_SPEC_WORDS) {
    if (re.test(m[1])) return { kind: 'convert', targetSpecUrn: urn };
  }
  return null;
}

const MERGE_APPEND_FIELDS = new Set([
  'notes',
  'content',
  'caption',
  'summary',
  'ocr_text',
  'trigger_context',
  'next_question',
]);

const MERGE_KEEP_FIELDS = new Set(['object_id', 'spec_urn']);

/** Identity/derived fields whose differing values are not reported as conflicts. */
const MERGE_CONFLICT_IGNORED_FIELDS = new Set([
  'title',
  'word_count',
  'reading_minutes',
  'last_edited_at',
]);

export interface MergeConflict {
  field: string;
  target: unknown;
  source: unknown;
}

export interface ObjectMergeResult {
  payload: Record<string, unknown>;
  tags: string[];
  /** Payload keys whose value differs from `target.payload` (already merged). */
  changedFields: string[];
  /**
   * Scalar fields where both sides were non-empty and differed; the target
   * value won, the source value is reported instead of silently dropped.
   */
  conflicts: MergeConflict[];
}

function isEmptyMergeValue(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === 'string' && !value.trim()) ||
    (Array.isArray(value) && value.length === 0)
  );
}

function mergeValuesEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/**
 * Merges `source` INTO `target` for the deterministic「合并」command.
 *
 * - Target wins on scalar conflicts; empty target fields are filled from source.
 * - Scalar conflicts (both non-empty, different) are reported in `conflicts`
 *   so the caller can surface them instead of silently dropping the source value.
 * - `title` and identity-ish fields (account / category / source_url) keep the
 *   target's value unless the target's is empty.
 * - Arrays are unioned (JSON-dedupe), free-text prose fields are appended
 *   without duplicating content already contained in the target.
 * - Human-locked target fields are never overwritten (and stay locked).
 */
export function mergeObjectPayloads(
  target: ShiguangObject,
  source: ShiguangObject
): ObjectMergeResult {
  const payload: Record<string, unknown> = { ...(target.payload ?? {}) };
  const changedFields: string[] = [];
  const conflicts: MergeConflict[] = [];
  const srcPayload = source.payload ?? {};
  const keys = new Set<string>([...Object.keys(srcPayload), ...Object.keys(payload)]);
  for (const key of keys) {
    if (MERGE_KEEP_FIELDS.has(key)) continue;
    const s = srcPayload[key];
    if (s === undefined || s === null) continue;
    if (typeof s === 'string' && !s.trim()) continue;
    if (Array.isArray(s) && s.length === 0) continue;
    const t = payload[key];
    const tEmpty = isEmptyMergeValue(t);
    const locked = target.field_locks?.[`payload.${key}`]?.locked_by === 'human';

    if (!locked && Array.isArray(t) && Array.isArray(s)) {
      const union = [...t];
      const seen = new Set(union.map((item) => JSON.stringify(item)));
      let changed = false;
      for (const item of s) {
        const serialized = JSON.stringify(item);
        if (!seen.has(serialized)) {
          seen.add(serialized);
          union.push(item);
          changed = true;
        }
      }
      if (changed) {
        payload[key] = union;
        changedFields.push(key);
      }
      continue;
    }

    if (
      !locked &&
      MERGE_APPEND_FIELDS.has(key) &&
      typeof s === 'string' &&
      typeof t === 'string' &&
      t.trim() &&
      s.trim()
    ) {
      const prev = t.trim();
      const next = s.trim();
      if (next.includes(prev)) {
        if (next !== t) {
          payload[key] = next;
          changedFields.push(key);
        }
      } else if (!prev.includes(next)) {
        payload[key] = `${t.trimEnd()}\n\n${next}`;
        changedFields.push(key);
      }
      continue;
    }

    if (!locked && tEmpty) {
      payload[key] = Array.isArray(s) ? [...s] : s;
      changedFields.push(key);
      continue;
    }

    // Both sides carry a value and were not merged: target wins → record conflict.
    if (!MERGE_CONFLICT_IGNORED_FIELDS.has(key) && !mergeValuesEqual(t, s)) {
      conflicts.push({ field: key, target: t, source: s });
    }
  }
  const tags = Array.from(new Set([...(target.tags ?? []), ...(source.tags ?? [])]));
  return { payload, tags, changedFields, conflicts };
}

export interface MergeTargetOpsOptions {
  deviceId: string;
  createdAt: string;
  appId?: string;
  nextHlc: () => string;
  nextOpId: () => string;
}

/**
 * Builds the target-side SyncOps for a merge. All ops are `actor_kind: 'system'`
 * derived writes, so merging never stamps new `field_locks[...].locked_by='human'`
 * (existing human locks are preserved and locked target fields are skipped).
 */
export function buildMergeTargetOps(
  target: ShiguangObject,
  source: ShiguangObject,
  merged: ObjectMergeResult,
  options: MergeTargetOpsOptions
): SyncOp[] {
  const ops: SyncOp[] = [];
  const makeOp = (path: string, value: unknown): SyncOp => ({
    op_id: options.nextOpId(),
    object_id: target.object_id,
    spec_urn: target.spec_urn,
    hlc: options.nextHlc(),
    device_id: options.deviceId,
    app_id: options.appId ?? 'shiguang-web',
    actor_kind: 'system',
    op_type: 'set',
    path,
    merge_hint: 'lww',
    value_json: JSON.stringify(value),
    created_at: options.createdAt,
  });

  for (const key of merged.changedFields) {
    const path = `payload.${key}`;
    if (target.field_locks?.[path]?.locked_by === 'human') continue;
    ops.push(makeOp(path, merged.payload[key]));
  }
  const currentTags = target.tags ?? [];
  if (JSON.stringify(currentTags) !== JSON.stringify(merged.tags)) {
    ops.push(makeOp('tags', merged.tags));
  }
  const rawUnion = Array.from(
    new Set([...(target.raw_entry_ids ?? []), ...(source.raw_entry_ids ?? [])])
  );
  if (rawUnion.length !== (target.raw_entry_ids ?? []).length) {
    ops.push(makeOp('raw_entry_ids', rawUnion));
  }
  return ops;
}
