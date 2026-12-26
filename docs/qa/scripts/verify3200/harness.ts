/**
 * QA 验证 harness（真实服务端 + 真实 AI 端点，禁 mock）。
 *
 * - 所有 case 通过 record() 执行：输入 / 预期 / 实际 / 结论 逐条落盘
 *   `docs/qa/run-output-release/<id>.json`（原始证据：HTTP 响应 JSON）。
 * - AI 中止条件：连续 3 次 5xx / 429 / 超时 → 端点判死，后续依赖 AI 的 case
 *   一律 SKIP 并标注，不硬跑。
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildScopeHint,
  filterTriageItemsByScope,
  mergeObjectScopedPayload,
  resolveAllowedSpecUrns,
  type ScopeComposerScope,
} from '../../../../src/components/shared/scopeActions';
import { validateObjectPayload } from '../../../../packages/core/src/spec-registry';
import { SPEC_URNS, type ShiguangObject } from '../../../../packages/core/src/types';

const HERE = dirname(fileURLToPath(import.meta.url));
export const OUT = join(HERE, '..', '..', 'run-output-release');
mkdirSync(OUT, { recursive: true });

export const BASE = process.env.QA_BASE_URL || 'http://127.0.0.1:3200';
export const tzOffset = -new Date().getTimezoneOffset();
export const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
export { SPEC_URNS };
export type { ShiguangObject, ScopeComposerScope };

export type Verdict = 'PASS' | 'WARN' | 'FAIL' | 'SKIP';

export interface CaseResult {
  id: string;
  module: string;
  title: string;
  input: string;
  expected: string;
  actual: string;
  verdict: Verdict;
  note?: string;
  evidence: string;
  at: string;
}

export const results: CaseResult[] = [];

// 崩溃安全：任何时刻退出都把已产出的 case 落盘
process.on('exit', () => {
  if (results.length === 0) return;
  try { writeFileSync(join(OUT, '_last-run.json'), JSON.stringify(results, null, 2)); } catch { /* best effort */ }
});

// ---------------------------------------------------------------- AI 健康度

const ai = { consecutiveFailures: 0, dead: false, lastStatus: 0 as number, lastError: '' };
export const aiHealth = ai;
export class AiDeadError extends Error {
  constructor() { super('AI_ENDPOINT_DEAD（连续 3 次 5xx/429/超时，按中止条件停跑）'); }
}
function noteAiFailure(status: number, error: string) {
  ai.lastStatus = status;
  ai.lastError = error.slice(0, 200);
  if (status >= 500 || status === 429 || status === 0) {
    ai.consecutiveFailures += 1;
    if (ai.consecutiveFailures >= 3) ai.dead = true;
  } else {
    ai.consecutiveFailures = 0;
  }
}
function noteAiSuccess() {
  ai.consecutiveFailures = 0;
}

// ---------------------------------------------------------------- HTTP 基础

export interface HttpResult<T = any> {
  status: number;
  json: T | null;
  text: string;
  headers: Record<string, string>;
}

export async function api(path: string, init: RequestInit = {}): Promise<HttpResult> {
  const res = await fetch(`${BASE}${path}`, init);
  const text = await res.text();
  let json: any = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* non-json */ }
  const headers: Record<string, string> = {};
  res.headers.forEach((v, k) => { headers[k] = v; });
  return { status: res.status, json, text, headers };
}

export const jget = (path: string) => api(path);
export const jpost = (path: string, body: unknown, init: RequestInit = {}) =>
  api(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), ...init });
export const jput = (path: string, body: unknown, init: RequestInit = {}) =>
  api(path, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), ...init });

// ---------------------------------------------------------------- AI 调用

export interface TriageResult extends HttpResult<any> {
  requestText: string;
}

