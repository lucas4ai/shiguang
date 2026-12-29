import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  buildMermaidConfig,
  createRenderIdFactory,
  createSerialQueue,
  formatMermaidError,
  MERMAID_DARK_CLASS,
  resolveMermaidTheme,
} from './mermaidDiagram';

test('resolveMermaidTheme maps the root dark class to a diagram theme', () => {
  assert.equal(MERMAID_DARK_CLASS, 'dark');
  assert.equal(resolveMermaidTheme(true), 'dark');
  assert.equal(resolveMermaidTheme(false), 'light');
});

test('buildMermaidConfig is safe, lazy and readable in both themes', () => {
  const light = buildMermaidConfig('light');
  const dark = buildMermaidConfig('dark');

  for (const config of [light, dark]) {
    assert.equal(config.startOnLoad, false, 'never auto-scan the whole document');
    assert.equal(config.securityLevel, 'strict', 'untrusted note content must stay sanitized');
    assert.equal(config.theme, 'base', 'base + explicit variables, not a built-in theme guess');
    assert.equal(config.fontFamily, 'inherit');
    // 窄屏（iPhone 390px）压到 100% 宽会让标签缩到 ~6px 看不清；
    // 保留自然尺寸，由 MermaidBlock 的横向滚动容器接管。
    assert.equal(config.flowchart?.useMaxWidth, false);
  }

  assert.equal(light.darkMode, false);
  assert.equal(dark.darkMode, true);

  // 浅色：深色字 + 浅色底；暗色：浅色字 + 深色底。任何一边掉反了都会看不清。
  const lightVars = light.themeVariables as Record<string, string>;
  const darkVars = dark.themeVariables as Record<string, string>;
  assert.equal(lightVars.primaryTextColor, '#1f2933');
  assert.equal(lightVars.background, '#ffffff');
  assert.equal(darkVars.primaryTextColor, '#e8eef0');
  assert.equal(darkVars.background, '#0f1518');
  assert.notDeepEqual(lightVars, darkVars, 'theme switch must actually change the palette');
});

test('createSerialQueue runs mermaid renders strictly one after another', async () => {
  const enqueue = createSerialQueue();
  const events: string[] = [];
  let active = 0;
  let maxActive = 0;

  const track = (name: string, delayMs: number) => async () => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    events.push(`start:${name}`);
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    events.push(`end:${name}`);
    active -= 1;
    return name;
  };

  // 故意让第一个任务最慢：如果并发执行，events 里会出现交错的 start/end。
  const results = await Promise.all([
    enqueue(track('a', 25)),
    enqueue(track('b', 5)),
    enqueue(track('c', 1)),
  ]);

  assert.deepEqual(results, ['a', 'b', 'c']);
  assert.equal(maxActive, 1, 'mermaid global state must never see two concurrent renders');
  assert.deepEqual(events, ['start:a', 'end:a', 'start:b', 'end:b', 'start:c', 'end:c']);
});

test('createSerialQueue keeps going after a failed task and rethrows its error', async () => {
  const enqueue = createSerialQueue();
  const events: string[] = [];

  const failed = enqueue(async () => {
    events.push('fail:run');
    throw new Error('Lexical error on line 1');
  });
  const next = enqueue(async () => {
    events.push('next:run');
    return 'ok';
  });

  await assert.rejects(failed, /Lexical error/);
  assert.equal(await next, 'ok');
  assert.deepEqual(events, ['fail:run', 'next:run']);
});

test('createRenderIdFactory never repeats a render id', () => {
  const first = createRenderIdFactory();
  const second = createRenderIdFactory();
  const ids = [first(), first(), first(), second(), second()];
  assert.equal(new Set(ids).size, ids.length, 'duplicate ids clash in mermaid temp DOM');
  for (const id of ids) {
    assert.match(id, /^mmd_[a-z0-9]+_\d+$/, 'mermaid needs a simple, letter-prefixed id');
  }
});

test('formatMermaidError keeps mermaid wording and falls back for unknown throws', () => {
  assert.equal(formatMermaidError(new Error('A is not a function')), 'A is not a function');
  assert.equal(formatMermaidError('  Lexical error  '), 'Lexical error');
  assert.equal(formatMermaidError(new Error('')), '流程图渲染失败');
  assert.equal(formatMermaidError(undefined), '流程图渲染失败');
  assert.equal(formatMermaidError({ unexpected: true }), '流程图渲染失败');
});

test('vite build keeps mermaid in its own non-size-split chunk', () => {
  // 回归守卫：生产构建曾用全局 maxSize 把 mermaid.core 内部互相循环 import 的模块
  // 切成多个 chunk，模块顶层的 getConfig() 在依赖求值前被调用，于是线上（Safari /
  // Chrome 都一样）抛 “A is not a function”。修复依赖这条分组配置，别删。
  const configPath = fileURLToPath(new URL('../../vite.config.ts', import.meta.url));
  const source = fs.readFileSync(configPath, 'utf8');
  const groupMatch = source.match(/name:\s*'vendor-mermaid'[\s\S]*?\}/);
  assert.ok(groupMatch, 'vite.config.ts must define the vendor-mermaid code-splitting group');
  const group = groupMatch[0];
  assert.ok(
    group.includes('node_modules[\\\\/]mermaid[\\\\/]'),
    'the group must match every module under node_modules/mermaid'
  );
  assert.match(group, /maxSize:\s*Infinity/, 'mermaid must not be split by the global maxSize');
  assert.match(group, /includeDependenciesRecursively:\s*false/);
});
