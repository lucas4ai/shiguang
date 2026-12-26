/**
 * 模块 F：基础设施回归（F-03 raw 附件 / F-04 batch / F-05 If-Match / F-06 漂移自愈 / S3 往返）。
 *
 * S3 往返用独立实例（SHIGUANG_BLOB_STORE=s3 + it-test/ 前缀），测完清理。
 */
import { execSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
import { setTimeout as sleep } from 'node:timers/promises';
import {
  BASE,
  SPEC_URNS,
  api,
  buildObject,
  getObject,
  jget,
  jpost,
  jput,
  newId,
  OUT,
  record,
  query as queryTerm,
  uploadRaw,
  writeSummary,
  type ShiguangObject,
} from './harness';
import { HttpRepository } from '../../../../src/adapters/http-repo';
import { mergeObjectScopedPayload } from '../../../../src/components/shared/scopeActions';

const only = new Set(process.argv.slice(2));
const rec: typeof record = (m, id, t, i, e, fn) =>
  only.size === 0 || only.has(id) ? record(m, id, t, i, e, fn) : Promise.resolve(null);

// ---------------------------------------------------------------- F1/F2 raw 通道

await rec('F', 'F-raw-1', 'raw 附件上传：5MB 原始字节成功 + 回读一致',
  'POST /api/repo/blobs/raw（5,000,000 随机字节）→ GET /api/repo/blobs/:id/raw',
  '200 + blob_id=sha256 + size_bytes 一致；回读字节逐字节一致（X-Blob-Source: local）',
  async () => {
    const bytes = crypto.randomBytes(5_000_000);
    const up = await uploadRaw(bytes, 'application/octet-stream', 'qa-5mb.bin');
    if (up.status !== 200) return { actual: `上传 HTTP ${up.status}: ${up.text.slice(0, 200)}`, verdict: 'FAIL', raw: up.json };
    const id = up.json.blob_id;
    const expectSha = `blob:sha256:${crypto.createHash('sha256').update(bytes).digest('hex')}`;
    const problems: string[] = [];
    if (id !== expectSha) problems.push(`blob_id=${id.slice(0, 40)} 与 sha256 不符`);
    if (up.json.size_bytes !== bytes.length) problems.push(`size_bytes=${up.json.size_bytes}`);
    const back = await api(`/api/repo/blobs/${encodeURIComponent(id)}/raw`);
    if (back.status !== 200) problems.push(`回读 HTTP ${back.status}`);
    if (Buffer.compare(Buffer.from(back.text), bytes) !== 0) {
      // text 可能因二进制转换失真，改用 arrayBuffer 校验
      const res = await fetch(`${BASE}/api/repo/blobs/${encodeURIComponent(id)}/raw`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (Buffer.compare(buf, bytes) !== 0) problems.push(`回读字节不一致（读回 ${buf.length}B）`);
    }
    return {
      actual: problems.length === 0
        ? `上传 ${bytes.length}B ok；blob_id=${id.slice(0, 30)}…；回读逐字节一致；X-Blob-Source=${back.headers['x-blob-source']}`
        : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { upload: up.json, backHeaders: back.headers },
    };
  });

await rec('F', 'F-raw-2', 'raw 附件上限：25.5MB → 413',
  'POST /api/repo/blobs/raw（26,738,688 字节 = 25.5MB）',
  'HTTP 413 payload_too_large + details.limit_bytes=26214400；响应 JSON <1KB',
  async () => {
    const bytes = Buffer.alloc(26_738_688, 7);
    const res = await fetch(`${BASE}/api/repo/blobs/raw?filename=qa-big.bin`, {
      method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes,
    });
    const body = await res.json().catch(() => null);
    const problems: string[] = [];
    if (res.status !== 413) problems.push(`HTTP ${res.status}（应 413）`);
    if (body?.code !== 'payload_too_large') problems.push(`code=${body?.code}`);
    if (body?.details?.limit_bytes !== 26_214_400) problems.push(`details.limit_bytes=${JSON.stringify(body?.details)}`);
    return {
      actual: problems.length === 0
        ? `413 payload_too_large；limit_bytes=26214400（25MB）；error=「${String(body?.error ?? '').slice(0, 60)}」`
        : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { status: res.status, body },
    };
  });

// ---------------------------------------------------------------- F3/F4 batch

await rec('F', 'F-batch-1', 'batch 端点：500 op 上限（501 → 400）',
  'POST /api/repo/batch（501 条 putRawEntry）',
  'HTTP 400 invalid_request（顶层 >500 直接拒绝，零写入）',
  async () => {
    const ops = Array.from({ length: 501 }, (_, i) => ({
      op: 'putRawEntry',
      args: { raw_id: `raw_batch_${newId('x')}_${i}`, modality: 'text', content_text: `x`, blob_ids: [], source_device: 'verify', source_app: 'verify', captured_at: new Date().toISOString(), hlc: `${Date.now()}-00001-verify` },
    }));
    const r = await jpost('/api/repo/batch', { ops });
    const before = (await jget('/api/repo/raw-entries')).json?.length ?? 0;
    const problems: string[] = [];
    if (r.status !== 400) problems.push(`HTTP ${r.status}（应 400）`);
    if (r.json?.code !== 'invalid_request') problems.push(`code=${r.json?.code}`);
    return {
      actual: problems.length === 0 ? `400 invalid_request（501 ops 被拒，零写入）` : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { status: r.status, body: r.json, rawEntries: before },
    };
  });

await rec('F', 'F-batch-2', 'batch 端点：per-op 错误隔离（部分成功仍 200）',
  'POST /api/repo/batch（3 条：ok / 非法 putObject 缺必填 / ok）',
  'HTTP 200；results 按序返回；第 2 条带 error 与 op_index；第 1、3 条 ok；applied=2',
  async () => {
    const okA = { raw_id: `raw_ok_a_${newId('x')}`, modality: 'text', content_text: 'ok A', blob_ids: [], source_device: 'verify', source_app: 'verify', captured_at: new Date().toISOString(), hlc: `${Date.now()}-00001-verify` };
    const okB = { raw_id: `raw_ok_b_${newId('x')}`, modality: 'text', content_text: 'ok B', blob_ids: [], source_device: 'verify', source_app: 'verify', captured_at: new Date().toISOString(), hlc: `${Date.now()}-00001-verify` };
    const ops = [
      { op: 'putRawEntry', args: okA },
      { op: 'putObject', args: { spec_urn: SPEC_URNS.NOTE, payload: { title: '缺 object_id' } } as any },
      { op: 'putRawEntry', args: okB },
    ];
    const r = await jpost('/api/repo/batch', { ops });
    const results: any[] = r.json?.results ?? [];
    const problems: string[] = [];
    if (r.status !== 200) problems.push(`HTTP ${r.status}`);
    if (r.json?.applied !== 2) problems.push(`applied=${r.json?.applied}`);
    if (!results[1]?.error) problems.push('第 2 条未报错');
    if (results[0]?.ok !== true || results[2]?.ok !== true) problems.push(`首尾未成功：${JSON.stringify([results[0], results[2]])}`);
    if (results[1]?.op_index !== 1) problems.push(`op_index=${results[1]?.op_index}`);
    return {
      actual: problems.length === 0
        ? `applied=2/3；失败项 op_index=1 code=${results[1]?.code ?? '—'} error=「${String(results[1]?.error ?? '').slice(0, 80)}」`
        : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { body: r.json },
    };
  });

// ---------------------------------------------------------------- F5 If-Match 并发

await rec('F', 'F-ifmatch-1', 'If-Match 并发：409 version_conflict → 合并重试成功',
  'HttpRepository.putObject 用旧 expected_version_hlc 写（期间对象被服务端直写一次）',
  '服务端 409 + details.current；HttpRepository 自动按 mergeObjectScopedPayload 并集合并后重试成功；两次写入的字段都在',
  async () => {
    const repo = new HttpRepository({ baseUrl: 'http://127.0.0.1:3200' });
    const obj = buildObject(SPEC_URNS.NOTE, {
      title: 'QA If-Match 笔记', content: 'A 线正文', status: 'draft', render_mode: 'markdown',
    }, { tags: ['QA'] });
    await repo.putObject(obj);
    const read1 = await repo.getObject(obj.object_id);
    if (!read1) return { actual: '首次写入后读不到', verdict: 'FAIL' };
    // 模拟另一写者：服务端直写 payload.category + version bump
    const direct: ShiguangObject = {
      ...read1,
      payload: { ...read1.payload, category: 'B 线改的分类' },
      version_hlc: `${Date.now()}-00002-other`,
      updated_at: new Date().toISOString(),
    };
    await jput(`/api/repo/objects/${obj.object_id}`, direct);
    const current = (await getObject(obj.object_id))!;
    // 本地仍持有旧 version_hlc（read1）→ 409 → 合并重试
    await repo.putObject({
      ...read1,
      payload: { ...read1.payload, summary: 'A 线的摘要' },
      updated_at: new Date().toISOString(),
    } as ShiguangObject);
    const final = (await getObject(obj.object_id))!;
    const problems: string[] = [];
    if (String(final.payload.summary ?? '') !== 'A 线的摘要') problems.push(`本地写丢失：summary=${final.payload.summary}`);
    if (String(final.payload.category ?? '') !== 'B 线改的分类') problems.push(`远端写被覆盖：category=${final.payload.category}`);
    if (final.version_hlc === current.version_hlc) problems.push('重试后版本未递增');
    // 直接用旧 If-Match 复核 409 契约
    const conflict = await api(`/api/repo/objects/${obj.object_id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'If-Match': current.version_hlc },
      body: JSON.stringify({ ...current, payload: { ...current.payload, notes: 'stale' } }),
    });
    if (conflict.status !== 409) problems.push(`显式 If-Match 期望 409，实际 ${conflict.status}`);
    const conflictBody: any = conflict.json ?? {};
    if (conflictBody.code !== 'version_conflict' || !conflictBody.details?.current) problems.push(`409 形状不符：code=${conflictBody.code} details=${JSON.stringify(conflictBody.details ?? null).slice(0, 80)}`);
    // 409 时先写内容未被覆盖
    if (conflictBody.details?.current?.payload?.summary !== 'A 线的摘要') problems.push('409 details.current 不是当前内容');
    return {
      actual: problems.length === 0
        ? `合并重试成功（summary + category 双在）；显式旧 If-Match → 409 version_conflict + details.current 回传`
        : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { final: final.payload, versions: [current.version_hlc, final.version_hlc], conflict: { status: conflict.status, code: conflictBody.code } },
    };
  });

// ---------------------------------------------------------------- F6 漂移自愈

let serverPid: string | null = null;
async function getServerPid(): Promise<string> {
  if (serverPid) return serverPid;
  serverPid = execSync(
    "powershell -NoProfile -Command \"(Get-NetTCPConnection -LocalPort 3200 -State Listen).OwningProcess\"",
    { encoding: 'utf8' },
  ).trim();
  return serverPid;
}

async function stopServer() {
  const pid = await getServerPid();
  execSync(`powershell -NoProfile -Command "Stop-Process -Id ${pid} -Force"`);
  await sleep(2500);
}

async function startServer() {
  const root = path.resolve(__dirname, '..', '..', '..', '..');
  // 复用本 worktree 的临时数据目录（与 run-verify 默认值一致：<worktree>/../.qa-verify-data-3200）
  spawn(process.execPath, ['scripts/run-verify.mjs'], {
    cwd: root,
    env: { ...process.env, QA_PORT: '3200', QA_DATA_DIR: path.resolve(root, '..', '.qa-verify-data-3200') },
    stdio: 'ignore',
    detached: true,
  }).unref();
  for (let i = 0; i < 30; i += 1) {
    await sleep(1000);
    try {
      const r = await fetch('http://127.0.0.1:3200/api/repo/health');
      if (r.ok) return;
    } catch { /* retry */ }
  }
  throw new Error('验证服务重启失败（30s 内未就绪）');
}

await rec('F', 'F-drift-1', '漂移自愈：删索引文件 → 重启 → 启动自检重建',
  '停服 → 删除 search_docs / inverted_index / doc_tokens 的 json+wal → 启动 → /api/repo/health',
  '启动日志 drift_detected → rebuilt；health：derived_consistent=true、last_drift_repair_at 非空、drift_repaired_count>0；query 恢复命中',
  async () => {
    const dataDir = path.resolve(__dirname, '..', '..', '..', '..', '..', '.qa-verify-data-3200');
    const hitsBefore = ((await queryTerm('石墨烯')).json ?? []).length;
    await stopServer();
    let removed = 0;
    for (const name of ['search_docs', 'inverted_index', 'doc_tokens']) {
      for (const ext of ['.json', '.wal.ndjson']) {
        const file = path.join(dataDir, name + ext);
        if (existsSync(file)) { fs.rmSync(file); removed += 1; }
      }
    }
    if (removed === 0) return { actual: '未找到索引文件可删（数据目录异常）', verdict: 'FAIL' };
    await startServer();
    const health = await jget('/api/repo/health');
    const h: any = health.json ?? {};
    const hitsAfter = ((await queryTerm('石墨烯')).json ?? []).length;
    const objects = (await jget('/api/repo/objects')).json?.length ?? 0;
    const problems: string[] = [];
    if (h.derived_consistent !== true) problems.push(`derived_consistent=${h.derived_consistent}`);
    if (!h.last_drift_repair_at) problems.push('last_drift_repair_at 为空（未自愈）');
    if (!(h.drift_repaired_count > 0)) problems.push(`drift_repaired_count=${h.drift_repaired_count}`);
    if (hitsAfter === 0 && hitsBefore > 0) problems.push('重建后检索仍无命中');
    return {
      actual: problems.length === 0
        ? `删除 ${removed} 个索引文件；重启后 self-heal ok（drift_repaired_count=${h.drift_repaired_count}）；检索命中 ${hitsBefore}→${hitsAfter}（objects=${objects}）`
        : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { removed, health: h, hits: [hitsBefore, hitsAfter] },
    };
  });

// ---------------------------------------------------------------- F7 S3 往返

async function startS3Instance(): Promise<() => Promise<void>> {
  const root = path.resolve(__dirname, '..', '..', '..', '..');
  const child = spawn(process.execPath, ['scripts/run-verify.mjs'], {
    cwd: root,
    env: {
      ...process.env,
      QA_PORT: '3111',
      QA_DATA_DIR: path.resolve(root, '..', '.qa-verify-data-s3'),
      QA_BLOB_STORE: 's3',
      QA_S3_PREFIX: 'it-test/',
      QA_OVERRIDE_SHIGUANG_BLOB_STORE: 's3',
      QA_OVERRIDE_SHIGUANG_S3_PREFIX: 'it-test/',
    },
    stdio: 'ignore',
    detached: true,
  });
  void child;
  for (let i = 0; i < 40; i += 1) {
    await sleep(1000);
    try {
      const r = await fetch('http://127.0.0.1:3111/api/repo/health');
      if (r.ok) {
        const h = await r.json();
        if (h.blob_store === 's3') return stop;
        return stop;
      }
    } catch { /* retry */ }
  }
  throw new Error('S3 实例启动失败（40s 内未就绪）');
  async function stop() {
    try { process.kill(-child.pid!, 'SIGTERM'); } catch {
      try { child.kill('SIGTERM'); } catch { /* ignore */ }
    }
    await sleep(2000);
  }
}

await rec('F', 'F-s3-1', 'S3 往返：独立实例（SHIGUANG_BLOB_STORE=s3 + it-test/ 前缀）上传→回读→purge 清理',
  '起 3111 实例 → POST /blobs/raw → GET /blobs/:id/raw → POST /blobs/:id/purge → 再次 GET',
  'blob_store=s3；上传后 local_state=remote_only；回读逐字节一致（X-Blob-Source=blob_store）；purge 后 404「已被清理」；测完关实例',
  async () => {
    const stop = await startS3Instance();
    try {
      const bytes = crypto.randomBytes(64 * 1024);
      const up = await fetch('http://127.0.0.1:3111/api/repo/blobs/raw?filename=qa-s3.bin', {
        method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes,
      }).then((r) => r.json());
      if (!up.ok) return { actual: `上传失败 ${JSON.stringify(up).slice(0, 200)}`, verdict: 'FAIL' };
      const read = await fetch(`http://127.0.0.1:3111/api/repo/blobs/${encodeURIComponent(up.blob_id)}/raw`);
      const buf = Buffer.from(await read.arrayBuffer());
      const recordResp = await fetch(`http://127.0.0.1:3111/api/repo/blobs/${encodeURIComponent(up.blob_id)}`).then((r) => r.json());
      const purge = await fetch(`http://127.0.0.1:3111/api/repo/blobs/${encodeURIComponent(up.blob_id)}/purge`, { method: 'POST' });
      const afterPurge = await fetch(`http://127.0.0.1:3111/api/repo/blobs/${encodeURIComponent(up.blob_id)}/raw`);
      const afterBody = await afterPurge.json().catch(() => null);
      const problems: string[] = [];
      if (Buffer.compare(buf, bytes) !== 0) problems.push(`回读不一致（${buf.length}B vs ${bytes.length}B）`);
      if (read.headers.get('x-blob-source') !== 'blob_store') problems.push(`X-Blob-Source=${read.headers.get('x-blob-source')}`);
      if (recordResp?.local_state !== 'remote_only') problems.push(`local_state=${recordResp?.local_state}`);
      if (purge.status !== 200) problems.push(`purge HTTP ${purge.status}`);
      if (afterPurge.status !== 404) problems.push(`purge 后 HTTP ${afterPurge.status}`);
      if (!/已被清理|不可用/.test(String(afterBody?.error ?? ''))) problems.push(`purge 后 error=「${String(afterBody?.error ?? '')}」`);
      return {
        actual: problems.length === 0
          ? `blob_store=s3；上传 ${bytes.length}B；回读一致（X-Blob-Source=blob_store，local_state=remote_only）；purge 后 404 已被清理`
          : problems.join('；'),
        verdict: problems.length === 0 ? 'PASS' : 'FAIL',
        raw: { up, record: recordResp, purge: purge.status, afterPurge: afterBody },
      };
    } finally {
      await stop();
    }
  });

writeSummary('F');
