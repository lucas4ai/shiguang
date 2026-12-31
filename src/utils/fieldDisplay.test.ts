import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FIELD_KINDS,
  defaultAlignOf,
  fieldDisplay,
  fieldDisplayText,
  safeLabel,
  type FieldDef,
  type FieldKind,
} from './fieldDisplay';

/**
 * Item 133（design.md v3.0 §22.8 / §24.5）fieldDisplay 回归：
 * 覆盖 17 kind 中文标签 + 语义色 / 日期短格式 / 金额千分位 / 计数 / 标签胶囊 /
 * 空值占位 / 未知枚举 / 数组对象永不输出 `[object Object]` / 截断规则 / 对齐。
 */

const NOW = Date.parse('2026-12-28T12:00:00Z');
const TZ = 'UTC';
const ctx = { now: NOW, tz: TZ };

const def = (kind: FieldKind, extra: Partial<FieldDef> = {}): FieldDef => ({
  key: 'f',
  label: '字段',
  kind,
  ...extra,
});

const STATUS_OPTIONS = [
  { value: 'open', label: '未开始', tone: 'neutral' as const },
  { value: 'in_progress', label: '进行中', tone: 'info' as const },
  { value: 'done', label: '已完成', tone: 'success' as const },
];
const PRIORITY_OPTIONS = [
  { value: 'high', label: '高', tone: 'danger' as const },
  { value: 'medium', label: '中', tone: 'warning' as const },
  { value: 'low', label: '低', tone: 'neutral' as const },
];

test('fieldDisplay: 17 kind 全覆盖（FIELD_KINDS 数量 = 17）', () => {
  assert.equal(FIELD_KINDS.length, 17);
  assert.deepEqual(
    [...FIELD_KINDS].sort(),
    [
      'bool',
      'date',
      'datetime',
      'enum',
      'longtext',
      'money',
      'number',
      'percent',
      'priority',
      'progress',
      'refs',
      'status',
      'subtasks',
      'tags',
      'text',
      'time',
      'url',
    ]
  );
  for (const kind of FIELD_KINDS) {
    assert.equal(typeof defaultAlignOf(kind), 'string');
  }
});

test('fieldDisplay: text / longtext — 空白折叠、maxChars 截断 + title 全文、空值占位', () => {
  assert.deepEqual(fieldDisplay(def('text'), '  你好  世界  '), { text: '你好 世界', align: 'left' });
  const truncated = fieldDisplay(def('text', { maxChars: 4 }), 'abcdefghij');
  assert.equal(truncated.text, 'abcd…');
  assert.equal(truncated.title, 'abcdefghij');

  const long = '这是一段很长的描述。'.repeat(12);
  const summary = fieldDisplay(def('longtext'), long);
  assert.equal(summary.text.length, 81, '摘要前 80 字 + …');
  assert.ok(summary.text.endsWith('…'));
  assert.equal(summary.title, long);

  const multi = fieldDisplay(def('longtext'), '第一行\n第二行');
  assert.equal(multi.text, '第一行 第二行');

  for (const empty of [null, undefined, '', '   ', []]) {
    const out = fieldDisplay(def('text'), empty);
    assert.deepEqual({ text: out.text, isPlaceholder: out.isPlaceholder }, { text: '—', isPlaceholder: true });
  }
});

test('fieldDisplay: enum / status / priority — 中文标签 + 语义色；未知值 → 未设置；priority 旗标', () => {
  const status = fieldDisplay(def('status', { options: STATUS_OPTIONS }), 'in_progress');
  assert.equal(status.text, '进行中');
  assert.equal(status.tone, 'info');
  assert.equal(status.align, 'left');
  assert.ok(!/in_progress|open|done/.test(status.text), '不输出英文 raw 值');

  const priority = fieldDisplay(def('priority', { options: PRIORITY_OPTIONS }), 'high');
  assert.equal(priority.text, '高');
  assert.equal(priority.tone, 'danger');
  assert.equal(priority.icon, 'flag');

  const enumOut = fieldDisplay(def('enum', { options: [{ value: 'book', label: '书', tone: 'info' }] }), 'book');
  assert.equal(enumOut.text, '书');
  assert.equal(enumOut.tone, 'info');

  const unknown = fieldDisplay(def('status', { options: STATUS_OPTIONS }), 'weird');
  assert.equal(unknown.text, '未设置');
  assert.equal(unknown.isPlaceholder, true);

  const empty = fieldDisplay(def('status', { options: STATUS_OPTIONS }), null);
  assert.equal(empty.text, '—');
  assert.equal(empty.isPlaceholder, true);
});

