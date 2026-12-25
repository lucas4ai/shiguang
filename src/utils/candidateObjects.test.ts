import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import {
  CANDIDATE_BLOCK_HEADER,
  CANDIDATE_LIMITS,
  buildCandidateBlock,
  formatCandidateLine,
  matchAttendeeContacts,
  pickCandidates,
  summarizeCandidateFields,
} from './candidateObjects';

function makeObject(
  id: string,
  specUrn: string,
  payload: Record<string, unknown>,
  extra: Partial<ShiguangObject> = {}
): ShiguangObject {
  return {
    object_id: id,
    spec_urn: specUrn,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { title: id, ...payload },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
    ...extra,
  };
}

const GUOFEI = makeObject(
  'obj_guofei',
  SPEC_URNS.CONTACT,
  {
    title: '郭飞',
    category: '朋友',
    organization: '某某科技',
    phone: '13800000000',
    summary: '大学同学',
  },
  { updated_at: '2026-12-18T00:00:00.000Z' }
);

const NOTE_MEETING = makeObject(
  'obj_note_meeting',
  SPEC_URNS.NOTE,
  { title: '周会纪要 12/19', content: '会议纪要正文', category: '工作', status: 'draft' },
  { updated_at: '2026-12-19T00:00:00.000Z' }
);

const BILL_OPENAI = makeObject(
  'obj_bill_openai',
  SPEC_URNS.BILL,
  {
    title: 'OpenAI 会员续费',
    amount: 145,
    currency: 'CNY',
    status: 'unpaid',
    due_at: '2027-01-20',
  },
  { updated_at: '2026-12-20T00:00:00.000Z' }
);

test('pickCandidates: lexical hit finds the contact named in the sentence', () => {
  const hits = pickCandidates(
    '晚上我要跟郭飞聚餐，请提醒我',
    [GUOFEI, NOTE_MEETING, BILL_OPENAI],
    { kind: 'home' }
  );
  assert.ok(hits.length > 0);
  assert.equal(hits[0]!.object.object_id, 'obj_guofei');
  assert.equal(hits[0]!.source, 'match');
  assert.ok(hits[0]!.score > 0);
});

test('pickCandidates: matches title / body / tags and ranks by score then updated_at', () => {
  const bodyMatch = makeObject('obj_body', SPEC_URNS.NOTE, {
    title: '无关标题',
    content: '这里提到了车辆保养的注意事项',
  });
  const titleMatch = makeObject('obj_title', SPEC_URNS.TODO, {
    title: '车辆保养',
    status: 'open',
  });
  const tagMatch = makeObject('obj_tag', SPEC_URNS.IDEA, { title: '随手记', content: 'x' }, {
    tags: ['车辆保养'],
  });
  const hits = pickCandidates('车辆保养', [bodyMatch, titleMatch, tagMatch], { kind: 'home' });
  const order = hits.filter((h) => h.source === 'match').map((h) => h.object.object_id);
  assert.equal(order[0], 'obj_title'); // title weight 3 > tags 2 > body 1
  assert.deepEqual(order.slice(1), ['obj_tag', 'obj_body']);
});

test('pickCandidates: home sees everything, type is locked to that spec, object/search inject nothing', () => {
  const objects = [GUOFEI, NOTE_MEETING, BILL_OPENAI];
  const home = pickCandidates('郭飞 周会 纪要 OpenAI', objects, { kind: 'home' });
  assert.deepEqual(
    home.filter((h) => h.source === 'match').map((h) => h.object.object_id).sort(),
    ['obj_bill_openai', 'obj_guofei', 'obj_note_meeting']
  );

  const typeContact = pickCandidates('郭飞 周会 纪要 OpenAI', objects, {
    kind: 'type',
    specUrn: SPEC_URNS.CONTACT,
  });
  assert.deepEqual(
    typeContact.map((h) => h.object.object_id),
    ['obj_guofei']
  );
  const typeNote = pickCandidates('郭飞 周会 纪要 OpenAI', objects, {
    kind: 'type',
    specUrn: SPEC_URNS.NOTE,
  });
  assert.ok(typeNote.every((h) => h.object.spec_urn === SPEC_URNS.NOTE));

  // object scope: default target is injected in full, but cross-object
  // candidates are still surfaced (other objects may be referenced by id).
  const objectHits = pickCandidates('郭飞', objects, {
    kind: 'object',
    specUrn: SPEC_URNS.CONTACT,
    objectId: 'obj_guofei',
  });
  assert.ok(objectHits.some((h) => h.object.object_id === 'obj_guofei'));
  assert.ok(objectHits.some((h) => h.object.spec_urn !== SPEC_URNS.CONTACT));
  const objectBlock = buildCandidateBlock('郭飞', objects, {
    kind: 'object',
    specUrn: SPEC_URNS.CONTACT,
    objectId: 'obj_guofei',
  });
  assert.ok(objectBlock.ids.includes('obj_guofei'));
  assert.match(objectBlock.block, /- \[obj_guofei\] 联系人：郭飞（默认目标）/);
  assert.deepEqual(pickCandidates('郭飞', objects, { kind: 'search' }), []);
});

