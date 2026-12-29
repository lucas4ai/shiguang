import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import './objectCommands';
import {
  handleObjectLifecycleCommand,
} from './objectCommands';
import {
  getScopeActionHandlers,
  type ScopeActionContext,
} from './scopeActions';

const NOW = '2026-12-24T10:00:00+08:00';

function makeObj(
  id: string,
  specUrn: string,
  payload: Record<string, unknown>,
  tags: string[] = []
): ShiguangObject {
  return {
    object_id: id,
    spec_urn: specUrn,
    schema_version: '1.0.0',
    raw_entry_ids: [`raw_${id}`],
    tags,
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: NOW,
    updated_at: NOW,
  };
}

function bill(id: string, title: string, extra: Record<string, unknown> = {}, tags: string[] = []) {
  return makeObj(
    id,
    SPEC_URNS.BILL,
    {
      title,
      amount: 145,
      currency: 'CNY',
      billing_cycle: 'monthly',
      due_at: '2027-01-20',
      status: 'unpaid',
      notes: '',
      ...extra,
    },
    tags
  );
}

function makeCtx(
  objects: ShiguangObject[],
  scope: ScopeActionContext['scope'],
  target: ShiguangObject | null = null,
  options: { mergeConflicts?: Array<{ field: string; target: unknown; source: unknown }> } = {}
) {
  const merges: Array<{ source: string; target: string }> = [];
  const deletes: Array<{ id: string; reason?: string }> = [];
  const created: Array<{
    specUrn: string;
    payload: Record<string, unknown>;
    tags?: string[];
    rawEntryIds?: string[];
  }> = [];
  const ctx: ScopeActionContext = {
    scope,
    text: '',
    extras: {},
    objects: scope.kind === 'object' ? (target ? [target] : []) : objects,
    target,
    allObjects: objects,
    aiSettings: {
      mode: 'builtin',
      provider_label: 'test',
      base_url: '',
      model_name: '',
      prompt_version: 'v1.0',
      auto_triage_on_capture: false,
    },
    patchObject: async () => {},
    patchObjectFields: async () => {},
    createObject: async (specUrn, payload, tags, rawEntryIds) => {
      created.push({ specUrn, payload, tags, rawEntryIds });
      const obj = makeObj(`obj_new_${created.length}`, specUrn, payload);
      objects.push(obj);
      return obj;
    },
    mergeObjects: async (source, target) => {
      merges.push({ source: source.object_id, target: target.object_id });
      // mirror the App primitive: union notes/tags onto target, tombstone source
      const t = objects.find((o) => o.object_id === target.object_id);
      const s = objects.find((o) => o.object_id === source.object_id);
      if (t && s) {
        const prev = String(t.payload.notes ?? '');
        const next = String(s.payload.notes ?? '');
        if (next && !prev.includes(next)) {
          t.payload.notes = prev ? `${prev}\n\n${next}` : next;
        }
        t.tags = Array.from(new Set([...(t.tags ?? []), ...(s.tags ?? [])]));
      }
      if (s) s.deleted_at = NOW;
      return { conflicts: options.mergeConflicts ?? [] };
    },
    softDeleteObject: async (obj, reason) => {
      deletes.push({ id: obj.object_id, reason });
      const o = objects.find((x) => x.object_id === obj.object_id);
      if (o) o.deleted_at = NOW;
    },
    triage: async () => [],
    saveRaw: async () => {
      throw new Error('not expected');
    },
    notify: () => undefined,
  };
  const run = async (text: string) => {
    ctx.text = text;
    return handleObjectLifecycleCommand(ctx);
  };
  return { ctx, merges, deletes, created, run };
}

test('lifecycle handler is registered at the lowest-priority * key', () => {
  assert.ok(getScopeActionHandlers({ kind: 'home' }).length >= 1);
  assert.ok(getScopeActionHandlers({ kind: 'type', specUrn: SPEC_URNS.BILL }).length >= 1);
});

test('object scope: 把这条合并到「X」 merges current into X and tombstones current', async () => {
  const a = bill('obj_a', 'OpenAI会员续费', { notes: '团队版，5 人席位' }, ['订阅', 'AI']);
  const b = bill('obj_b', 'OpenAI 会员续费', { notes: 'ChatGPT Team 月付' }, ['订阅']);
  const { run, merges } = makeCtx([a, b], { kind: 'object', specUrn: SPEC_URNS.BILL, objectId: 'obj_b' }, b);
  const result = await run('把这条合并到「OpenAI会员续费」');
  assert.equal(result?.handled, true);
  assert.deepEqual(merges, [{ source: 'obj_b', target: 'obj_a' }]);
  assert.equal(b.deleted_at, NOW);
  assert.equal(a.payload.notes, '团队版，5 人席位\n\nChatGPT Team 月付');
  assert.deepEqual([...a.tags].sort(), ['AI', '订阅'].sort());
  assert.match(result?.message ?? '', /合并到「OpenAI会员续费」/);
  assert.deepEqual(result?.updatedIds, ['obj_a']);
});

