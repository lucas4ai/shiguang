/**
 * Item 147 验收基线 · 一键运行 5 份 verify-v3-*.mjs（每个独立端口 + 隔离数据目录）。
 *
 * 用法：
 *   pnpm build
 *   node scripts/acceptance/run-all.mjs                 # 红灯基线：全部 --fail-baseline（只报告，不非零）
 *   node scripts/acceptance/run-all.mjs --strict        # 不传 --fail-baseline：有失败即非零退出（验收通过标准）
 *   node scripts/acceptance/run-all.mjs --only viewset,fields
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] ?? fallback : fallback;
};
const strict = args.includes('--strict');
const only = arg('--only', '');
const keys = ['viewset', 'fields', 'group', 'align', 'typography'];
const selected = only ? keys.filter((k) => only.split(',').map((s) => s.trim()).includes(k)) : keys;
const root = process.cwd();
const baseOut = path.resolve(arg('--out', 'docs/design/ui-item147-baseline-shots'));

const results = [];
for (const key of selected) {
  const outDir = path.join(baseOut, key);
  const script = `scripts/verify-v3-${key}-cdp.mjs`;
  const cli = ['node', [script, '--out', outDir, ...(strict ? [] : ['--fail-baseline'])]];
  console.log(`\n══════ ${script} ══════`);
  const started = Date.now();
  const res = spawnSync(process.execPath, [script, '--out', outDir, ...(strict ? [] : ['--fail-baseline'])], {
    cwd: root,
    stdio: 'inherit',
  });
  const metricsPath = path.join(outDir, 'metrics.json');
  let summary = null;
  try {
    if (fs.existsSync(metricsPath)) summary = JSON.parse(fs.readFileSync(metricsPath, 'utf8')).summary;
  } catch {
    /* ignore */
  }
  results.push({ key, script: cli.join(' '), exit: res.status, durationMs: Date.now() - started, summary });
}

const aggregate = {
  generatedAt: new Date().toISOString(),
  mode: strict ? 'strict' : 'fail-baseline',
  total: results.reduce((s, r) => s + (r.summary?.total ?? 0), 0),
  pass: results.reduce((s, r) => s + (r.summary?.pass ?? 0), 0),
  fail: results.reduce((s, r) => s + (r.summary?.fail ?? 0), 0),
  scripts: results,
};
fs.writeFileSync(path.join(baseOut, 'summary.json'), JSON.stringify(aggregate, null, 2));
console.log('\n══════ SUMMARY ══════');
for (const r of results) {
  console.log(`${r.key}: pass=${r.summary?.pass ?? '?'} fail=${r.summary?.fail ?? '?'} exit=${r.exit} (${Math.round(r.durationMs / 1000)}s)`);
}
console.log(`TOTAL: pass=${aggregate.pass} fail=${aggregate.fail} → ${path.relative(root, path.join(baseOut, 'summary.json'))}`);
process.exitCode = strict && aggregate.fail > 0 ? 1 : 0;