test('pickCandidates: empty library / no hits still returns nothing for a blank text', () => {
  assert.deepEqual(pickCandidates('郭飞', [], { kind: 'home' }), []);
  assert.deepEqual(buildCandidateBlock('郭飞', [], { kind: 'home' }), { block: '', ids: [] });
});

test('pickCandidates: soft-deleted and purged objects are never candidates', () => {
  const deleted = makeObject('obj_deleted', SPEC_URNS.CONTACT, { title: '郭飞' }, {
    deleted_at: '2026-12-20T00:00:00.000Z',
  });
  const purged = makeObject('obj_purged', SPEC_URNS.CONTACT, { title: '郭飞' }, {
    purged_at: '2026-12-21T00:00:00.000Z',
  });
  const hits = pickCandidates('郭飞', [deleted, purged, GUOFEI], { kind: 'home' });
  assert.deepEqual(
    hits.map((h) => h.object.object_id),
    ['obj_guofei']
  );
  const block = buildCandidateBlock('郭飞', [deleted, purged, GUOFEI], { kind: 'home' });
  assert.equal(block.ids.includes('obj_deleted'), false);
  assert.equal(block.ids.includes('obj_purged'), false);
  assert.ok(block.block.includes('obj_guofei'));
});

test('pickCandidates: fill pads recent-per-spec up to 4 items after sparse matches', () => {
  const objects = [GUOFEI];
  for (let i = 0; i < 6; i += 1) {
    objects.push(
      makeObject(`obj_spec_${i}`, `urn:shiguang:object:custom${i}:1`, { title: `对象 ${i}` }, {
        updated_at: `2026-12-1${i}T00:00:00.000Z`,
      })
    );
  }
  const hits = pickCandidates('郭飞', objects, { kind: 'home' });
  assert.equal(hits.filter((h) => h.source === 'match').length, 1);
  const fill = hits.filter((h) => h.source === 'fill');
  assert.equal(fill.length, CANDIDATE_LIMITS.fill);
  // Fill items are ordered by most recent update and sit after the lexical hits.
  assert.equal(hits[0]!.source, 'match');
  assert.ok(
    fill.every((entry, i) => i === 0 || fill[i - 1]!.object.updated_at >= entry.object.updated_at)
  );
});

test('pickCandidates: caps matches at 8 and the whole list at 10', () => {
  const objects: ShiguangObject[] = [];
  for (let i = 0; i < 12; i += 1) {
    objects.push(
      makeObject(`obj_hit_${i}`, SPEC_URNS.NOTE, { title: `郭飞笔记 ${i}`, content: '郭飞' })
    );
  }
  for (let i = 0; i < 6; i += 1) {
    objects.push(
      makeObject(`obj_other_${i}`, `urn:shiguang:object:other${i}:1`, { title: `其它 ${i}` })
    );
  }
  const hits = pickCandidates('郭飞', objects, { kind: 'home' });
  assert.ok(hits.length <= CANDIDATE_LIMITS.total);
  assert.equal(hits.filter((h) => h.source === 'match').length, CANDIDATE_LIMITS.matched);
});

test('buildCandidateBlock: header + per-line format, ids match the rendered lines', () => {
  const { block, ids } = buildCandidateBlock('郭飞 周会纪要', [GUOFEI, NOTE_MEETING], {
    kind: 'home',
  });
  assert.ok(block.startsWith(CANDIDATE_BLOCK_HEADER));
  const lines = block.split('\n');
  assert.equal(lines.length, 1 + ids.length);
  for (const [index, line] of lines.slice(1).entries()) {
    assert.ok(line.startsWith(`- [${ids[index]}]`));
    assert.ok(line.includes('：'));
    assert.ok(line.length <= CANDIDATE_LIMITS.line);
  }
  // Field whitelist: contact shows category/organization/phone, hides summary.
  const contactLine = lines.find((l) => l.includes('obj_guofei'))!;
  assert.match(contactLine, /联系人：郭飞/);
  assert.match(contactLine, /category=朋友/);
  assert.match(contactLine, /organization=某某科技/);
  assert.ok(!contactLine.includes('summary='));
});

