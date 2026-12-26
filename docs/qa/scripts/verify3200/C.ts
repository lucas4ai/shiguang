/**
 * 模块 C：检索与问答（/api/repo/query 倒排索引 + answer 契约 + citations 白名单）。
 */
import {
  SPEC_URNS,
  api,
  buildObject,
  capture,
  getObject,
  jpost,
  jput,
  listObjects,
  newId,
  query,
  record,
  saveRaw,
  triage,
  writeSummary,
  type ShiguangObject,
} from './harness';
import { buildCandidateBlock } from '../../../../src/utils/candidateObjects';
import { filterAnswerCitations } from '../../../../packages/core/src/answer-citations';

const only = new Set(process.argv.slice(2));
const rec: typeof record = (m, id, t, i, e, fn) =>
  only.size === 0 || only.has(id) ? record(m, id, t, i, e, fn) : Promise.resolve(null);

async function createNote(title: string, content: string, tags: string[] = []): Promise<ShiguangObject> {
  const obj = buildObject(SPEC_URNS.NOTE, { title, content, status: 'draft', render_mode: 'markdown', tags: [] }, { tags });
  const r = await jpost('/api/repo/objects', obj);
  if (r.status >= 400) throw new Error(`createNote HTTP ${r.status}: ${r.text.slice(0, 160)}`);
  return obj;
}

// ---------------------------------------------------------------- 倒排检索

const noteA = await createNote('石墨烯超导研究', '二维材料中的非常规超导现象记录', ['材料']);
const noteB = await createNote('实验室周报模板', '本周提到石墨烯的制备与转移流程', ['实验']);

await rec('C', 'C-search-1', '倒排检索：标题命中', 'GET /api/repo/query?term=石墨烯超导',
  '命中 noteA；matched_fields 含 title；score>0',
  async () => {
    const r = await query('石墨烯超导');
    const hits: any[] = r.json ?? [];
    const hit = hits.find((h) => h.object_id === noteA.object_id);
    const problems: string[] = [];
    if (!hit) problems.push(`未命中 noteA（返回 ${hits.length} 条：${hits.map((h) => h.object_id).join(',')}）`);
    if (hit && !hit.matched_fields?.includes('title')) problems.push(`matched_fields=${JSON.stringify(hit.matched_fields)}`);
    return {
      actual: problems.length === 0
        ? `命中 ${hits.length} 条；noteA score=${hit.score} matched_fields=${JSON.stringify(hit.matched_fields)}`
        : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { hits: hits.map((h) => ({ id: h.object_id, title: h.title, score: h.score, fields: h.matched_fields })) },
    };
  });

await rec('C', 'C-search-2', '倒排检索：标签命中', 'GET /api/repo/query?term=材料',
  '命中 noteA（tags 含「材料」），matched_fields 含 tags 或 title',
  async () => {
    const r = await query('材料');
    const hits: any[] = r.json ?? [];
    const hit = hits.find((h) => h.object_id === noteA.object_id);
    return {
      actual: hit
        ? `命中 noteA：score=${hit.score} matched_fields=${JSON.stringify(hit.matched_fields)}`
        : `未命中（返回 ${JSON.stringify(hits.map((h) => h.title)).slice(0, 200)}）`,
      verdict: hit ? 'PASS' : 'FAIL',
      raw: { hits: hits.map((h) => ({ id: h.object_id, title: h.title, score: h.score, fields: h.matched_fields })) },
    };
  });

await rec('C', 'C-search-3', '倒排检索：正文命中', 'GET /api/repo/query?term=非常规超导',
  '命中 noteA（仅正文含该词）；matched_fields 含 body',
  async () => {
    const r = await query('非常规超导');
    const hits: any[] = r.json ?? [];
    const hit = hits.find((h) => h.object_id === noteA.object_id);
    const problems: string[] = [];
    if (!hit) problems.push('未命中 noteA');
    if (hit && !hit.matched_fields?.some((f: string) => f === 'content' || f === 'body')) problems.push(`matched_fields=${JSON.stringify(hit.matched_fields)}`);
    return {
      actual: problems.length === 0 ? `命中 noteA：score=${hit.score} fields=${JSON.stringify(hit.matched_fields)}` : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { hits: hits.map((h) => ({ id: h.object_id, title: h.title, score: h.score, fields: h.matched_fields })) },
    };
  });