test('object scope: 「这个和另一条 X 是重复的，合并一下」 finds the same-title sibling', async () => {
  const a = bill('obj_a', 'OpenAI会员续费');
  const b = bill('obj_b', 'OpenAI 会员续费');
  const { run, merges } = makeCtx([a, b], { kind: 'object', specUrn: SPEC_URNS.BILL, objectId: 'obj_b' }, b);
  const result = await run('这个和另一条 OpenAI 会员续费是重复的，合并一下');
  assert.equal(result?.handled, true);
  assert.deepEqual(merges, [{ source: 'obj_b', target: 'obj_a' }]);
});

test('type scope: 把「A」和「B」合并成一条 keeps the first mentioned title as survivor', async () => {
  const a = bill('obj_a', 'OpenAI会员续费');
  const b = bill('obj_b', 'OpenAI 会员续费');
  const { run, merges } = makeCtx([a, b], { kind: 'type', specUrn: SPEC_URNS.BILL });
  const result = await run('把「OpenAI会员续费」和「OpenAI 会员续费」合并成一条');
  assert.equal(result?.handled, true);
  assert.deepEqual(merges, [{ source: 'obj_b', target: 'obj_a' }]);
  assert.equal(b.deleted_at, NOW);
  assert.equal(a.deleted_at, undefined);
});

test('type scope: 合并重复的账单 auto-detects the duplicate pair', async () => {
  const rent = bill('obj_rent', '房租');
  const a = bill('obj_a', 'OpenAI会员续费');
  const b = bill('obj_b', 'OpenAI 会员续费');
  const { run, merges } = makeCtx([rent, a, b], { kind: 'type', specUrn: SPEC_URNS.BILL });
  const result = await run('把这两条重复账单合并成一条');
  assert.equal(result?.handled, true);
  assert.equal(merges.length, 1);
  assert.equal(merges[0].target, 'obj_a');
  assert.equal(merges[0].source, 'obj_b');
  assert.equal(rent.deleted_at, undefined);
});

test('home scope: 帮我删掉重复的那条 dedupes same-title duplicates', async () => {
  const a = bill('obj_a', 'OpenAI会员续费', { notes: 'A' });
  const b = bill('obj_b', 'OpenAI 会员续费', { notes: 'B' });
  const { run, merges } = makeCtx([a, b], { kind: 'home' });
  const result = await run('我有两条一样的 OpenAI 会员续费账单，帮我删掉重复的那条');
  assert.equal(result?.handled, true);
  assert.equal(merges.length, 1);
  assert.equal(b.deleted_at, NOW);
});

test('object scope: 删除这个账单 soft-deletes the current object', async () => {
  const rent = bill('obj_rent', '房租');
  const { run, deletes } = makeCtx(
    [rent],
    { kind: 'object', specUrn: SPEC_URNS.BILL, objectId: 'obj_rent' },
    rent
  );
  const result = await run('删除这个账单');
  assert.equal(result?.handled, true);
  assert.equal(deletes[0].id, 'obj_rent');
  assert.equal(rent.deleted_at, NOW);
  assert.match(result?.message ?? '', /已删除「房租」/);
});

test('type scope: 删除「房租」这条账单 soft-deletes the matched object', async () => {
  const rent = bill('obj_rent', '房租');
  const other = bill('obj_other', '域名续费');
  const { run, deletes } = makeCtx([rent, other], { kind: 'type', specUrn: SPEC_URNS.BILL });
  const result = await run('删除「房租」这条账单');
  assert.equal(result?.handled, true);
  assert.deepEqual(deletes.map((d) => d.id), ['obj_rent']);
  assert.equal(other.deleted_at, undefined);
});

test('home scope: 删掉「提交周报」这个待办 soft-deletes the matched todo', async () => {
  const todo = makeObj('obj_todo', SPEC_URNS.TODO, { title: '提交周报', status: 'open' });
  const { run, deletes } = makeCtx([todo], { kind: 'home' });
  const result = await run('删掉「提交周报」这个待办');
  assert.equal(result?.handled, true);
  assert.deepEqual(deletes.map((d) => d.id), ['obj_todo']);
});

