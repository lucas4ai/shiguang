import test from 'node:test';
import assert from 'node:assert/strict';
import { OcrError, ocrImageFile, ocrStoredBlob, OCR_MAX_IMAGE_BYTES } from './ocrClient';
import { deriveOcrTitle, buildOcrMediaObject } from '../features/ocr/ocrSave';

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

test('ocrStoredBlob posts blob_id and normalises the success payload', async () => {
  let seenUrl = '';
  let seenBody: Record<string, unknown> = {};
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    seenUrl = String(input);
    seenBody = JSON.parse(String(init?.body ?? '{}'));
    return jsonResponse({
      ok: true,
      text: '# 标题\n正文',
      chars: 8,
      truncated: false,
      provider: 'SiliconFlow · PaddleOCR-VL',
      model: 'PaddlePaddle/PaddleOCR-VL-1.5',
      latency_ms: 1200,
    });
  }) as typeof fetch;

  const result = await ocrStoredBlob('blob:sha256:abc', { fetchImpl });
  assert.equal(seenUrl, '/api/ai/ocr');
  assert.equal(seenBody.blob_id, 'blob:sha256:abc');
  assert.equal(result.text, '# 标题\n正文');
  assert.equal(result.latency_ms, 1200);
});

test('ocrImageFile uploads multipart file and rejects non-images / oversized files client-side', async () => {
  let seenBody: BodyInit | null | undefined;
  const fetchImpl = (async (_input: string | URL | Request, init?: RequestInit) => {
    seenBody = init?.body;
    return jsonResponse({
      ok: true,
      text: '识别文本',
      chars: 4,
      truncated: false,
      provider: 'p',
      model: 'm',
      latency_ms: 5,
    });
  }) as typeof fetch;

  const image = new File([new Uint8Array([137, 80, 78, 71])], 'probe.png', { type: 'image/png' });
  const ok = await ocrImageFile(image, { fetchImpl });
  assert.ok(seenBody instanceof FormData);
  assert.equal((seenBody as FormData).get('file') instanceof File, true);
  assert.equal(ok.text, '识别文本');

  await assert.rejects(
    () => ocrImageFile(new File(['plain'], 'note.txt', { type: 'text/plain' }), { fetchImpl }),
    (err: unknown) => err instanceof OcrError && err.reason === 'invalid_request'
  );
  const huge = new File([new Uint8Array(OCR_MAX_IMAGE_BYTES + 1)], 'huge.png', { type: 'image/png' });
  await assert.rejects(
    () => ocrImageFile(huge, { fetchImpl }),
    (err: unknown) => err instanceof OcrError && err.reason === 'payload_too_large'
  );
});

test('server failures surface as OcrError with reason + actionable hint', async () => {
  const fetchImpl = (async () =>
    jsonResponse(
      {
        error: 'OCR 密钥无效或无权限。',
        code: 'upstream_error',
        details: { reason: 'auth_failed', hint: '核对服务端 SILICONFLOW_API_KEY。' },
      },
      502
    )) as typeof fetch;

  await assert.rejects(
    () => ocrStoredBlob('blob:sha256:abc', { fetchImpl }),
    (err: unknown) =>
      err instanceof OcrError &&
      err.reason === 'auth_failed' &&
      err.message.includes('密钥无效') &&
      err.hint.includes('SILICONFLOW_API_KEY')
  );

  const timeoutFetch = (async () =>
    jsonResponse({ error: 'OCR 请求超时（90s），请稍后重试。', code: 'upstream_timeout', details: { reason: 'upstream_timeout', hint: '稍后再试' } }, 504)) as typeof fetch;
  await assert.rejects(
    () => ocrStoredBlob('blob:sha256:abc', { fetchImpl: timeoutFetch }),
    (err: unknown) => err instanceof OcrError && err.reason === 'upstream_timeout'
  );

  const notConfigured = (async () =>
    jsonResponse(
      { error: 'OCR 服务尚未配置', code: 'upstream_error', details: { reason: 'not_configured', hint: '填写 SILICONFLOW_API_KEY' } },
      503
    )) as typeof fetch;
  await assert.rejects(
    () => ocrStoredBlob('blob:sha256:abc', { fetchImpl: notConfigured }),
    (err: unknown) => err instanceof OcrError && err.reason === 'not_configured'
  );
});

test('deriveOcrTitle picks the first meaningful line and caps its length', () => {
  assert.equal(deriveOcrTitle('\n\n# 咖啡票据\n金额 ¥28'), '咖啡票据');
  assert.equal(deriveOcrTitle('   '), '图片文字识别');
  const long = '甲'.repeat(60);
  assert.equal(deriveOcrTitle(long), `${'甲'.repeat(40)}…`);
});

test('buildOcrMediaObject fills media defaults and stores the confirmed OCR text', () => {
  const obj = buildOcrMediaObject({
    text: '拾光 OCR 识别文本',
    blobId: 'blob:sha256:abc',
    mediaKind: 'receipt',
    deviceId: 'devA',
    now: '2026-12-29T10:00:00.000Z',
    objectId: 'obj_test',
  });
  assert.equal(obj.object_id, 'obj_test');
  assert.equal(obj.spec_urn, 'urn:shiguang:object:media:1');
  assert.equal(obj.payload.title, '拾光 OCR 识别文本');
  assert.equal(obj.payload.media_kind, 'receipt');
  assert.equal(obj.payload.ocr_text, '拾光 OCR 识别文本');
  assert.deepEqual(obj.payload.media_refs, ['blob:sha256:abc']);
  assert.deepEqual(obj.payload.timestamps, []);
  assert.equal(obj.privacy.allow_vector, true);
  assert.ok(obj.version_hlc.length > 0);
});
