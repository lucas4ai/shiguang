import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import type { ScopeActionContext } from '../../components/shared';
import { explainReminderUnsupported } from '../../components/shared/scopeActions';
import { handleEventTypeCommand } from './scopeHandler';

function makeEvent(payload: Record<string, unknown>): ShiguangObject {
  return {
    object_id: 'obj_e1',
    spec_urn: SPEC_URNS.EVENT,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { title: '评审会', status: 'scheduled', ...payload },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-12-25T00:00:00.000Z',
    updated_at: '2026-12-25T00:00:00.000Z',
  };
}

function typeCtx(text: string, created: Array<Record<string, unknown>> = []): ScopeActionContext {
  return {
    scope: { kind: 'type', specUrn: SPEC_URNS.EVENT },
    text,
    extras: {},
    objects: [],
    target: null,
    aiSettings: {} as never,
    patchObject: async () => {},
    patchObjectFields: async () => {},
    createObject: async (_urn: string, payload: Record<string, unknown>) => {
      created.push(payload);
      return makeEvent(payload) as never;
    },
    triage: async () => [],
    saveRaw: async () => ({}) as never,
    notify: () => {},
  } as unknown as ScopeActionContext;
}

test('event type scope creates an event with parsed start (P2-5 动词缺口)', async () => {
  const created: Array<Record<string, unknown>> = [];
  // 「明天下午3点」按本地墙钟解析；用 UTC 机器也可复现的锚点（12-26T15:00Z
  // 在 +08:00 是 23:00，在 UTC 是 15:00 —— 断言只锁「解析命中 + ISO 带时区」）。
  const result = await handleEventTypeCommand(
    typeCtx('新建日程 明天下午3点 评审会', created),
    new Date('2026-12-25T10:00:00+08:00')
  );
  assert.equal(result?.handled, true);
  assert.equal(created.length, 1);
  assert.equal(created[0]?.title, '评审会');
  assert.equal(created[0]?.all_day, false);
  const startAt = String(created[0]?.start_at);
  assert.match(startAt, /^2026-12-2[56]T/); // 明天（本地日历日）
  assert.match(startAt, /(Z|[+-]\d{2}:\d{2})$/); // 带时区
  assert.equal(new Date(startAt).getTime() > new Date('2026-12-25T10:00:00+08:00').getTime(), true);

  // 不带「新建日程」前缀 → 不接管（交给 AI 分流）。
  const miss = await handleEventTypeCommand(typeCtx('明天下午3点开个评审会', created));
  assert.equal(miss?.handled ?? false, false);
});

test('event type scope: 无钟点的新建 → 全天事件', async () => {
  const created: Array<Record<string, unknown>> = [];
  const result = await handleEventTypeCommand(
    typeCtx('新建日程 明天 团建', created),
    new Date('2026-12-25T10:00:00+08:00')
  );
  assert.equal(result?.handled, true);
  assert.equal(created[0]?.all_day, true);
});

test('explainReminderUnsupported: 命中提醒意图才提示，同一句文案', () => {
  const hit = explainReminderUnsupported('提醒我 明天 9 点回看', '视觉', '白板照片');
  assert.equal(hit?.handled, true);
  assert.match(hit?.message ?? '', /不支持提醒/);
  assert.match(hit?.message ?? '', /视觉/);

  const hitClip = explainReminderUnsupported('设个提醒', '剪藏');
  assert.equal(hitClip?.handled, true);
  assert.match(hitClip?.message ?? '', /剪藏/);

  assert.equal(explainReminderUnsupported('标记已回看', '视觉'), null);
  assert.equal(explainReminderUnsupported('', '剪藏'), null);
});
