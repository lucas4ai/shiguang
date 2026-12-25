import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import { handleNoteObjectCommand, handleNoteTypeCommand } from './scopeHandler';
import {
  runScopeActionHandlers,
  type ScopeActionContext,
  type ScopeActionResult,
} from '../../components/shared';

const NOTE_URN = SPEC_URNS.NOTE;

function makeNote(
  objectId: string,
  payload: Record<string, unknown>,
  extra: Partial<ShiguangObject> = {}
): ShiguangObject {
  const now = new Date('2026-02-01T08:00:00.000Z').toISOString();
  return {
    object_id: objectId,
    spec_urn: NOTE_URN,
    schema_version: '1.4.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { status: 'draft', render_mode: 'markdown', content: '', ...payload },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: now,
    updated_at: now,
    ...extra,
  };
}

interface Harness {
  ctx: ScopeActionContext;
  patches: Array<{ id: string; path: string; value: unknown }>;
  created: Array<{ specUrn: string; payload: Record<string, unknown> }>;
  run(text: string, scope?: ScopeActionContext['scope']): Promise<ScopeActionResult | null>;
}

function makeHarness(
  objects: ShiguangObject[],
  target: ShiguangObject | null = null
): Harness {
  const patches: Array<{ id: string; path: string; value: unknown }> = [];
  const created: Array<{ specUrn: string; payload: Record<string, unknown> }> = [];
  const ctx: ScopeActionContext = {
    scope: target
      ? { kind: 'object', specUrn: target.spec_urn, objectId: target.object_id }
      : { kind: 'type', specUrn: NOTE_URN },
    text: '',
    extras: {},
    objects: target ? [target] : objects,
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
    patchObjectFields: async () => {},
    patchObject: async (obj, path, value) => {
      patches.push({ id: obj.object_id, path, value });
      const stored = objects.find((o) => o.object_id === obj.object_id) ?? obj;
      if (path === 'tags') {
        stored.tags = Array.isArray(value) ? (value as string[]) : [];
      } else if (path.startsWith('payload.')) {
        stored.payload[path.slice('payload.'.length)] = value;
      }
    },
    createObject: async (specUrn, payload) => {
      created.push({ specUrn, payload });
      return makeNote(`obj_new_${created.length}`, payload);
    },
    triage: async () => [],
    saveRaw: async () => {
      throw new Error('not expected in tests');
    },
    notify: () => {},
  };
  const run = async (text: string, scope?: ScopeActionContext['scope']) => {
    ctx.text = text;
    if (scope) ctx.scope = scope;
    return runScopeActionHandlers(ctx);
  };
  return { ctx, patches, created, run };
}

test('note handlers are registered on the shared scope-action chain', async () => {
  const h = makeHarness([]);
  const result = await h.run('新建笔记 周会纪要');
  assert.equal(result?.handled, true);
  assert.equal(h.created.length, 1);
});

test('type scope: 新建笔记 creates a draft markdown note', async () => {
  const h = makeHarness([]);
  const result = await h.run('新建笔记 周会纪要：本周完成对象矩阵');
  assert.equal(result?.handled, true);
  assert.match(result?.message ?? '', /周会纪要：本周完成对象矩阵/);
  assert.equal(h.created[0].specUrn, NOTE_URN);
  assert.equal(h.created[0].payload.title, '周会纪要：本周完成对象矩阵');
  assert.equal(h.created[0].payload.status, 'draft');
  assert.equal(h.created[0].payload.render_mode, 'markdown');
  assert.equal(h.created[0].payload.content, '周会纪要：本周完成对象矩阵');
  assert.equal(h.patches.length, 0);
});

test('type scope: 设为 撰写中 / 归档 target exact status values', async () => {
  const note = makeNote('obj_a', { title: '架构梳理', content: 'x' });
  const h = makeHarness([note]);
  const set = await h.run('把 架构梳理 设为 撰写中');
  assert.equal(set?.handled, true);
  assert.deepEqual(h.patches, [{ id: 'obj_a', path: 'payload.status', value: 'writing' }]);

  const h2 = makeHarness([makeNote('obj_b', { title: '旧笔记', content: 'x' })]);
  const archive = await h2.run('把 旧笔记 归档');
  assert.equal(archive?.handled, true);
  assert.deepEqual(h2.patches, [{ id: 'obj_b', path: 'payload.status', value: 'archived' }]);
});

test('type scope: 置顶 / 取消置顶 by title writes pinned_at', async () => {
  const note = makeNote('obj_a', { title: '置顶候选', content: 'x' });
  const h = makeHarness([note]);
  const pin = await h.run('把 置顶候选 置顶');
  assert.equal(pin?.handled, true);
  assert.equal(h.patches[0].path, 'payload.pinned_at');
  assert.equal(typeof h.patches[0].value, 'string');

  const h2 = makeHarness([
    makeNote('obj_b', { title: '已置顶', content: 'x', pinned_at: '2026-01-01T00:00:00.000Z' }),
  ]);
  const unpin = await h2.run('取消置顶 已置顶');
  assert.equal(unpin?.handled, true);
  assert.deepEqual(h2.patches, [{ id: 'obj_b', path: 'payload.pinned_at', value: null }]);
});

