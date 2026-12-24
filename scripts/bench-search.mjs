/**
 * ADR-003 §4 性能验收基准（可重复运行，node 环境直接跑，不依赖浏览器）。
 *
 *   pnpm bench            # 或 npx tsx scripts/bench-search.mjs
 *   SCALE=5000 pnpm bench # 只跑某个规模（默认 1000 与 5000 都跑）
 *
 * 方法：用 @shiguang/core 的纯函数层（buildSearchDoc → buildDocTokenFields →
 * tokenPostingsForDoc → queryInvertedIndex → compareSearchResults）在内存 Map
 * 中精确复刻 IndexedDBRepository 的倒排索引布局与查询路径（同样的行结构、
 * 同样的 AND 交集 + 字段加权 + score/updated_at 排序 + 按 id 回表取文档），
 * 注入 N 条合成 ShiguangObject（6 类 spec 均匀分布 + 中英混合正文），测：
 *   - 纯英文词 / 中文 bigram / 多词 AND / 无命中 / includeHistory 查询耗时
 *   - 报告 p50 / p95；目标：1000 对象 p95 < 100ms，5000 对象 p95 < 300ms
 * 同时报告「旧路径基线」（全表扫描 + includes 子串匹配，等价于旧
 * repository.query 的算法层），以便对比。注意：内存 Map 不含 IndexedDB 的
 * structured-clone / 序列化开销，浏览器实测数值会略高于本基准（同一数量级）。
 */

import {
  SPEC_URNS,
  applyPhraseBonus,
  buildDocTokenFields,
  buildSearchDoc,
  compareSearchResults,
  extractCjkPhrases,
  queryInvertedIndex,
  searchDocMatches,
  tokenPostingsForDoc,
  tokenizeSearch,
} from '../packages/core/src/index.ts';

const SPEC_CYCLE = [
  SPEC_URNS.TODO,
  SPEC_URNS.NOTE,
  SPEC_URNS.MEDIA,
  SPEC_URNS.IDEA,
  SPEC_URNS.TASK,
  SPEC_URNS.CLIP,
];

const CJK_SENTENCES = [
  '把同步协议的检查点策略补齐，先写本地快照再整理增量包',
  '白板图里的检索架构需要拆成倒排索引和语义召回两个阶段',
  '每周整理一次拾光工作台的界面秩序与留白笔记',
  '音频转写完成后把要点合并进对应的笔记对象',
  '剪藏的正文太长，先提取摘要和关键句再入库',
  '灵感孵化出的笔记要带上待验证问题和下一步行动',
];

const EN_SENTENCES = [
  'protocol design notes for the inverted index layout',
  'keep the capture router thresholds stable while tuning search',
  'weekly review of the workspace layout and typography',
  'merge transcript highlights into the matching note object',
  'summarize long web clips before storing them',
  'validate the idea backlog and move ready items forward',
];

// Deterministic PRNG so every run measures the same dataset.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BASE_TIME = Date.parse('2026-01-01T00:00:00.000Z');
const isoAt = (i) => new Date(BASE_TIME + i * 60_000).toISOString();

function pick(arr, rnd) {
  return arr[Math.floor(rnd() * arr.length)];
}

