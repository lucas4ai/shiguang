import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCameraErrorMessage,
  formatCaptureFilename,
  pickAudioExtension,
  pickSupportedVideoMime,
} from './mediaCapture';

test('pickSupportedVideoMime selects highest-priority supported codec', () => {
  const mime = pickSupportedVideoMime((m) => m === 'video/webm;codecs=vp8,opus' || m === 'video/webm');
  assert.equal(mime, 'video/webm;codecs=vp8,opus');
  assert.equal(pickSupportedVideoMime(() => false), undefined);
  assert.equal(pickSupportedVideoMime(undefined), undefined);
});

test('pickAudioExtension resolves common audio recorder MIME types', () => {
  assert.equal(pickAudioExtension('audio/webm;codecs=opus'), 'webm');
  assert.equal(pickAudioExtension('audio/mp4'), 'm4a');
  assert.equal(pickAudioExtension('audio/ogg'), 'ogg');
  assert.equal(pickAudioExtension(''), 'webm');
});

test('formatCaptureFilename produces date-time standardized names', () => {
  const fixed = new Date('2026-12-21T09:05:07');
  assert.equal(formatCaptureFilename('photo', 'jpg', fixed), '拍照_20261221_090507.jpg');
  assert.equal(formatCaptureFilename('video', '.webm', fixed), '录像_20261221_090507.webm');
  assert.equal(formatCaptureFilename('audio', 'webm', fixed), '录音_20261221_090507.webm');
});

test('buildCameraErrorMessage maps standard DOMException names to Chinese copy', () => {
  assert.match(buildCameraErrorMessage({ name: 'NotAllowedError' }), /权限/);
  assert.match(buildCameraErrorMessage({ name: 'NotFoundError' }), /未检测到/);
  assert.match(buildCameraErrorMessage({ name: 'NotReadableError' }), /占用/);
  assert.match(buildCameraErrorMessage(new Error('other')), /无法启动摄像头/);
});
