/**
 * R12 数据视图验收用演示数据（待办看板 + 任务看板），幂等，只走 /api/repo。
 *
 * 用法：npx tsx scripts/seed-board-demo.ts --base-url http://127.0.0.1:3000
 * 前缀 `board_demo_*`，不触碰其它对象；`--clean` 按前缀删除。
 */
import process from 'node:process';
import type { ShiguangObject } from '../packages/core/src/index';

const PREFIX = 'board_demo_';
const BASE = '2026-03-01T09:00:00.000Z';

function arg(name: string): string | null {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] ?? null : null;
}

const baseUrl = arg('--base-url') ?? 'http://127.0.0.1:3000';
const clean = process.argv.includes('--clean');

function hlc(seq: number): string {
  return `2026-03-01T09:00:00.${String(seq).padStart(3, '0')}Z-0000-boarddemo`;
}

function obj(
  id: string,
  spec_urn: string,
  payload: Record<string, unknown>,
  tags: string[],
  seq: number,
  updatedAt: string
): ShiguangObject {
  return {
    object_id: `${PREFIX}${id}`,
    spec_urn,
    schema_version: '1.1.0',
    raw_entry_ids: [],
    tags,
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: hlc(seq),
    created_at: BASE,
    updated_at: updatedAt,
  } as ShiguangObject;
}

const TODO_URN = 'urn:shiguang:object:todo:1';
const TASK_URN = 'urn:shiguang:object:task:1';
const NOTE_URN = 'urn:shiguang:object:note:1';

const NOTE_BODY = `# 把记录变成可用的第二大脑

每天我们都在记录，但大多数记录**写完就沉底**：待到要用时，既想不起关键词，也想不起当时为什么记下它。
问题不在「记得不够多」，而在记录时没有留下**回来的理由**。

## 三个让人愿意回来的设计

1. **上下文比内容更值钱**：同一句话在不同场景下的含义完全不同。记下「把报价改为按月」时，顺手带上触发场景，三个月后才知道它属于哪条业务线。
2. **让旧记录主动出现**：与其等待搜索，不如让系统在合适的时机把相关的旧记录推回来——比如在做同一类决策时，把上次的结论与代价一并展示。
3. **把零散记录养成结构化对象**：一条灵感、一个待办、一份账单，各自的后续动作不同，分流之后才能长出真正的流程。

> 记录的价值不在记下的那一刻，而在被重新读到的那一刻。

## 评价一条记录系统的三个问题

| 问题 | 差的系统 | 好的系统 |
| --- | --- | --- |
| 找得到吗 | 只记得模糊关键词 | 标题、摘要、上下文、标签都能命中 |
| 想得起吗 | 写完就消失 | 到期、关联、复盘时主动出现 |
| 用得动吗 | 复制粘贴到别的工具 | 直接变成待办、日程或下一步行动 |

最后，写下来的东西不需要很完整。一段话、一个疑问、一张照片都可以是入口——
**重要的是它以后还能被找到、被理解、被用上**。`;

const notes: ShiguangObject[] = [
  obj('note_1', NOTE_URN, {
    title: '把记录变成可用的第二大脑',
    content: NOTE_BODY,
    status: 'writing',
    category: '思考',
    aliases: ['第二大脑', '记录系统'],
    reviewed_at: null,
  }, ['记录', '方法'], 21, '2026-03-01T13:10:00.000Z'),
];

const todos: ShiguangObject[] = [
  obj('todo_1', TODO_URN, {
    title: '把「记一下」做成真正的零摩擦入口',
    status: 'open',
    priority: 'urgent',
    due_at: '2026-03-02T10:00:00.000Z',
    notes: '语音、文字、图片统一到一次提交',
    subtasks: [
      { id: 's1', text: '收敛 composer 默认态', done: true },
      { id: 's2', text: '补移动端长按拖拽', done: false },
      { id: 's3', text: '验收 300 卡性能', done: false },
    ],
  }, ['入口', '体验'], 1, '2026-03-01T12:30:00.000Z'),
  obj('todo_2', TODO_URN, {
    title: '整理三月的账单与报销凭证',
    status: 'open',
    priority: 'normal',
    due_at: '2026-03-06T10:00:00.000Z',
    notes: '',
    subtasks: [{ id: 's1', text: '导出 PDF', done: false }],
  }, ['财务'], 2, '2026-03-01T11:20:00.000Z'),
  obj('todo_3', TODO_URN, {
    title: '读完《卡片笔记写作法》并输出一页笔记',
    status: 'open',
    priority: 'low',
    due_at: '',
    notes: '',
    subtasks: [],
  }, ['阅读'], 3, '2026-03-01T10:10:00.000Z'),
  obj('todo_4', TODO_URN, {
    title: '给灵感图谱补 200 节点的压力用例',
    status: 'in_progress',
    priority: 'high',
    due_at: '2026-03-03T10:00:00.000Z',
    notes: '布局耗时 + 拖拽响应',
    subtasks: [
      { id: 's1', text: '造数据', done: true },
      { id: 's2', text: '记录 cose 耗时', done: false },
    ],
  }, ['图谱', '性能'], 4, '2026-03-01T12:00:00.000Z'),
  obj('todo_5', TODO_URN, {
    title: '把看板统一到共享 Board 组件',
    status: 'in_progress',
    priority: 'urgent',
    due_at: '2026-03-02T04:00:00.000Z',
    notes: '',
    subtasks: [
      { id: 's1', text: '待办', done: true },
      { id: 's2', text: '任务', done: true },
      { id: 's3', text: '灵感', done: true },
      { id: 's4', text: '账单 / 日程', done: false },
    ],
  }, ['看板', '组件'], 5, '2026-03-01T12:45:00.000Z'),
  obj('todo_6', TODO_URN, {
    title: '约定每周五复盘的时间盒',
    status: 'done',
    priority: 'normal',
    due_at: '2026-02-28T10:00:00.000Z',
    notes: '',
    subtasks: [],
  }, ['习惯'], 6, '2026-02-28T10:00:00.000Z'),
  obj('todo_7', TODO_URN, {
    title: '清理三个月前的剪藏',
    status: 'cancelled',
    priority: 'low',
    due_at: '',
    notes: '',
    subtasks: [],
  }, ['清理'], 7, '2026-02-27T10:00:00.000Z'),
  obj('todo_8', TODO_URN, {
    title: '给日程看板接入拖拽状态流转',
    status: 'open',
    priority: 'normal',
    due_at: '2026-03-08T10:00:00.000Z',
    notes: '',
    subtasks: [],
  }, ['日程'], 8, '2026-03-01T09:40:00.000Z'),
];

