import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * R12 依赖约束（Item 164 校准：旧 ObjectTable / objectTableModel 已删，DataViewTable 为唯一表格实现）：
 * - 唯一新增运行时依赖仍是 @tanstack/react-table（exact 版本 / MIT / headless），不引重型 DataGrid；
 * - 表格实现保留在 DataView 体系（DataViewTable + DataViewFieldCells），不回流旧表。
 */

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
const pkg = JSON.parse(read('package.json')) as {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

test('R12: 表格依赖仅 @tanstack/react-table（exact 8.21.3），不引重型 DataGrid / 样式库', () => {
  assert.equal(pkg.dependencies?.['@tanstack/react-table'], '8.21.3', '锁定 v8 精确版本');
  const allDeps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
  for (const forbidden of [
    'ag-grid-community',
    'ag-grid-react',
    '@mui/x-data-grid',
    '@mui/material',
    'react-data-grid',
    'antd',
    '@tanstack/react-query',
    '@tanstack/react-store',
  ]) {
    assert.ok(!allDeps.includes(forbidden), `不应引入 ${forbidden}`);
  }
  // 依赖说明（AGENTS.md）记录表格依赖例外范围与理由。
  const agents = read('AGENTS.md');
  assert.match(agents, /@tanstack\/react-table/, 'AGENTS.md 记录表格依赖例外');
});

test('R12（Item 164 校准）: 唯一表格实现为 DataViewTable（旧 ObjectTable 已删），无重型网格回流', () => {
  assert.equal(fs.existsSync(path.join(root, 'src/components/shared/ObjectTable.tsx')), false, '旧 ObjectTable 已删除');
  const dv = read('src/components/dataview/DataViewTable.tsx');
  assert.equal((dv.match(/<table\b/g) ?? []).length, 1, 'DataViewTable 单一 <table> 实现');
  assert.match(dv, /data-dataview-table-grid/);
  assert.match(dv, /data-dataview-row/);
  assert.match(dv, /getCellAlign/, '对齐单一出口 DataViewFieldCells.getCellAlign');
});