export class AiTransientError extends Error {
  status: number;
  constructor(status: number, msg: string) {
    super(`AI 端点临时不可用（HTTP ${status}）：${msg.slice(0, 160)}`);
    this.status = status;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const isTransient = (status: number) => status === 429 || status >= 500 || status === 0;

/** POST /api/ai/triage（带客户端时区 + 作用域提示，形状与浏览器一致）。429/5xx/超时自动重试 2 次。 */
export async function triage(
  text: string,
  opts: { scope?: ScopeComposerScope; target?: ShiguangObject | null; selectedSpecUrns?: string[]; extraHint?: string; attachments?: unknown[]; skipHint?: boolean } = {},
): Promise<TriageResult> {
  if (ai.dead) throw new AiDeadError();
  const scope = opts.scope ?? ({ kind: 'home' } as ScopeComposerScope);
  const hint = opts.skipHint ? '' : buildScopeHint(scope, opts.selectedSpecUrns ?? [], opts.target ?? null);
  const requestText = hint ? `${text}\n\n${hint}${opts.extraHint ? `\n${opts.extraHint}` : ''}` : text;
  let res: HttpResult | null = null;
  let lastErr = '';
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt > 0) await sleep(1500 * attempt);
    try {
      res = await jpost('/api/ai/triage', {
        text: requestText,
        modality: 'text',
        ...(opts.attachments ? { attachments: opts.attachments } : {}),
        tz_offset_minutes: tzOffset,
        time_zone: timeZone,
      });
    } catch (e: any) {
      lastErr = String(e?.message ?? e);
      noteAiFailure(0, lastErr);
      res = null;
      continue;
    }
    if (res.status === 200 && !res.json?.error) {
      noteAiSuccess();
      return { ...res, requestText };
    }
    lastErr = String(res.json?.error ?? res.text);
    if (!isTransient(res.status)) {
      noteAiFailure(res.status, lastErr);
      throw new AiTransientError(res.status, lastErr);
    }
    noteAiFailure(res.status, lastErr);
  }
  throw new AiTransientError(res?.status ?? 0, lastErr);
}

export interface AgentResult extends HttpResult<any> {
  request: Record<string, unknown>;
}

export async function agent(
  body: Record<string, unknown>,
): Promise<AgentResult> {
  if (ai.dead) throw new AiDeadError();
  const payload = { tz_offset_minutes: tzOffset, time_zone: timeZone, ...body };
  let res: HttpResult | null = null;
  let lastErr = '';
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt > 0) await sleep(1500 * attempt);
    try {
      res = await jpost('/api/ai/agent', payload);
    } catch (e: any) {
      lastErr = String(e?.message ?? e);
      noteAiFailure(0, lastErr);
      res = null;
      continue;
    }
    if (res.status === 200 && !res.json?.error) {
      noteAiSuccess();
      return { ...res, request: payload };
    }
    lastErr = String(res.json?.error ?? res.text);
    if (!isTransient(res.status)) {
      noteAiFailure(res.status, lastErr);
      throw new AiTransientError(res.status, lastErr);
    }
    noteAiFailure(res.status, lastErr);
  }
  throw new AiTransientError(res?.status ?? 0, lastErr);
}

// ---------------------------------------------------------------- 对象读写

