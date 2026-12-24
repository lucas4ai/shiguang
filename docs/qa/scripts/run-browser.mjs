// Browser E2E with puppeteer-core + locally installed Chromium (no new repo deps).
// Seeds the app's own IndexedDB (shiguang_local_hub), drives the real UI + real AI endpoints.
// Usage: node docs/qa/scripts/run-browser.mjs [caseName ...]
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const puppeteer = require('C:/Users/zhangyj/AppData/Roaming/npm/node_modules/puppeteer-core');

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, '..', 'run-output');
const SHOTS = join(OUT, 'shots');
mkdirSync(SHOTS, { recursive: true });
const BASE = process.env.QA_BASE_URL || 'http://localhost:3000';
const CHROME = 'C:/Users/zhangyj/AppData/Local/ms-playwright/chromium-1255/chrome-win64/chrome.exe';
const ONLY = process.argv.slice(2);

const now = '2026-12-24T10:00:00+08:00';
const fx = (id, spec, tags, payload) => ({
  object_id: id, spec_urn: spec, schema_version: '1.0.0', raw_entry_ids: [`raw_${id}`], tags,
  privacy: { local_only: false, allow_vector: true }, payload, field_locks: {},
  version_hlc: '0000000000001-00001-qa', created_at: now, updated_at: now,
});
const U = 'urn:shiguang:object:';
const SEED = [
  fx('obj_bill_openai_a', U + 'bill:1', ['订阅', 'AI'], { title: 'OpenAI会员续费', amount: 145, currency: 'CNY', billing_cycle: 'monthly', next_due_at: '2027-01-20', status: 'unpaid', category: '软件订阅', account: 'team@example.com', auto_renew: true, reminder_at: null, notes: '团队版，5 人席位' }),
  fx('obj_bill_openai_b', U + 'bill:1', ['订阅'], { title: 'OpenAI 会员续费', amount: 145, currency: 'CNY', billing_cycle: 'monthly', next_due_at: '2027-01-20', status: 'unpaid', category: '软件订阅', account: 'team@example.com', auto_renew: true, reminder_at: null, notes: 'ChatGPT Team 月付' }),
  fx('obj_bill_rent', U + 'bill:1', ['生活'], { title: '房租', amount: 3200, currency: 'CNY', billing_cycle: 'monthly', next_due_at: '2027-01-05', status: 'unpaid', category: '房租', account: '微信', auto_renew: false, reminder_at: null, notes: '' }),
  fx('obj_todo_report', U + 'todo:1', ['工作'], { title: '提交周报', status: 'open', priority: 'normal', started_at: '2026-12-24T09:00:00+08:00', due_at: '2026-12-25T18:00:00+08:00', reminder_at: null, notes: '', subtasks: [{ id: 'sub_a', text: '整理本周数据', done: false }] }),
  fx('obj_todo_dup_a', U + 'todo:1', ['工作'], { title: '预约牙医', status: 'open', priority: 'normal', started_at: '2026-12-24T09:00:00+08:00', due_at: '2026-12-28T10:00:00+08:00', reminder_at: null, notes: '周一上午诊所' }),
  fx('obj_idea_park', U + 'idea:1', ['产品'], { title: '多Agent协作看板', body: '把每个 agent 当作可预约的同事', maturity: 'spark' }),
  fx('obj_note_sqlite', U + 'note:1', ['技术'], { title: 'SQLite WAL 笔记', body_md: '# WAL\n\n- 读写可并发\n- checkpoint 自动触发', note_status: 'writing' }),
];

const results = [];
const netLog = [];
let page; // current page for the running case