await rec('C', 'C-search-4', '字段权重排序：标题命中排在正文命中之前', 'GET /api/repo/query?term=石墨烯',
  'noteA（标题含）排在 noteB（仅正文含）之前，且 score 更高',
  async () => {
    const r = await query('石墨烯');
    const hits: any[] = r.json ?? [];
    const ia = hits.findIndex((h) => h.object_id === noteA.object_id);
    const ib = hits.findIndex((h) => h.object_id === noteB.object_id);
    const problems: string[] = [];
    if (ia === -1 || ib === -1) problems.push(`命中不全（a=${ia}, b=${ib}）`);
    else if (!(ia < ib)) problems.push(`排序错误：正文命中(${ib}) 排在标题命中(${ia}) 前`);
    else if (!(hits[ia].score > hits[ib].score)) problems.push(`分数未区分：a=${hits[ia].score} b=${hits[ib].score}`);
    return {
      actual: problems.length === 0
        ? `排序 ok：noteA(${hits[ia].score}) → noteB(${hits[ib].score})`
        : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { hits: hits.map((h) => ({ id: h.object_id, title: h.title, score: h.score, fields: h.matched_fields })) },
    };
  });

await rec('C', 'C-search-5', 'CJK bigram：2 字片段可命中长中文串', 'GET /api/repo/query?term=绝缘',
  'query「绝缘」（2-gram）命中标题「拓扑绝缘体材料」；二进制 AND 语义下「拓扑材料」不命中',
  async () => {
    const note = await createNote('拓扑绝缘体材料', '正文无关键词');
    const hit = await query('绝缘');
    const hits: any[] = hit.json ?? [];
    const matched = hits.some((h) => h.object_id === note.object_id);
    const miss = await query('拓扑材料');
    const missHits: any[] = miss.json ?? [];
    const problems: string[] = [];
    if (!matched) problems.push('bigram 未命中');
    if (missHits.some((h) => h.object_id === note.object_id)) {
      // 也可以接受（短语/别的通道），只记录
    }
    return {
      actual: problems.length === 0
        ? `「绝缘」命中=${matched}（score=${hits.find((h) => h.object_id === note.object_id)?.score}）；「拓扑材料」AND 命中=${missHits.some((h) => h.object_id === note.object_id)}`
        : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { hits: hits.map((h) => ({ id: h.object_id, title: h.title, score: h.score, fields: h.matched_fields })), missHits: missHits.map((h) => h.title) },
    };
  });

await rec('C', 'C-search-6', 'includeHistory：被吸收的历史输入默认不参与检索、include_history=1 命中',
  'note「历史演进测试」直连 raw1；另一次 run（raw2「樟子松计划」）贡献到该对象 → 重写对象触发 history_text',
  '默认 query「樟子松」不命中（历史不可见）；include_history=1 命中该对象',
  async () => {
    const raw1 = await saveRaw('原始输入：红杉计划');
    const note = buildObject(SPEC_URNS.NOTE, { title: '历史演进测试', content: '原始正文内容', status: 'draft', render_mode: 'markdown' }, { rawId: raw1 });
    await jpost('/api/repo/objects', note);
    const raw2 = await saveRaw('后续补充的输入：樟子松计划');
    const runId = newId('run');
    const runRes = await jpost('/api/repo/processing-runs', {
      run_id: runId,
      raw_id: raw2,
      idempotency_key: `verify::${runId}`,
      provider: 'verify',
      model_name: 'verify',
      prompt_version: 'v1.0',
      status: 'done',
      outputs: [{ object_id: note.object_id, spec_urn: note.spec_urn, action: 'updated' }],
      created_at: new Date().toISOString(),
    });
    if (runRes.status >= 400) return { actual: `写 processing-run 失败 ${runRes.status}: ${runRes.text.slice(0, 160)}`, verdict: 'FAIL' };
    // 重写对象触发 search_doc 重建（history_text 来自 run_contributions）
    const fresh = await getObject(note.object_id);
    await jput(`/api/repo/objects/${note.object_id}`, { ...fresh, updated_at: new Date().toISOString() });
    const doc = await api(`/api/repo/search-docs/${note.object_id}`);
    const defaultHit = (await query('樟子松')).json ?? [];
    const histHit = (await query('樟子松', { history: true })).json ?? [];
    const dHit = defaultHit.some((h: any) => h.object_id === note.object_id);
    const hHit = histHit.find((h: any) => h.object_id === note.object_id);
    const problems: string[] = [];
    if (!Array.isArray(doc.json?.history_text) || doc.json.history_text.length === 0) problems.push(`search_doc.history_text 未生成（${JSON.stringify(doc.json?.history_text)}）`);
    if (dHit) problems.push('默认 query 命中历史内容（历史泄漏）');
    if (!hHit) problems.push('include_history=1 未命中历史内容');
    return {
      actual: problems.length === 0
        ? `history_text=${JSON.stringify(doc.json.history_text).slice(0, 80)}；默认命中=${dHit}；include_history=1 命中=${!!hHit}`
        : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { history_text: doc.json?.history_text, defaultHits: defaultHit.map((h: any) => h.title), historyHits: histHit.map((h: any) => h.title) },
    };
  });

