import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import type { ScopeActionContext } from '../../components/shared';
import { handleContactObjectCommand, handleContactTypeCommand, parseContactDate } from './scopeHandler';

function makeContact(payload: Record<string, unknown>): ShiguangObject {
  return {
    object_id: 'obj_c1',
    spec_urn: SPEC_URNS.CONTACT,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { title: '张三', status: 'active', ...payload },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-12-25T00:00:00.000Z',
    updated_at: '2026-12-25T00:00:00.000Z',
  };
}

function ctxFor(target: ShiguangObject, text: string): { ctx: ScopeActionContext; patches: Record<string, unknown>[] } {
  const patches: Record<string, unknown>[] = [];
  const ctx = {
    scope: { kind: 'object', specUrn: target.spec_urn, objectId: target.object_id },
    text,
    extras: {},
    objects: [target],
    target,
    aiSettings: {} as never,
    patchObject: async () => {},
    patchObjectFields: async (_obj: ShiguangObject, fields: Record<string, unknown>) => {
      patches.push(fields);
    },
    createObject: async () => target,
    triage: async () => [],
    saveRaw: async () => ({}) as never,
    notify: () => {},
  } as unknown as ScopeActionContext;
  return { ctx, patches };
}

test('parseContactDate parses month-day and full dates with rollover', () => {
  const now = new Date('2026-12-25T10:00:00+08:00');
  assert.deepEqual(parseContactDate('把张三生日设成3月5号', now), {
    date: '2027-03-05',
    yearKnown: false,
  });
  assert.deepEqual(parseContactDate('生日改成 1990-03-05', now), {
    date: '1990-03-05',
    yearKnown: true,
  });
  assert.deepEqual(parseContactDate('生日是12月30日', now), {
    date: '2026-12-30',
    yearKnown: false,
  });
  assert.equal(parseContactDate('没有日期', now), null);
});

test('contact object scope sets birthday and dispatches derived reminder_at', async () => {
  const contact = makeContact({});
  const call = ctxFor(contact, '把张三生日设成3月5号');
  const result = await handleContactObjectCommand(call.ctx, new Date('2026-12-25T10:00:00+08:00'));
  assert.equal(result?.handled, true);
  assert.equal(call.patches.length, 1);
  assert.equal(call.patches[0].birthday, '2027-03-05');
  assert.match(String(call.patches[0].reminder_at), /^2027-03-05T09:00:00[+-]\d{2}:\d{2}$/);
});

test('contact object scope appends anniversary and toggles archive status', async () => {
  const contact = makeContact({ anniversaries: [] });
  const call = ctxFor(contact, '把结婚纪念日设成5月1号');
  await handleContactObjectCommand(call.ctx, new Date('2026-12-25T10:00:00+08:00'));
  assert.deepEqual(call.patches[0].anniversaries, [{ label: '结婚', date: '2027-05-01' }]);
  assert.match(String(call.patches[0].reminder_at), /^2027-05-01T09:00:00/);

  const archive = ctxFor(contact, '归档');
  await handleContactObjectCommand(archive.ctx);
  assert.deepEqual(archive.patches, [{ status: 'archived' }]);

  const restore = ctxFor(makeContact({ status: 'archived' }), '恢复活跃');
  await handleContactObjectCommand(restore.ctx);
  assert.deepEqual(restore.patches, [{ status: 'active' }]);
});

test('contact birthday respects a human-locked reminder_at', async () => {
  const contact = makeContact({});
  contact.field_locks = {
    'payload.reminder_at': { locked_by: 'human', hlc: 'x', updated_at: 'x' },
  };
  const call = ctxFor(contact, '生日设成3月5号');
  await handleContactObjectCommand(call.ctx, new Date('2026-12-25T10:00:00+08:00'));
  assert.deepEqual(call.patches, [{ birthday: '2027-03-05' }]);
});

function typeCtx(text: string, created: Array<Record<string, unknown>> = []): ScopeActionContext {
  return {
    scope: { kind: 'type', specUrn: SPEC_URNS.CONTACT },
    text,
    extras: {},
    objects: [],
    target: null,
    aiSettings: {} as never,
    patchObject: async () => {},
    patchObjectFields: async () => {},
    createObject: async (_urn: string, payload: Record<string, unknown>) => {
      created.push(payload);
      return makeContact(payload) as never;
    },
    triage: async () => [],
    saveRaw: async () => ({}) as never,
    notify: () => {},
  } as unknown as ScopeActionContext;
}

test('contact type scope creates a contact from one sentence (P2-5 动词缺口)', async () => {
  const created: Array<Record<string, unknown>> = [];
  const result = await handleContactTypeCommand(
    typeCtx('新建联系人 张三 电话13812345678 生日3月5号 同学', created),
    new Date('2026-12-25T10:00:00+08:00')
  );
  assert.equal(result?.handled, true);
  assert.equal(created.length, 1);
  assert.equal(created[0]?.title, '张三');
  assert.equal(created[0]?.phone, '13812345678');
  assert.equal(created[0]?.birthday, '2027-03-05');
  assert.match(String(created[0]?.reminder_at), /^2027-03-05T09:00:00/);

  // 不带「新建联系人」前缀 → 不接管（交给 AI 分流）。
  const miss = await handleContactTypeCommand(
    typeCtx('张三是我大学同学，电话13812345678', created)
  );
  assert.equal(miss?.handled ?? false, false);
});
