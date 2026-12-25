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
import type { ClipCaptureResponse } from '../../services/clipCaptureClient';

const CLIP_URN = SPEC_URNS.CLIP;

/** /api/clip/capture 成功响应 fixture（与真实契约同形）。 */
const captureFixture = {
  url: 'https://sqlite.org/fts5.html',
  final_url: 'https://sqlite.org/fts5.html',
  title: 'SQLite FTS5 Extension',
  site_name: 'sqlite.org',
  author: null,
  published_time: null,
  description: null,
  content_markdown: '# SQLite FTS5\n\nFull-text search documentation.',
  content_chars: 43,
  strategy: 'semantic',
  content_extracted: true,
  html_blob_id: 'blob:sha256:abc123',
  fetched_at: '2026-02-01T08:00:00.000Z',
};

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
  /** patchObjectFields 落盘的字段（capture 回填断言用）。 */
  fieldPatches: Record<string, unknown>;
  created: Array<{ specUrn: string; payload: Record<string, unknown> }>;
  notices: string[];
  run(text: string, scope?: ScopeActionContext['scope']): Promise<ScopeActionResult | null>;
}

function makeHarness(
  objects: ShiguangObject[],
  target: ShiguangObject | null = null,
  options: { captureResponse?: ClipCaptureResponse } = {}
): Harness {
  const patches: Array<{ id: string; path: string; value: unknown }> = [];
  const fieldPatches: Record<string, unknown> = {};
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
    patchObjectFields: async (_obj, fields) => {
      Object.assign(fieldPatches, fields);
    },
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
  // 拦截 /api/clip/capture：scopeHandler 的自动抓取在单测里不应发真网络请求。
  const originalFetch = globalThis.fetch;
  if (options.captureResponse !== undefined) {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify(options.captureResponse), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;
  }
  const run = async (text: string, scope?: ScopeActionContext['scope']) => {
    ctx.text = text;
    if (scope) ctx.scope = scope;
    try {
      return await runScopeActionHandlers(ctx);
    } finally {
      if (options.captureResponse !== undefined) globalThis.fetch = originalFetch;
    }
  };
  return { ctx, patches, fieldPatches, created, notices, run };
}

test('type scope: 新建剪藏 <url> <标题> creates a clip with derived site name', async () => {
  const h = makeHarness([], null, { captureResponse: { ok: true, ...captureFixture } });
  const result = await h.run('新建剪藏 https://sqlite.org/fts5.html。SQLite FTS5 官方参考');
  assert.equal(result?.handled, true);
  assert.match(result?.message ?? '', /SQLite FTS5 官方参考/);
  assert.match(result?.message ?? '', /已存档正文/);
  assert.equal(h.created.length, 1);
  assert.equal(h.created[0].specUrn, CLIP_URN);
  assert.equal(h.created[0].payload.source_url, 'https://sqlite.org/fts5.html');
  assert.equal(h.created[0].payload.title, 'SQLite FTS5 官方参考');
  assert.equal(h.created[0].payload.site_name, 'sqlite.org');
  assert.equal(h.created[0].payload.reviewed_at, null);
  assert.deepEqual(h.created[0].payload.key_points, []);
  // 抓取成功后回填 content（crdt 空白字段写入）。
  assert.equal(h.fieldPatches.content, '# SQLite FTS5\n\nFull-text search documentation.');
});

test('type scope: capture failure degrades to link-only with a visible warning', async () => {
  const h = makeHarness([], null, {
    captureResponse: { ok: false, url: 'https://sqlite.org/fts5.html', reason: 'http_error', message: '目标网页返回 HTTP 404。', status: 404 },
  });
  const result = await h.run('收藏 https://sqlite.org/fts5.html');
  assert.equal(result?.handled, true);
  assert.match(result?.message ?? '', /仅存链接/);
  const contentPatch = h.patches.find((p) => p.path === 'payload.content');
  assert.ok(contentPatch);
  const warning = String(contentPatch.value);
  assert.match(warning, /原文抓取失败/);
  assert.match(warning, /http_error/);
  assert.match(warning, /404/);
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

test('object scope: 追加高亮 appends to the key_points array', async () => {
  const clip = makeClip('obj_a', {
    title: 'SQLite 参考',
    source_url: 'https://sqlite.org/fts5.html',
    key_points: ['外部内容表模式可避免正文双重存储'],
  });
  const h = makeHarness([clip], clip);
  const result = await h.run('追加高亮 trigram tokenizer 原生支持中文子串匹配');
  assert.equal(result?.handled, true);
  assert.deepEqual(h.patches, [
    {
      id: 'obj_a',
      path: 'payload.key_points',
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
    key_points: ['已有摘录'],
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
