import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  detectDocParsers,
  DOC_MAX_BYTES,
  DOC_MAX_CHARS,
  localToolEnv,
  parseDocument,
  resetDocParserProbe,
  splitCommandString,
} from './parse';

function buf(text: string): Buffer {
  return Buffer.from(text, 'utf8');
}

test('native text / Markdown / CSV / JSON / code normalize to readable Markdown', async () => {
  const md = await parseDocument({
    data: buf('# 会议纪要\r\n\r\n- 确认预算\r\n- 下周三评审\r\n'),
    filename: 'notes.md',
    mime_type: 'text/markdown',
  });
  assert.equal(md.ok, true);
  if (!md.ok) return;
  assert.equal(md.parser, 'native');
  assert.equal(md.title, '会议纪要');
  assert.match(md.text_markdown, /确认预算/);

  const csv = await parseDocument({
    data: buf('name,amount\n咖啡,28.5\n打车,43\n'),
    filename: 'expenses.csv',
    mime_type: 'text/csv',
  });
  assert.equal(csv.ok, true);
  if (!csv.ok) return;
  assert.match(csv.text_markdown, /\| name \| amount \|/);
  assert.match(csv.text_markdown, /\| 咖啡 \| 28\.5 \|/);

  const json = await parseDocument({ data: buf('{"a":1,"b":[2,3]}'), filename: 'config.json' });
  assert.equal(json.ok, true);
  if (!json.ok) return;
  assert.match(json.text_markdown, /```json/);
  assert.match(json.text_markdown, /"a": 1/);

  const code = await parseDocument({ data: buf('export const x = 1;'), filename: 'a.ts' });
  assert.equal(code.ok, true);
  if (!code.ok) return;
  assert.match(code.text_markdown, /```ts/);
});

test('native decoder handles UTF-8 BOM, UTF-16LE BOM and GBK bytes', async () => {
  const utf8Bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), buf('拾光纯文本')]);
  const res1 = await parseDocument({ data: utf8Bom, filename: 'a.txt' });
  assert.equal(res1.ok, true);
  if (!res1.ok) return;
  assert.equal(res1.text_markdown, '拾光纯文本');

  const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('拾光', 'utf16le')]);
  const res2 = await parseDocument({ data: utf16, filename: 'b.txt' });
  assert.equal(res2.ok, true);
  if (!res2.ok) return;
  assert.equal(res2.text_markdown, '拾光');

  // GBK 编码的「你好」= C4 E3 BA C3；无 BOM 且非 UTF-8 → 自动 GBK 解码
  const gbk = Buffer.from([0xc4, 0xe3, 0xba, 0xc3]);
  const res3 = await parseDocument({ data: gbk, filename: 'gbk.txt' });
  assert.equal(res3.ok, true);
  if (!res3.ok) return;
  assert.equal(res3.text_markdown, '你好');
});

