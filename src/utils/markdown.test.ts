import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractMarkdownHeadings,
  isSafeImageUrl,
  isSafeRenderUrl,
  stripInlineMarkdown,
  stripMarkdown,
} from './markdown';

test('extractMarkdownHeadings collects ATX headings with deduplicated anchors', () => {
  const md = [
    '# 拾光 笔记',
    '## 设计原则',
    '```md',
    '# 代码块里的假标题',
    '```',
    '### 设计原则',
    '#### 设计原则',
  ].join('\n');
  const headings = extractMarkdownHeadings(md);
  assert.equal(headings.length, 4);
  assert.deepEqual(
    headings.map((h) => h.anchor),
    ['拾光-笔记', '设计原则', '设计原则-2', '设计原则-3']
  );
  assert.equal(headings[0].level, 1);
  assert.equal(headings[0].line, 0);
  assert.equal(headings[1].text, '设计原则');
});

test('stripInlineMarkdown and stripMarkdown produce clean plain text', () => {
  assert.equal(stripInlineMarkdown('**加粗** `code` [链接](https://a.com)'), '加粗 code 链接');
  assert.equal(
    stripMarkdown('### 标题\n\n- [x] 已完成 **任务**\n- 普通项\n\n> 引用内容'),
    '标题 已完成 任务 普通项 引用内容'
  );
});

test('isSafeRenderUrl and isSafeImageUrl reject script protocols', () => {
  assert.equal(isSafeRenderUrl('https://example.com/a?b=1'), true);
  assert.equal(isSafeRenderUrl('mailto:hi@example.com'), true);
  assert.equal(isSafeRenderUrl('#section'), true);
  assert.equal(isSafeRenderUrl('docs/guide.md'), true);
  assert.equal(isSafeRenderUrl('javascript:alert(1)'), false);
  assert.equal(isSafeRenderUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeRenderUrl('//evil.example.com'), false);
  // Browsers strip tab/newline/C0 controls before URL parsing: these must not
  // slip past the scheme check as "relative paths".
  assert.equal(isSafeRenderUrl('java\tscript:alert(1)'), false);
  assert.equal(isSafeRenderUrl('java\nscript:alert(1)'), false);
  assert.equal(isSafeRenderUrl('\u0001javascript:alert(1)'), false);
  assert.equal(isSafeRenderUrl('  https://example.com '), true);

  assert.equal(isSafeImageUrl('data:image/png;base64,AAAA'), true);
  assert.equal(isSafeImageUrl('blob:https://example.com/123'), true);
  assert.equal(isSafeImageUrl('blob:sha256:abc', { 'blob:sha256:abc': { data_url: '/img.png' } }), true);
  assert.equal(isSafeImageUrl('data:image/svg+xml,<svg onload="alert(1)"/>'), false);
  assert.equal(isSafeImageUrl('javascript:alert(1)'), false);
});
