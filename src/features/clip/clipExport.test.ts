import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import {
  buildClipMarkdown,
  buildClipsMarkdownArchive,
  clipSlugOf,
} from './clipUtils';

function makeClip(id: string, payload: Record<string, unknown>): ShiguangObject {
  return {
    object_id: id,
    spec_urn: SPEC_URNS.CLIP,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: ['前端', '性能'],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-12-01T02:03:04.000Z',
    updated_at: '2026-12-02T02:03:04.000Z',
  };
}

test('clipSlugOf keeps CJK/latin and strips unsafe characters', () => {
  assert.equal(clipSlugOf('Web 性能优化指南'), 'Web-性能优化指南');
  assert.equal(clipSlugOf('  a/b\\c:d*e  '), 'a-b-c-d-e');
  assert.equal(clipSlugOf('!!!'), 'clip');
});

test('buildClipMarkdown exports source info, key points and content', () => {
  const md = buildClipMarkdown(
    makeClip('c1', {
      title: 'Vite 7 发布说明',
      source_url: 'https://vite.dev/blog/2026',
      site_name: 'vite.dev',
      key_points: ['第一段摘录', '第二段摘录\n带换行'],
      content: '## 快照正文\n\n段落内容。',
      reviewed_at: '2026-12-20T08:00:00+08:00',
      progress: 0.75,
    })
  );
  assert.match(md, /^# Vite 7 发布说明/);
  assert.match(md, /- 来源站点：vite\.dev/);
  assert.match(md, /- 原文链接：https:\/\/vite\.dev\/blog\/2026/);
  // 回看时刻以查看者本地墙钟渲染（2026-12-20T08:00+08:00），偏移随时区变化，
  // 断言只锁「日期 + 已回看」语义（UTC 机器上是 2026-12-20 00:00，同样合法）。
  assert.match(md, /- 回看状态：已回看（2026-12-20 \d{2}:\d{2}）/);
  assert.match(md, /- 阅读进度：75%/);
  assert.match(md, /## 高亮摘录/);
  assert.match(md, /> 第一段摘录/);
  assert.match(md, /> 第二段摘录\n> 带换行/);
  assert.match(md, /## 离线快照/);
  assert.match(md, /## 快照正文/);
  assert.match(md, /标签：#前端 #性能/);
});

test('buildClipMarkdown falls back on empty snapshot and unreviewed state', () => {
  const md = buildClipMarkdown(
    makeClip('c2', { title: '稍后读', source_url: 'https://example.com/a', key_points: [] })
  );
  assert.match(md, /- 回看状态：未回看/);
  assert.match(md, /_（未保存离线快照）_/);
  assert.doesNotMatch(md, /## 高亮摘录/);
});

test('buildClipsMarkdownArchive joins clips with separators and a header', () => {
  const archive = buildClipsMarkdownArchive([
    makeClip('c1', { title: '第一篇', source_url: 'https://a.com', key_points: [] }),
    makeClip('c2', { title: '第二篇', source_url: 'https://b.com', key_points: [] }),
  ]);
  assert.match(archive, /^# 拾光剪藏导出/);
  assert.match(archive, /- 剪藏数量：2/);
  assert.match(archive, /# 第一篇[\s\S]*\n\n---\n\n[\s\S]*# 第二篇/);
  assert.match(archive, /# 第一篇/);
  assert.match(archive, /# 第二篇/);
});
