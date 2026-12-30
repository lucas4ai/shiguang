/**
 * Item 117 验收种子（只写入隔离的 SHIGUANG_DATA_DIR 数据副本）。
 *
 * 用法：先启动隔离服务（例：PORT=3272 NODE_ENV=production SHIGUANG_DATA_DIR=<temp> node server.js），
 * 然后 `node scripts/seed-item117.mjs --base-url http://127.0.0.1:3272`。
 *
 * 覆盖：一条带完整 Markdown 结构的笔记（h1–h4 / 段落 / 列表 / 引用 / 行内 code / 代码块 / 表格 / 图片），
 * 用于实测 design.md v1.1 §6 的收紧标题层级与代码 / 表格规则。
 */
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] ?? fallback : fallback;
};
const baseUrl = arg('--base-url', 'http://127.0.0.1:3272').replace(/\/$/, '');
const headers = { 'Content-Type': 'application/json', Origin: baseUrl };

const CONST = '```';

const MARKDOWN_BODY = [
  '# 一级标题（16/600/1.4）',
  '',
  '正文段落 13px / 行高 1.7（≈22px），行内包含 `inline code` 与 **加粗强调**，以及一个 [链接](https://shiguang.liferecords.top/)。',
  '',
  '## 二级标题（15/600/1.45）',
  '',
  '- 无序列表项一（13/1.7，嵌套不缩小字号）',
  '- 无序列表项二',
  '',
  '### 三级标题（14/600/1.5）',
  '',
  '1. 有序列表项一',
  '2. 有序列表项二',
  '',
  '#### 四级标题（13/600/1.55）',
  '',
  '> 引用块：左侧 3px 边框 + 弱化文字色，行高 1.7。',
  '',
  CONST + 'js',
  'const scale = { body: 13, leading: 1.7 };',
  'console.log(scale);',
  CONST,
  '',
  '| 元素 | 字号 | 字重 |',
  '| --- | --- | --- |',
  '| 表头 | 12 | 600 |',
  '| 单元格 | 13 | 400 |',
  '',
  '![配图说明文字](https://example.com/placeholder.png)',
  '',
  '##### 五级标题（12/600 微标签）',
  '',
  '尾部段落：用于核对段落间距 10px 与代码块圆角 8px。',
].join('\n');

const noteObject = {
  object_id: 'i117_note_md',
  spec_urn: 'urn:shiguang:object:note:1',
  schema_version: '1.0.0',
  raw_entry_ids: [],
  tags: ['规范样张', 'Markdown'],
  privacy: { local_only: false, allow_vector: true },
  payload: {
    title: 'Markdown 规范样张（Item 117）',
    status: 'draft',
    content: MARKDOWN_BODY,
  },
  field_locks: {},
  version_hlc: '2000000020000-00001-item117',
  created_at: '2026-12-31T00:00:00.000Z',
  updated_at: '2026-12-31T00:00:00.000Z',
};

async function post(path, body) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${path} ${res.status} ${await res.text()}`);
}

const existing = await (await fetch(`${baseUrl}/api/repo/objects`)).json();
if (existing.some((o) => o.object_id === noteObject.object_id)) {
  console.log('[item117-seed] note already exists, skipping');
} else {
  await post('/api/repo/objects', noteObject);
  console.log('[item117-seed] created markdown sample note i117_note_md');
}