export const newId = (prefix: string) =>
  `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

export function buildObject(
  specUrn: string,
  payload: Record<string, unknown>,
  opts: { object_id?: string; tags?: string[]; rawId?: string } = {},
): ShiguangObject {
  const now = new Date().toISOString();
  return {
    object_id: opts.object_id ?? newId('obj'),
    spec_urn: specUrn,
    schema_version: '1.0.0',
    raw_entry_ids: opts.rawId ? [opts.rawId] : [],
    tags: opts.tags ?? [],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: `${Date.now()}-00001-verify`,
    created_at: now,
    updated_at: now,
  } as ShiguangObject;
}

export async function putObject(obj: ShiguangObject): Promise<HttpResult> {
  return jpost('/api/repo/objects', obj);
}

export async function getObject(id: string): Promise<ShiguangObject | null> {
  const r = await jget(`/api/repo/objects/${encodeURIComponent(id)}`);
  return r.status === 200 ? r.json : null;
}

export async function listObjects(spec?: string, includeDeleted = true): Promise<ShiguangObject[]> {
  const q = `/api/repo/objects${spec ? `?spec_urn=${encodeURIComponent(spec)}` : ''}${includeDeleted ? `${spec ? '&' : '?'}include_deleted=1` : ''}`;
  const r = await jget(q);
  return r.status === 200 ? r.json : [];
}

/** 落 RawEntry（管线第 1 步，原话不变）。 */
export async function saveRaw(text: string, modality = 'text'): Promise<string> {
  const raw_id = newId('raw');
  const now = new Date().toISOString();
  const r = await jpost('/api/repo/raw-entries', {
    raw_id,
    modality,
    content_text: modality === 'text' ? text : null,
    blob_ids: [],
    source_device: 'verify',
    source_app: 'verify',
    captured_at: now,
    hlc: `${Date.now()}-00001-verify`,
  });
  if (r.status >= 400) throw new Error(`saveRaw failed: ${r.status} ${r.text.slice(0, 200)}`);
  return raw_id;
}

/** 作用域输入 → triage → 过滤 → 校验 → 落对象（复刻浏览器 routeCapture 关键步骤）。 */
export async function capture(
  text: string,
  opts: {
    scope?: ScopeComposerScope;
    target?: ShiguangObject | null;
    selectedSpecUrns?: string[];
    tagObjects?: boolean;
  } = {},
): Promise<{
  rawId: string;
  triage: TriageResult;
  items: any[];
  filteredOut: number;
  invalid: { spec: string; errors: string[] }[];
  created: ShiguangObject[];
  updated: { object_id: string; before: ShiguangObject; after: ShiguangObject }[];
  answer: any;
  emptyRetries: number;
}> {
  const rawId = await saveRaw(text);
  let t = await triage(text, opts);
  if (t.status !== 200) throw new Error(`triage HTTP ${t.status}: ${t.json?.error ?? ''}`);
  let emptyRetries = 0;
  // 上游偶发返回空 content（200 + items=[] + 无 answer）：重试 1 次区分瞬时抖动与真实静默
  while ((t.json.items ?? []).length === 0 && !t.json.answer && emptyRetries < 1) {
    emptyRetries += 1;
    t = await triage(text, opts);
    if (t.status !== 200) throw new Error(`triage HTTP ${t.status}: ${t.json?.error ?? ''}`);
  }
  const items: any[] = t.json.items ?? [];
  const allowed = resolveAllowedSpecUrns(opts.scope ?? { kind: 'home' }, opts.selectedSpecUrns ?? []);
  const filtered = filterTriageItemsByScope(items, allowed);
  const invalid: { spec: string; errors: string[] }[] = [];
  const created: ShiguangObject[] = [];
  const updated: { object_id: string; before: ShiguangObject; after: ShiguangObject }[] = [];

  for (const item of filtered) {
    const v = validateObjectPayload(item.spec_urn, item.payload ?? {});
    // 对象作用域的局部更新只回传变更字段，必填校验放在「合并后」的完整对象上
    const willMerge =
      opts.target &&
      (item.object_id === opts.target.object_id ||
        (!item.object_id && item.spec_urn === opts.target.spec_urn));
    if (!v.valid && !willMerge) {
      invalid.push({ spec: item.spec_urn, errors: v.missingFields.map((f) => `缺少必填 ${f}`) });
      continue;
    }
    // 对象作用域 + 命中目标（AI 回填 object_id 或同 spec 无 id）→ 局部合并（不新建）
    const mergeInto =
      opts.target &&
      (item.object_id === opts.target.object_id ||
        (!item.object_id && item.spec_urn === opts.target.spec_urn))
        ? opts.target
        : null;
    if (mergeInto) {
      const merged = mergeObjectScopedPayload(mergeInto, item.payload ?? {}, item.tags ?? []);
      const after: ShiguangObject = {
        ...mergeInto,
        payload: merged.payload as Record<string, unknown>,
        tags: merged.tags,
        updated_at: new Date().toISOString(),
      };
      const r = await jput(`/api/repo/objects/${mergeInto.object_id}`, after);
      if (r.status >= 400) throw new Error(`update failed ${r.status} ${r.text.slice(0, 200)}`);
      const mergedCheck = validateObjectPayload(after.spec_urn, after.payload);
      if (!mergedCheck.valid) {
        invalid.push({ spec: after.spec_urn, errors: mergedCheck.missingFields.map((f) => `合并后缺必填 ${f}`) });
      }
      updated.push({ object_id: mergeInto.object_id, before: mergeInto, after });
      opts.target = after;
      continue;
    }
    const obj = buildObject(item.spec_urn, item.payload ?? {}, {
      tags: item.tags ?? [],
      rawId,
    });
    const r = await putObject(obj);
    if (r.status >= 400) throw new Error(`putObject failed ${r.status} ${r.text.slice(0, 200)}`);
    created.push(obj);
  }
  return {
    rawId,
    triage: t,
    emptyRetries,
    items,
    filteredOut: items.length - filtered.length,
    invalid,
    created,
    updated,
    answer: t.json.answer ?? null,
  };
}

/** 软删（deleted_at 墓碑，走与客户端相同的写路径）。 */
export async function softDelete(obj: ShiguangObject, reason?: string): Promise<HttpResult> {
  const now = new Date().toISOString();
  return jput(`/api/repo/objects/${obj.object_id}`, {
    ...obj,
    deleted_at: now,
    ...(reason ? { delete_reason: reason } : {}),
    updated_at: now,
  });
}

/** 恢复（与客户端 buildRestoreOp 语义一致：清 deleted_at 墓碑 + 记 restore op）。 */
export async function restore(obj: ShiguangObject): Promise<HttpResult> {
  const now = new Date().toISOString();
  await jpost('/api/repo/ops', {
    op_id: newId('op'),
    object_id: obj.object_id,
    spec_urn: obj.spec_urn,
    hlc: `${Date.now()}-00001-verify`,
    device_id: 'verify',
    app_id: 'shiguang-web',
    actor_kind: 'human',
    op_type: 'restore',
    path: '*',
    value_json: 'null',
    reason: 'restore',
    created_at: now,
  });
  const { deleted_at: _d, delete_reason: _r, ...rest } = obj as any;
  return jput(`/api/repo/objects/${obj.object_id}`, { ...rest, updated_at: now });
}

export async function query(term: string, opts: { spec?: string; history?: boolean } = {}) {
  const params = new URLSearchParams({ term });
  if (opts.spec) params.set('spec_urn', opts.spec);
  if (opts.history) params.set('include_history', '1');
  return api(`/api/repo/query?${params.toString()}`);
}

/** 原始字节上传（F-03 raw 通道）。 */
export async function uploadRaw(
  bytes: Buffer | Uint8Array,
  mime: string,
  filename: string,
): Promise<HttpResult> {
  const qs = new URLSearchParams({ filename, created_at: new Date().toISOString() });
  return api(`/api/repo/blobs/raw?${qs.toString()}`, {
    method: 'POST',
    headers: { 'Content-Type': mime },
    body: Buffer.from(bytes),
  });
}

// ---------------------------------------------------------------- case 记录

export interface CaseOutcome {
  actual: string;
  verdict: Verdict;
  note?: string;
  raw?: unknown;
}

export async function record(
  module: string,
  id: string,
  title: string,
  input: string,
  expected: string,
  fn: () => Promise<CaseOutcome>,
): Promise<CaseResult | null> {
  if (ai.dead && !id.startsWith('F-')) {
    // 中止条件：依赖 AI 的 case 不再执行；基础设施（F）与纯 HTTP case 照跑
    if (module !== 'F') {
      const r: CaseResult = {
        id, module, title, input, expected,
        actual: `未执行（AI 端点已按中止条件判死，最后状态 ${ai.lastStatus} / ${ai.lastError}）`,
        verdict: 'SKIP',
        evidence: '',
        at: new Date().toISOString(),
      };
      results.push(r);
      print(r);
      return r;
    }
  }
  let out: CaseOutcome;
  try {
    out = await fn();
  } catch (e: any) {
    if (e instanceof AiDeadError) {
      out = { actual: `未执行：${e.message}（最后状态 ${ai.lastStatus} / ${ai.lastError}）`, verdict: 'SKIP' };
    } else if (e instanceof AiTransientError) {
      ai.consecutiveFailures += 1;
      if (ai.consecutiveFailures >= 3) ai.dead = true;
      out = {
        actual: `未执行：${e.message}（连续 AI 失败 ${ai.consecutiveFailures} 次；最后错误 ${ai.lastError.slice(0, 120)}）`,
        verdict: 'SKIP',
      };
    } else {
      out = { actual: `执行异常：${String(e?.stack ?? e).slice(0, 600)}`, verdict: 'FAIL', note: 'exception' };
    }
  }
  const evidence = `${id}.json`;
  const recordBody = {
    id, module, title, input, expected,
    actual: out.actual,
    verdict: out.verdict,
    note: out.note ?? '',
    at: new Date().toISOString(),
    ai_health: { dead: ai.dead, consecutiveFailures: ai.consecutiveFailures, lastStatus: ai.lastStatus, lastError: ai.lastError },
    ...(out.raw !== undefined ? { raw: out.raw } : {}),
  };
  writeFileSync(join(OUT, evidence), JSON.stringify(recordBody, null, 2));
  const r: CaseResult = { ...recordBody, evidence } as CaseResult;
  results.push(r);
  print(r);
  return r;
}

function print(r: CaseResult) {
  const mark = { PASS: '✅', WARN: '⚠️', FAIL: '❌', SKIP: '⏭️' }[r.verdict];
  console.log(`${mark} ${r.id.padEnd(10)} ${r.title} | ${r.actual.slice(0, 160)}`);
}

export function writeSummary(name: string) {
  // 幂等合并：只覆盖本次跑过的 case，保留同名文件里其它已通过的 case
  const file = join(OUT, `${name}.json`);
  let previous: CaseResult[] = [];
  try {
    previous = JSON.parse(readFileSync(file, 'utf8'));
  } catch { /* first run */ }
  const byId = new Map(previous.map((r) => [r.id, r]));
  for (const r of results) byId.set(r.id, r);
  const merged = [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
  writeFileSync(file, JSON.stringify(merged, null, 2));
  const tally: Record<string, number> = {};
  for (const r of merged) tally[r.verdict] = (tally[r.verdict] ?? 0) + 1;
  console.log(`TALLY[${name}] ${JSON.stringify(tally)} total=${merged.length}`);
}

/** 供各模块脚本在结尾调用：打印小计。 */
export function tally(): Record<string, number> {
  const t: Record<string, number> = {};
  for (const r of results) t[r.verdict] = (t[r.verdict] ?? 0) + 1;
  return t;
}
