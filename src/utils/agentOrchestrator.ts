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
  AGENT_MAX_STEPS,
  AGENT_RELATION_KINDS,
  SPEC_URNS,
  getSpec,
  sanitizeAgentSteps,
  validateObjectPayload,
  type AgentRelationKind,
  type AgentToolSpec,
  type AgentStep,
  type ProcessingOutputRef,
  type ShiguangObject,
} from '@shiguang/core';
import { getObjectTitle, getSpecLabel } from './format';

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
    keywords: ['笔记', '纪要', '记录', '文章', '总结', '报告', '文档'],
  },
  {
    specUrn: SPEC_URNS.BILL,
    keywords: ['账单', '扣款', '续费', '订阅', '发票', '预算', '块钱', '元', '¥'],
  },
  { specUrn: SPEC_URNS.TODO, keywords: ['待办', '提醒', '别忘', '记得'] },
  { specUrn: SPEC_URNS.TASK, keywords: ['任务', '帮我执行', '自动化'] },
  { specUrn: SPEC_URNS.IDEA, keywords: ['灵感', '想法', '点子'] },
  { specUrn: SPEC_URNS.CLIP, keywords: ['http://', 'https://', 'www.', '链接', '网址'] },
  { specUrn: SPEC_URNS.MEDIA, keywords: ['截图', '照片', '拍照', '录屏'] },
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
 * Write primitives injected by App.tsx (single writer): every method must
 * record undo snapshots into the active UndoBatch and respect `field_locks`.
 */
export interface AgentPlanContext {
  /** Candidate whitelist (+ object-scope target) the model may reference. */
  allowedIds: ReadonlySet<string>;
  /** Scope-locked spec urns for new objects (empty = no extra restriction). */
  allowedSpecUrns?: readonly string[];
  listObjects(): Promise<ShiguangObject[]>;
  getObject(objectId: string): Promise<ShiguangObject | null>;
  createObject(input: AgentCreateObjectInput): Promise<ShiguangObject>;
  patchObject(input: AgentPatchObjectInput): Promise<{ object: ShiguangObject; changed: boolean }>;
  createTask(input: AgentCreateTaskInput): Promise<ShiguangObject>;
  putRelation(input: { srcId: string; dstId: string; kind: AgentRelationKind }): Promise<void>;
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
  /** Model-provided answer text (top-level or `answer` step). */
  answer?: string;
  executedSteps: number;
  skippedSteps: number;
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

export interface ExecuteAgentPlanInput {
  steps: readonly AgentStep[];
  answer?: string;
  ctx: AgentPlanContext;
}

/**
 * Executes a sanitized plan sequentially against the injected primitives.
 * Never throws: every step failure becomes a correction and the remaining
 * safe steps still run.
 */
export async function executeAgentPlan(input: ExecuteAgentPlanInput): Promise<AgentPlanOutcome> {
  const { ctx } = input;
  const outputs: ProcessingOutputRef[] = [];
  const relationNotes: string[] = [];
  const corrections: string[] = [];
  const createdIds: string[] = [];
  const affectedIds: string[] = [];
  const rememberAffected = (id: string) => {
    if (id && !affectedIds.includes(id)) affectedIds.push(id);
  };
  let answerText = typeof input.answer === 'string' ? input.answer.trim() : '';
  let executedSteps = 0;
  let skippedSteps = 0;

  // Client-side re-validation (defense in depth): the server already ran the
  // same sanitizer, but the client never trusts the wire blindly.
  const sanitized = sanitizeAgentSteps(input.steps);
  for (const message of sanitized.corrections) pushCorrection(corrections, message);

  /** Ids the model is allowed to resolve (candidates ∪ search hits ∪ created). */
  const allowedIds = new Set<string>(ctx.allowedIds);
  const tempIds = new Map<string, string>();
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
          executedSteps += 1;
          break;
        }
        case 'create_object': {
          const specUrn = String(step.args.spec_urn ?? '').trim();
          const payload = step.args.payload as Record<string, unknown>;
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
          executedSteps += 1;
          break;
        }
        case 'patch_object':
        case 'set_reminder': {
          const rawRef =
            step.tool === 'patch_object' ? { object_id: step.args.object_id } : { object_id: step.args.object_id };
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
          outputs.push({
            object_id: applied.object.object_id,
            spec_urn: applied.object.spec_urn,
            action: 'updated',
            summary:
              step.tool === 'set_reminder'
                ? `设置${getSpecLabel(applied.object.spec_urn)}「${objectTitleOrId(applied.object)}」提醒${
                    step.args.reminder_at ? '' : '（取消）'
                  }`
                : `更新${getSpecLabel(applied.object.spec_urn)}「${objectTitleOrId(applied.object)}」${
                    changedFields ? `（${changedFields}）` : ''
                  }`,
          });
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
          executedSteps += 1;
          break;
        }
        case 'answer': {
          const text = String(step.args.text ?? '').trim();
          if (text) answerText = answerText ? `${answerText}\n${text}` : text;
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
    ...(answerText ? { answer: answerText } : {}),
    executedSteps,
    skippedSteps,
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
  const answer = (outcome.answer ?? '').trim();
  if (head && answer) return `${head}${answer}`;
  if (head) return head;
  if (answer) return answer;
  return outcome.corrections.length > 0 ? 'AI 计划未产生可执行变更。' : 'AI 未给出可执行的步骤。';
}

/** Re-exported for tests that want to assert the shared tool catalogue. */
export type { AgentToolSpec, AgentStep };