test('fieldDisplay: tags — 胶囊数据（最多 2 个 + +N，无逗号串，空 → —）', () => {
  const out = fieldDisplay(def('tags'), ['看板', '组件', '设计', { label: 'AI', tone: 'info' }]);
  assert.deepEqual(out.chips, [{ label: '看板' }, { label: '组件' }, { label: '+2' }]);
  assert.equal(out.text, '看板 组件 +2');
  assert.equal(out.title, '看板、组件、设计、AI');
  assert.ok(!out.text.includes(','), '标签不得输出逗号串');

  const two = fieldDisplay(def('tags'), ['a', 'b']);
  assert.equal(two.chips?.length, 2);
  assert.equal(two.text, 'a b');

  const csv = fieldDisplay(def('tags'), '看板,组件');
  assert.deepEqual(csv.chips, [{ label: '看板' }, { label: '组件' }]);

  for (const empty of [null, [], '', '   ']) {
    const outEmpty = fieldDisplay(def('tags'), empty);
    assert.equal(outEmpty.text, '—');
    assert.equal(outEmpty.isPlaceholder, true);
  }
});

test('fieldDisplay: date / datetime / time — 短格式 + 今天/明天/昨天 + 跨年带年；绝不输出原始 ISO', () => {
  const sameYear = fieldDisplay(def('date'), '2026-12-28T10:30:00+00:00', ctx);
  assert.equal(sameYear.text, '12-28');
  assert.equal(sameYear.align, 'right');

  const crossYear = fieldDisplay(def('date'), '2025-12-28T10:30:00Z', ctx);
  assert.equal(crossYear.text, '2025-12-28');

  assert.equal(fieldDisplay(def('datetime'), '2026-12-28T18:00:00Z', ctx).text, '今天 18:00');
  assert.equal(fieldDisplay(def('datetime'), '2026-12-29T09:00:00Z', ctx).text, '明天 09:00');
  assert.equal(fieldDisplay(def('datetime'), '2026-12-27T09:00:00Z', ctx).text, '昨天 09:00');
  assert.equal(fieldDisplay(def('datetime'), '2026-12-30T09:30:00Z', ctx).text, '12-30 09:30');
  assert.equal(fieldDisplay(def('datetime'), '2025-12-30T09:30:00Z', ctx).text, '2025-12-30 09:30');
  const dtText = fieldDisplay(def('datetime'), '2026-12-28T18:00:00.000Z', ctx).text;
  assert.ok(!/\d{4}-\d{2}-\d{2}T/.test(dtText), '不得输出原始 ISO');

  assert.equal(fieldDisplay(def('time'), '09:30', ctx).text, '09:30');
  assert.equal(fieldDisplay(def('time'), '9:05:00', ctx).text, '09:05');
  assert.equal(fieldDisplay(def('time'), '2026-12-28T23:59:00Z', ctx).text, '23:59');
  assert.equal(fieldDisplay(def('time'), '09:30', ctx).align, 'right');
});

test('fieldDisplay: number / money / percent / progress / subtasks — 千分位 / 金额 / 计数，永不为 [object Object]', () => {
  assert.equal(fieldDisplay(def('number'), 12).text, '12');
  assert.equal(fieldDisplay(def('number'), 1234567).text, '1,234,567');
  assert.equal(fieldDisplay(def('number'), 12.345).text, '12.35');
  assert.equal(fieldDisplay(def('number'), null).text, '—');

  assert.equal(fieldDisplay(def('money'), 1280).text, '¥1,280');
  assert.equal(fieldDisplay(def('money'), 12.5).text, '¥12.50');
  assert.equal(fieldDisplay(def('money'), 12000).text, '¥1.2 万');
  assert.equal(fieldDisplay(def('money'), 10000).text, '¥1 万');
  assert.equal(fieldDisplay(def('money'), -1280).text, '-¥1,280');
  assert.equal(fieldDisplay(def('money'), '¥1,280.50').text, '¥1,280.50');

  assert.equal(fieldDisplay(def('percent'), 60).text, '60%');
  assert.equal(fieldDisplay(def('percent'), 0.6).text, '60%');
  assert.equal(fieldDisplay(def('percent'), '60%').text, '60%');

  assert.equal(fieldDisplay(def('progress'), { done: 2, total: 5 }).text, '2/5');
  assert.equal(fieldDisplay(def('progress'), { current: 3, total: 4 }).text, '3/4');
  assert.equal(fieldDisplay(def('progress'), 60).text, '60%');

  const subtasks = [
    { title: 'a', done: true },
    { title: 'b', completed: true },
    { title: 'c', checked: false },
    { title: 'd' },
    { title: 'e', status: 'done' },
  ];
  const subOut = fieldDisplay(def('subtasks'), subtasks);
  assert.equal(subOut.text, '3/5');
  assert.equal(subOut.align, 'right');
  assert.ok(!subOut.text.includes('object'), '子任务不得输出 [object Object]');
  assert.equal(fieldDisplay(def('subtasks'), '2/5').text, '2/5');
  assert.equal(fieldDisplay(def('subtasks'), []).text, '—');
});

