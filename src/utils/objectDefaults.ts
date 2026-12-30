/**
 * 新建对象时的 payload 兜底（owner 反馈：AI 只填「关键信息」，字段不全）。
 *
 * prompt 已要求按目标 spec 的 schema 全字段输出（缺失的可空字段显式 null、
 * 数组给 []），但模型仍可能省略字段。本纯函数在内置 spec 的新建路径上补齐
 * 缺失字段，让详情页字段编辑区不出现大片空字段；已给出的值（含显式 null）
 * 原样保留。
 *
 * 只处理九个内置 spec：未知 / 自定义 spec 原样返回（forward-compatibility）。
 */
import { SPEC_URNS } from '@shiguang/core';

const BUILTIN_SPEC_URNS = new Set<string>(Object.values(SPEC_URNS));

/** 字段缺失或显式 null 时落默认值（用于 schema 有默认值的枚举 / 标量）。 */
function fillDefault(payload: Record<string, unknown>, key: string, value: unknown): void {
  const current = payload[key];
  if (current === undefined || current === null) payload[key] = value;
}

/** 可空字段缺失时显式补 null，保证字段出现在 payload 中而不是被省略。 */
function assureNullable(payload: Record<string, unknown>, key: string): void {
  if (payload[key] === undefined) payload[key] = null;
}

function assureText(payload: Record<string, unknown>, key: string): void {
  if (typeof payload[key] !== 'string') payload[key] = '';
}

function assureArray(payload: Record<string, unknown>, key: string): void {
  if (!Array.isArray(payload[key])) payload[key] = [];
}

/**
 * Returns a copy of `payload` with the built-in spec's optional fields present.
 * Unknown / custom specs pass through untouched; the input is never mutated.
 */
export function applySpecCreationDefaults(
  specUrn: string,
  payload: Record<string, unknown>
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...payload };
  if (!BUILTIN_SPEC_URNS.has(specUrn)) return next;

  switch (specUrn) {
    case SPEC_URNS.TODO: {
      fillDefault(next, 'status', 'open');
      fillDefault(next, 'priority', 'medium');
      for (const key of [
        'started_at',
        'due_at',
        'reminder_at',
        'completed_at',
        'cancelled_at',
        'recurrence',
        'location',
      ]) {
        assureNullable(next, key);
      }
      assureArray(next, 'subtasks');
      assureText(next, 'notes');
      return next;
    }
    case SPEC_URNS.BILL: {
      const amount = Number(next.amount);
      next.amount = Number.isFinite(amount) && amount >= 0 ? Math.round(amount * 100) / 100 : 0;
      fillDefault(next, 'currency', 'CNY');
      fillDefault(next, 'billing_cycle', 'one_time');
      fillDefault(next, 'status', 'unpaid');
      assureNullable(next, 'due_at');
      assureNullable(next, 'reminder_at');
      assureText(next, 'category');
      assureText(next, 'account');
      assureText(next, 'notes');
      if (typeof next.auto_renew !== 'boolean') next.auto_renew = false;
      return next;
    }
    case SPEC_URNS.MEDIA: {
      fillDefault(next, 'media_kind', 'photo');
      assureText(next, 'caption');
      assureText(next, 'ocr_text');
      assureArray(next, 'media_refs');
      assureArray(next, 'timestamps');
      for (const key of ['captured_at', 'location', 'duration_s', 'reviewed_at']) {
        assureNullable(next, key);
      }
      return next;
    }
    case SPEC_URNS.IDEA: {
      fillDefault(next, 'status', 'spark');
      assureText(next, 'trigger_context');
      assureText(next, 'next_question');
      for (const key of ['reminder_at', 'pinned_at']) {
        assureNullable(next, key);
      }
      return next;
    }
    case SPEC_URNS.TASK: {
      fillDefault(next, 'status', 'queued');
      fillDefault(next, 'permission_scope', 'local_read');
      assureText(next, 'summary');
      assureArray(next, 'artifacts');
      assureArray(next, 'logs');
      for (const key of ['completed_at', 'reminder_at', 'requested_by', 'estimate_minutes']) {
        assureNullable(next, key);
      }
      return next;
    }
    case SPEC_URNS.CLIP: {
      assureText(next, 'content');
      assureText(next, 'site_name');
      assureArray(next, 'key_points');
      for (const key of ['reviewed_at', 'captured_at', 'progress']) {
        assureNullable(next, key);
      }
      return next;
    }
    case SPEC_URNS.NOTE: {
      // buildNotePayload 已初始化 content / status / 派生字段；这里只补它没覆盖的可选字段。
      assureText(next, 'summary');
      assureArray(next, 'key_points');
      assureText(next, 'category');
      assureArray(next, 'media_refs');
      assureNullable(next, 'pinned_at');
      return next;
    }
    case SPEC_URNS.EVENT: {
      fillDefault(next, 'status', 'scheduled');
      fillDefault(next, 'priority', 'medium');
      if (typeof next.all_day !== 'boolean') next.all_day = false;
      assureText(next, 'content');
      for (const key of [
        'end_at',
        'location',
        'reminder_at',
        'recurrence',
        'captured_at',
        'reviewed_at',
      ]) {
        assureNullable(next, key);
      }
      assureArray(next, 'key_points');
      assureArray(next, 'media_refs');
      return next;
    }
    case SPEC_URNS.CONTACT: {
      fillDefault(next, 'status', 'active');
      fillDefault(next, 'is_self', false);
      assureArray(next, 'nicknames');
      assureText(next, 'summary');
      assureText(next, 'content');
      assureText(next, 'category');
      for (const key of [
        'phone',
        'email',
        'organization',
        'location',
        'birthday',
        'reminder_at',
      ]) {
        assureNullable(next, key);
      }
      assureArray(next, 'anniversaries');
      assureArray(next, 'media_refs');
      assureArray(next, 'key_points');
      return next;
    }
    default:
      return next;
  }
}
