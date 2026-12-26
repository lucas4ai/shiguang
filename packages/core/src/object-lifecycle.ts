import type { ActorKind, ObjectRelation, ShiguangObject, SyncOp } from './types';

/** Tombstone reason prefix marking an object absorbed by a merge. */
export const MERGED_INTO_REASON_PREFIX = 'merged_into:';

/**
 * 「转类型」意图的确定性解析（缺陷 D-1，v1 发布条件）。
 *
 * 背景：AI（`/api/ai/triage`）在对象详情页收到「把这条待办转成笔记」时会被
 * 提示词的「主动规划」拉走，绕过规则 14 的规范句式约束，直接返回目标类型的
 * items —— 结果是 AI 阶段就偷建了一个新对象，而真正的转换要等用户重发规范
 * 句式后的确定性命令（`parseConvertCommand`）。
 *
 * 这里的解析与客户端 `parseConvertCommand`（`src/components/shared/scopeActions.ts`）
 * 语义一致（动词集合 + 目标类型词表 + 当前对象指代词），但**不 import 客户端
 * 代码**（`src/components` 已 import `@shiguang/core`，反向依赖会成环）：服务端
 * `server/ai/triage.ts` 在 sanitize 之前调用本函数，命中即丢弃 items、只保留
 * answer，杜绝任何对象写入。纯字符串正则，零 DOM、零 IO。
 */

/** lifecycle 命令的尾部清理：句末标点 / 空白（与客户端 COMMAND_TAIL_RE 一致）。 */
const CONVERT_TAIL_RE = /[。.!！?？\s]+$/u;

/** 目标类型词 → SPEC_URN（与客户端 CONVERT_SPEC_WORDS 同表，内置 9 类）。 */
const CONVERT_TARGET_WORDS: Array<[RegExp, string]> = [
  [/待办|todo/i, 'urn:shiguang:object:todo:1'],
  [/笔记|note/i, 'urn:shiguang:object:note:1'],
  [/灵感|idea/i, 'urn:shiguang:object:idea:1'],
  [/任务|task/i, 'urn:shiguang:object:task:1'],
  [/剪藏|收藏|clip/i, 'urn:shiguang:object:clip:1'],
  [/视觉|媒体|media/i, 'urn:shiguang:object:media:1'],
  [/账单|bill/i, 'urn:shiguang:object:bill:1'],
  [/日程|事件|event/i, 'urn:shiguang:object:event:1'],
  [/联系人|contact/i, 'urn:shiguang:object:contact:1'],
];

/** 已知的源类型词：出现在「把这条X转成Y」里时不参与目标判定。 */
const SOURCE_TYPE_WORD =
  '(?:账单|待办|笔记|灵感|任务|剪藏|视觉|媒体|日程|事件|联系人|记录|对象|条目)';

export interface ConvertIntent {
  kind: 'convert';
  /** 目标类型 SPEC_URN。 */
  targetSpecUrn: string;
  /** 目标类型的中文词（待办 / 笔记…），用于服务端 answer 文案。 */
  targetLabel: string;
}

/**
 * Parses the deterministic「转类型」intent from the user's own text.
 * 与客户端 `parseConvertCommand` 同语义：「把这条X转成Y」「转为Y」「变成/改为/改成Y」、
 * 「转成Y」「立项了建个任务」；把「这/这条/它/当前…」当当前对象指代。返回 null
 * 表示不是转类型命令（普通修改 / 提问），调用方照常走 triage。
 */
export function parseConvertIntent(rawText: string): ConvertIntent | null {
  const clean = (rawText ?? '').trim().replace(CONVERT_TAIL_RE, '');
  if (!clean) return null;

  // 「这个想法可以立项了，帮我建个任务」→ idea 立项 = 转成任务。
  if (/立项/.test(clean) && /任务|task/i.test(clean)) {
    return { kind: 'convert', targetSpecUrn: 'urn:shiguang:object:task:1', targetLabel: '任务' };
  }
  if (!/转成|转为|变成|改为|改成/.test(clean)) return null;
  const m = new RegExp(
    `^(?:把|将)?\\s*(?:这(?:条|个)|它|当前(?:这条|这个)?)?\\s*${SOURCE_TYPE_WORD}?\\s*` +
      '(?:转成|转为|转成一条|变成|改为|改成)\\s*(?:一?条|一?个)?\\s*' +
      '(待办|笔记|灵感|任务|剪藏|视觉|媒体|账单|日程|事件|联系人)(?:吧|了)?$','u'
  ).exec(clean);
  if (!m) return null;
  for (const [re, urn] of CONVERT_TARGET_WORDS) {
    const label = m[1] ?? '';
    if (re.test(label)) {
      return { kind: 'convert', targetSpecUrn: urn, targetLabel: label };
    }
  }
  return null;
}

