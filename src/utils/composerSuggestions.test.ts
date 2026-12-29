import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import {
  applyComposerSuggestion,
  getComposerSuggestions,
  type ComposerSuggestion,
} from './composerSuggestions';
import { parseConvertCommand, parseLocalObjectCommand } from '../components/shared/scopeActions';

function makeObject(
  specUrn: string,
  payload: Record<string, unknown>,
  objectId = 'obj_1'
): ShiguangObject {
  return {
    object_id: objectId,
    spec_urn: specUrn,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-02T00:00:00.000Z',
  };
}

function assertChips(list: ComposerSuggestion[], min = 2, max = 4) {
  assert.ok(list.length >= min && list.length <= max, `chips 数量应在 ${min}–${max}：${list.length}`);
  for (const item of list) {
    assert.ok(item.label.trim().length > 0, 'label 不能为空');
    assert.ok(item.label.length <= 8, `chip 文案应 ≤8 字：${item.label}`);
    assert.ok(item.template.trim().length > 0, 'template 不能为空');
    assert.ok(item.sentence.trim().length > 0, 'sentence 不能为空');
    assert.ok(item.icon.trim().length > 0, 'icon 不能为空');
  }
}

test('home scope offers 4 cross-type quick suggestions and search offers none', () => {
  const home = getComposerSuggestions({ kind: 'home' });
  assertChips(home);
  assert.equal(home.length, 4);
  assert.deepEqual(
    home.map((s) => s.label),
    ['记一笔账单', '明天提醒我', '新建日程', '整理成笔记']
  );
  // 每个模板都以可继续输入的「：」结尾（光标落在冒号后）。
  assert.ok(home.every((s) => s.template.endsWith('：')));
  assert.deepEqual(getComposerSuggestions({ kind: 'search' }), []);
});

test('type scope returns spec-specific suggestions (2–4 chips, labels ≤8)', () => {
  const expectations: Array<[string, string[]]> = [
    [SPEC_URNS.TODO, ['新建待办', '加子任务', '改截止日']],
    [SPEC_URNS.BILL, ['新建账单', '标记已付', '到期提醒']],
    [SPEC_URNS.EVENT, ['新建日程', '加参与者', '设提醒']],
    [SPEC_URNS.CONTACT, ['新建联系人', '记生日', '记电话']],
    [SPEC_URNS.NOTE, ['新建笔记', '加摘要', '追加备注']],
    [SPEC_URNS.IDEA, ['记录灵感', '推进成熟度']],
    [SPEC_URNS.TASK, ['新建任务', '设为进行中']],
    [SPEC_URNS.CLIP, ['剪藏链接', '加摘录']],
    [SPEC_URNS.MEDIA, ['新建视觉', '记 OCR', '标记已回看']],
  ];
  for (const [urn, labels] of expectations) {
    const list = getComposerSuggestions({ kind: 'type', specUrn: urn });
    assertChips(list);
    assert.deepEqual(
      list.map((s) => s.label),
      labels,
      `spec ${urn} 的推荐 chip 应匹配`
    );
  }
  // specUrn 参数优先于 scope.specUrn。
  const override = getComposerSuggestions({ kind: 'type', specUrn: SPEC_URNS.TODO }, SPEC_URNS.BILL);
  assert.ok(override.some((s) => s.label === '标记已付'));
  // 自定义对象（无内置配方）：只给「新增记录」兜底。
  const custom = getComposerSuggestions({
    kind: 'type',
    specUrn: 'urn:shiguang:object:custom:book:1',
  });
  assertChips(custom, 1, 4);
  assert.equal(custom[0].label, '新增记录');
});

