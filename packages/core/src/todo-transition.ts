import type { TodoPayload, TodoStatus } from './types';

export const TODO_STATUSES: readonly TodoStatus[] = [
  'open',
  'in_progress',
  'done',
  'cancelled',
] as const;

export function isTodoStatus(value: unknown): value is TodoStatus {
  return typeof value === 'string' && (TODO_STATUSES as readonly string[]).includes(value);
}

export function normalizeTodoStatus(value: unknown): TodoStatus {
  return isTodoStatus(value) ? value : 'open';
}

/**
 * Builds the payload patch for a todo status transition.
 *
 * - open clears the lifecycle timestamps (a reopened todo starts fresh)
 * - open -> in_progress (or any -> in_progress) writes started_at and clears end timestamps
 * - -> done writes completed_at and clears cancelled_at
 * - -> cancelled writes cancelled_at and clears completed_at
 *
 * Legacy payloads missing the new timestamp fields are fully supported: the
 * patch simply adds the fields when the user performs a transition.
 */
export function buildTodoStatusPatch(
  payload: Record<string, unknown> | null | undefined,
  nextStatus: TodoStatus,
  nowIso: string
): Partial<TodoPayload> {
  const current = normalizeTodoStatus(payload?.status);
  if (current === nextStatus) return {};

  switch (nextStatus) {
    case 'open':
      return { started_at: null, completed_at: null, cancelled_at: null };
    case 'in_progress':
      return { started_at: nowIso, completed_at: null, cancelled_at: null };
    case 'done':
      return { completed_at: nowIso, cancelled_at: null };
    case 'cancelled':
      return { cancelled_at: nowIso, completed_at: null };
    default:
      return {};
  }
}