test('type scope: 加标签 / 删除标签 by title patches the envelope tags', async () => {
  const note = makeNote('obj_a', { title: '对象矩阵', content: 'x' }, { tags: ['笔记'] });
  const h = makeHarness([note]);
  const add = await h.run('给 对象矩阵 加标签 #架构、文档');
  assert.equal(add?.handled, true);
  assert.deepEqual(h.patches[0], { id: 'obj_a', path: 'tags', value: ['笔记', '架构', '文档'] });

  const h2 = makeHarness([
    makeNote('obj_b', { title: '对象矩阵', content: 'x' }, { tags: ['笔记', '架构'] }),
  ]);
  const remove = await h2.run('把 对象矩阵 的标签 删除 架构');
  assert.equal(remove?.handled, true);
  assert.deepEqual(h2.patches[0], { id: 'obj_b', path: 'tags', value: ['笔记'] });
});

test('object scope: 追加正文 appends a paragraph with blank-line separator', async () => {
  const note = makeNote('obj_a', { title: '会议纪要', content: '第一段' });
  const h = makeHarness([note], note);
  const result = await h.run('追加正文：补充接口矩阵的边界说明');
  assert.equal(result?.handled, true);
  assert.deepEqual(h.patches, [
    { id: 'obj_a', path: 'payload.content', value: '第一段\n\n补充接口矩阵的边界说明' },
  ]);

  const note2 = makeNote('obj_b', { title: '空白笔记', content: '' });
  const h2 = makeHarness([note2], note2);
  const appended = await h2.run('补一段 先记下原始素材');
  assert.equal(appended?.handled, true);
  assert.deepEqual(h2.patches, [
    { id: 'obj_b', path: 'payload.content', value: '先记下原始素材' },
  ]);
});

test('object scope: 标题改为 renames the note title', async () => {
  const note = makeNote('obj_a', { title: '旧标题', content: 'x' });
  const h = makeHarness([note], note);
  const result = await h.run('标题改为「对象后端接口矩阵」');
  assert.equal(result?.handled, true);
  assert.deepEqual(h.patches, [
    { id: 'obj_a', path: 'payload.title', value: '对象后端接口矩阵' },
  ]);
});

test('object scope: 加标签 / 删除标签 works on the current note', async () => {
  const note = makeNote('obj_a', { title: '纪要', content: 'x' }, { tags: ['会议'] });
  const h = makeHarness([note], note);
  const add = await h.run('加标签 #架构 文档');
  assert.equal(add?.handled, true);
  assert.deepEqual(h.patches[0], { id: 'obj_a', path: 'tags', value: ['会议', '架构', '文档'] });

  const note2 = makeNote('obj_b', { title: '纪要', content: 'x' }, { tags: ['会议', '架构'] });
  const h3 = makeHarness([note2], note2);
  const remove = await h3.run('删除标签 架构');
  assert.equal(remove?.handled, true);
  assert.deepEqual(h3.patches[0], { id: 'obj_b', path: 'tags', value: ['会议'] });
});

test('object scope: 置顶 / 取消置顶 patches pinned_at', async () => {
  const note = makeNote('obj_a', { title: '纪要', content: 'x' });
  const h = makeHarness([note], note);
  const pin = await h.run('置顶这条笔记');
  assert.equal(pin?.handled, true);
  assert.equal(h.patches[0].path, 'payload.pinned_at');
  assert.equal(typeof h.patches[0].value, 'string');

  const pinned = makeNote('obj_b', {
    title: '已置顶纪要',
    content: 'x',
    pinned_at: '2026-01-01T00:00:00.000Z',
  });
  const h2 = makeHarness([pinned], pinned);
  const unpin = await h2.run('取消置顶');
  assert.equal(unpin?.handled, true);
  assert.deepEqual(h2.patches, [{ id: 'obj_b', path: 'payload.pinned_at', value: null }]);
});

test('object scope: 提醒我 sets reminder_at with local offset, 取消提醒 clears it', async () => {
  const note = makeNote('obj_a', { title: '纪要', content: 'x' });
  const h = makeHarness([note], note);
  const result = await h.run('提醒我 明天 9 点');
  assert.equal(result?.handled, true);
  assert.equal(h.patches[0].path, 'payload.reminder_at');
  const reminderAt = String(h.patches[0].value);
  assert.match(reminderAt, /^\d{4}-\d{2}-\d{2}T09:00:00[+-]\d{2}:\d{2}$/);
  const parsed = new Date(reminderAt);
  assert.equal(parsed.getHours(), 9);
  assert.equal(parsed.getMinutes(), 0);
  assert.ok(parsed.getTime() > Date.now());

  const withReminder = makeNote('obj_b', {
    title: '带提醒的纪要',
    content: 'x',
    reminder_at: '2026-01-01T09:00:00+08:00',
  });
  const h2 = makeHarness([withReminder], withReminder);
  const cleared = await h2.run('取消提醒');
  assert.equal(cleared?.handled, true);
  assert.deepEqual(h2.patches, [{ id: 'obj_b', path: 'payload.reminder_at', value: null }]);
});