/**
 * 规范句式 answer（与提示词规则 14 / QA 断言一致）：一句话 + 请求重发。
 * 确定性命令只认「转成」动词，这里统一用它，保证用户照抄就能命中。
 */
export function formatConvertCommandAnswer(intent: ConvertIntent, title?: string): string {
  const subject = title && title.trim() ? `「${title.trim()}」` : '这条';
  return `把${subject}转成${intent.targetLabel}（请重新发送该指令以执行转换）`;
}

export interface LifecycleOpOptions {
  opId: string;
  hlc: string;
  deviceId: string;
  createdAt: string;
  actorKind?: ActorKind;
  appId?: string;
  reason?: string | null;
}

function baseOp(obj: ShiguangObject, opts: LifecycleOpOptions): SyncOp {
  return {
    op_id: opts.opId,
    object_id: obj.object_id,
    spec_urn: obj.spec_urn,
    hlc: opts.hlc,
    device_id: opts.deviceId,
    app_id: opts.appId ?? 'shiguang-web',
    actor_kind: opts.actorKind ?? 'human',
    op_type: 'set',
    path: 'deleted_at',
    merge_hint: 'lww',
    reason: opts.reason ?? null,
    created_at: opts.createdAt,
  };
}

/**
 * Writes a soft-delete tombstone (`deleted_at` + actor + reason) so the object
 * disappears from lists and the search index without destroying its lineage.
 * Deletion is an administrative op, intentionally not surfaced as a primary UI action.
 */
export function buildSoftDeleteOp(obj: ShiguangObject, opts: LifecycleOpOptions): SyncOp {
  return {
    ...baseOp(obj, opts),
    op_type: 'delete_soft',
    value_json: JSON.stringify(opts.createdAt),
  };
}

/** Reverses a soft-delete tombstone. Purged objects can never be restored. */
export function buildRestoreOp(obj: ShiguangObject, opts: LifecycleOpOptions): SyncOp {
  return {
    ...baseOp(obj, opts),
    op_type: 'restore',
    value_json: JSON.stringify(null),
  };
}

/**
 * Typed merge lineage: `source` was merged INTO `target` and tombstoned.
 * Written by the merge primitive with `actor_kind: 'system'` (derived write).
 */
export function buildMergedIntoRelation(
  sourceId: string,
  targetId: string,
  createdAt: string
): ObjectRelation {
  return {
    src_id: sourceId,
    dst_id: targetId,
    kind: 'merged_into',
    actor_kind: 'system',
    created_at: createdAt,
  };
}

/** Tombstone reason recorded on a merged source: `merged_into:<target_id>`. */
export function mergedIntoReason(targetId: string): string {
  return `${MERGED_INTO_REASON_PREFIX}${targetId}`;
}

/** True when the object is a merge source tombstone (restore is forbidden). */
export function isMergedSource(obj: Pick<ShiguangObject, 'delete_reason'>): boolean {
  return (
    typeof obj.delete_reason === 'string' &&
    obj.delete_reason.startsWith(MERGED_INTO_REASON_PREFIX)
  );
}

/** Extracts the surviving target id from a `merged_into:<target_id>` reason. */
export function mergedIntoTargetId(reason: string | null | undefined): string | null {
  if (typeof reason !== 'string' || !reason.startsWith(MERGED_INTO_REASON_PREFIX)) return null;
  const id = reason.slice(MERGED_INTO_REASON_PREFIX.length).trim();
  return id || null;
}

/** Privacy purge: clears payload + blobs permanently and marks the object purged. */
export function buildPurgeOp(obj: ShiguangObject, opts: LifecycleOpOptions): SyncOp {
  return {
    ...baseOp(obj, opts),
    op_type: 'purge',
    path: '*',
    merge_hint: undefined,
    value_json: undefined,
  };
}
