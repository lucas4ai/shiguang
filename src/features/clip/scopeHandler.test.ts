import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import { clipScopeHandlers } from './scopeHandler';
import {
  getScopeActionHandlers,
  runScopeActionHandlers,
  type ScopeActionContext,
  type ScopeActionResult,
} from '../../components/shared';

const CLIP_URN = SPEC_URNS.CLIP;

function makeClip(
  objectId: string,
  payload: Record<string, unknown>,
  extra: Partial<ShiguangObject> = {}
): ShiguangObject {
  const now = new Date('2026-02-01T08:00:00.000Z').toISOString();
  return {
    object_id: objectId,
    spec_urn: CLIP_URN,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { ...payload },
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
  notices: string[];
  run(text: string, scope?: ScopeActionContext['scope']): Promise<ScopeActionResult | null>;
}

function makeHarness(objects: ShiguangObject[], target: ShiguangObject | null = null): Harness {
  const patches: Array<{ id: string; path: string; value: unknown }> = [];
  const created: Array<{ specUrn: string; payload: Record<string, unknown> }> = [];
  const notices: string[] = [];
  const ctx: ScopeActionContext = {
    scope: target
      ? { kind: 'object', specUrn: target.spec_urn, objectId: target.object_id }
      : { kind: 'type', specUrn: CLIP_URN },
    text: '',
    extras: {},
    objects: target ? [target] : objects,
    target,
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
      const stored = objects.find((o) => o.object_id === obj.object_id);
      if (stored && path.startsWith('payload.')) {
        stored.payload[path.slice('payload.'.length)] = value;
      }
    },
    createObject: async (specUrn, payload) => {
      created.push({ specUrn, payload });
      const newObj = makeClip(`obj_new_${created.length}`, {});
      return { ...newObj, spec_urn: specUrn, payload };
    },
    triage: async () => [],
    saveRaw: async () => {
      throw new Error('not expected in tests');
    },
    notify: (message) => notices.push(message),
  };
  const run = async (text: string, scope?: ScopeActionContext['scope']) => {
    ctx.text = text;
    if (scope) ctx.scope = scope;
    return runScopeActionHandlers(ctx);
  };
  return { ctx, patches, created, notices, run };
}

test('type scope: 新建剪藏 <url> <标题> creates a clip with derived site name', async () => {
  const h = makeHarness([]);
  const result = await h.run('新建剪藏 https://sqlite.org/fts5.html。SQLite FTS5 官方参考');
  assert.equal(result?.handled, true);
  assert.match(result?.message ?? '', /SQLite FTS5 官方参考/);
  assert.equal(h.created.length, 1);
  assert.equal(h.created[0].specUrn, CLIP_URN);
  assert.equal(h.created[0].payload.source_url, 'https://sqlite.org/fts5.html');
  assert.equal(h.created[0].payload.title, 'SQLite FTS5 官方参考');
  assert.equal(h.created[0].payload.site_name, 'sqlite.org');
  assert.equal(h.created[0].payload.reviewed_at, null);
  assert.deepEqual(h.created[0].payload.highlights, []);
  assert.equal(h.patches.length, 0);
});

test('type scope: 收藏链接 and bare URL create with hostname fallback title', async () => {
  const h = makeHarness([]);
  const collected = await h.run('收藏链接 https://example.com/article，深度解析');
  assert.equal(collected?.handled, true);
  assert.equal(h.created[0]?.payload.source_url, 'https://example.com/article');
  assert.equal(h.created[0]?.payload.title, '深度解析');

  const h2 = makeHarness([]);
  const bare = await h2.run('https://news.ycombinator.com/item?id=1');
  assert.equal(bare?.handled, true);
  assert.equal(h2.created[0]?.payload.title, 'news.ycombinator.com');
});

test('type scope: 把 <标题> 标记已回看 patches reviewed_at', async () => {
  const clip = makeClip('obj_a', {
    title: 'SQLite FTS5 官方参考',
    source_url: 'https://sqlite.org/fts5.html',
  });
  const h = makeHarness([clip]);
  const result = await h.run('把 SQLite FTS5 官方参考 标记已回看。');
  assert.equal(result?.handled, true);
  assert.equal(h.patches.length, 1);
  assert.equal(h.patches[0]?.id, 'obj_a');
  assert.equal(h.patches[0]?.path, 'payload.reviewed_at');
  assert.equal(typeof h.patches[0]?.value, 'string');
});

