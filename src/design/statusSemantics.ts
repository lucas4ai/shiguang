/**
 * Shared status semantics across the six object types.
 *
 * Every object's status lives in `payload.status`, with a spec-specific
 * enum vocabulary. This single map keeps the dot color and Chinese label
 * consistent without coupling object views to each other's local label tables.
 */
import { SPEC_URNS } from '@shiguang/core';
import type { StatusTone } from './designTokens';

export interface StatusSemantic {
  label: string;
  tone: StatusTone;
}

export const STATUS_SEMANTICS: Record<string, Record<string, StatusSemantic>> = {
  [SPEC_URNS.TODO]: {
    open: { label: '未开始', tone: 'neutral' },
    in_progress: { label: '进行中', tone: 'info' },
    done: { label: '已完成', tone: 'success' },
    cancelled: { label: '已取消', tone: 'muted' },
  },
  [SPEC_URNS.NOTE]: {
    draft: { label: '草稿', tone: 'neutral' },
    writing: { label: '撰写中', tone: 'info' },
    done: { label: '已定稿', tone: 'success' },
    archived: { label: '已归档', tone: 'muted' },
  },
  [SPEC_URNS.IDEA]: {
    spark: { label: '火花', tone: 'warning' },
    growing: { label: '孵化中', tone: 'info' },
    ready: { label: '可立项', tone: 'success' },
    archived: { label: '已归档', tone: 'muted' },
  },
  [SPEC_URNS.TASK]: {
    queued: { label: '排队中', tone: 'neutral' },
    awaiting_approval: { label: '待授权', tone: 'warning' },
    running: { label: '执行中', tone: 'info' },
    completed: { label: '已完成', tone: 'success' },
    failed: { label: '失败', tone: 'danger' },
  },
  [SPEC_URNS.MEDIA]: {
    // 视觉对象没有状态字段；此处仅提供回看语义供卡片复用。
    reviewed: { label: '已回看', tone: 'success' },
    unreviewed: { label: '未回看', tone: 'neutral' },
  },
  [SPEC_URNS.CLIP]: {
    reviewed: { label: '已回看', tone: 'success' },
    unreviewed: { label: '未回看', tone: 'neutral' },
  },
  [SPEC_URNS.BILL]: {
    unpaid: { label: '未支付', tone: 'warning' },
    paid: { label: '已支付', tone: 'success' },
    overdue: { label: '已逾期', tone: 'danger' },
    cancelled: { label: '已取消', tone: 'muted' },
  },
  [SPEC_URNS.EVENT]: {
    scheduled: { label: '已安排', tone: 'info' },
    in_progress: { label: '进行中', tone: 'info' },
    done: { label: '已完成', tone: 'success' },
    cancelled: { label: '已取消', tone: 'muted' },
  },
  [SPEC_URNS.CONTACT]: {
    active: { label: '活跃', tone: 'success' },
    archived: { label: '已归档', tone: 'muted' },
  },
};

/** Field inside payload that carries the status for each spec. */
export const STATUS_FIELD_BY_SPEC: Record<string, string> = {
  [SPEC_URNS.TODO]: 'status',
  [SPEC_URNS.NOTE]: 'status',
  [SPEC_URNS.IDEA]: 'status',
  [SPEC_URNS.TASK]: 'status',
  [SPEC_URNS.BILL]: 'status',
  [SPEC_URNS.EVENT]: 'status',
  [SPEC_URNS.CONTACT]: 'status',
};

export function resolveStatus(
  specUrn: string,
  status: string | null | undefined
): StatusSemantic {
  if (!status) return { label: '未标记', tone: 'muted' };
  return STATUS_SEMANTICS[specUrn]?.[status] ?? { label: status, tone: 'neutral' };
}

/** Resolves the enum-style status of an arbitrary object, including virtual review status. */
export function getObjectStatus(obj: {
  spec_urn: string;
  payload: Record<string, unknown>;
}): { field: string; value: string; semantic: StatusSemantic } | null {
  const field = STATUS_FIELD_BY_SPEC[obj.spec_urn];
  if (field) {
    const value = obj.payload?.[field];
    if (typeof value === 'string' && value) {
      return { field, value, semantic: resolveStatus(obj.spec_urn, value) };
    }
    return null;
  }
  // Custom objects: optional `status` field; unknown values fall back to neutral semantics.
  if (typeof obj.payload?.status === 'string' && obj.payload.status) {
    const value = obj.payload.status;
    return { field: 'status', value, semantic: resolveStatus(obj.spec_urn, value) };
  }
  if (obj.spec_urn === SPEC_URNS.MEDIA || obj.spec_urn === SPEC_URNS.CLIP) {
    const value = typeof obj.payload?.reviewed_at === 'string' && obj.payload.reviewed_at ? 'reviewed' : 'unreviewed';
    return { field: 'reviewed_at', value, semantic: resolveStatus(obj.spec_urn, value) };
  }
  return null;
}