test('summarizeCandidateFields truncates fields to 40 chars and arrays to 2 items', () => {
  const longText = '很长的描述'.repeat(20);
  const summary = summarizeCandidateFields(
    makeObject('obj_long', SPEC_URNS.NOTE, {
      title: '长笔记',
      category: longText,
      status: 'draft',
    })
  );
  const categoryPart = summary.split(', ').find((part) => part.startsWith('category='))!;
  assert.ok(categoryPart.length <= 'category='.length + CANDIDATE_LIMITS.field);
  assert.ok(categoryPart.endsWith('…'));

  // Arrays keep at most 2 items (media whitelist uses caption/summary; idea list below).
  const arr = summarizeCandidateFields(
    makeObject('obj_arr', SPEC_URNS.MEDIA, {
      title: '票据',
      caption: ['第一项', '第二项', '第三项'],
    })
  );
  assert.match(arr, /caption=第一项\/第二项/);
  assert.ok(!arr.includes('第三项'));
});

test('formatCandidateLine hard-caps one line at 140 chars', () => {
  const verbose = makeObject('obj_verbose', SPEC_URNS.BILL, {
    title: '超长标题'.repeat(20),
    amount: 145,
    currency: 'CNY',
    status: 'unpaid',
    due_at: '2027-01-20',
    notes: 'x'.repeat(200),
  });
  const line = formatCandidateLine(verbose);
  assert.ok(line.length <= CANDIDATE_LIMITS.line);
  assert.ok(line.startsWith(`- [obj_verbose] 账单：`));
});

test('buildCandidateBlock hard-caps the whole block at 1800 chars and drops overflow lines', () => {
  const objects: ShiguangObject[] = [];
  for (let i = 0; i < 10; i += 1) {
    objects.push(
      makeObject(`obj_${i}`, SPEC_URNS.BILL, {
        title: `账单 ${i}`,
        amount: 100 + i,
        currency: 'CNY',
        status: 'unpaid',
        due_at: '2027-01-20',
      })
    );
  }
  const { block, ids } = buildCandidateBlock(
    '账单',
    objects,
    { kind: 'home' },
    // Force long lines (140 chars each) so the 1800-char cap binds.
    { maxMatched: 10, maxFill: 0, maxTotal: 10 }
  );
  assert.ok(block.length <= CANDIDATE_LIMITS.block);
  assert.ok(ids.length <= CANDIDATE_LIMITS.total);
  assert.equal(block.split('\n').length, 1 + ids.length);
});

test('matchAttendeeContacts: unique contact title in the text is matched', () => {
  const matched = matchAttendeeContacts('晚上我要跟郭飞聚餐，请提醒我', [GUOFEI, NOTE_MEETING]);
  assert.deepEqual(
    matched.map((c) => c.object_id),
    ['obj_guofei']
  );
});

test('matchAttendeeContacts: multiple contacts are matched individually', () => {
  const zhangsan = makeObject('obj_zs', SPEC_URNS.CONTACT, { title: '张三' });
  const lisi = makeObject('obj_ls', SPEC_URNS.CONTACT, { title: '李四' });
  const matched = matchAttendeeContacts('和张三、李四吃饭', [GUOFEI, zhangsan, lisi]);
  assert.deepEqual(matched.map((c) => c.object_id).sort(), ['obj_ls', 'obj_zs']);
});

test('matchAttendeeContacts: ambiguous (same title twice) / short / deleted contacts are skipped', () => {
  const dupA = makeObject('obj_dup_a', SPEC_URNS.CONTACT, { title: '张三' });
  const dupB = makeObject('obj_dup_b', SPEC_URNS.CONTACT, { title: '张三' });
  const shortName = makeObject('obj_short', SPEC_URNS.CONTACT, { title: '王' });
  const gone = makeObject('obj_gone', SPEC_URNS.CONTACT, { title: '李四' }, {
    deleted_at: '2026-12-20T00:00:00.000Z',
  });
  const matched = matchAttendeeContacts('和王、张三、李四吃饭', [
    dupA,
    dupB,
    shortName,
    gone,
    GUOFEI,
  ]);
  assert.deepEqual(matched, []);
});

test('matchAttendeeContacts: a longer title shadows its own prefix', () => {
  const shortContact = makeObject('obj_gf', SPEC_URNS.CONTACT, { title: '郭飞' });
  const longContact = makeObject('obj_gfl', SPEC_URNS.CONTACT, { title: '郭飞龙' });
  const matched = matchAttendeeContacts('跟郭飞龙吃饭', [shortContact, longContact]);
  assert.deepEqual(
    matched.map((c) => c.object_id),
    ['obj_gfl']
  );
});
