import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { Express } from 'express';
import { createApp, type ApiErrorBody } from '../ai/app';
import { ServerRepository } from '../repo/engine';
import { PersistentStore } from '../repo/store';
import { DOC_PARSE_CACHE_KEY, DOC_PARSE_CACHE_LIMIT, escapeHtml, type DocParseCache } from './routes';
import { resetDocParserProbe } from './parse';
import type { BlobRecord } from '../../packages/core/src/types';

let dataDir: string;
let repository: ServerRepository;
let app: Express;
let server: http.Server;
let base: string;

function dataUrl(text: string): string {
  return `data:text/markdown;charset=utf-8;base64,${Buffer.from(text, 'utf8').toString('base64')}`;
}

async function putBlob(
  blobId: string,
  content: string,
  filename = 'notes.md',
  mimeType = 'text/markdown'
): Promise<void> {
  const blob: BlobRecord = {
    blob_id: blobId,
    mime_type: mimeType,
    size_bytes: Buffer.byteLength(content, 'utf8'),
    filename,
    data_url: `data:${mimeType};charset=utf-8;base64,${Buffer.from(content, 'utf8').toString('base64')}`,
    local_state: 'present',
    created_at: new Date().toISOString(),
  };
  await repository.putBlob(blob);
}

test.before(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sg-doc-routes-'));
  repository = new ServerRepository(new PersistentStore({ dataDir }));
  app = createApp({ repository });
  server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  base = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await repository.close();
  await fs.rm(dataDir, { recursive: true, force: true }).catch(() => undefined);
});

test('escapeHtml escapes every dangerous character', () => {
  assert.equal(
    escapeHtml(`<script src="x" onerror='alert(1)'>&</script>`),
    '&lt;script src=&quot;x&quot; onerror=&#39;alert(1)&#39;&gt;&amp;&lt;/script&gt;'
  );
});

test('POST /api/doc/parse parses a blob and caches result by blob_id', async () => {
  await putBlob('blob:doc:cache-1', '# 项目计划\n\n下周三交付。', 'plan.md');
  const first = await fetch(`${base}/api/doc/parse`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ blob_id: 'blob:doc:cache-1' }),
  });
  assert.equal(first.status, 200);
  const parsed = (await first.json()) as {
    ok: boolean;
    parser?: string;
    title?: string;
    text_markdown?: string;
    cached?: boolean;
    chars?: number;
  };
  assert.equal(parsed.ok, true);
  assert.equal(parsed.parser, 'native');
  assert.equal(parsed.title, '项目计划');
  assert.match(parsed.text_markdown ?? '', /下周三交付/);
  assert.equal(parsed.chars, parsed.text_markdown?.length);
  assert.notEqual(parsed.cached, true);

  const second = await fetch(`${base}/api/doc/parse`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ blob_id: 'blob:doc:cache-1' }),
  });
  const cached = (await second.json()) as { ok: boolean; cached?: boolean; text_markdown?: string };
  assert.equal(cached.ok, true);
  assert.equal(cached.cached, true);
  assert.equal(cached.text_markdown, parsed.text_markdown);

  const meta = await repository.getMeta<DocParseCache>(DOC_PARSE_CACHE_KEY);
  assert.ok(meta && meta['blob:doc:cache-1']);
});

test('GET /api/doc/preview/:blob_id returns escaped HTML with CSP and no executable script', async () => {
  await putBlob(
    'blob:doc:xss-1',
    '# 标题<script>alert("xss")</script>\n\n<img src=x onerror=alert(1)> & 正文',
    'unsafe.md'
  );
  const response = await fetch(`${base}/api/doc/preview/blob:doc:xss-1`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') ?? '', /text\/html/);
  assert.match(response.headers.get('content-security-policy') ?? '', /default-src 'none'/);
  const html = await response.text();
  assert.doesNotMatch(html, /<script|<img\b/);
  assert.match(html, /&lt;script&gt;alert\(&quot;xss&quot;\)&lt;\/script&gt;/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html, /标题/);
});

test('parse / preview return 404 for missing blob and 400 for invalid input', async () => {
  const missingParse = await fetch(`${base}/api/doc/parse`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ blob_id: 'blob:doc:does-not-exist' }),
  });
  assert.equal(missingParse.status, 404);
  assert.equal(((await missingParse.json()) as ApiErrorBody).code, 'not_found');

  const missingPreview = await fetch(`${base}/api/doc/preview/blob:doc:does-not-exist`);
  assert.equal(missingPreview.status, 404);
  assert.equal(((await missingPreview.json()) as ApiErrorBody).code, 'not_found');

  const badParse = await fetch(`${base}/api/doc/parse`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  assert.equal(badParse.status, 400);
  assert.equal(((await badParse.json()) as ApiErrorBody).code, 'invalid_request');
});