test('HTML native parsing strips scripts and never keeps executable markup', async () => {
  const html = buf(
    '<html><head><meta charset="utf-8"><script>alert("xss")</script></head>' +
      '<body><h1>安全标题</h1><p>正文 &amp; 说明</p><img src=x onerror=alert(1)></body></html>'
  );
  const result = await parseDocument({ data: html, filename: 'doc.html', mime_type: 'text/html' });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.match(result.text_markdown, /# 安全标题/);
  assert.match(result.text_markdown, /正文 & 说明/);
  assert.doesNotMatch(result.text_markdown, /<script|alert\(|onerror/);
});

test('native text over 100,000 chars is truncated with truncated=true', async () => {
  const result = await parseDocument({
    data: buf('拾'.repeat(DOC_MAX_CHARS + 500)),
    filename: 'long.txt',
    mime_type: 'text/plain',
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.chars, DOC_MAX_CHARS);
  assert.equal(result.truncated, true);
  assert.ok(result.warnings.some((w) => w.includes('已截断')));
});

test('unsupported format, >25MB and encrypted files return structured failures', async () => {
  const unsupported = await parseDocument({ data: buf('hello'), filename: 'photo.png', mime_type: 'image/png' });
  assert.equal(unsupported.ok, false);
  if (unsupported.ok) return;
  assert.equal(unsupported.reason, 'unsupported_format');

  const unknown = await parseDocument({ data: buf('hello'), filename: 'archive.weirdext' });
  assert.equal(unknown.ok, false);
  if (unknown.ok) return;
  assert.equal(unknown.reason, 'unsupported_format');

  const tooLarge = await parseDocument({
    data: Buffer.alloc(DOC_MAX_BYTES + 1, 0x61),
    filename: 'huge.txt',
    mime_type: 'text/plain',
  });
  assert.equal(tooLarge.ok, false);
  if (tooLarge.ok) return;
  assert.equal(tooLarge.reason, 'too_large');

  const encryptedPdf = await parseDocument({
    data: buf('%PDF-1.7\n1 0 obj\n/Encrypt 12 0 R\n>>\n%%EOF'),
    filename: 'locked.pdf',
    mime_type: 'application/pdf',
  });
  assert.equal(encryptedPdf.ok, false);
  if (encryptedPdf.ok) return;
  assert.equal(encryptedPdf.reason, 'encrypted');

  const encryptedDocx = Buffer.concat([
    Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
    Buffer.from('EncryptedPackage', 'utf16le'),
  ]);
  const res = await parseDocument({ data: encryptedDocx, filename: 'locked.docx' });
  assert.equal(res.ok, false);
  if (res.ok) return;
  assert.equal(res.reason, 'encrypted');
});

test('localToolEnv strips proxy variables and forces NO_PROXY=*', () => {
  const prevHttp = process.env.HTTP_PROXY;
  const prevCustom = process.env.SG_TEST_PROXY;
  process.env.HTTP_PROXY = 'http://127.0.0.1:9999';
  process.env.SG_TEST_PROXY = 'http://evil.example';
  try {
    const env = localToolEnv();
    assert.equal(env.HTTP_PROXY, '');
    assert.equal(env.NO_PROXY, '*');
    assert.equal(env.SG_TEST_PROXY, undefined);
  } finally {
    if (prevHttp === undefined) delete process.env.HTTP_PROXY;
    else process.env.HTTP_PROXY = prevHttp;
    if (prevCustom === undefined) delete process.env.SG_TEST_PROXY;
    else process.env.SG_TEST_PROXY = prevCustom;
  }
});

test('splitCommandString keeps quoted paths with spaces intact', () => {
  assert.deepEqual(
    splitCommandString('"C:\\Program Files\\Python\\python.exe" -m markitdown'),
    ['C:\\Program Files\\Python\\python.exe', '-m', 'markitdown']
  );
});

// ---- optional local tools --------------------------------------------------

async function withEnv(
  patch: Record<string, string | undefined>,
  fn: () => Promise<void>
): Promise<void> {
  const saved: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(patch)) {
    saved[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  resetDocParserProbe();
  try {
    await fn();
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    resetDocParserProbe();
  }
}

async function makeFakeTool(scriptBody: string): Promise<{ dir: string; script: string; cmd: string }> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sg-fake-tool-'));
  const script = path.join(dir, 'tool.cjs');
  await fs.writeFile(script, scriptBody, 'utf8');
  return { dir, script, cmd: `"${process.execPath}" "${script}"` };
}

test('MarkItDown/LibreOffice unavailable degrades to parser_unavailable without erroring', async () => {
  await withEnv(
    {
      SHIGUANG_MARKITDOWN_CMD: '"C:\\definitely-not-installed\\markitdown.exe"',
      SHIGUANG_SOFFICE_CMD: '"C:\\definitely-not-installed\\soffice.exe"',
    },
    async () => {
      const detectors = await detectDocParsers();
      assert.equal(detectors.markitdown, false);
      assert.equal(detectors.libreoffice, false);
      const result = await parseDocument({
        data: buf('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF'),
        filename: 'report.pdf',
        mime_type: 'application/pdf',
      });
      assert.equal(result.ok, false);
      if (result.ok) return;
      assert.equal(result.reason, 'parser_unavailable');
      assert.match(result.message, /MarkItDown/);
    }
  );
});

test('MarkItDown receives only a temp file path via argv (no shell injection) and local-only env', async () => {
  const logFile = path.join(os.tmpdir(), `sg-argv-${Date.now()}-${Math.random().toString(16).slice(2)}.json`);
  const tool = await makeFakeTool(`
    const fs = require('fs');
    if (process.argv.includes('--help') || process.argv.includes('--version')) process.exit(0);
    fs.writeFileSync(process.env.SG_TEST_ARG_LOG, JSON.stringify({
      args: process.argv.slice(2),
      noProxy: process.env.NO_PROXY,
      httpProxy: process.env.HTTP_PROXY,
    }));
    process.stdout.write('# 解析成功\\n来自 MarkItDown 的正文\\n');
  `);
  const prevLog = process.env.SG_TEST_ARG_LOG;
  process.env.SG_TEST_ARG_LOG = logFile;
  try {
    await withEnv({ SHIGUANG_MARKITDOWN_CMD: tool.cmd, SHIGUANG_SOFFICE_CMD: undefined }, async () => {
      const evilName = 'report; touch /tmp/sg_injected; $(id).pdf';
      const result = await parseDocument({
        data: buf('%PDF-1.7\nhello'),
        filename: evilName,
        mime_type: 'application/pdf',
      });
      assert.equal(result.ok, true);
      if (!result.ok) return;
      assert.equal(result.parser, 'markitdown');
      assert.match(result.text_markdown, /来自 MarkItDown 的正文/);

      const log = JSON.parse(await fs.readFile(logFile, 'utf8')) as {
        args: string[];
        noProxy: string;
        httpProxy: string;
      };
      assert.equal(log.args.length, 1, 'only the temp file path should be passed');
      assert.match(log.args[0]!, /[\\/]sg-doc-[^\\/]+[\\/]/);
      assert.doesNotMatch(log.args[0]!, /sg_injected|\$\(id\)/);
      assert.equal(log.noProxy, '*');
      assert.equal(log.httpProxy, '');
    });
  } finally {
    if (prevLog === undefined) delete process.env.SG_TEST_ARG_LOG;
    else process.env.SG_TEST_ARG_LOG = prevLog;
    await fs.rm(tool.dir, { recursive: true, force: true }).catch(() => undefined);
    await fs.rm(logFile, { force: true }).catch(() => undefined);
  }
});

test('LibreOffice is used as fallback when MarkItDown is unavailable', async () => {
  const tool = await makeFakeTool(`
    const fs = require('fs');
    const path = require('path');
    if (process.argv.includes('--help') || process.argv.includes('--version')) process.exit(0);
    const args = process.argv.slice(2);
    const idx = args.indexOf('--outdir');
    const outDir = args[idx + 1];
    const input = args[args.length - 1];
    const stem = path.basename(input, path.extname(input));
    fs.writeFileSync(path.join(outDir, stem + '.txt'), 'LibreOffice 提取的正文\\n');
  `);
  try {
    await withEnv(
      {
        SHIGUANG_MARKITDOWN_CMD: '"C:\\definitely-not-installed\\markitdown.exe"',
        SHIGUANG_SOFFICE_CMD: tool.cmd,
      },
      async () => {
        const result = await parseDocument({
          data: buf('%PDF-1.7\nhello'),
          filename: 'manual.docx',
          mime_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        });
        assert.equal(result.ok, true);
        if (!result.ok) return;
        assert.equal(result.parser, 'libreoffice');
        assert.match(result.text_markdown, /LibreOffice 提取的正文/);
      }
    );
  } finally {
    await fs.rm(tool.dir, { recursive: true, force: true }).catch(() => undefined);
  }
});

test('external tool stdout above 2MB is rejected with output_too_large', async () => {
  const tool = await makeFakeTool(`if (process.argv.includes('--help')) process.exit(0); process.stdout.write('x'.repeat(3 * 1024 * 1024));`);
  try {
    await withEnv({ SHIGUANG_MARKITDOWN_CMD: tool.cmd, SHIGUANG_SOFFICE_CMD: undefined }, async () => {
      const result = await parseDocument({ data: buf('%PDF-1.7\n'), filename: 'big.pdf' });
      assert.equal(result.ok, false);
      if (result.ok) return;
      assert.equal(result.reason, 'output_too_large');
    });
  } finally {
    await fs.rm(tool.dir, { recursive: true, force: true }).catch(() => undefined);
  }
});