function makeObject(i, rnd) {
  const specUrn = SPEC_CYCLE[i % SPEC_CYCLE.length];
  const cjk = pick(CJK_SENTENCES, rnd);
  const en = pick(EN_SENTENCES, rnd);
  // Controlled term distribution across the corpus:
  // 60% contain "protocol" in body; 30% contain 同步 in title; ~10% both;
  // 2% carry the rare token "quantum"; 5% keep an archived history text.
  const hasProtocol = rnd() < 0.6;
  const hasSync = rnd() < 0.3;
  const hasQuantum = rnd() < 0.02;
  const hasHistory = rnd() < 0.05;
  const title = `${hasSync ? '同步' : '记录'}任务 ${cjk.slice(0, 6)} sample ${i}`;
  const bodyParts = [
    cjk,
    en,
    hasProtocol ? 'protocol checkpoint layout for the retrieval pipeline' : 'routine maintenance',
    hasQuantum ? 'quantum ledger anomaly report' : '',
    `背景补充 ${cjk} note ${i} mixed 中英正文`,
  ].filter(Boolean);
  const base = {
    object_id: `obj_${String(i).padStart(6, '0')}`,
    spec_urn: specUrn,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [pick(['工作', 'arch', '生活', 'design'], rnd), pick(['同步内核', 'search'], rnd)],
    privacy: { local_only: false, allow_vector: true },
    field_locks: {},
    version_hlc: `000000000${i}-00000-devBench`,
    created_at: isoAt(i),
    updated_at: isoAt(i),
  };
  switch (specUrn) {
    case SPEC_URNS.TODO:
      return { ...base, payload: { title, status: 'open', priority: 'normal', notes: bodyParts.join(' ') } };
    case SPEC_URNS.NOTE:
      return { ...base, payload: { title, body_md: bodyParts.join('\n\n'), summary: cjk, category: 'bench' } };
    case SPEC_URNS.MEDIA:
      return { ...base, payload: { title, media_kind: 'photo', caption: bodyParts.join(' '), ocr_text: en } };
    case SPEC_URNS.IDEA:
      return { ...base, payload: { title, body: bodyParts.join(' '), trigger_context: cjk } };
    case SPEC_URNS.TASK:
      return { ...base, payload: { title, goal: bodyParts.join(' '), state: 'queued', summary: en } };
    default:
      return {
        ...base,
        payload: { title, source_url: `https://example.com/bench/${i}`, snapshot_md: bodyParts.join('\n'), site_name: 'bench' },
      };
  }
}

function buildDocs(n) {
  const rnd = mulberry32(0xabcdef03);
  const objects = [];
  for (let i = 0; i < n; i += 1) {
    const obj = makeObject(i, rnd);
    if (obj.payload && rnd() < 0.05) {
      // archived verbatim user input, only reachable with includeHistory
      objects.push({ obj, history: [{ raw_id: `raw_${i}`, text: 'archived 原始输入残留', captured_at: isoAt(i), replaced_at: isoAt(i) }] });
    } else {
      objects.push({ obj, history: undefined });
    }
  }
  return objects.map(({ obj, history }) => buildSearchDoc(obj, { history }));
}

/** Mirrors IndexedDBRepository's store layout exactly (rows + doc map). */
function buildIndex(docs) {
  const t0 = performance.now();
  const tokenRows = new Map();
  for (const doc of docs) {
    for (const [token, fields] of buildDocTokenFields(doc)) {
      const row = tokenRows.get(token) ?? { token, postings: [] };
      row.postings.push(...tokenPostingsForDoc(doc.spec_urn, doc.object_id, fields));
      tokenRows.set(token, row);
    }
  }
  const buildMs = performance.now() - t0;
  let postings = 0;
  for (const row of tokenRows.values()) postings += row.postings.length;
  return { tokenRows, buildMs, uniqueTokens: tokenRows.size, postings };
}

/** The new query path, 1:1 with repository.query's algorithm layer. */
function queryNew(tokenRows, docsById, term, includeHistory) {
  const tokens = tokenizeSearch(term);
  if (tokens.length === 0) return Array.from(docsById.values()).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  const rows = tokens.map((t) => tokenRows.get(t));
  const candidates = queryInvertedIndex(tokens, rows, { includeHistory });
  const results = [];
  for (const candidate of candidates) {
    const doc = docsById.get(candidate.object_id); // 回表取文档（IDB 点查的内存等价）
    if (!doc) continue;
    results.push({ ...doc, score: candidate.score, matched_fields: candidate.matched_fields });
  }
  applyPhraseBonus(results, extractCjkPhrases(term), { includeHistory });
  results.sort(compareSearchResults);
  return results;
}