test('object scope suggestions are state-aware (bill paid vs unpaid, todo open vs done)', () => {
  const unpaidBill = makeObject(SPEC_URNS.BILL, { title: '房租', amount: 3200, status: 'unpaid' });
  const paidBill = makeObject(SPEC_URNS.BILL, {
    title: '房租',
    amount: 3200,
    status: 'paid',
  });
  const unpaid = getComposerSuggestions(
    { kind: 'object', specUrn: SPEC_URNS.BILL, objectId: 'obj_1' },
    undefined,
    unpaidBill
  );
  assertChips(unpaid);
  assert.ok(unpaid.some((s) => s.template === '标记已付'));
  const paid = getComposerSuggestions(
    { kind: 'object', specUrn: SPEC_URNS.BILL, objectId: 'obj_1' },
    undefined,
    paidBill
  );
  assertChips(paid);
  assert.ok(!paid.some((s) => s.label === '标记已付'));
  assert.ok(paid.some((s) => s.label === '改金额'));

  const openTodo = makeObject(SPEC_URNS.TODO, { title: '提交周报', status: 'open' });
  const doneTodo = makeObject(SPEC_URNS.TODO, { title: '提交周报', status: 'done' });
  const openList = getComposerSuggestions(
    { kind: 'object', specUrn: SPEC_URNS.TODO, objectId: 'obj_1' },
    undefined,
    openTodo
  );
  assertChips(openList);
  assert.ok(openList.some((s) => s.template === '标记为已完成'));
  const doneList = getComposerSuggestions(
    { kind: 'object', specUrn: SPEC_URNS.TODO, objectId: 'obj_1' },
    undefined,
    doneTodo
  );
  assertChips(doneList);
  assert.ok(doneList.some((s) => s.label === '重新打开'));

  // spec 可从 target 推导（不传 specUrn 也正确）。
  const eventList = getComposerSuggestions(
    { kind: 'object', objectId: 'obj_1' },
    undefined,
    makeObject(SPEC_URNS.EVENT, { title: '周会', status: 'scheduled' })
  );
  assertChips(eventList);
  assert.ok(eventList.some((s) => s.label === '取消日程'));
});

test('object scope suggestions cover every built-in spec and custom objects', () => {
  for (const urn of [
    SPEC_URNS.TODO,
    SPEC_URNS.NOTE,
    SPEC_URNS.MEDIA,
    SPEC_URNS.IDEA,
    SPEC_URNS.TASK,
    SPEC_URNS.CLIP,
    SPEC_URNS.BILL,
    SPEC_URNS.EVENT,
    SPEC_URNS.CONTACT,
    'urn:shiguang:object:custom:book:1',
  ]) {
    const list = getComposerSuggestions(
      { kind: 'object', specUrn: urn, objectId: 'obj_1' },
      urn,
      makeObject(urn, { title: '示例' })
    );
    assertChips(list);
  }
  // 自定义对象详情：只给通用可执行动作。
  const custom = getComposerSuggestions(
    { kind: 'object', objectId: 'obj_1' },
    'urn:shiguang:object:custom:book:1',
    makeObject('urn:shiguang:object:custom:book:1', { title: '读书笔记' })
  );
  assert.deepEqual(
    custom.map((s) => s.label),
    ['追加备注', '转成待办', '转成笔记']
  );
});

