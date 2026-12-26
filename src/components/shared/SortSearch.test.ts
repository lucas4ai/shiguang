import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterByQuery,
  shouldClearSearchOnEscape,
  shouldFocusSearchOnSlash,
} from './SearchInput';
import { getSortStorageKey, readSortValue, type SortOption } from './SortSelect';

test('shouldFocusSearchOnSlash: 只有裸 `/` 且非合成期才接管', () => {
  assert.equal(shouldFocusSearchOnSlash({ key: '/' }), true);
  assert.equal(shouldFocusSearchOnSlash({ key: '/', shiftKey: true }), false); // `?` 归帮助
  assert.equal(shouldFocusSearchOnSlash({ key: '/', metaKey: true }), false);
  assert.equal(shouldFocusSearchOnSlash({ key: '/', ctrlKey: true }), false);
  assert.equal(shouldFocusSearchOnSlash({ key: '/', altKey: true }), false);
  assert.equal(shouldFocusSearchOnSlash({ key: '/', isComposing: true }), false);
  assert.equal(shouldFocusSearchOnSlash({ key: '/', keyCode: 229 }), false);
  assert.equal(shouldFocusSearchOnSlash({ key: 'a' }), false);
});

test('shouldClearSearchOnEscape: 有查询且非合成期的 Esc 才清空', () => {
  assert.equal(shouldClearSearchOnEscape({ key: 'Escape' }, 'abc'), true);
  assert.equal(shouldClearSearchOnEscape({ key: 'Escape' }, ''), false);
  assert.equal(shouldClearSearchOnEscape({ key: 'Escape', isComposing: true }, 'abc'), false);
  assert.equal(shouldClearSearchOnEscape({ key: 'Escape', keyCode: 229 }, 'abc'), false);
  assert.equal(shouldClearSearchOnEscape({ key: 'Enter' }, 'abc'), false);
});

test('filterByQuery: 忽略大小写子串命中，空查询原样返回', () => {
  const items = [{ t: '房租 3000' }, { t: 'Meeting Notes' }, { t: '买牛奶' }];
  assert.equal(filterByQuery(items, '', (i) => i.t), items);
  assert.equal(filterByQuery(items, '房租', (i) => i.t).length, 1);
  assert.equal(filterByQuery(items, 'meeting', (i) => i.t).length, 1);
  assert.equal(filterByQuery(items, 'MEETING', (i) => i.t).length, 1);
  assert.equal(filterByQuery(items, '不存在', (i) => i.t).length, 0);
  assert.equal(filterByQuery(items, '  ', (i) => i.t), items);
});

test('SortSelect: 键统一 shiguang_sort_<specUrn>；readSortValue 校验并回退首项', () => {
  assert.equal(getSortStorageKey('urn:shiguang:object:todo:1'), 'shiguang_sort_urn:shiguang:object:todo:1');

  const options: ReadonlyArray<SortOption<'a' | 'b'>> = [
    { value: 'a', label: '甲' },
    { value: 'b', label: '乙' },
  ];
  // 无存储（SSR / 干净环境）→ 首项
  assert.equal(readSortValue(options), 'a');
});
