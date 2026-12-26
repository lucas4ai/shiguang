import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ATTACHMENT_TOO_LARGE_LABEL,
  buildAttachmentSummaryLine,
  describeAttachmentState,
  stateFromParseFailure,
  tallyAttachmentStates,
  uploadPercent,
  withAttachmentState,
  withoutAttachmentState,
} from './attachmentStatus';

test('attachment status: every state has a visible label and an explicit tone', () => {
  assert.equal(describeAttachmentState(undefined), null);
  assert.match(describeAttachmentState({ status: 'uploading', progress: 42 })!.label, /42%/);
  assert.equal(describeAttachmentState({ status: 'uploading' })!.label, '上传中…');
  assert.equal(describeAttachmentState({ status: 'uploading' })!.pending, true);
  assert.equal(describeAttachmentState({ status: 'uploaded' })!.label, '已上传');
  assert.equal(describeAttachmentState({ status: 'parsing' })!.pending, true);
  assert.equal(describeAttachmentState({ status: 'parsed' })!.label, '已解析正文');
  const failed = describeAttachmentState({ status: 'parse_failed' })!;
  assert.equal(failed.label, '未解析正文，AI 仅能读文件名');
  assert.equal(failed.retryable, true);
  assert.equal(describeAttachmentState({ status: 'unreadable' })!.label, '当前引擎不支持视觉输入');
  assert.equal(
    describeAttachmentState({ status: 'too_large' })!.label,
    ATTACHMENT_TOO_LARGE_LABEL
  );
});

test('attachment status: map helpers never mutate the input map', () => {
  const base = new Map<string, { status: 'uploading' }>();
  const withOne = withAttachmentState(base, 'blob:a', { status: 'uploading' });
  assert.equal(base.size, 0);
  assert.equal(withOne.get('blob:a')?.status, 'uploading');
  const cleared = withoutAttachmentState(withOne, 'blob:a');
  assert.equal(cleared.size, 0);
  assert.equal(withoutAttachmentState(cleared, 'missing'), cleared);
});

test('attachment status: tally + final summary only fires after all states settle', () => {
  assert.equal(
    buildAttachmentSummaryLine([
      { status: 'uploading', progress: 10 },
      { status: 'parsed' },
    ]),
    null
  );
  const settled = [
    { status: 'parsed' as const },
    { status: 'parse_failed' as const },
    { status: 'unreadable' as const },
    { status: 'too_large' as const },
  ];
  assert.deepEqual(tallyAttachmentStates(settled), {
    total: 4,
    ok: 1,
    degraded: 1,
    failed: 2,
    pending: 0,
  });
  assert.equal(buildAttachmentSummaryLine(settled), '附件：成功 1 个 / 降级 3 个');
  assert.equal(buildAttachmentSummaryLine([{ status: 'parsed' }]), '附件：成功 1 个');
  assert.equal(buildAttachmentSummaryLine([]), null);
});

test('attachment status: parse failure maps too_large separately, keeps the reason text', () => {
  const tooLarge = stateFromParseFailure('too_large', '文件超过 25MB 上限。');
  assert.equal(tooLarge.status, 'too_large');
  assert.equal(tooLarge.message, '文件超过 25MB 上限。');
  const failed = stateFromParseFailure('invalid_blob');
  assert.equal(failed.status, 'parse_failed');
  assert.equal(failed.message, undefined);
  assert.match(
    describeAttachmentState(stateFromParseFailure('too_large'))!.label,
    /25MB/
  );
});

test('attachment status: uploadPercent clamps and tolerates an unknown total', () => {
  assert.equal(uploadPercent(0, 100), 0);
  assert.equal(uploadPercent(50, 100), 50);
  assert.equal(uploadPercent(100, 100), 100);
  assert.equal(uploadPercent(200, 100), 100);
  assert.equal(uploadPercent(1, 0), undefined);
  assert.equal(uploadPercent(Number.NaN, 10), undefined);
});
