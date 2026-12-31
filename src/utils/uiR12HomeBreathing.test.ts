import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  getComposerSuggestions,
  splitSuggestionSentence,
  suggestionAccentClass,
  type ComposerSuggestionIcon,
} from './composerSuggestions';

/**
 * R12 回归锁定（owner 第十一轮反馈：首页记录拥挤 + 快捷推荐过于普通）：
 *
 * A. 首页宽松度 —— 首页内容列 + composer 共用容器从 max-w-2xl（672px）放宽到
 *    max-w-4xl（896px），用宽度换高度（推荐单行 / 标题不截断）；布局铁律
 *    （一页不滚动、composer 是输入列 shrink-0 最后成员、事实区唯一内部滚动）不变。
 * B. 快捷推荐 —— 语义圆点颜色与平台日历对象色同源（单一色板），双色调文案拆分
 *    不改变按钮 textContent（head + tail === sentence）。
 */

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const home = read('src/features/home/HomeDigestPanel.tsx');
const app = read('src/App.tsx');

test('R12-A: 首页内容列放宽到 max-w-4xl（旧面板）；Item 142 记录页改为 §26.2 max-w-2xl 列（列宽在 RecordPage）', () => {
  assert.match(home, /max-w-4xl/, 'HomeDigestPanel 输入列必须用 max-w-4xl');
  assert.ok(!/max-w-2xl/.test(home), 'HomeDigestPanel 不得再出现 max-w-2xl');
  // Item 142（design.md §26.2）：旧 HomeDigestPanel 保留不引用；capture 分支改由 RecordPage 承担
  // （列宽 max-w-2xl 落在 RecordPage，App.tsx 仍不含 max-w-2xl 首页列）。
  const record = read('src/features/home/RecordPage.tsx');
  assert.match(record, /max-w-2xl/, 'RecordPage 内容列按 §26.2 使用 max-w-2xl（672）居中');
  assert.ok(!/max-w-2xl/.test(app), 'App.tsx 不再有 max-w-2xl 首页列（列宽收在 RecordPage）');
  // App.tsx 首页 capture 分支：main 保持 overflow-hidden（一页不滚动）；对齐交给 RecordPage（P0-4）
  assert.ok(app.includes("'items-center overflow-hidden'"), '首页 main 仍是 overflow-hidden（一页不滚动）');
  assert.ok(/hasFacts \? 'justify-start' : 'justify-center'/.test(home), '旧面板布局铁律不变（保留不引用）');
});

test('R12-A: 布局铁律不变 —— 空态居中 / 有事实顶排 / composer 是 shrink-0 最后成员 / 事实区唯一内部滚动', () => {
  assert.ok(/hasFacts \? 'justify-start' : 'justify-center'/.test(home), '空态居中、有事实顶排（D1）');
  assert.ok(/min-h-0 overflow-y-auto/.test(home), '事实区仍是唯一内部滚动容器（min-h-0 overflow-y-auto）');
  // composer（children）仍是列的最后成员且 shrink-0，不被 sticky / 补白替代
  const childrenIdx = home.indexOf('<div className="shrink-0">{children}</div>');
  assert.ok(childrenIdx > 0, 'children（输入列）仍包在 shrink-0 容器里');
  assert.ok(childrenIdx > home.indexOf('data-home-digest-facts'), 'shrink-0 输入列仍是列的最后成员');
  // 只查 className（头部注释里的「不 sticky」是契约说明，不算实现）
  assert.ok(!/className=[^\n]*\bsticky\b/.test(home), '不得改回 sticky');
  assert.ok(!/--sg-composer-space|pb-28/.test(home), '不得加回 pb-28 补白 / 旧变量');
});

test('R12-B: 语义圆点颜色与平台日历对象色同源（单一色板）', () => {
  const calendar = read('src/features/GlobalCalendarView.tsx');
  const accents = Array.from(calendar.matchAll(/accent: '([^']+)'/g)).map((m) => m[1]);
  assert.ok(accents.length >= 9, '读不到日历对象色板（SPEC_CALENDAR_VISUAL.accent）');
  const suggestionsSrc = read('src/utils/composerSuggestions.ts');
  const objColorAccents = accents.filter((a) => a !== 'text-ink-muted');
  for (const accent of objColorAccents) {
    assert.ok(suggestionsSrc.includes(`'${accent}'`), `推荐圆点缺少与日历对象色一致的色值：${accent}`);
  }
  // 无专属对象语义的动作回落弱化墨色（不抢焦点）
  for (const icon of ['check', 'convert', 'restore', 'archive', 'subtask', 'deadline'] as ComposerSuggestionIcon[]) {
    assert.equal(suggestionAccentClass(icon), 'text-ink-muted', `${icon} 语义色应回落 text-ink-muted`);
  }
  // 有对象语义的动作必须走对象色（不是回落色）
  for (const icon of ['todo', 'bill', 'note', 'idea', 'task', 'clip', 'media', 'contact', 'event'] as ComposerSuggestionIcon[]) {
    assert.notEqual(suggestionAccentClass(icon), 'text-ink-muted', `${icon} 应有专属对象色`);
  }
});

test('R12-B: 双色调文案拆分不改变按钮 textContent（head + tail === sentence）', () => {
  const scopes = [
    { kind: 'home' as const },
    { kind: 'type' as const, specUrn: 'urn:shiguang:object:todo:1' },
    { kind: 'type' as const, specUrn: 'urn:shiguang:object:bill:1' },
    { kind: 'type' as const, specUrn: 'urn:shiguang:object:note:1' },
    { kind: 'type' as const, specUrn: 'urn:shiguang:object:idea:1' },
    { kind: 'type' as const, specUrn: 'urn:shiguang:object:event:1' },
    { kind: 'type' as const, specUrn: 'urn:shiguang:object:contact:1' },
    { kind: 'type' as const, specUrn: 'urn:shiguang:object:custom:1' },
  ];
  for (const scope of scopes) {
    for (const item of getComposerSuggestions(scope)) {
      const { head, tail } = splitSuggestionSentence(item.sentence);
      assert.equal(head + tail, item.sentence, `拆分后文案必须与原句逐字符一致：${item.sentence}`);
      if (tail) {
        assert.ok(head.endsWith('：'), `有说明段时 head 必须止于全角冒号：${item.sentence}`);
      }
      assert.equal(head + tail, `${head}${tail}`);
    }
  }
  // 无冒号 / 冒号结尾（无说明段）：整句归 head，tail 为空
  assert.deepEqual(splitSuggestionSentence('新建任务'), { head: '新建任务', tail: '' });
  assert.deepEqual(splitSuggestionSentence('归档：'), { head: '归档：', tail: '' });
  assert.deepEqual(splitSuggestionSentence('记一笔账单：把这笔支出记下来'), {
    head: '记一笔账单：',
    tail: '把这笔支出记下来',
  });
});