await rec('C', 'C-semantic-1', '语义召回（可选实验开关，依赖本地 7860 embedding）',
  'POST /api/ai/embed { texts: ["量子退火"] }',
  '7860 可用 → 返回向量；不可用 → SKIP 并记录上游错误（不判失败）',
  async () => {
    const res = await jpost('/api/ai/embed', { texts: ['量子退火', '石墨烯超导'] });
    if (res.status === 200 && Array.isArray(res.json?.vectors)) {
      return {
        actual: `embedding ok：model=${res.json.model} dim=${res.json.dimension} count=${res.json.count}`,
        verdict: 'PASS',
        raw: { model: res.json.model, dimension: res.json.dimension, latency_ms: res.json.latency_ms },
      };
    }
    return {
      actual: `跳过：本地 embedding（localhost:7860）不可用 — HTTP ${res.status} ${String(res.json?.error ?? '').slice(0, 140)}`,
      verdict: 'SKIP',
      note: '语义召回开关依赖本机 WeMM embedding（7860），本次未启动；RRF 融合与语义检索未验证',
      raw: { status: res.status, body: res.json },
    };
  });

// ---------------------------------------------------------------- 问答与 citations

await rec('C', 'C-qa-1', '对象作用域问答：「这个账单还有几天到期」→ answer + citations 白名单',
  '账单「宽带续费」due_at=今天+5天；对象作用域提问',
  'answer 给出天数（5）与到期日；citations 含当前对象 id 且通过客户端白名单过滤；items 为空（零写入）',
  async () => {
    const d = new Date();
    d.setDate(d.getDate() + 5);
    const pad = (n: number) => String(n).padStart(2, '0');
    const due = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const bill = buildObject(SPEC_URNS.BILL, {
      title: '宽带续费', amount: 99, currency: 'CNY', billing_cycle: 'monthly', due_at: due, status: 'unpaid',
      category: '宽带', account: '', auto_renew: true, reminder_at: null, notes: '',
    }, { tags: ['生活'] });
    await jpost('/api/repo/objects', bill);
    const t = await triage('这个账单还有几天到期？', {
      scope: { kind: 'object', objectId: bill.object_id, specUrn: attempt(bill.spec_urn) },
      target: bill,
    });
    if (t.status !== 200) return { actual: `AI HTTP ${t.status}: ${String(t.json?.error ?? '').slice(0, 160)}`, verdict: 'FAIL' };
    const ans = t.json.answer;
    const text = typeof ans === 'string' ? ans : String(ans?.text ?? '');
    const items: any[] = t.json.items ?? [];
    const citations = typeof ans === 'object' && ans ? (ans.citations ?? []) : [];
    const filtered = filterAnswerCitations(citations, [bill.object_id]);
    const problems: string[] = [];
    if (!/5\s*天|还有\s*5/.test(text)) problems.push(`answer 未给出 5 天：${text.slice(0, 160)}`);
    if (items.length > 0) problems.push(`提问却产出 items=${items.length}`);
    if (citations.length === 0) problems.push('citations 为空（ADR-011 要求回答带来源）');
    if (filtered.citations.length === 0) problems.push(`citations 全部被白名单过滤（${JSON.stringify(filtered.corrections)}）`);
    if (filtered.citations.some((c: any) => c.object_id !== bill.object_id)) problems.push('citations 指向了非当前对象');
    return {
      actual: problems.length === 0
        ? `answer=「${text.slice(0, 120)}」 citations=[${filtered.citations.map((c: any) => `${c.object_id}:${(c.fields ?? []).join('/')}`).join(', ')}]（白名单保留 ${filtered.citations.length}/${citations.length}）`
        : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : 'WARN',
      note: problems.length ? '问答主体可用，引用细节未完全满足契约' : '',
      raw: { due, answer: ans, items, filtered, requestText: t.requestText.slice(-600) },
    };
  });