test('PDF preview returns original application/pdf inline with zero conversion; parse still degrades gracefully', async () => {
  const prevMd = process.env.SHIGUANG_MARKITDOWN_CMD;
  const prevSoffice = process.env.SHIGUANG_SOFFICE_CMD;
  process.env.SHIGUANG_MARKITDOWN_CMD = '"C:\\definitely-not-installed\\markitdown.exe"';
  process.env.SHIGUANG_SOFFICE_CMD = '"C:\\definitely-not-installed\\soffice.exe"';
  resetDocParserProbe();
  try {
    const pdfBytes = '%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF';
    await putBlob('blob:doc:pdf-1', pdfBytes, 'manual.pdf', 'application/pdf');
    const parseResp = await fetch(`${base}/api/doc/parse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ blob_id: 'blob:doc:pdf-1' }),
    });
    assert.equal(parseResp.status, 200);
    const parsed = (await parseResp.json()) as { ok: boolean; reason?: string };
    assert.equal(parsed.ok, false);
    assert.equal(parsed.reason, 'parser_unavailable');

    const previewResp = await fetch(`${base}/api/doc/preview/blob:doc:pdf-1`);
    assert.equal(previewResp.status, 200);
    assert.match(previewResp.headers.get('content-type') ?? '', /application\/pdf/);
    assert.match(previewResp.headers.get('content-disposition') ?? '', /inline/);
    assert.equal(await previewResp.text(), pdfBytes);

    // Office 无解析文本且未配置 soffice → 200 preview_unavailable
    await putBlob(
      'blob:doc:docx-1',
      'PK\u0003\u0004fake-docx',
      'report.docx',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
    const officeResp = await fetch(`${base}/api/doc/preview/blob:doc:docx-1`);
    assert.equal(officeResp.status, 200);
    const office = (await officeResp.json()) as { ok: boolean; reason?: string };
    assert.equal(office.ok, false);
    assert.equal(office.reason, 'preview_unavailable');
  } finally {
    if (prevMd === undefined) delete process.env.SHIGUANG_MARKITDOWN_CMD;
    else process.env.SHIGUANG_MARKITDOWN_CMD = prevMd;
    if (prevSoffice === undefined) delete process.env.SHIGUANG_SOFFICE_CMD;
    else process.env.SHIGUANG_SOFFICE_CMD = prevSoffice;
    resetDocParserProbe();
  }
});

test('preview falls back to escaped HTML reading version when parsed text exists without soffice', async () => {
  const toolDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sg-fake-md-'));
  const script = path.join(toolDir, 'tool.cjs');
  await fs.writeFile(
    script,
    `if (process.argv.includes('--help')) process.exit(0); process.stdout.write('# 解析正文\\n<script>bad()</script> 安全内容');`,
    'utf8'
  );
  const prevMd = process.env.SHIGUANG_MARKITDOWN_CMD;
  const prevSoffice = process.env.SHIGUANG_SOFFICE_CMD;
  process.env.SHIGUANG_MARKITDOWN_CMD = `"${process.execPath}" "${script}"`;
  process.env.SHIGUANG_SOFFICE_CMD = '"C:\\definitely-not-installed\\soffice.exe"';
  resetDocParserProbe();
  try {
    await putBlob('blob:doc:pdf-html-1', '%PDF-1.7\nhello', 'report.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    const htmlResp = await fetch(`${base}/api/doc/preview/blob:doc:pdf-html-1`);
    assert.equal(htmlResp.status, 200);
    assert.match(htmlResp.headers.get('content-type') ?? '', /text\/html/);
    const html = await htmlResp.text();
    assert.doesNotMatch(html, /<script>bad/);
    assert.match(html, /&lt;script&gt;bad\(\)&lt;\/script&gt;/);

    const pdfResp = await fetch(`${base}/api/doc/preview/blob:doc:pdf-html-1?format=pdf`);
    assert.equal(pdfResp.status, 200);
    const pdfJson = (await pdfResp.json()) as { ok: boolean; reason?: string; parsed_preview?: string };
    assert.equal(pdfJson.ok, false);
    assert.equal(pdfJson.reason, 'preview_unavailable');
    assert.match(pdfJson.parsed_preview ?? '', /&lt;script&gt;/);
  } finally {
    if (prevMd === undefined) delete process.env.SHIGUANG_MARKITDOWN_CMD;
    else process.env.SHIGUANG_MARKITDOWN_CMD = prevMd;
    if (prevSoffice === undefined) delete process.env.SHIGUANG_SOFFICE_CMD;
    else process.env.SHIGUANG_SOFFICE_CMD = prevSoffice;
    resetDocParserProbe();
    await fs.rm(toolDir, { recursive: true, force: true }).catch(() => undefined);
  }
});

test('optional Office->PDF conversion runs only when SHIGUANG_SOFFICE_CMD is set and falls back silently', async () => {
  const toolDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sg-fake-soffice-'));
  const script = path.join(toolDir, 'soffice.cjs');
  await fs.writeFile(
    script,
    `const fs=require('fs');const path=require('path');
if (process.argv.includes('--version')) process.exit(0);
const a=process.argv.slice(2);const out=a[a.indexOf('--outdir')+1];const input=a[a.length-1];
const stem=path.basename(input,path.extname(input));
fs.writeFileSync(path.join(out,stem+'.pdf'),'%PDF-1.7\\nFAKE-OFFICE-PDF');`,
    'utf8'
  );
  const prevSoffice = process.env.SHIGUANG_SOFFICE_CMD;
  const prevMd = process.env.SHIGUANG_MARKITDOWN_CMD;
  process.env.SHIGUANG_MARKITDOWN_CMD = '"C:\\definitely-not-installed\\markitdown.exe"';
  process.env.SHIGUANG_SOFFICE_CMD = `"${process.execPath}" "${script}"`;
  resetDocParserProbe();
  try {
    await putBlob(
      'blob:doc:office-pdf-1',
      'PK\u0003\u0004fake-docx',
      'brief.docx',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
    const resp = await fetch(`${base}/api/doc/preview/blob:doc:office-pdf-1`);
    assert.equal(resp.status, 200);
    assert.match(resp.headers.get('content-type') ?? '', /application\/pdf/);
    assert.equal(await resp.text(), '%PDF-1.7\nFAKE-OFFICE-PDF');

    process.env.SHIGUANG_SOFFICE_CMD = '"C:\\definitely-not-installed\\soffice.exe"';
    resetDocParserProbe();
    await putBlob(
      'blob:doc:office-pdf-fail',
      'PK\u0003\u0004fake-docx',
      'brief2.docx',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
    const failResp = await fetch(`${base}/api/doc/preview/blob:doc:office-pdf-fail`);
    assert.equal(failResp.status, 200);
    assert.equal(failResp.headers.get('content-type')?.split(';')[0], 'application/json');
    const json = (await failResp.json()) as { ok: boolean; reason: string };
    assert.equal(json.ok, false);
    assert.equal(json.reason, 'preview_unavailable');
  } finally {
    if (prevSoffice === undefined) delete process.env.SHIGUANG_SOFFICE_CMD;
    else process.env.SHIGUANG_SOFFICE_CMD = prevSoffice;
    if (prevMd === undefined) delete process.env.SHIGUANG_MARKITDOWN_CMD;
    else process.env.SHIGUANG_MARKITDOWN_CMD = prevMd;
    resetDocParserProbe();
    await fs.rm(toolDir, { recursive: true, force: true }).catch(() => undefined);
  }
});

test('doc_parse_cache_v1 keeps at most 64 entries (oldest evicted)', async () => {
  const extra = 6;
  const start = 100;
  for (let i = 0; i < DOC_PARSE_CACHE_LIMIT + extra; i += 1) {
    await putBlob(`blob:doc:bulk-${start + i}`, `body ${i}`, `file-${i}.txt`, 'text/plain');
    const resp = await fetch(`${base}/api/doc/parse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ blob_id: `blob:doc:bulk-${start + i}` }),
    });
    assert.equal(resp.status, 200);
  }
  const cache = await repository.getMeta<DocParseCache>(DOC_PARSE_CACHE_KEY);
  assert.ok(cache);
  const keys = Object.keys(cache!);
  assert.equal(keys.length, DOC_PARSE_CACHE_LIMIT);
  assert.equal(cache![`blob:doc:bulk-${start}`], undefined);
  assert.ok(cache![`blob:doc:bulk-${start + DOC_PARSE_CACHE_LIMIT + extra - 1}`]);
});

test('decodeBlobDataUrl helper shape contract', async () => {
  const { decodeBlobDataUrl } = await import('./routes');
  assert.equal(decodeBlobDataUrl(dataUrl('hello'))?.data.toString('utf8'), 'hello');
  assert.equal(decodeBlobDataUrl('data:text/plain;base64,!!!'), null);
  assert.equal(decodeBlobDataUrl('not-a-data-url'), null);
});
