import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatMention,
  matchWikiLinkToNotes,
  parseObjectReferences,
  parseWikiLinks,
  type ReferenceCandidate,
} from './index';
import { SPEC_URNS, type ShiguangObject } from './types';

const CANDIDATES: ReferenceCandidate[] = [
  { object_id: 'obj_a3f2c9', title: '车辆保养', spec_urn: SPEC_URNS.TODO, updated_at: '2026-01-03T00:00:00.000Z' },
  { object_id: 'obj_91bc44', title: 'SQLite FTS5 中文分词方案对比', spec_urn: SPEC_URNS.NOTE, updated_at: '2026-01-02T00:00:00.000Z' },
  { object_id: 'obj_77aa11', title: '周会', spec_urn: SPEC_URNS.TODO, updated_at: '2026-01-01T00:00:00.000Z' },
];

test('formatMention + parseObjectReferences: id-prefix mention resolves back to the object', () => {
  const mention = formatMention(CANDIDATES[0]!);
  assert.equal(mention, '@车辆保养 a3f2c9');
  const parsed = parseObjectReferences(`明天提醒我 ${mention}，顺便看 SQLite`, CANDIDATES);
  assert.deepEqual(parsed.map((p) => p.object_id), ['obj_a3f2c9']);
  assert.equal(parsed[0]!.label, '车辆保养');
});

test('parseObjectReferences: supports parenthesized id prefix, title fallback and dedupes', () => {
  const text = '@车辆保养(a3f2) 与 @周会 以及 @SQLite FTS5 91bc 和 @车辆保养 a3f2c9，@不存在 9999';
  const parsed = parseObjectReferences(text, CANDIDATES);
  assert.deepEqual(parsed.map((p) => p.object_id), [
    'obj_a3f2c9',
    'obj_77aa11',
    'obj_91bc44',
  ]);
});

test('parseObjectReferences: empty text / empty candidates', () => {
  assert.deepEqual(parseObjectReferences('', CANDIDATES), []);
  assert.deepEqual(parseObjectReferences('@车辆保养 a3f2', []), []);
});

function makeNote(id: string, title: string, aliases: string[] = []): ShiguangObject {
  return {
    object_id: id,
    spec_urn: SPEC_URNS.NOTE,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { title, content: '', aliases },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };
}

test('parseWikiLinks + matchWikiLinkToNotes: title and alias match, misses ignored', () => {
  assert.deepEqual(parseWikiLinks('参见 [[SQLite FTS5]] 与 [[双链别名]] 和 [[空]]'), [
    'SQLite FTS5',
    '双链别名',
    '空',
  ]);
  const notes = [
    makeNote('obj_fts', 'SQLite FTS5 中文分词方案对比', ['FTS5 方案']),
    makeNote('obj_alias', '拾光设计原则', ['双链别名']),
  ];
  assert.deepEqual(matchWikiLinkToNotes('SQLite FTS5', notes), ['obj_fts']);
  assert.deepEqual(matchWikiLinkToNotes('双链别名', notes), ['obj_alias']);
  assert.deepEqual(matchWikiLinkToNotes('完全不存在的条目', notes), []);
  assert.deepEqual(matchWikiLinkToNotes('   ', notes), []);
});