test('object scope: 把这条账单转成待办 creates a todo and tombstones the bill', async () => {
  const rent = bill(
    'obj_rent',
    '房租',
    { amount: 145, billing_cycle: 'yearly', due_at: '2027-01-20', notes: '每月 3200 微信支付' },
    ['居住']
  );
  const { run, created, deletes } = makeCtx(
    [rent],
    { kind: 'object', specUrn: SPEC_URNS.BILL, objectId: 'obj_rent' },
    rent
  );
  const result = await run('把这条账单转成待办');
  assert.equal(result?.handled, true);
  assert.equal(created.length, 1);
  assert.equal(created[0].specUrn, SPEC_URNS.TODO);
  assert.equal(created[0].payload.title, '房租');
  // 转换保真：账单关键字段（金额/周期/下次扣款）整理进目标备注，不丢钱与日期
  const notes = String(created[0].payload.notes ?? '');
  assert.match(notes, /原账单：金额 145 CNY｜周期 yearly｜下次扣款 2027-01-20/);
  assert.match(notes, /每月 3200 微信支付/);
  // 标签与原始血缘随转换迁移
  assert.deepEqual(created[0].tags, ['居住']);
  assert.deepEqual(created[0].rawEntryIds, ['raw_obj_rent']);
  assert.deepEqual(deletes.map((d) => d.id), ['obj_rent']);
});

test('object scope: 这个想法可以立项了，帮我建个任务 converts idea → task', async () => {
  const idea = makeObj('obj_idea', SPEC_URNS.IDEA, {
    title: '多Agent协作看板',
    content: '把每个 agent 当作可预约的同事',
    status: 'spark',
  });
  const { run, created } = makeCtx(
    [idea],
    { kind: 'object', specUrn: SPEC_URNS.IDEA, objectId: 'obj_idea' },
    idea
  );
  const result = await run('这个想法可以立项了，帮我建个任务');
  assert.equal(result?.handled, true);
  assert.equal(created[0].specUrn, SPEC_URNS.TASK);
  assert.match(String(created[0].payload.content), /可预约的同事/);
});

test('merge message reports scalar conflicts kept from the source', async () => {
  const a = bill('obj_a', 'OpenAI会员续费', { amount: 145 });
  const b = bill('obj_b', 'OpenAI 会员续费', { amount: 168 });
  const { run } = makeCtx(
    [a, b],
    { kind: 'object', specUrn: SPEC_URNS.BILL, objectId: 'obj_b' },
    b,
    { mergeConflicts: [{ field: 'amount', target: 145, source: 168 }] }
  );
  const result = await run('把这条合并到「OpenAI会员续费」');
  assert.equal(result?.handled, true);
  assert.match(result?.message ?? '', /合并到「OpenAI会员续费」/);
  assert.match(
    result?.message ?? '',
    /冲突字段未覆盖：amount（保留 145，源 168）/
  );
});

test('type scope: 3+ identical duplicates are all merged into the oldest survivor', async () => {
  const a = bill('obj_a', 'OpenAI会员续费');
  const b = bill('obj_b', 'OpenAI 会员续费');
  const c = bill('obj_c', 'openai会员续费');
  // ensure deterministic created_at ordering
  a.created_at = '2026-12-01T00:00:00+08:00';
  b.created_at = '2026-12-02T00:00:00+08:00';
  c.created_at = '2026-12-03T00:00:00+08:00';
  const { run, merges } = makeCtx([c, a, b], { kind: 'type', specUrn: SPEC_URNS.BILL });
  const result = await run('合并重复的账单');
  assert.equal(result?.handled, true);
  assert.equal(merges.length, 2);
  assert.deepEqual(
    merges.map((m) => [m.source, m.target]),
    [
      ['obj_b', 'obj_a'],
      ['obj_c', 'obj_a'],
    ]
  );
});

test('missing targets return an explanatory message instead of falling through', async () => {
  const rent = bill('obj_rent', '房租');
  const { run, merges, deletes } = makeCtx([rent], { kind: 'type', specUrn: SPEC_URNS.BILL });
  const mergeMiss = await run('把「房租」和「不存在账单」合并成一条');
  assert.equal(mergeMiss?.handled, true);
  assert.match(mergeMiss?.message ?? '', /没有找到/);
  assert.equal(merges.length, 0);

  const deleteMiss = await run('删除「不存在账单」');
  assert.equal(deleteMiss?.handled, true);
  assert.match(deleteMiss?.message ?? '', /没有找到/);
  assert.equal(deletes.length, 0);
});

test('non-lifecycle text falls through (handled:false) so AI can handle it', async () => {
  const rent = bill('obj_rent', '房租');
  const { run } = makeCtx([rent], { kind: 'type', specUrn: SPEC_URNS.BILL });
  assert.equal((await run('下个月涨到 160 元了'))?.handled, false);
  assert.equal((await run('房租是多少钱'))?.handled, false);
});

test('self contact 「我」 cannot be deleted (refuses with explanatory message)', async () => {
  const self = makeObj('obj_self_contact', SPEC_URNS.CONTACT, {
    title: '我',
    is_self: true,
    status: 'active',
  });
  const { run, deletes } = makeCtx([self], {
    kind: 'object',
    specUrn: SPEC_URNS.CONTACT,
    objectId: 'obj_self_contact',
  }, self);
  const result = await run('删除这条联系人');
  assert.equal(result?.handled, true);
  assert.match(result?.message ?? '', /自我联系人，不能删除/);
  assert.equal(deletes.length, 0);
  assert.equal(self.deleted_at, undefined);
});