test('object scope suggestion templates align with deterministic local commands', () => {
  const bill = makeObject(SPEC_URNS.BILL, { title: '房租', amount: 3200, status: 'unpaid' });
  const billTemplates = getComposerSuggestions(
    { kind: 'object', specUrn: SPEC_URNS.BILL, objectId: 'obj_1' },
    SPEC_URNS.BILL,
    bill
  ).map((s) => s.template);
  // bill 详情页的「标记已付」「改金额为」由 bill scopeHandler 确定性处理。
  assert.ok(billTemplates.includes('标记已付'));
  assert.ok(billTemplates.includes('改金额为'));
  assert.ok(billTemplates.includes('到期后提醒续费'));

  const todo = makeObject(SPEC_URNS.TODO, { title: '提交周报', status: 'open' });
  const todoTemplates = getComposerSuggestions(
    { kind: 'object', specUrn: SPEC_URNS.TODO, objectId: 'obj_1' },
    SPEC_URNS.TODO,
    todo
  ).map((s) => s.template);
  // parseLocalObjectCommand 直接识别「标记为已完成」「追加备注：…」「加子任务：…」。
  const statusTemplate = todoTemplates.find((t) => t === '标记为已完成');
  assert.ok(statusTemplate);
  assert.deepEqual(parseLocalObjectCommand(statusTemplate!, todo), {
    patch: { status: 'done' },
    merge: 'supersede',
  });
  const subtask = parseLocalObjectCommand('加子任务：带行驶证', todo);
  assert.equal(subtask?.merge, 'append');
  const subtasks = subtask?.patch.subtasks as Array<{ text: string; done: boolean }>;
  assert.equal(subtasks.length, 1);
  assert.equal(subtasks[0].text, '带行驶证');
  assert.equal(subtasks[0].done, false);
  assert.deepEqual(parseLocalObjectCommand('追加备注：周五上午去', todo), {
    patch: { notes: '周五上午去' },
    merge: 'append',
  });
  // note 详情的「转成待办」由 parseConvertCommand 识别。
  const noteTemplates = getComposerSuggestions(
    { kind: 'object', specUrn: SPEC_URNS.NOTE, objectId: 'obj_1' },
    SPEC_URNS.NOTE,
    makeObject(SPEC_URNS.NOTE, { title: '会议纪要' })
  ).map((s) => s.template);
  assert.ok(noteTemplates.includes('转成待办'));
  assert.deepEqual(parseConvertCommand('转成待办'), {
    kind: 'convert',
    targetSpecUrn: SPEC_URNS.TODO,
  });
  assert.deepEqual(parseConvertCommand('转成灵感'), {
    kind: 'convert',
    targetSpecUrn: SPEC_URNS.IDEA,
  });
});

test('applyComposerSuggestion fills the empty input and keeps the caret after a trailing colon', () => {
  const empty = applyComposerSuggestion('', '追加备注：');
  assert.equal(empty.text, '追加备注：');
  assert.equal(empty.caret, empty.text.length);
  assert.equal(empty.text[empty.caret - 1], '：');

  const withText = applyComposerSuggestion('原来的输入', '追加备注：');
  assert.equal(withText.text, '原来的输入 追加备注：');
  assert.equal(withText.caret, withText.text.length);

  const trailingSpace = applyComposerSuggestion('原来的输入  ', '标记已付');
  assert.equal(trailingSpace.text, '原来的输入 标记已付');
  assert.equal(trailingSpace.caret, trailingSpace.text.length);

  // 空模板不改变现有文本。
  assert.deepEqual(applyComposerSuggestion('abc', '   '), { text: 'abc', caret: 3 });
});

test('终态（取消 / 完成 / 失败）对象不再提示完成类主动作', () => {
  const labelsFor = (specUrn: string, payload: Record<string, unknown>) =>
    getComposerSuggestions(
      { kind: 'object', specUrn, objectId: 'obj_1' },
      specUrn,
      makeObject(specUrn, payload)
    ).map((s) => s.label);

  // 待办：已取消与已完成一样只给「重新打开」，不给「标记完成」
  for (const status of ['done', 'cancelled']) {
    const labels = labelsFor(SPEC_URNS.TODO, { title: '周报', status });
    assert.ok(!labels.includes('标记完成'), `todo ${status} 仍提示标记完成：${labels.join(',')}`);
    assert.ok(labels.includes('重新打开'));
  }
  // 账单：已取消与已付一样不再给「标记已付」
  for (const status of ['paid', 'cancelled']) {
    const labels = labelsFor(SPEC_URNS.BILL, { title: '订阅', amount: 10, status });
    assert.ok(!labels.includes('标记已付'), `bill ${status} 仍提示标记已付：${labels.join(',')}`);
  }
  // 日程：已取消与完成一样不再给「标记已完成」
  for (const status of ['done', 'cancelled']) {
    const labels = labelsFor(SPEC_URNS.EVENT, { title: '周会', status });
    assert.ok(!labels.includes('标记已完成'), `event ${status} 仍提示标记已完成：${labels.join(',')}`);
  }
  // 任务：用户取消写 failed；completed / failed / cancelled 都不再给「标记完成」
  for (const status of ['completed', 'failed', 'cancelled']) {
    const labels = labelsFor(SPEC_URNS.TASK, { title: '备份', status });
    assert.ok(!labels.includes('标记完成'), `task ${status} 仍提示标记完成：${labels.join(',')}`);
  }
});