test('type scope: marking an already-reviewed clip explains without patching', async () => {
  const clip = makeClip('obj_b', {
    title: '已回看文章',
    reviewed_at: '2026-02-03T00:00:00.000Z',
  });
  const h = makeHarness([clip]);
  const result = await h.run('把 已回看文章 标记已回看');
  assert.equal(result?.handled, true);
  assert.match(result?.message ?? '', /已经是已回看/);
  assert.equal(h.patches.length, 0);
});

test('type scope: unknown title / non-clip phrasing falls through', async () => {
  const h = makeHarness([makeClip('obj_a', { title: '真实剪藏', source_url: 'https://a.com' })]);
  assert.equal((await h.run('把 不存在的剪藏 标记已回看'))?.handled ?? false, false);
  assert.equal((await h.run('把车辆保养改到明天'))?.handled ?? false, false);
  assert.equal((await h.run('新建 明天下午3点 开会'))?.handled ?? false, false);
  assert.equal((await h.run('新建剪藏 随便说点什么没有链接'))?.handled ?? false, false);
});

test('object scope: 追加高亮 appends to the highlights array', async () => {
  const clip = makeClip('obj_a', {
    title: 'SQLite 参考',
    source_url: 'https://sqlite.org/fts5.html',
    highlights: ['外部内容表模式可避免正文双重存储'],
  });
  const h = makeHarness([clip], clip);
  const result = await h.run('追加高亮 trigram tokenizer 原生支持中文子串匹配');
  assert.equal(result?.handled, true);
  assert.deepEqual(h.patches, [
    {
      id: 'obj_a',
      path: 'payload.highlights',
      value: ['外部内容表模式可避免正文双重存储', 'trigram tokenizer 原生支持中文子串匹配'],
    },
  ]);

  const withLabel = await h.run('摘录：另一条摘录内容');
  assert.equal(withLabel?.handled, true);
  assert.equal(
    (h.patches[1]?.value as string[]).at(-1),
    '另一条摘录内容'
  );
});

test('object scope: duplicate highlight explains without patching', async () => {
  const clip = makeClip('obj_a', {
    title: 'SQLite 参考',
    highlights: ['已有摘录'],
  });
  const h = makeHarness([clip], clip);
  const result = await h.run('添加高亮 已有摘录');
  assert.equal(result?.handled, true);
  assert.match(result?.message ?? '', /已存在/);
  assert.equal(h.patches.length, 0);
});

test('object scope: 标记已回看 / 取消已回看 toggle reviewed_at on primitives', async () => {
  const clip = makeClip('obj_a', { title: 'SQLite 参考' });
  const h = makeHarness([clip], clip);

  const mark = await h.run('标记已回看');
  assert.equal(mark?.handled, true);
  assert.deepEqual(h.patches[0]?.path, 'payload.reviewed_at');

  const markAgain = await h.run('回看过了');
  assert.equal(markAgain?.handled, true);
  assert.match(markAgain?.message ?? '', /已经是已回看/);
  assert.equal(h.patches.length, 1);

  const cancel = await h.run('取消已回看。');
  assert.equal(cancel?.handled, true);
  assert.deepEqual(h.patches[1], { id: 'obj_a', path: 'payload.reviewed_at', value: null });
});

test('object scope: non-clip targets fall through to the generic path', async () => {
  const pseudo = makeClip('obj_t', { title: '伪剪藏' });
  pseudo.spec_urn = SPEC_URNS.TODO;
  const h = makeHarness([pseudo], pseudo);
  assert.equal((await h.run('追加高亮 测试'))?.handled ?? false, false);
  assert.equal((await h.run('标记已回看'))?.handled ?? false, false);
});

test('registerScopeActionHandler installs clip handlers at type/object priority', () => {
  const typeHandlers = getScopeActionHandlers({ kind: 'type', specUrn: CLIP_URN });
  assert.ok(typeHandlers.includes(clipScopeHandlers.handleClipTypeScope));
  const objectHandlers = getScopeActionHandlers({
    kind: 'object',
    specUrn: CLIP_URN,
    objectId: 'obj_a',
  });
  assert.ok(objectHandlers.includes(clipScopeHandlers.handleClipObjectScope));
  // Priority check: the clip handler runs before the `*` fallback.
  assert.equal(objectHandlers[0], clipScopeHandlers.handleClipObjectScope);
});
