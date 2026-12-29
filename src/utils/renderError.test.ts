import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describeRenderError } from './renderError';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

test('describeRenderError: Error / string / 类 Error 对象都能折成可读摘要', () => {
  assert.equal(describeRenderError(new Error('Cannot read properties of undefined')).detail, 'Cannot read properties of undefined');
  assert.equal(describeRenderError('boom').detail, 'boom');
  assert.equal(describeRenderError({ message: 'bad' }).detail, 'bad');
  assert.equal(describeRenderError(null).detail, '未知错误（无错误信息）');
  // 空白折叠 + 截断
  assert.equal(describeRenderError(new Error('a\n  b')).detail, 'a b');
  const long = describeRenderError(new Error('x'.repeat(600))).detail;
  assert.ok(long.length <= 240, 'detail 需截断到 240 字符以内');
  assert.ok(long.endsWith('…'));
  assert.equal(describeRenderError(new Error('x')).title, '页面渲染出了点问题');
});

test('main.tsx 顶层挂载 AppErrorBoundary（线上整屏黑屏回归）', () => {
  const main = read('src/main.tsx');
  assert.match(main, /import \{ AppErrorBoundary \} from '\.\/components\/shared\/AppErrorBoundary/);
  assert.match(main, /<AppErrorBoundary>[\s\S]*?<App \/>[\s\S]*?<\/AppErrorBoundary>/);
  const boundary = read('src/components/shared/AppErrorBoundary.tsx');
  assert.match(boundary, /static getDerivedStateFromError/);
  assert.match(boundary, /componentDidCatch/);
  // 兜底页自带 canvas/ink 语义色（亮暗主题都可见）+ 重新加载入口，不能是纯黑/透明
  assert.match(boundary, /data-app-error-boundary/);
  assert.match(boundary, /bg-canvas[\s\S]*?text-ink/);
  assert.match(boundary, /data-app-error-reload/);
});
