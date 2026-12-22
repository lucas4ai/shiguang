import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildValidationMessage,
  classifyFileModality,
  detectDragPreview,
  validateIncomingFiles,
} from './dropFormats';

function makeFile(name: string, type: string, sizeBytes = 1024): File {
  const content = new Uint8Array(sizeBytes);
  return new File([content], name, { type });
}

test('classifyFileModality detects MIME and extension fallbacks', () => {
  assert.equal(classifyFileModality({ name: 'photo.HEIC', type: '' }), 'image');
  assert.equal(classifyFileModality({ name: 'clip.mov', type: '' }), 'video');
  assert.equal(classifyFileModality({ name: 'memo.m4a', type: '' }), 'audio');
  assert.equal(classifyFileModality({ name: 'notes.md', type: 'text/markdown' }), 'file');
});

test('validateIncomingFiles accepts supported formats and blocks executables/oversized', () => {
  const files = [
    makeFile('shot.png', 'image/png', 2048),
    makeFile('spec.pdf', 'application/pdf', 4096),
    makeFile('report.docx', '', 1024),
    makeFile('sheet.xlsx', '', 1024),
    makeFile('slides.pptx', '', 1024),
    makeFile('doc.wps', '', 1024),
    makeFile('voice.amr', '', 512),
    makeFile('readme.md', '', 512),
    makeFile('installer.exe', 'application/octet-stream', 512),
    makeFile('huge.mp4', 'video/mp4', 26 * 1024 * 1024),
  ];

  const res = validateIncomingFiles(files, 0);
  assert.equal(res.accepted.length, 8);
  assert.deepEqual(res.rejectedUnsupported, ['installer.exe']);
  assert.deepEqual(res.rejectedTooLarge, ['huge.mp4']);
  assert.equal(res.truncatedCount, 0);
  assert.match(buildValidationMessage(res) || '', /installer\.exe/);
  assert.match(buildValidationMessage(res) || '', /25MB/);
});

test('validateIncomingFiles enforces max attachment limit and expected kind', () => {
  const files = [
    makeFile('a.png', 'image/png'),
    makeFile('b.jpg', 'image/jpeg'),
    makeFile('c.pdf', 'application/pdf'),
  ];
  const res = validateIncomingFiles(files, 7, { expectedKind: 'image' });
  assert.equal(res.accepted.length, 1);
  assert.equal(res.truncatedCount, 1);
  assert.deepEqual(res.rejectedUnsupported, ['c.pdf']);
});

test('detectDragPreview distinguishes single modality, mixed, and text/link drops', () => {
  assert.equal(detectDragPreview([{ kind: 'file', type: 'image/png' }], ['Files']), 'image');
  assert.equal(detectDragPreview([{ kind: 'file', type: 'video/mp4' }], ['Files']), 'video');
  assert.equal(detectDragPreview([{ kind: 'file', type: 'audio/mpeg' }], ['Files']), 'audio');
  assert.equal(detectDragPreview([{ kind: 'file', type: 'application/pdf' }], ['Files']), 'file');
  assert.equal(
    detectDragPreview(
      [
        { kind: 'file', type: 'image/jpeg' },
        { kind: 'file', type: 'audio/wav' },
      ],
      ['Files']
    ),
    'mixed'
  );
  assert.equal(detectDragPreview([{ kind: 'string', type: 'text/uri-list' }], ['text/uri-list']), 'link');
  assert.equal(detectDragPreview([], ['text/plain']), 'link');
  assert.equal(detectDragPreview([], []), null);
});