const shot = async (name) => { await page.screenshot({ path: join(SHOTS, name + '.png') }); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const noticeText = () => page.evaluate(() => Array.from(document.querySelectorAll('[role="status"],[role="alert"],[data-notice]')).map((n) => n.textContent).join(' | ').slice(0, 600));

async function seedDb() {
  await page.evaluate(async (seed) => {
    const db = await new Promise((res, rej) => { const r = indexedDB.open('shiguang_local_hub'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    await new Promise((res, rej) => {
      const tx = db.transaction(['objects'], 'readwrite');
      for (const o of seed) tx.objectStore('objects').put(o);
      tx.oncomplete = res; tx.onerror = () => rej(tx.error);
    });
    // search docs + inverted index mirror so lexical search works before any UI write
    const tokenize = (text) => {
      const tokens = new Set();
      const n = (text ?? '').normalize('NFKC').toLowerCase();
      for (const w of n.match(/[a-z0-9][a-z0-9_-]+|[a-z0-9]+/g) ?? []) tokens.add(w);
      for (const run of n.match(/[\u4e00-\u9fff]+/g) ?? []) {
        if (run.length === 1) { tokens.add(run); continue; }
        for (let i = 0; i + 1 < run.length; i += 1) tokens.add(run.slice(i, i + 2));
      }
      return Array.from(tokens);
    };
    const postings = new Map();
    const docTokens = [];
    for (const o of seed) {
      const bodyParts = [];
      for (const [k, v] of Object.entries(o.payload ?? {})) {
        if (k === 'title') continue;
        if (typeof v === 'string' && v) bodyParts.push(v);
        if (Array.isArray(v)) bodyParts.push(v.filter((x) => typeof x === 'string').join(' '));
      }
      const fields = { title: o.payload?.title ?? '', body: bodyParts.join(' '), tags: (o.tags ?? []).join(' ') };
      const tokens = tokenize(Object.values(fields).join(' '));
      docTokens.push({ object_id: o.object_id, tokens });
      for (const t of tokens) {
        if (!postings.has(t)) postings.set(t, []);
        postings.get(t).push({ object_id: o.object_id, field: 'title', weight: 3 });
      }
      await new Promise((res, rej) => {
        const tx = db.transaction(['search_docs'], 'readwrite');
        tx.objectStore('search_docs').put({ object_id: o.object_id, spec_urn: o.spec_urn, title: o.payload?.title ?? '', body: bodyParts.join(' '), tags: o.tags ?? [], facets: { spec: o.spec_urn }, updated_at: o.updated_at, fields });
        tx.oncomplete = res; tx.onerror = () => rej(tx.error);
      });
    }
    await new Promise((res, rej) => {
      const tx = db.transaction(['inverted_index', 'doc_tokens'], 'readwrite');
      for (const [token, list] of postings) tx.objectStore('inverted_index').put({ token, postings: list });
      for (const row of docTokens) tx.objectStore('doc_tokens').put(row);
      tx.oncomplete = res; tx.onerror = () => rej(tx.error);
    });
    db.close();
  }, SEED);
}

async function readState() {
  return page.evaluate(async () => {
    const db = await new Promise((res, rej) => { const r = indexedDB.open('shiguang_local_hub'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    const all = (name) => new Promise((res) => { const tx = db.transaction(name, 'readonly'); const rq = tx.objectStore(name).getAll(); rq.onsuccess = () => res(rq.result); rq.onerror = () => res([]); });
    const objects = await all('objects');
    const ops = (await all('sync_ops')).slice(-8);
    const raws = (await all('raw_entries')).slice(-4);
    const runs = (await all('processing_runs')).slice(-3);
    const act = (await all('activity_log')).slice(-3);
    const rels = await all('object_relations');
    db.close();
    return {
      objects: objects.map((o) => ({ id: o.object_id, spec: o.spec_urn, title: o.payload?.title, payload: o.payload, tags: o.tags, deleted: !!o.deleted_at })),
      ops: ops.map((o) => ({ actor: o.actor_kind, path: o.path, type: o.op_type, value: o.value_json, reason: o.reason })),
      raws: raws.map((r) => r.content_text),
      runs: runs.map((r) => ({ status: r.status, outputs: r.outputs })),
      act: act.map((a) => a.text),
      relations: rels.slice(-4).map((r) => ({ src: r.src_id, dst: r.dst_id, kind: r.kind })),
    };
  });
}
const find = (s, id) => s.objects.find((o) => o.id === id);
const live = (s, spec) => s.objects.filter((o) => !o.deleted && (!spec || o.spec === spec));

async function typeInComposer(text) {
  const sel = '[data-scope-kind] textarea';
  await page.waitForSelector(sel, { timeout: 15000 });
  // pick the visible composer textarea (object pages may render other textareas)
  const boxes = await page.$$(sel);
  let target = boxes[boxes.length - 1];
  for (const b of boxes) {
    const box = await b.boundingBox();
    if (box && box.width > 100) target = b;
  }
  await target.click();
  await page.keyboard.type(text, { delay: 5 });
}
async function submitComposer(text, waitMs = 2500) {
  await typeInComposer(text);
  await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control');
  await wait(waitMs);
}

async function clickNav(label) {
  const ok = await page.evaluate((label) => {
    const els = Array.from(document.querySelectorAll('button, a, [role="button"], [role="tab"]'));
    const hit = els.find((e) => (e.getAttribute('aria-label') || '') === label || e.textContent.trim() === label || (e.getAttribute('aria-label') || '').includes(label));
    if (hit) { hit.click(); return true; }
    return false;
  }, label);
  await wait(1200);
  return ok;
}

/** Opens a list row by its exact title; verifies the object-scope composer appeared. */
async function openDetail(title) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await page.evaluate((title) => {
      // Title elements often carry a decoration child <span> (strike-through) — match by
      // own text node or title attribute, not by "leaf element".
      let el = Array.from(document.querySelectorAll('[title]')).find((e) => e.getAttribute('title') === title);
      if (!el) {
        el = Array.from(document.querySelectorAll('*')).find((e) =>
          Array.from(e.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim() === title)
        );
      }
      if (!el) return;
      let node = el;
      for (let i = 0; i < 8 && node; i += 1) {
        if (node.matches?.('button, a, [role="button"], li')) { node.click(); return; }
        node = node.parentElement;
      }
      el.click();
    }, title);
    await wait(1500);
    const scope = await page.evaluate(() => {
      const el = document.querySelector('[data-scope-kind="object"]');
      return el ? `object|${el.getAttribute('data-scope-object')}` : null;
    });
    if (scope) return scope;
  }
  return null;
}

async function waitForAiOrTimeout(maxMs = 30000) {
  const end = Date.now() + maxMs;
  while (Date.now() < end) {
    await wait(500);
    const last = netLog.filter((x) => x.kind === 'res').at(-1);
    const busy = await page.evaluate(() => document.querySelector('[data-scope-kind] textarea')?.disabled);
    if (last && !busy) return last;
  }
  return netLog.filter((x) => x.kind === 'res').at(-1) ?? null;
}

function aiUnavailable(net) {
  const res = (net ?? []).filter((x) => x.kind === 'res');
  const last = res.at(-1);
  return !last || last.status === 429 || last.status === 502 || last.status === 503 || (last.body && last.body.error);
}

async function run(name, fn) {
  if (ONLY.length > 0 && !ONLY.some((o) => name.startsWith(o))) return;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--window-size=1440,900', '--lang=zh-CN'], defaultViewport: { width: 1440, height: 900 } });
  page = await browser.newPage();
  netLog.length = 0;
  page.on('request', (r) => { if (r.url().includes('/api/ai/triage')) { try { netLog.push({ kind: 'req', text: JSON.parse(r.postData()).text }); } catch { netLog.push({ kind: 'req', text: '' }); } } });
  page.on('response', async (r) => { if (r.url().includes('/api/ai/triage')) { let body = null; try { body = await r.json(); } catch {} netLog.push({ kind: 'res', status: r.status(), body }); } });
  page.on('pageerror', (e) => netLog.push({ kind: 'pageerror', msg: String(e) }));
  page.on('console', (m) => { if (m.type() === 'error') netLog.push({ kind: 'console.error', msg: m.text().slice(0, 300) }); });
  try {
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('textarea', { timeout: 30000 });
    await wait(1200);
    await seedDb();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('textarea', { timeout: 30000 });
    await wait(1500);
    const r = await fn();
    const status = r.verdict ?? (r.pass ? 'PASS' : 'FAIL');
    results.push({ ...r, name, status: r.verdict ?? (r.pass ? 'PASS' : 'FAIL'), net: netLog.filter((x) => ['req', 'res', 'pageerror', 'console.error'].includes(x.kind)) });
    console.log(`${name.padEnd(34)} ${status.padEnd(5)} ${r.note ?? ''}`);
  } catch (e) {
    results.push({ name, status: 'ERROR', note: String(e?.stack ?? e).slice(0, 500), net: netLog.slice() });
    console.log(`${name.padEnd(34)} ERROR ${String(e?.message ?? e)}`);
  } finally {
    await browser.close();
  }
}

// ---------------------------------------------------------------------------

await run('E2E-01-bill-type-merge', async () => {
  await clickNav('账单');
  await shot('E2E-01-before');
  await submitComposer('把「OpenAI会员续费」和「OpenAI 会员续费」合并成一条', 2500);
  const s = await readState();
  const notice = await noticeText();
  await shot('E2E-01-after');
  const liveOpenai = live(s, U + 'bill:1').filter((o) => /OpenAI/i.test(o.title ?? ''));
  const deletedOpenai = s.objects.filter((o) => o.deleted && /OpenAI/i.test(o.title ?? ''));
  const merged = deletedOpenai.length === 1 && liveOpenai.length === 1 && /ChatGPT Team 月付/.test(String(liveOpenai[0]?.payload?.notes ?? ''));
  return { pass: merged, verdict: merged ? 'PASS' : 'FAIL', liveOpenai: liveOpenai.map((o) => ({ title: o.title, notes: o.payload?.notes, tags: o.tags })), deletedOpenai: deletedOpenai.map((o) => o.title), notice, ops: s.ops.slice(-3), relations: s.relations, note: `live=${liveOpenai.length} deleted=${deletedOpenai.length} notice=${notice.slice(0, 120)}` };
});

await run('E2E-02-bill-object-merge', async () => {
  await clickNav('账单');
  const scope = await openDetail('OpenAI 会员续费');
  if (!scope) return { pass: false, verdict: 'FAIL', note: '未能打开账单详情页（scope=object 未出现）' };
  await shot('E2E-02-before');
  await submitComposer('把这条合并到「OpenAI会员续费」', 2500);
  const s = await readState();
  const notice = await noticeText();
  await shot('E2E-02-after');
  const a = find(s, 'obj_bill_openai_a');
  const b = find(s, 'obj_bill_openai_b');
  const ok = !!b?.deleted && !a?.deleted && /ChatGPT Team 月付/.test(String(a?.payload?.notes ?? ''));
  return { pass: ok, verdict: ok ? 'PASS' : 'FAIL', afterA: a?.payload, bDeleted: b?.deleted, notice, note: `b.deleted=${b?.deleted} a.notes=「${a?.payload?.notes}」 notice=${notice.slice(0, 100)}` };
});

await run('E2E-03-bill-type-markpaid-create', async () => {
  await clickNav('账单');
  await submitComposer('把房租标记为已付', 1500);
  let s = await readState();
  const rent = find(s, 'obj_bill_rent');
  await submitComposer('新建账单 iCloud 21 每月15号', 1500);
  s = await readState();
  const icloud = live(s, U + 'bill:1').find((o) => o.title === 'iCloud');
  const ok = rent?.payload?.status === 'paid' && rent?.payload?.next_due_at === '2027-02-05' && !!icloud && icloud.payload.billing_cycle === 'monthly';
  await shot('E2E-03-after');
  return { pass: ok, verdict: ok ? 'PASS' : 'FAIL', rent: rent?.payload, icloud: icloud?.payload, note: `rent=${rent?.payload?.status}/${rent?.payload?.next_due_at} iCloud=${JSON.stringify(icloud?.payload ?? null).slice(0, 120)}` };
});

await run('E2E-04-todo-object-reschedule', async () => {
  await clickNav('待办');
  const scope = await openDetail('提交周报');
  if (!scope) return { pass: false, verdict: 'FAIL', note: '未能打开待办详情页（scope=object 未出现）' };
  await shot('E2E-04-before');
  await submitComposer('改到明天下午3点', 2000);
  const s = await readState();
  const t = find(s, 'obj_todo_report');
  const due = new Date(String(t?.payload?.due_at ?? ''));
  const notice = await noticeText();
  await shot('E2E-04-after');
  const ok = due.getHours() === 15 && t?.payload?.status === 'open' && /改到/.test(notice);
  return { pass: ok, verdict: ok ? 'PASS' : 'FAIL', due_at: t?.payload?.due_at, localHour: due.getHours(), status: t?.payload?.status, notice, note: `due_at=${t?.payload?.due_at} 本地小时=${due.getHours()} status=${t?.payload?.status}` };
});

await run('E2E-05-bill-object-append-note', async () => {
  await clickNav('账单');
  const scope = await openDetail('OpenAI会员续费');
  if (!scope) return { pass: false, verdict: 'FAIL', note: '未能打开账单详情页' };
  await submitComposer('追加备注：发票号 INV-2026-001', 2000);
  const s = await readState();
  const a = find(s, 'obj_bill_openai_a');
  const notes = String(a?.payload?.notes ?? '');
  const ok = notes.includes('发票号 INV-2026-001') && notes.includes('团队版，5 人席位') && notes.split('团队版').length === 2;
  await shot('E2E-05-after');
  return { pass: ok, verdict: ok ? 'PASS' : 'FAIL', notes, notice: await noticeText(), note: `notes=「${notes.replace(/\n/g, '⏎')}」` };
});

await run('E2E-06-bill-object-reminder', async () => {
  await clickNav('账单');
  const scope = await openDetail('OpenAI会员续费');
  if (!scope) return { pass: false, verdict: 'FAIL', note: '未能打开账单详情页' };
  await submitComposer('到期后提醒我续费', 2000);
  const s = await readState();
  const a = find(s, 'obj_bill_openai_a');
  const ok = a?.payload?.reminder_at === '2027-01-20T09:00:00+08:00';
  const notice = await noticeText();
  await shot('E2E-06-after');
  return { pass: ok, verdict: ok ? 'PASS' : 'FAIL', reminder_at: a?.payload?.reminder_at, notice, note: `reminder_at=${a?.payload?.reminder_at} notice=${notice.slice(0, 80)}` };
});

await run('E2E-07-bill-object-delete', async () => {
  await clickNav('账单');
  const scope = await openDetail('房租');
  if (!scope) return { pass: false, verdict: 'FAIL', note: '未能打开账单详情页' };
  await submitComposer('删除这个账单', 2000);
  const s = await readState();
  const rent = find(s, 'obj_bill_rent');
  const notice = await noticeText();
  await shot('E2E-07-after');
  const ok = !!rent?.deleted;
  return { pass: ok, verdict: ok ? 'PASS' : 'FAIL', deleted: rent?.deleted, notice, ops: s.ops.slice(-2), note: `deleted=${rent?.deleted} notice=${notice.slice(0, 100)}` };
});

await run('E2E-08-bill-type-batch-paid', async () => {
  await clickNav('账单');
  await submitComposer('把所有未付账单标记为已付', 2500);
  const s = await readState();
  const bills = live(s, U + 'bill:1');
  const paid = bills.filter((o) => o.payload?.status === 'paid');
  const ok = paid.length === 3;
  await shot('E2E-08-after');
  return { pass: ok, verdict: ok ? 'PASS' : 'FAIL', paid: paid.map((o) => `${o.title}→${o.payload.next_due_at}`), notice: await noticeText(), note: `paid=${paid.length}/3 ${JSON.stringify(paid.map((o) => `${o.title}→${o.payload.next_due_at}`))}` };
});

await run('E2E-09-bill-type-dedupe', async () => {
  await clickNav('账单');
  await submitComposer('把这两条重复账单合并成一条', 2500);
  const s = await readState();
  const bills = live(s, U + 'bill:1');
  const openai = bills.filter((o) => /OpenAI/i.test(o.title ?? ''));
  const deletedOpenai = s.objects.filter((o) => o.deleted && /OpenAI/i.test(o.title ?? ''));
  const rentAlive = !!find(s, 'obj_bill_rent') && !find(s, 'obj_bill_rent').deleted;
  const ok = openai.length === 1 && deletedOpenai.length === 1 && rentAlive;
  await shot('E2E-09-after');
  return { pass: ok, verdict: ok ? 'PASS' : 'FAIL', openai: openai.map((o) => o.title), deletedOpenai: deletedOpenai.map((o) => o.title), rentAlive, notice: await noticeText(), note: `liveOpenai=${openai.length} deleted=${deletedOpenai.length} 房租未动=${rentAlive}` };
});

await run('E2E-10-idea-object-archive', async () => {
  await clickNav('灵感');
  const scope = await openDetail('多Agent协作看板');
  if (!scope) return { pass: false, verdict: 'FAIL', note: '未能打开灵感详情页' };
  await submitComposer('归档这个灵感', 2000);
  const s = await readState();
  const idea = find(s, 'obj_idea_park');
  const ok = idea?.payload?.maturity === 'archived';
  await shot('E2E-10-after');
  return { pass: ok, verdict: ok ? 'PASS' : 'FAIL', maturity: idea?.payload?.maturity, notice: await noticeText(), note: `maturity=${idea?.payload?.maturity} notice=${(await noticeText()).slice(0, 80)}` };
});

await run('E2E-11-mention', async () => {
  await clickNav('账单');
  await typeInComposer('@周报');
  await wait(1200);
  const pop = await page.evaluate(() => Array.from(document.querySelectorAll('[role="option"], [data-mention-candidate], li')).map((e) => e.textContent).join('|'));
  await shot('E2E-11-popover');
  await page.keyboard.press('Enter');
  await wait(500);
  const chips = await page.evaluate(() => document.querySelectorAll('[data-mention-segment="mention"]').length);
  const value = await page.evaluate(() => {
    const boxes = Array.from(document.querySelectorAll('[data-scope-kind] textarea'));
    return boxes.at(-1)?.value ?? '';
  });
  await shot('E2E-11-picked');
  const ok = /周报/.test(pop) && chips > 0;
  return { pass: ok, verdict: ok ? 'PASS' : 'FAIL', popover: pop.slice(0, 120), chips, textareaValue: value, note: `popover=${pop.slice(0, 60)} chips=${chips} value=${value}` };
});

await run('E2E-12-search', async () => {
  await clickNav('检索');
  const kind = await page.evaluate(() => document.querySelector('[data-scope-kind]')?.getAttribute('data-scope-kind'));
  await submitComposer('牙医', 2500);
  const text = await page.evaluate(() => document.body.innerText);
  const s = await readState();
  await shot('E2E-12-after');
  const ok = text.includes('预约牙医') && s.act.includes('牙医');
  return { pass: ok, verdict: ok ? 'PASS' : 'FAIL', scopeKind: kind, hit: text.includes('预约牙医'), activity: s.act, note: `scope=${kind} 命中「预约牙医」=${text.includes('预约牙医')} activity=${JSON.stringify(s.act)}` };
});

await run('E2E-13-settings-rules', async () => {
  await clickNav('设置');
  await wait(600);
  const count = await page.evaluate(() => document.querySelectorAll('[data-intent-rule]').length);
  await shot('E2E-13-settings');
  const before = await page.evaluate(() => Array.from(document.querySelectorAll('input[type=checkbox]')).map((el) => el.checked));
  await page.evaluate(() => { document.querySelector('input[type=checkbox]')?.click(); });
  await wait(800);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('textarea', { timeout: 20000 });
  await wait(1200);
  await clickNav('设置');
  const after = await page.evaluate(() => Array.from(document.querySelectorAll('input[type=checkbox]')).map((el) => el.checked));
  const ok = count === 8 && JSON.stringify(before) !== JSON.stringify(after);
  return { pass: ok, verdict: ok ? 'PASS' : 'FAIL', count, toggled: JSON.stringify(before) !== JSON.stringify(after), note: `规则条数=${count} 切换重载持久化=${JSON.stringify(before) !== JSON.stringify(after)}` };
});

await run('E2E-14-home-ai-capture', async () => {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('textarea', { timeout: 20000 });
  await wait(1500);
  const beforeTitles = new Set((await readState()).objects.map((o) => o.title));
  const kind = await page.evaluate(() => document.querySelector('[data-scope-kind]')?.getAttribute('data-scope-kind'));
  await typeInComposer('这个会员每月扣款 25 元，记得提醒我续费');
  await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control');
  await waitForAiOrTimeout(30000);
  if (aiUnavailable(netLog)) {
    await shot('E2E-14-skip');
    return { verdict: 'SKIP', note: `AI 端点不可用（最后一响 ${netLog.filter((x) => x.kind === 'res').at(-1)?.status ?? 'none'}），未做断言` };
  }
  await wait(2500);
  const s = await readState();
  const req = netLog.find((x) => x.kind === 'req')?.text ?? '';
  const created = s.objects.filter((o) => !SEED.some((x) => x.object_id === o.id) && !beforeTitles.has(o.title));
  const bill = created.find((o) => o.spec === U + 'bill:1');
  const ok = !!bill && Number(bill.payload.amount) === 25 && bill.payload.billing_cycle === 'monthly' && /【意图规则库命中】/.test(req);
  await shot('E2E-14-after');
  return { pass: ok, verdict: ok ? 'PASS' : 'FAIL', scopeKind: kind, created: created.map((o) => ({ spec: o.spec, title: o.title, payload: o.payload })), rulesInjected: /【意图规则库命中】/.test(req), rawText: s.raws.at(-1), note: `新建=${created.length}（bill=${JSON.stringify(bill?.payload ?? null).slice(0, 120)}） 规则注入=${/【意图规则库命中】/.test(req)} 原话保留=${String(s.raws.at(-1) ?? '').startsWith('这个会员每月扣款')}` };
});

await run('E2E-15-bill-object-question', async () => {
  await clickNav('账单');
  const scope = await openDetail('OpenAI会员续费');
  if (!scope) return { pass: false, verdict: 'FAIL', note: '未能打开账单详情页' };
  await typeInComposer('这个账单金额多少？什么时候扣款？');
  await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control');
  await waitForAiOrTimeout(30000);
  if (aiUnavailable(netLog)) {
    return { verdict: 'SKIP', note: `AI 端点不可用（${netLog.filter((x) => x.kind === 'res').at(-1)?.status ?? 'none'}），未做断言` };
  }
  await wait(1500);
  const body = await page.evaluate(() => document.body.innerText);
  const s = await readState();
  const a = find(s, 'obj_bill_openai_a');
  const res = netLog.filter((x) => x.kind === 'res').at(-1)?.body ?? {};
  const answer = String(res.answer ?? '');
  const ok = /145/.test(answer) && /2027-01-20/.test(answer) && body.includes('AI') && a?.payload?.amount === 145;
  await shot('E2E-15-after');
  return { pass: ok, verdict: ok ? 'PASS' : 'FAIL', answer, note: `answer=「${answer.slice(0, 100)}」 面页含回答卡=${/145|2027-01-20/.test(body)}` };
});

if (ONLY.length === 0 || results.length > 0) {
  writeFileSync(join(OUT, 'browser-summary.json'), JSON.stringify(results.map(({ net, ...rest }) => ({ ...rest, net: net.filter((n) => n.kind !== 'req') })), null, 2));
  const tally = {};
  for (const r of results) tally[r.status] = (tally[r.status] ?? 0) + 1;
  console.log('TALLY', JSON.stringify(tally), 'total', results.length);
}
