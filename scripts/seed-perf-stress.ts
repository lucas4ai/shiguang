/**
 * R12 性能压测数据（待办 N 条 → 看板/表格；灵感 N 条 + 关联 → 图谱）。
 * 前缀 `perf_todo_` / `perf_idea_`，走 /api/repo，`--clean` 按前缀删除。
 *
 * 用法：npx tsx scripts/seed-perf-stress.ts --base-url http://127.0.0.1:3000 --todos 300 --ideas 200
 */
import process from 'node:process';
import type { ObjectRelation, ShiguangObject } from '../packages/core/src/index';

const TODO_PREFIX = 'perf_todo_';
const IDEA_PREFIX = 'perf_idea_';
const BASE = '2026-03-02T09:00:00.000Z';
const TODO_URN = 'urn:shiguang:object:todo:1';
const IDEA_URN = 'urn:shiguang:object:idea:1';

function arg(name: string, fallback: number): number {
  const index = process.argv.indexOf(name);
  if (index < 0) return fallback;
  return Number(process.argv[index + 1] ?? fallback) || fallback;
}
const baseUrl = (() => {
  const index = process.argv.indexOf('--base-url');
  return index >= 0 ? process.argv[index + 1] ?? 'http://127.0.0.1:3000' : 'http://127.0.0.1:3000';
})();
const clean = process.argv.includes('--clean');
const todoCount = arg('--todos', 300);
const ideaCount = arg('--ideas', 200);

const PRIORITIES = ['normal', 'normal', 'high', 'low', 'urgent'];
const TODO_STATUSES = ['open', 'open', 'in_progress', 'done', 'cancelled'];
const THEMES = ['产品与工作流', '写作与表达', 'AI 与自动化', '生活与健康', '商业与创投'];
const IDEA_STATUSES = ['spark', 'spark', 'growing', 'ready'];

function makeTodo(index: number): ShiguangObject {
  const status = TODO_STATUSES[index % TODO_STATUSES.length]!;
  const withSubtasks = index % 4 === 0;
  const updated = new Date(Date.parse(BASE) + index * 60_000).toISOString();
  return {
    object_id: `${TODO_PREFIX}${index}`,
    spec_urn: TODO_URN,
    schema_version: '1.1.0',
    raw_entry_ids: [],
    tags: [`批量${index % 7}`, index % 3 === 0 ? '性能' : '常规'],
    privacy: { local_only: false, allow_vector: true },
    payload: {
      title: `压测待办 #${index}：${['整理本周要完成的事', '复盘一次长对话', '给看板补性能用例'][index % 3]}`,
      status,
      priority: PRIORITIES[index % PRIORITIES.length],
      due_at: index % 2 === 0 ? new Date(Date.parse(BASE) + (index % 14) * 86_400_000).toISOString() : '',
      notes: index % 5 === 0 ? '看板 300 卡拖拽帧率压测样本' : '',
      subtasks: withSubtasks
        ? [
            { id: 's1', text: '准备数据', done: true },
            { id: 's2', text: '执行', done: false },
          ]
        : [],
    },
    field_locks: {},
    version_hlc: `2026-03-02T09:00:${String(index % 60).padStart(2, '0')}.${String(index).padStart(4, '0')}Z-0001-stress`,
    created_at: BASE,
    updated_at: updated,
  } as ShiguangObject;
}

function makeIdea(index: number): ShiguangObject {
  const theme = THEMES[index % THEMES.length]!;
  const updated = new Date(Date.parse(BASE) + index * 60_000).toISOString();
  return {
    object_id: `${IDEA_PREFIX}${index}`,
    spec_urn: IDEA_URN,
    schema_version: '1.1.0',
    raw_entry_ids: [],
    tags: [theme.slice(0, 2)],
    privacy: { local_only: false, allow_vector: true },
    payload: {
      title: `压测灵感 #${index}（${theme}）`,
      content: `第 ${index} 条压测灵感正文，用来验证 200 节点图谱的布局耗时与拖拽响应。`,
      trigger_context: theme,
      status: IDEA_STATUSES[index % IDEA_STATUSES.length],
      theme,
      maturity_score: (index * 13) % 100,
      pinned_at: index % 41 === 0 ? BASE : null,
    },
    field_locks: {},
    version_hlc: `2026-03-02T10:00:${String(index % 60).padStart(2, '0')}.${String(index).padStart(4, '0')}Z-0002-stress`,
    created_at: BASE,
    updated_at: updated,
  } as ShiguangObject;
}

function makeRelation(index: number, total: number): ObjectRelation {
  const next = (index + 1) % total;
  return {
    src_id: `${IDEA_PREFIX}${index}`,
    dst_id: `${IDEA_PREFIX}${next}`,
    kind: (['related_to', 'references', 'derived_from'] as const)[index % 3]!,
    actor_kind: 'human',
    created_at: BASE,
  };
}
function makeCrossRelation(index: number, total: number): ObjectRelation {
  const cross = (index * 7 + 13) % total;
  return {
    src_id: `${IDEA_PREFIX}${index}`,
    dst_id: `${IDEA_PREFIX}${cross}`,
    kind: 'related_to',
    actor_kind: 'human',
    created_at: BASE,
  };
}

async function request(method: string, path: string, body?: unknown): Promise<Response> {
  return fetch(`${baseUrl}/api/repo${path}`, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
}

async function main() {
  const existing = (await (await request('GET', '/objects')).json()) as ShiguangObject[];
  if (clean) {
    const demos = existing.filter(
      (item) => item.object_id.startsWith(TODO_PREFIX) || item.object_id.startsWith(IDEA_PREFIX)
    );
    for (const item of demos) await request('DELETE', `/objects/${encodeURIComponent(item.object_id)}`);
    console.log(`[stress] 已清理 ${demos.length} 条压测数据`);
    return;
  }
  const existingIds = new Set(existing.map((item) => item.object_id));
  let written = 0;
  for (let index = 0; index < todoCount; index += 1) {
    const todo = makeTodo(index);
    if (existingIds.has(todo.object_id)) continue;
    const res = await request('POST', '/objects', todo);
    if (!res.ok) throw new Error(`todo ${index}: ${res.status} ${await res.text()}`);
    written += 1;
  }
  for (let index = 0; index < ideaCount; index += 1) {
    const idea = makeIdea(index);
    if (existingIds.has(idea.object_id)) continue;
    const res = await request('POST', '/objects', idea);
    if (!res.ok) throw new Error(`idea ${index}: ${res.status} ${await res.text()}`);
    written += 1;
  }
  const existingRelations = (await (await request('GET', '/relations')).json()) as ObjectRelation[];
  const relationKey = (rel: ObjectRelation) => `${rel.src_id}|${rel.dst_id}|${rel.kind}`;
  const known = new Set(existingRelations.map(relationKey));
  let edges = 0;
  for (let index = 0; index < ideaCount; index += 1) {
    for (const rel of [makeRelation(index, ideaCount), makeCrossRelation(index, ideaCount)]) {
      const key = relationKey(rel);
      if (known.has(key) || rel.src_id === rel.dst_id) continue;
      known.add(key);
      const res = await request('POST', '/relations', rel);
      if (!res.ok) throw new Error(`rel ${index}: ${res.status} ${await res.text()}`);
      edges += 1;
    }
  }
  console.log(`[stress] 写入 ${written} 条对象 / ${edges} 条关系（待办 ${todoCount} · 灵感 ${ideaCount}）`);
}

void main();
