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
  // Item 117：design.md v1.1 §2.1 + Owner 落库校准（顺序固定，不再追加 Hiragino / Noto）。
  const sans = /--font-sans:\s*([^;]+);/.exec(css)?.[1]?.trim() ?? '';
  assert.equal(
    sans,
    'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif'
  );
  assert.ok(!/Hiragino|Noto Sans/i.test(css), '旧字体栈残留（Hiragino / Noto）已移除');
  // Item 122（design.md v2.0 §2.1）：等宽栈并入 Linear 的 ui-monospace / Menlo。
  assert.match(
    css,
    /--font-mono:\s*"SFMono-Regular", ui-monospace, Consolas, "Liberation Mono", Menlo, monospace;/
  );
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

test('R13+: 输入框 / 内容 / 历史 / 设置 / 元数据 全部走语义字号阶梯，无 text-xs/sm/base 裸字号', () => {
  const surfaces = [
    'src/features/SearchView.tsx',
    'src/features/CaptureComposer.tsx',
    'src/features/ObjectFormModal.tsx',
    'src/components/SchemaFieldEditor.tsx',
    'src/features/HistoryView.tsx',
    'src/features/SettingsView.tsx',
    'src/features/settings/SemanticIndexPanel.tsx',
    'src/features/settings/ExternalServicesPanel.tsx',
    'src/features/NoteBodyPanel.tsx',
    'src/components/ObjectMetaPanel.tsx',
    'src/components/NotePropertiesEditor.tsx',
    'src/components/idea/IdeaDetailView.tsx',
    'src/features/ObjectWorkspace.tsx',
  ];
  for (const file of surfaces) {
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    assert.ok(
      !/className="[^"]*\btext-(xs|sm|base|lg|xl|2xl)\b/.test(src),
      `${file} 不得使用 Tailwind 裸字号（用 text-meta/body/title/strong/reading/section/display/hero）`
    );
  }
});

test('R13+: Markdown 内容源码编辑器与笔记正文源码同档（等宽 + 14/24 阅读正文档，不用 11/12px 元信息档）', () => {
  const field = fs.readFileSync(path.join(root, 'src/components/SchemaFieldEditor.tsx'), 'utf8');
  assert.match(field, /const markdownInputClass =[\s\S]*?font-mono text-reading/, 'markdown 字段用 reading 档（14/24）');
  assert.ok(!/field\.kind === 'markdown' \? 'font-mono text-meta'/.test(field), 'markdown 内容不得回退 12px 元信息档');
  assert.match(field, /field\.kind === 'markdown'\s*\? markdownInputClass/, 'markdown textarea 走 markdownInputClass');
  const body = fs.readFileSync(path.join(root, 'src/features/NoteBodyPanel.tsx'), 'utf8');
  assert.match(body, /font-mono text-reading/, '笔记源码编辑器保持同档');
});

test('Item 105: 新建对象弹窗 / 表单字段输入统一 body 14/24 档（不再另起大号档）', () => {
  const modal = fs.readFileSync(path.join(root, 'src/features/ObjectFormModal.tsx'), 'utf8');
  assert.match(
    modal,
    /data-object-form-ai-input[\s\S]{0,220}text-body text-ink/,
    'AI 指令输入与表单同一档（body 14/24）'
  );
  assert.match(
    modal,
    /placeholder="例如：工作[\s\S]{0,180}text-body text-ink/,
    '标签输入与表单同一档（body 14/24）'
  );
  const schema = fs.readFileSync(path.join(root, 'src/components/SchemaFieldEditor.tsx'), 'utf8');
  assert.match(schema, /const inputClass =[\s\S]{0,80}text-body text-ink/, '表单字段输入 body 14/24');
});