const tasks: ShiguangObject[] = [
  obj('task_1', TASK_URN, {
    title: '把图谱画布换成 Cytoscape.js',
    content: '保留主题簇聚类、悬停摘要与置顶光晕，布局移到 Web Worker',
    status: 'running',
    permission_scope: 'workspace_write',
    artifacts: [{ name: 'IdeaGraphCanvas.tsx', kind: 'code' }],
    logs: ['已接入 cose 布局', 'worker 通道已通'],
  }, ['图谱'], 11, '2026-03-01T12:20:00.000Z'),
  obj('task_2', TASK_URN, {
    title: '看板拖拽接入 dnd-kit 并持久化',
    content: '键盘可达 + 触屏长按 + 300 卡性能',
    status: 'awaiting_approval',
    permission_scope: 'approval_required',
    artifacts: [{ name: 'Board.tsx', kind: 'code' }],
    logs: ['等待人工授权'],
  }, ['看板'], 12, '2026-03-01T12:10:00.000Z'),
  obj('task_3', TASK_URN, {
    title: '整理卡片视图为共享 CardView',
    content: '笔记 / 剪藏 / 联系人 / 自定义对象统一外壳',
    status: 'queued',
    permission_scope: 'read_only',
    artifacts: [],
    logs: [],
  }, ['卡片'], 13, '2026-03-01T11:30:00.000Z'),
  obj('task_4', TASK_URN, {
    title: '补齐数据视图设计文档',
    content: '选型 / license / 体积 / token 映射 / 性能实测',
    status: 'queued',
    permission_scope: 'workspace_write',
    artifacts: [],
    logs: [],
  }, ['文档'], 14, '2026-03-01T11:00:00.000Z'),
  obj('task_5', TASK_URN, {
    title: 'R11 灵感图谱 demo v2 seed',
    content: '28 条灵感 / 41 条关联 / 5 主题簇',
    status: 'completed',
    permission_scope: 'workspace_write',
    artifacts: [{ name: 'seed-idea-graph.ts', kind: 'script' }],
    logs: ['已上线'],
  }, ['图谱', '数据'], 15, '2026-02-28T09:00:00.000Z'),
  obj('task_6', TASK_URN, {
    title: '旧版 SVG 力导向下线',
    content: '保留语义，渲染与布局交回开源图库',
    status: 'failed',
    permission_scope: 'read_only',
    artifacts: [],
    logs: ['被 R12 方案取代'],
  }, ['图谱'], 16, '2026-02-27T09:00:00.000Z'),
];

async function request(method: string, path: string, body?: unknown): Promise<Response> {
  return fetch(`${baseUrl}/api/repo${path}`, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
}

async function main() {
  const existing = (await (await request('GET', '/objects')).json()) as ShiguangObject[];
  const demo = existing.filter((item) => item.object_id.startsWith(PREFIX));
  if (clean) {
    for (const item of demo) await request('DELETE', `/objects/${encodeURIComponent(item.object_id)}`);
    console.log(`[seed] 已清理 ${demo.length} 条演示数据`);
    return;
  }
  for (const item of [...todos, ...tasks, ...notes]) {
    const response = await request('POST', '/objects', item);
    if (!response.ok) {
      console.error(`[seed] 写入失败 ${item.object_id}: ${response.status} ${await response.text()}`);
      process.exit(1);
    }
  }
  console.log(`[seed] 已写入 ${todos.length} 条待办 + ${tasks.length} 条任务 + ${notes.length} 条笔记（前缀 ${PREFIX}）`);
}

void main();