test('fieldDisplay: bool / refs / url — 是/否、≤3 名称 + +N、域名 + title 全文', () => {
  assert.equal(fieldDisplay(def('bool'), true).text, '是');
  assert.equal(fieldDisplay(def('bool'), true).icon, 'check');
  assert.equal(fieldDisplay(def('bool'), false).text, '否');
  assert.equal(fieldDisplay(def('bool'), 'true').text, '是');
  assert.equal(fieldDisplay(def('bool'), 'false').text, '否');
  assert.equal(fieldDisplay(def('bool'), '1').text, '是');
  assert.equal(fieldDisplay(def('bool'), '0').text, '否');
  assert.equal(fieldDisplay(def('bool'), null).text, '—');
  assert.ok(!/true|false/.test(fieldDisplayText(def('bool'), true) + fieldDisplayText(def('bool'), false)));

  const refs = fieldDisplay(def('refs'), [
    { object_id: '1', name: '张三' },
    { object_id: '2', name: '李四' },
  ]);
  assert.equal(refs.text, '张三、李四');
  const many = fieldDisplay(def('refs'), [{ label: 'A' }, { label: 'B' }, { label: 'C' }, { label: 'D' }, { label: 'E' }]);
  assert.equal(many.text, 'A、B、C +2');
  assert.equal(many.title, 'A、B、C、D、E');
  assert.ok(!many.text.includes('object'));

  const url = fieldDisplay(def('url'), 'https://www.example.com/a/b?x=1');
  assert.equal(url.text, 'example.com');
  assert.equal(url.title, 'https://www.example.com/a/b?x=1');
  assert.equal(url.icon, 'link');
  const longHost = fieldDisplay(def('url'), `https://${'a'.repeat(40)}.example.com/path`, { now: NOW });
  assert.ok(longHost.text.length <= 33 && longHost.text.endsWith('…'));
  assert.equal(longHost.title, `https://${'a'.repeat(40)}.example.com/path`);
});

test('fieldDisplay: 对齐 — 数值 / 日期右对齐，文本 / 枚举左对齐，def.align 覆盖', () => {
  for (const kind of ['date', 'datetime', 'time', 'number', 'money', 'percent', 'progress', 'subtasks'] as const) {
    assert.equal(defaultAlignOf(kind), 'right', `${kind} 应右对齐`);
  }
  for (const kind of ['text', 'longtext', 'enum', 'priority', 'status', 'tags', 'bool', 'refs', 'url'] as const) {
    assert.equal(defaultAlignOf(kind), 'left', `${kind} 应左对齐`);
  }
  assert.equal(fieldDisplay(def('number', { align: 'left' }), 10).align, 'left');
  assert.equal(fieldDisplay(def('text', { align: 'center' }), 'x').align, 'center');
});

test('fieldDisplay: 任意对象 / 数组输入永不输出 [object Object]（全 17 kind 扫描）', () => {
  const weirdValues: unknown[] = [
    { foo: 'bar' },
    [{ foo: 'bar' }, { baz: 1 }],
    { nested: { a: 1 } },
    Object.create(null),
    12345,
    true,
  ];
  for (const kind of FIELD_KINDS) {
    for (const value of weirdValues) {
      const out = fieldDisplay(def(kind, { options: STATUS_OPTIONS }), value, ctx);
      assert.equal(typeof out.text, 'string');
      assert.ok(!out.text.includes('[object Object]'), `${kind} 输出 [object Object]: ${out.text}`);
      for (const chip of out.chips ?? []) {
        assert.ok(!chip.label.includes('[object Object]'), `${kind} chip [object Object]`);
      }
    }
  }
  assert.equal(safeLabel({ name: '名称' }), '名称');
  assert.notEqual(safeLabel({ foo: 'bar' }), '[object Object]');
});
