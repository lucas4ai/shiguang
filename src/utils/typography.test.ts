import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const css = fs.readFileSync(path.join(root, 'src/index.css'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

test('R6: Inter 自托管 woff2 子集与 preload 均存在', () => {
  for (const file of ['inter-latin-var.woff2', 'inter-latin-ext-var.woff2', 'OFL.txt']) {
    const full = path.join(root, 'public/assets/fonts', file);
    assert.ok(fs.existsSync(full), `缺少字体资源 ${file}`);
  }
  const latin = fs.statSync(path.join(root, 'public/assets/fonts/inter-latin-var.woff2')).size;
  const latinExt = fs.statSync(path.join(root, 'public/assets/fonts/inter-latin-ext-var.woff2')).size;
  assert.ok(latin > 20_000 && latin < 120_000, `latin 子集大小异常: ${latin}`);
  assert.ok(latinExt > 20_000 && latinExt < 150_000, `latin-ext 子集大小异常: ${latinExt}`);
  assert.match(css, /@font-face\s*\{[\s\S]*?font-family:\s*"Inter"[\s\S]*?font-display:\s*swap/);
  assert.match(css, /url\("\/assets\/fonts\/inter-latin-var\.woff2"\)/);
  assert.match(html, /rel="preload"[^>]*href="\/assets\/fonts\/inter-latin-var\.woff2"[^>]*as="font"/);
  assert.ok(!/fonts\.googleapis|fonts\.gstatic/.test(html + css), '不得引入外链字体 CDN');
});

test('R6: 字体栈拉丁 Inter + 中文系统黑体 fallback，数字/日历统一无衬线 tabular-nums', () => {
  const sans = /--font-sans:\s*([^;]+);/.exec(css)?.[1] ?? '';
  assert.match(sans, /"Inter"/);
  assert.ok(sans.indexOf('"Microsoft YaHei UI"') > 0);
  assert.ok(sans.indexOf('"PingFang SC"') > 0);
  assert.match(sans, /sans-serif\s*$/);
  assert.ok(!/ui-serif|Georgia|Times New Roman/i.test(css), '不得残留衬线数字字体');
  assert.match(css, /--font-time:\s*var\(--font-sans\)/);
  assert.match(css, /\.tabular-nums\s*\{\s*font-variant-numeric:\s*tabular-nums;\s*\}/);
  assert.match(css, /\.sg-calendar\s*\{[^}]*font-family:\s*var\(--font-sans\)[^}]*font-variant-numeric:\s*tabular-nums/s);
  for (const file of [
    'src/components/calendar/Calendar.tsx',
    'src/components/calendar/WeekGrid.tsx',
    'src/features/GlobalCalendarView.tsx',
  ]) {
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    assert.match(src, /sg-calendar/, `${file} 根节点应带 sg-calendar 统一字体上下文`);
  }
});