/** The OLD query path (getAll + includes substring), as the baseline. */
function queryBaseline(docs, term, includeHistory) {
  return docs
    .filter((doc) => searchDocMatches(doc, term, { includeHistory }))
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

function percentile(samples, p) {
  const sorted = [...samples].sort((a, b) => a - b);
  const idx = Math.round((p / 100) * (sorted.length - 1));
  return sorted[idx];
}

function benchScenario(label, docsById, tokenRows, docs, term, includeHistory, rounds) {
  // warmup + sanity: report hit counts so the numbers are explainable
  const newHits = queryNew(tokenRows, docsById, term, includeHistory).length;
  const oldHits = queryBaseline(docs, term, includeHistory).length;
  for (let i = 0; i < 5; i += 1) {
    queryNew(tokenRows, docsById, term, includeHistory);
    queryBaseline(docs, term, includeHistory);
  }
  const newSamples = [];
  const oldSamples = [];
  for (let i = 0; i < rounds; i += 1) {
    let t0 = performance.now();
    queryNew(tokenRows, docsById, term, includeHistory);
    newSamples.push(performance.now() - t0);
    t0 = performance.now();
    queryBaseline(docs, term, includeHistory);
    oldSamples.push(performance.now() - t0);
  }
  return {
    label,
    term,
    includeHistory,
    newHits,
    oldHits,
    newP50: percentile(newSamples, 50),
    newP95: percentile(newSamples, 95),
    oldP50: percentile(oldSamples, 50),
    oldP95: percentile(oldSamples, 95),
  };
}

function fmtMs(ms) {
  return ms >= 100 ? ms.toFixed(1) : ms.toFixed(3);
}

async function runScale(n, rounds) {
  console.log(`\n=== 合成对象 N=${n}（6 类 spec 均匀 + 中英混合正文, rounds=${rounds}）===`);
  const docs = buildDocs(n);
  const docsById = new Map(docs.map((d) => [d.object_id, d]));
  const { tokenRows, buildMs, uniqueTokens, postings } = buildIndex(docs);
  console.log(
    `索引构建 ${fmtMs(buildMs)}ms | 唯一 token ${uniqueTokens} | postings ${postings} | 平均 ${fmtMs(buildMs / n)}ms/文档`
  );

  const scenarios = [
    ['纯英文词', 'protocol', false],
    ['中文 bigram', '同步', false],
    ['多词 AND', 'protocol 同步', false],
    ['无命中', 'zzqxv9', false],
    ['includeHistory', '原始', true],
    ['中文整词短语', '同步协议的检查点', false],
  ];
  const rows = scenarios.map(([label, term, includeHistory]) =>
    benchScenario(label, docsById, tokenRows, docs, term, includeHistory, rounds)
  );

  console.table(
    rows.map((r) => ({
      场景: r.label,
      新路径命中: r.newHits,
      新p50: `${fmtMs(r.newP50)}ms`,
      新p95: `${fmtMs(r.newP95)}ms`,
      旧路径命中: r.oldHits,
      旧p50: `${fmtMs(r.oldP50)}ms`,
      旧p95: `${fmtMs(r.oldP95)}ms`,
    }))
  );

  const worst = Math.max(...rows.map((r) => r.newP95));
  const target = n === 1000 ? 100 : 300;
  const verdict = worst < target ? '✅ 达标' : '❌ 未达标';
  console.log(`目标：N=${n} 所有场景 p95 < ${target}ms → 最差 p95=${fmtMs(worst)}ms ${verdict}`);
  return { n, rows, worst, target, pass: worst < target };
}

async function main() {
  const rounds = Number(process.env.ROUNDS ?? 30);
  const scaleArg = process.env.SCALE ? [Number(process.env.SCALE)] : [1000, 5000];
  const results = [];
  for (const n of scaleArg) {
    results.push(await runScale(n, rounds));
  }
  console.log('\n说明：本基准在 node/tsx 下复刻 IndexedDBRepository 的纯算法层（同样的');
  console.log('倒排行结构与查询路径），不含浏览器 IndexedDB 的 structured-clone 开销；');
  console.log('浏览器实测应为同数量级、略高于表中数字。旧路径基线 = 全表扫描 + includes。');
  const allPass = results.every((r) => r.pass);
  console.log(allPass ? '\n全部规模达标 ✅' : '\n存在未达标规模 ❌');
  process.exitCode = allPass ? 0 : 1;
}

await main();
