/**
 * Scope action contract + generic shared handlers for the bottom
 * `ScopeComposer`. Object workers register their own command handlers here;
 * the shared layer only provides the registry, scope hints and a safe
 * generic fallback built on the existing `/api/ai/triage` write chain.
 */
import {
  SPEC_URNS,
  normalizeTodoStatus,
  type AISettings,
  type BlobRecord,
  type Modality,
  type RawEntry,
  type ShiguangObject,
} from '@shiguang/core';
import { getObjectTitle, getSpecLabel } from '../../utils/format';
import { BUILTIN_SPEC_URNS, listScopeSpecUrns } from '../../utils/objectMenu';
import { STATUS_FIELD_BY_SPEC } from '../../design/statusSemantics';
import { STATUS_SEMANTICS } from '../../design/statusSemantics';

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
   * Shared primitive: patch several payload fields of one object as a single
   * atomic batch (one read, ascending HLCs, one object write + one slice
   * refresh). Used by「标记已付」style multi-field transitions.
   */
  patchObjectFields: (obj: ShiguangObject, fields: Record<string, unknown>) => Promise<void>;
  /** Shared primitive: create a structured object with an OpLog entry. */
  createObject: (
    specUrn: string,
    payload: Record<string, unknown>,
    tags?: string[]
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
  return scope.specUrn ? [scope.specUrn] : getScopeSpecUrns();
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
 * Builds a client-side scope instruction appended to the triage request text.
 * The stored RawEntry keeps the user's original text untouched; no server
 * changes are required.
 */
export function buildScopeHint(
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
    const lockHint = `【作用域锁定】本次输入只针对当前这一条${label}对象${name}（spec_urn 必须为 "${urn}"）做追加或修改，请直接输出该对象需要变更的 payload 字段，禁止新建对象，也不要改写 title（除非用户明确要求改名）。`;
    const questionHint =
      '如果用户是在提问而不是要求修改，请基于【当前对象完整信息】的真实字段用顶层 answer 回答（引用具体字段值），纯问答时 items 返回空数组；提问与修改兼有时可同时返回 answer 与 items。';
    const contextBlock = buildObjectContextBlock(target);
    return contextBlock ? `${lockHint}\n${questionHint}\n${contextBlock}` : `${lockHint}\n${questionHint}`;
  }
  if (scope.kind === 'type') {
    const urn = scope.specUrn ?? '';
    // 自定义对象没有专属 scope handler，AI 需要确切的 spec_urn 才能把输出
    // 路由到用户的配方（ADR-005 定稿 §4.6）。
    return `【作用域锁定】本次输入只针对${getSpecLabel(urn)}（spec_urn 必须为 "${urn}"）对象处理：可修改现有对象，或新建该类型对象；禁止输出其它 spec_urn。`;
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
  'body_md',
  'body',
  'caption',
  'summary',
  'ocr_text',
  'snapshot_md',
  'goal',
  'trigger_context',
  'next_question',
]);
const UNION_ARRAY_FIELDS = new Set([
  'subtasks',
  'highlights',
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
 */
export function mergeObjectScopedPayload(
  target: ShiguangObject,
  incoming: Record<string, unknown>,
  incomingTags: readonly string[] = []
): { payload: Record<string, unknown>; tags: string[] } {
  const payload: Record<string, unknown> = { ...target.payload };
  const nowMs = Date.now();
  for (const [key, value] of Object.entries(incoming)) {
    if (PROTECTED_FIELDS.has(key)) continue;
    if (value === undefined || value === null) continue;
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
        value === 'normal' &&
        typeof target.payload.priority === 'string' &&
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
      payload[key] = `${existing.trimEnd()}\n\n${value.trim()}`;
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

const APPEND_FIELD_BY_SPEC: Record<string, string> = {
  [SPEC_URNS.TODO]: 'notes',
  [SPEC_URNS.NOTE]: 'body_md',
  [SPEC_URNS.IDEA]: 'body',
  [SPEC_URNS.MEDIA]: 'caption',
  [SPEC_URNS.TASK]: 'summary',
  [SPEC_URNS.CLIP]: 'snapshot_md',
};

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

  // 1. Status change by Chinese label or raw enum value.
  const statusMatch = /^(?:把状态改为|改状态为|状态改为|标记为|标记成|设为|设置为)\s*([^\s，。！？]+)/.exec(clean);
  if (statusMatch) {
    const raw = statusMatch[1];
    const semantics = STATUS_SEMANTICS[target.spec_urn] ?? {};
    const hit = Object.entries(semantics).find(
      ([value, meta]) => value === raw || meta.label === raw
    );
    if (hit) {
      const field = STATUS_FIELD_BY_SPEC[target.spec_urn];
      if (field) return { patch: { [field]: hit[0] }, merge: 'supersede' };
    }
  }

  // 2. Append note / body / caption to the object's primary text field.
  const appendMatch = /^(?:追加备注|补备注|补充备注|追加正文|补内容|备注)[：:\s]+([\s\S]+)$/.exec(clean);
  if (appendMatch) {
    const field = APPEND_FIELD_BY_SPEC[target.spec_urn];
    if (field) return { patch: { [field]: appendMatch[1].trim() }, merge: 'append' };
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

/**
 * Placeholder copy for the bottom ScopeComposer: names the locked scope and
 * advertises the AI capability; attachment count tweaks the prompt.
 */
export function buildScopePlaceholder(input: {
  kind: 'type' | 'object';
  specLabel: string;
  lockedLabel: string;
  attachmentCount?: number;
}): string {
  const count = input.attachmentCount ?? 0;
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