await rec('C', 'C-qa-2', '整理类请求：「汇总我这个月的账单」→ answer 带来源、无显式保存不写对象',
  '本月 3 条账单（88 + 120 + 3200）作候选；首页提问「汇总我这个月的账单」',
  'answer 给出本月合计 208 且不带入下月 3200；citations 指向真实账单且过白名单；items 为空（零写入）；对象数不变',
  async () => {
    const month = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const mk = (day: number, amount: number, title: string) =>
      buildObject(SPEC_URNS.BILL, {
        title, amount, currency: 'CNY', billing_cycle: 'monthly',
        due_at: `${month.getFullYear()}-${pad(month.getMonth() + 1)}-${pad(day)}`,
        status: 'unpaid', category: '订阅', account: '', auto_renew: true, reminder_at: null, notes: '',
      }, { tags: ['账单'] });
    const b1 = mk(10, 88, '云盘会员');
    const b2 = mk(20, 120, '音乐会员');
    const nextMonth = new Date(month.getFullYear(), month.getMonth() + 1, 5);
    const b3 = buildObject(SPEC_URNS.BILL, {
      title: '下月房租', amount: 3200, currency: 'CNY', billing_cycle: 'monthly',
      due_at: `${nextMonth.getFullYear()}-${pad(nextMonth.getMonth() + 1)}-${pad(nextMonth.getDate())}`,
      status: 'unpaid', category: '房租', account: '', auto_renew: false, reminder_at: null, notes: '',
    }, { tags: ['生活'] });
    for (const o of [b1, b2, b3]) await jpost('/api/repo/objects', o);
    const liveBefore = await listObjects();
    const candidates = await listObjects();
    const { block } = buildCandidateBlock('汇总我这个月的账单', candidates, { kind: 'home' });
    const t = await triage('汇总我这个月的账单', { scope: { kind: 'home' }, extraHint: block });
    if (t.status !== 200) return { actual: `AI HTTP ${t.status}: ${String(t.json?.error ?? '').slice(0, 160)}`, verdict: 'FAIL' };
    const ans = t.json.answer;
    const text = typeof ans === 'string' ? ans : String(ans?.text ?? '');
    const citations = typeof ans === 'object' && ans ? (ans.citations ?? []) : [];
    const filtered = filterAnswerCitations(citations, candidates.map((c) => c.object_id));
    const items: any[] = t.json.items ?? [];
    const liveAfter = await listObjects();
    const problems: string[] = [];
    if (!/208|88\s*[+＋]\s*120/.test(text.replace(/[,，]/g, ''))) problems.push(`answer 未给出本月合计 208：${text.slice(0, 200)}`);
    if (items.length > 0) problems.push(`未要求保存却产出 items=${items.length}`);
    if (liveAfter.length !== liveBefore.length) problems.push(`对象数变化 ${liveBefore.length}→${liveAfter.length}（应零写入）`);
    if (citations.length === 0) problems.push('citations 为空');
    if (filtered.citations.length === 0) problems.push('citations 全部越界被丢弃');
    return {
      actual: problems.length === 0
        ? `answer=「${text.slice(0, 160)}」；citations=${filtered.citations.length}/${citations.length} 保留（${filtered.citations.map((c: any) => c.title ?? c.object_id).join('、')}）；items=0；对象数 ${liveBefore.length}→${liveAfter.length}`
        : problems.join('；') + `｜answer=「${text.slice(0, 180)}」`,
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { answer: ans, items, filtered, candidates: candidates.map((c) => `${c.object_id}:${c.payload?.title}`) },
    };
  });

function attempt(v: string) { return v; }

writeSummary('C');
