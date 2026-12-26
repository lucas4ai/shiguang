/**
 * 由 run-output-release/<module>.json 生成 docs/qa/release-test-report-v1.md。
 * 用法：node docs/qa/scripts/verify/report.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..', '..', '..');
const EVID = path.join(ROOT, 'docs', 'qa', 'run-output-release');

const MODULES = [
  { key: 'A', title: 'A. 对象 CRUD 与 schema（9 内置 + 1 自定义）' },
  { key: 'B', title: 'B. 输入管线（文字分流 / 时间语义 / 附件 / 剪藏）' },
  { key: 'C', title: 'C. 检索与问答' },
  { key: 'D', title: 'D. Agent 执行' },
  { key: 'E', title: 'E. 确定性命令、撤销、每日结算、到点提醒' },
  { key: 'F', title: 'F. 基础设施（raw / batch / If-Match / 漂移自愈 / S3）' },
  { key: 'G', title: 'G. UI 冒烟（真实 Chromium）' },
];
const MARK = { PASS: '✅', WARN: '⚠️', FAIL: '❌', SKIP: '⏭️' };
const cell = (s, max = 170) => {
  const t = String(s ?? '').replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
};

const rowsByModule = {};
const totals = { PASS: 0, WARN: 0, FAIL: 0, SKIP: 0 };
let allRows = [];
for (const m of MODULES) {
  const file = path.join(EVID, `${m.key}.json`);
  const rows = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
  rows.sort((a, b) => {
    const na = Number((a.id.match(/-(\d+)/) ?? [])[1] ?? 99);
    const nb = Number((b.id.match(/-(\d+)/) ?? [])[1] ?? 99);
    return a.id.split('-')[0].localeCompare(b.id.split('-')[0]) || a.id.localeCompare(b.id) || na - nb;
  });
  rowsByModule[m.key] = rows;
  allRows = allRows.concat(rows);
  for (const r of rows) totals[r.verdict] = (totals[r.verdict] ?? 0) + 1;
}

const total = allRows.length;
const passRate = total ? (((totals.PASS + totals.WARN * 0.5) / total) * 100).toFixed(1) : '0';

let md = '';
const L = (s = '') => { md += s + '\n'; };

L('# 拾光 功能验证报告（2026-12-26）');
L();
L('- 基线：main `9dc003e`（F-01~F-06 已修）；本 worktree 只读验证，未改业务代码。');
L('- 验证实例：`http://127.0.0.1:3200`（`node scripts/run-verify.mjs`，独立 `SHIGUANG_DATA_DIR=<worktree>/.qa-verify-data-3200`）。');
L('  - 说明：任务约定的 3100 端口已被另一 checkout（`E:\\Project\\OPC\\shiguang` 的 `server.ts`）占用，为不干扰它改用 **3200**；3000（主工作区）全程未触碰。');
L('- AI 端点：服务端默认 `llm-api.fuxinsoft.cn · glm-5.x-fx`（真实调用，零 mock）；本地 embedding（7860）/ ASR（8000）未启动。');
L('- 原始证据：`docs/qa/run-output-release/<case-id>.json`（HTTP 响应 JSON、请求文本、写入前后快照），截图在 `docs/qa/run-output-release/shots/`。');
L('- 复跑方式：`node scripts/run-verify.mjs` 起实例后，`npx tsx --tsconfig docs/qa/scripts/tsconfig.json docs/qa/scripts/verify/<A|B|C|D|E|F|G>.ts [caseId…]`；汇编：`node docs/qa/scripts/verify/report.mjs`。');
L();
L(`## 总览`);
L();
L(`| 指标 | 数值 |`);
L(`| --- | --- |`);
L(`| 总 case 数 | **${total}** |`);
L(`| ✅ 通过 | ${totals.PASS} |`);
L(`| ⚠️ 警告（可用但有偏差） | ${totals.WARN} |`);
L(`| ❌ 失败 | ${totals.FAIL} |`);
L(`| ⏭️ 跳过 | ${totals.SKIP} |`);
L(`| 通过率（✅ 计 1、⚠️ 计 0.5） | **${passRate}%** |`);
L();
L('| 模块 | ✅ | ⚠️ | ❌ | ⏭️ | 小计 |');
L('| --- | --- | --- | --- | --- | --- |');
for (const m of MODULES) {
  const rows = rowsByModule[m.key];
  const t = { PASS: 0, WARN: 0, FAIL: 0, SKIP: 0 };
  for (const r of rows) t[r.verdict] += 1;
  L(`| ${m.title} | ${t.PASS} | ${t.WARN} | ${t.FAIL} | ${t.SKIP} | ${rows.length} |`);
}
L();
L('> AI 端点健康度：全程**未触发中止条件**（无「连续 3 次 5xx/429/超时」）；但端点间歇抖动明显 ——');
L('> A 阶段 27 次 triage 中约 4 次返回「HTTP 200 + 空 content（items=[] 且无 answer）」，另有多次 503/429，均已由脚本重试（≤2 次）恢复；');
L('> 唯一不可恢复的是视觉（image content type）上游 400（见 B-attach-image-1）。');
L();

// 失败与警告
const fails = allRows.filter((r) => r.verdict === 'FAIL');
const warns = allRows.filter((r) => r.verdict === 'WARN');
const skips = allRows.filter((r) => r.verdict === 'SKIP');
L('## 失败清单（含根因初判）');
L();
if (fails.length === 0) L('（无）');
for (const r of fails) {
  L(`### ❌ ${r.id} — ${r.title}`);
  L(`- 输入：${r.input}`);
  L(`- 预期：${r.expected}`);
  L(`- 实际：${r.actual}`);
  if (r.note) L(`- 备注：${r.note}`);
  L(`- 证据：\`docs/qa/run-output-release/${r.evidence}\``);
  L();
}
L('根因初判（按影响排序）：');
L();
L('1. **视觉识别链路在当前部署不可用（B-attach-image-1）**：服务端按 `AI_CHAT_VISION=true` 发送 `image_url` 内容，网关直接 400：`messages.content.type only support [\'text\']`；服务端把上游 400 映射为 `invalid_request` 返回前端（不是 502 `upstream_error`），用户既拿不到识别结果也拿不到规范错误码。根因在部署侧模型/网关不支持视觉，服务端错误映射也偏离契约（400 vs 502）。');
L('2. **上游偶发「200 + 空 content」无兜底（A-note-1/A-bill-1/A-media-1 首轮表现）**：`/api/ai/triage` 返回 200、`items=[]`、`answer=null`，客户端（App）无降级提示；本次重试后恢复，属上游稳定性问题，但服务端未把「空输出」当错误处理，建议记为 `upstream_error` 或至少给出 correction。');
L();
L('## 警告清单');
L();
for (const r of warns) {
  L(`- **⚠️ ${r.id} ${r.title}**：${r.actual}${r.note ? `（${r.note}）` : ''} — 证据 \`${r.evidence}\`。`);
}
L();
L('补充观察（非 case 失败，但值得修复阶段看一眼）：');
L();
L('- **自定义对象被注入内置默认字段（A-custom-2）**：通用 triage 输出 `{"title","author","rating"}` 之外还带上 `status/priority/started_at/due_at/reminder_at/notes`（glm 按内置 todo 默认值补全）；客户端 `validateObjectPayload` 对未知 spec 走宽松放行，不做 schema 裁剪，脏字段会落库进 payload。');
L('- **只读红线答复会复述完整卡号（D-agent-4）**：steps 为空、零写入都正确，但 answer 引用了候选 note 里的完整卡号（ADR-011 只要求不给 citations 指向敏感字段，未禁止复述；真实卡号场景有泄露风险）。');
L('- **对象解答引用缺失（C-qa-1）**：对象作用域问「还有几天到期」，answer 正文正确（145/到期日等），但 `answer` 返回的是纯字符串（无 `citations`），未按 ADR-011 契约给出来源字段。');
L('- **`GET /api/repo/raw-entries` 对缺字段行不健壮（观察）**：验证中一条 RawEntry 漏写 `captured_at`（按契约写接口只做主键形状校验）后，整个列表接口返回 502 `internal_error`（`Cannot read properties of undefined (reading \'localeCompare\')`，`engine.ts:584`）。建议列表排序前做空值兜底或在写入口校验 RawEntry 形状。');
L('- **批量命令「把所有未付账单标记为已付」在没有任何未付账单时落到 AI**：`handleBillTypeCommand` 的 `targets.length === 0` 直接 `return { handled: false }`，随后走 triage（端点抖动时弹 503 error toast）。建议无目标时返回「没有未付账单」的提示句。');
L('- **规则库条数文档漂移**：`docs/adr/004` / 旧测试方案写「8 条内置规则」，代码已是 10 条（ADR-006 复合规则并入）。设置页 10 条为当前正确值。');
L();
L('## 跳过清单（原因）');
L();
for (const r of skips) {
  L(`- **⏭️ ${r.id} ${r.title}**：${r.actual}${r.note ? `（${r.note}）` : ''}`);
}
L();
L('- 另有 2 项在浏览器 E2E 之外的覆盖边界：1) 语义召回（7860 关闭，RRF 融合未能实测）；2) 音频转写（8000 隧道未起，`/api/ai/transcribe` 实测 502「无法连接语音端点」）。');
L();

// 分模块 case 表
for (const m of MODULES) {
  const rows = rowsByModule[m.key];
  L(`## ${m.title}`);
  L();
  L('| 编号 | 输入 | 预期 | 实际 | 结论 |');
  L('| --- | --- | --- | --- | --- |');
  for (const r of rows) {
    L(`| \`${r.id}\`<br>${cell(r.title, 40)} | ${cell(r.input, 110)} | ${cell(r.expected, 130)} | ${cell(r.actual, 190)} | ${MARK[r.verdict] ?? r.verdict} |`);
  }
  const t = { PASS: 0, WARN: 0, FAIL: 0, SKIP: 0 };
  for (const r of rows) t[r.verdict] += 1;
  L();
  L(`**小计**：${rows.length} 例 — 通过 ${t.PASS} / 警告 ${t.WARN} / 失败 ${t.FAIL} / 跳过 ${t.SKIP}`);
  L();
}

L('## 矩阵覆盖对照');
L();
L('| 矩阵条目 | 对应 case | 结论 |');
L('| --- | --- | --- |');
L('| A 9 内置对象：triage 新建 / 详情编辑 / patch / 软删+恢复 / 转类型两段式 | `A-<spec>-1..5` ×9（todo/note/event/contact/bill/idea/task/clip/media） | 全部 ✅ |');
L('| A 自定义对象：注册 → 通用 triage 创建 → 字段校验 | `A-custom-1`、`A-custom-2` | ✅ / ⚠️（schema 外字段注入） |');
L('| B 文字分流 9 类 | `B-dispatch-*` ×9 | 全部 ✅ |');
L('| B 时间语义：口语时段表 / 明确钟点 / 提醒=开始前 1h / 账单 date-only | `B-time-1..4` | 全部 ✅ |');
L('| B 附件：图片 / 音频 / 文档 | `B-attach-image-1` / `B-attach-audio-1` / `B-attach-doc-1` | ❌（网关不支持视觉）/ ⏭️（ASR 未起）/ ✅ |');
L('| B 剪藏：抓取 + HTML 存档 + 重新抓取 | `B-clip-1`、`B-clip-2` | ✅ |');
L('| C 倒排：标题/标签/正文命中、权重排序、CJK bigram、includeHistory | `C-search-1..6` | 全部 ✅ |');
L('| C 语义召回（7860 实验开关） | `C-semantic-1` | ⏭️（7860 不可用） |');
L('| C 对象作用域问答 + citations 白名单 | `C-qa-1` | ⚠️（正文正确，citations 为空） |');
L('| C 整理类请求（answer 带来源、零写入） | `C-qa-2` | ✅（208 合计正确、citations 2 条保留、items=0） |');
L('| D 复合意图（create_object + set_relation + temp_id） | `D-agent-1` | ✅ |');
L('| D 观察回路（两轮 + observations 回传/去重） | `D-agent-2` | ✅（3 轮、5 步、observations 形状合法；去重规则未触发） |');
L('| D 受控联网（原文含 URL 放行 / 不含拒绝） | `D-agent-3a`、`D-agent-3b` | ✅ |');
L('| D 只读红线（只 answer 零写入） | `D-agent-4` | ✅（附注：answer 复述了卡号） |');
L('| D 长任务对象化（task + 状态机 + logs/artifacts） | `D-agent-5` | ✅ |');
L('| E 详情页/类型页确定性命令（改金额/已付/置顶/追加正文/标签/提醒/转待办） | `E-cmd-*` ×6 | 全部 ✅ |');
L('| E Toast 30s 拒绝 → 整批撤销 → 数据恢复（浏览器实测） | `G-undo-1`（浏览器）+ `E-undo-1`（快照级） | ✅ |');
L('| E 每日结算（过期 event→done+reviewed_at；bill 永不自动 paid；幂等；可撤销） | `E-sweep-1`、`E-sweep-2` | ✅ |');
L('| E 到点提醒（toast + ActivityLog + ack 幂等 + bill 09:00 派生） | `E-reminder-1`、`E-reminder-2`、`G-reminder-1` | ✅ |');
L('| F raw 附件（5MB 成功 / 25.5MB 413） | `F-raw-1`、`F-raw-2` | ✅ |');
L('| F batch（500 上限 / per-op 错误隔离） | `F-batch-1`、`F-batch-2` | ✅ |');
L('| F If-Match 409 → 合并重试 | `F-ifmatch-1` | ✅ |');
L('| F 漂移自愈（删索引文件重启） | `F-drift-1` | ✅ |');
L('| F S3 往返（it-test/ 前缀，测完 purge） | `F-s3-1` | ✅ |');
L('| G 9 对象专属视图 / 搜索页 / 历史页 / 设置页 / Toast 模板 / composer 恒定 | `G-type-views`、`G-detail-1`、`G-home-1`、`G-search-1`、`G-history-1`、`G-settings-1`、`G-toast-1`、`G-composer-1` | 全部 ✅ |');
L();
L('> 说明：`B-attach-doc-1` 验证的是「文档正文注入 → answer 引用真实内容」；该 case 未注入候选对象，因此没有 citations 属契约预期（citations 在有候选/当前对象时生效，见 `C-qa-2` 已实测保留 2 条引用）。');
L();
L('## 环境与复现说明');
L();
L('- 验证实例：`node scripts/run-verify.mjs`（PORT 默认 3200；`--fresh` 清数据；`QA_OVERRIDE_*` 可覆盖任意 env，用于 S3 往返）。');
L('- 脚本：`docs/qa/scripts/verify/{harness,httpCtx,A,B,C,D,E,F,G}.ts`（G 用 puppeteer-core + 本机 Chromium 1255）。');
L('- 证据文件命名：`docs/qa/run-output-release/<case-id>.json`；每个模块另存 `A.json…G.json` 汇总（含 verdict/actual/raw）。');
L('- 数据目录 `.qa-verify-data-3200` 为临时目录（验证完可删），未触碰 `~/.shiguang/data` 与 3000 端口实例。');
L('- 说明：G 模块在真实浏览器里还实测了「Toast 30s 拒绝 → 整批撤销 → 数据恢复」，记为 `G-undo-1`（对应 E 矩阵的浏览器实测项）；E 模块里的 `E-undo-1` 是同一语义的 HTTP/快照级验证。');
L();

fs.writeFileSync(path.join(ROOT, 'docs', 'qa', 'release-test-report-v1.md'), md);
console.log('written', path.join(ROOT, 'docs', 'qa', 'release-test-report-v1.md'), 'cases', total, JSON.stringify(totals));