test('object scope: 状态改为 已定稿 / 归档 and render_mode switch', async () => {
  const note = makeNote('obj_a', { title: '纪要', content: 'x' });
  const h = makeHarness([note], note);
  const done = await h.run('状态改为 已定稿');
  assert.equal(done?.handled, true);
  assert.deepEqual(h.patches[0], { id: 'obj_a', path: 'payload.status', value: 'done' });

  const note2 = makeNote('obj_b', { title: '纪要', content: 'x' });
  const h2 = makeHarness([note2], note2);
  const archived = await h2.run('归档');
  assert.equal(archived?.handled, true);
  assert.deepEqual(h2.patches[0], { id: 'obj_b', path: 'payload.status', value: 'archived' });

  const note3 = makeNote('obj_c', { title: '纪要', content: 'x' });
  const h3 = makeHarness([note3], note3);
  const plain = await h3.run('切换为纯文本');
  assert.equal(plain?.handled, true);
  assert.deepEqual(h3.patches[0], {
    id: 'obj_c',
    path: 'payload.render_mode',
    value: 'plain',
  });

  const note4 = makeNote('obj_d', { title: '纪要', content: 'x', render_mode: 'plain' });
  const h4 = makeHarness([note4], note4);
  const markdown = await h4.run('Markdown 渲染');
  assert.equal(markdown?.handled, true);
  assert.deepEqual(h4.patches[0], {
    id: 'obj_d',
    path: 'payload.render_mode',
    value: 'markdown',
  });
});

test('object scope: summary / category / key_points / aliases / reviewed_at fields', async () => {
  const note = makeNote('obj_a', {
    title: '纪要',
    content: 'x',
    key_points: ['已有要点'],
    aliases: [],
  });
  const h = makeHarness([note], note);

  const summary = await h.run('摘要：统一九个对象的接口契约');
  assert.equal(summary?.handled, true);
  assert.deepEqual(h.patches[0], {
    id: 'obj_a',
    path: 'payload.summary',
    value: '统一九个对象的接口契约',
  });

  const category = await h.run('分类：架构');
  assert.equal(category?.handled, true);
  assert.deepEqual(h.patches[1], { id: 'obj_a', path: 'payload.category', value: '架构' });

  const points = await h.run('加要点：契约文档先行；scopeHandler 兜底');
  assert.equal(points?.handled, true);
  assert.deepEqual(h.patches[2], {
    id: 'obj_a',
    path: 'payload.key_points',
    value: ['已有要点', '契约文档先行', 'scopeHandler 兜底'],
  });

  const aliases = await h.run('加别名 对象矩阵、API 矩阵');
  assert.equal(aliases?.handled, true);
  assert.deepEqual(h.patches[3], {
    id: 'obj_a',
    path: 'payload.aliases',
    value: ['对象矩阵', 'API 矩阵'],
  });

  const reviewed = await h.run('标记已回看');
  assert.equal(reviewed?.handled, true);
  assert.equal(h.patches[4].path, 'payload.reviewed_at');
  assert.equal(typeof h.patches[4].value, 'string');
});

test('object scope: 关联 [[双链]] and 关联 <对象标题> append references into the body', async () => {
  const note = makeNote('obj_a', { title: '纪要', content: '正文' });
  const h = makeHarness([note], note);
  const wiki = await h.run('关联 [[SQLite FTS5]]');
  assert.equal(wiki?.handled, true);
  assert.deepEqual(h.patches[0], {
    id: 'obj_a',
    path: 'payload.content',
    value: '正文\n\n[[SQLite FTS5]]',
  });

  const todo = makeNote('obj_todo', { title: '提交周报' }, { spec_urn: SPEC_URNS.TODO });
  const note2 = makeNote('obj_b', { title: '周报草稿', content: '正文' });
  const h2 = makeHarness([note2, todo], note2);
  const linked = await h2.run('关联 提交周报');
  assert.equal(linked?.handled, true);
  assert.equal(h2.patches[0].path, 'payload.content');
  assert.match(String(h2.patches[0].value), /^正文\n\n@提交周报 \S+/);
});

test('object scope: unknown phrasing falls through to the generic / AI path', async () => {
  const note = makeNote('obj_a', { title: '纪要', content: 'x' });
  const h = makeHarness([note], note);
  assert.equal((await h.run('把这个账单金额改成 168'))?.handled ?? false, false);
  assert.equal((await h.run('明天下午3点和张三开会'))?.handled ?? false, false);
  assert.equal(handleNoteObjectCommand.length > 0, true);
  assert.equal(handleNoteTypeCommand.length > 0, true);
});

test('type scope: unknown title or non-note phrasing falls through', async () => {
  const note = makeNote('obj_a', { title: '架构梳理', content: 'x' });
  const h = makeHarness([note]);
  assert.equal((await h.run('把 不存在的笔记 归档'))?.handled ?? false, false);
  assert.equal((await h.run('新建 明天下午3点 开会'))?.handled ?? false, false);
  assert.equal((await h.run('把车辆保养改到明天'))?.handled ?? false, false);
});
