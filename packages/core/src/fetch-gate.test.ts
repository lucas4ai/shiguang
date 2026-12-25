/**
 * ADR-013 受控联网抓取的纯函数门禁单测。
 *
 * 覆盖三件事：
 * 1. URL 必须在用户原文里（编造 / 截短 / 借前缀都拒绝）；
 * 2. 出站请求体白名单（只有 url + expected_text，不含任何本地数据）；
 * 3. 对话级授权判定（有 URL + 明确获取意图 + 非长任务）与观察摘要裁剪。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFetchPageRequestBody,
  buildFetchPageRequestBodyFromStep,
  checkFetchPageRequest,
  decideControlledFetch,
  extractSourceUrl,
  isUrlInSourceText,
  looksLikeFetchIntent,
  normalizeUrlForCompare,
  summarizeFetchedPage,
} from './fetch-gate';

const SOURCE = '帮我把这篇 https://example.com/blog/agent-loop 抓下来整理成笔记，顺便记一下 https://vite.dev/guide/';

test('isUrlInSourceText accepts URLs copied verbatim from the user text', () => {
  assert.equal(isUrlInSourceText('https://example.com/blog/agent-loop', SOURCE), true);
  assert.equal(isUrlInSourceText('  https://vite.dev/guide  ', SOURCE), true);
  // 末尾斜杠 / 协议与主机大小写 / 百分号编码大小写都规范化
  assert.equal(isUrlInSourceText('https://example.com/blog/agent-loop/', SOURCE), true);
  assert.equal(isUrlInSourceText('HTTPS://Example.COM/blog/agent-loop', SOURCE), true);
});

test('isUrlInSourceText rejects invented, truncated and prefixed URLs', () => {
  // 模型凭空编造
  assert.equal(isUrlInSourceText('https://evil.example.org/x', SOURCE), false);
  // 截短用户给的链接（前缀命中不算）
  assert.equal(isUrlInSourceText('https://example.com/blog', SOURCE), false);
  assert.equal(isUrlInSourceText('https://example.com', SOURCE), false);
  // 改写协议
  assert.equal(isUrlInSourceText('http://example.com/blog/agent-loop', SOURCE), false);
  // 原文为空 / 参数缺失
  assert.equal(isUrlInSourceText('https://example.com', ''), false);
  assert.equal(isUrlInSourceText('', SOURCE), false);
});

test('checkFetchPageRequest maps rejections to machine-readable reasons (400 invalid_request path)', () => {
  const ok = checkFetchPageRequest({ url: 'https://example.com/blog/agent-loop', expectedText: SOURCE });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.url, 'https://example.com/blog/agent-loop');
    assert.equal(ok.expectedText, SOURCE);
  }

  const notInSource = checkFetchPageRequest({ url: 'https://evil.example.org/x', expectedText: SOURCE });
  assert.equal(notInSource.ok, false);
  if (!notInSource.ok) {
    assert.equal(notInSource.reason, 'url_not_in_source');
    assert.match(notInSource.message, /correction/);
  }

  const empty = checkFetchPageRequest({ url: '   ', expectedText: SOURCE });
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.equal(empty.reason, 'empty_url');

  const badProtocol = checkFetchPageRequest({ url: 'javascript:alert(1)', expectedText: 'javascript:alert(1)' });
  assert.equal(badProtocol.ok, false);
  if (!badProtocol.ok) assert.equal(badProtocol.reason, 'malformed_url');

  const insideNetwork = checkFetchPageRequest({
    url: 'http://127.0.0.1:3000/x',
    expectedText: '帮我抓一下 http://127.0.0.1:3000/x',
  });
  // URL 在原文里也照样返回 ok：SSRF 红线在 capture.ts 的 guardFetchUrl 里判，
  // 由路由映射成 400（与 /api/clip/capture 同一行为）。
  assert.equal(insideNetwork.ok, true);
});

test('buildFetchPageRequestBody is a strict whitelist: only url + expected_text (no local data out)', () => {
  const body = buildFetchPageRequestBody('  https://example.com/blog/agent-loop ', SOURCE);
  assert.deepEqual(body, {
    url: 'https://example.com/blog/agent-loop',
    expected_text: SOURCE,
  });
  assert.deepEqual(Object.keys(body).sort(), ['expected_text', 'url']);
  // 模型多塞的 purpose 只留在本地：不出站
  const fromStep = buildFetchPageRequestBodyFromStep(
    { url: 'https://example.com/blog/agent-loop', purpose: '写笔记' },
    SOURCE
  );
  assert.deepEqual(Object.keys(fromStep).sort(), ['expected_text', 'url']);
  assert.equal(JSON.stringify(fromStep).includes('写笔记'), false);
});

test('decideControlledFetch grants network_read only for 有 URL + 明确获取意图 + 非长任务', () => {
  const granted = decideControlledFetch(SOURCE, { isSafeUrl: () => true });
  assert.equal(granted.allowed, true);
  assert.equal(granted.url, 'https://example.com/blog/agent-loop');

  // 只有链接、没有获取意图 → 不联网（本地数据不主动外发）
  const noIntent = decideControlledFetch('https://example.com/blog/agent-loop', { isSafeUrl: () => true });
  assert.equal(noIntent.allowed, false);
  assert.equal(noIntent.reason, 'not_explicitly_requested');

  // 上传本地数据 / 处理已有对象 → 没有 URL → 不联网
  const localOnly = decideControlledFetch('帮我把这个月的账单整理成报告', { isSafeUrl: () => true });
  assert.equal(localOnly.allowed, false);
  assert.equal(localOnly.reason, 'no_url');

  // 长任务运行时一律不联网
  const longTask = decideControlledFetch(SOURCE, { longTask: true, isSafeUrl: () => true });
  assert.equal(longTask.allowed, false);
  assert.equal(longTask.reason, 'long_task');

  // 不安全的 URL（内网 / 回环）→ 不联网
  const unsafeText = '帮我抓一下 http://127.0.0.1:3000/admin';
  const unsafe = decideControlledFetch(unsafeText, { isSafeUrl: () => false });
  assert.equal(unsafe.allowed, false);
  assert.equal(unsafe.reason, 'unsafe_url');
});

test('extractSourceUrl / looksLikeFetchIntent are conservative', () => {
  assert.equal(extractSourceUrl('看看 https://example.com/a?b=1 说了什么'), 'https://example.com/a?b=1');
  assert.equal(extractSourceUrl('看看 www.example.com/a 的内容'), 'https://www.example.com/a');
  assert.equal(extractSourceUrl('把这个月的账单整理成报告'), null);
  assert.equal(looksLikeFetchIntent('帮我把这篇抓下来整理成笔记'), true);
  assert.equal(looksLikeFetchIntent('总结一下 https://a.com/x'), true);
  assert.equal(looksLikeFetchIntent('明天下午3点开会'), false);
  assert.equal(looksLikeFetchIntent(''), false);
});

test('summarizeFetchedPage clips to the observation budget and keeps the source url', () => {
  const page = {
    title: 'Agent Loop',
    site_name: 'example.com',
    final_url: 'https://example.com/blog/agent-loop',
    content_markdown: `# 标题\n\n${'正文'.repeat(800)}`,
  };
  const summary = summarizeFetchedPage(page, 600);
  assert.ok(summary.length <= 600, `摘要应 ≤600 字，实际 ${summary.length}`);
  assert.ok(summary.includes('https://example.com/blog/agent-loop'));
  assert.ok(summary.includes('Agent Loop'));
  assert.ok(summary.endsWith('…'));
  // 短正文不裁剪、不带省略号；来源 URL 必须在前（模型要能标注来源）
  const short = summarizeFetchedPage(
    { title: 'T', site_name: '', final_url: 'https://a.com', content_markdown: '短正文' },
    600
  );
  assert.equal(short, '来源：https://a.com（T）；正文：短正文');
  // 没有 final_url 时以标题开头，仍然标注「抓取」
  const noUrl = summarizeFetchedPage({ title: 'T', site_name: 'x', content_markdown: '正文' }, 600);
  assert.match(noUrl, /^抓取「T」/);
  assert.ok(noUrl.includes('正文：正文'));
});

test('normalizeUrlForCompare only normalizes for comparison', () => {
  assert.equal(normalizeUrlForCompare('HTTPS://A.com/'), 'https://a.com');
  assert.equal(normalizeUrlForCompare('https://a.com/%2f'), 'https://a.com/%2F');
  assert.equal(normalizeUrlForCompare('  https://a.com/x?y=1#z '), 'https://a.com/x?y=1#z');
  assert.equal(normalizeUrlForCompare(''), '');
});
