import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AGENT_FORBIDDEN_TOOLS,
  AGENT_MAX_OBSERVATION_CHARS,
  AGENT_MAX_ROUNDS,
  AGENT_MAX_STEPS,
  AGENT_RELATION_KINDS,
  AGENT_TOOL_NAMES,
  AGENT_TOOL_SPECS,
  getAgentToolSpec,
  isAgentToolName,
  isAgentWriteTool,
  renderAgentToolCatalog,
  sanitizeAgentObservations,
  sanitizeAgentSteps,
  isToolAllowedForPermission,
  isToolAllowedForScopes,
  toolWhitelistForScopes,
  TOOLS_BY_PERMISSION,
  visibleAgentToolSpecs,
} from './agent-tools';

test('tool registry: 9 tools (8 local + controlled fetch_page), no C5/exec/generic-network tools', () => {
  assert.deepEqual(
    [...AGENT_TOOL_NAMES].sort(),
    [
      'answer',
      'create_object',
      'create_task',
      'fetch_page',
      'get_object',
      'patch_object',
      'search_objects',
      'set_relation',
      'set_reminder',
    ]
  );
  for (const forbidden of AGENT_FORBIDDEN_TOOLS) {
    assert.equal(isAgentToolName(forbidden), false, `${forbidden} 不得在工具白名单里`);
  }
  for (const name of ['merge_objects', 'delete_object', 'convert_object', 'purge_object', 'fetch_url', 'run_exec']) {
    assert.equal(isAgentToolName(name), false);
  }
  for (const spec of AGENT_TOOL_SPECS) {
    assert.ok(
      ['none', 'write', 'network_read'].includes(spec.side_effect),
      `${spec.name} 只能 none/write/network_read`
    );
    assert.ok(
      ['local_read', 'local_write', 'network_read'].includes(spec.permission),
      `${spec.name} 不得授予通用 network/exec`
    );
    assert.equal(
      spec.undoable,
      spec.side_effect === 'write',
      `${spec.name} undoable 必须与副作用一致（network_read 不可撤销）`
    );
    assert.ok(spec.description.length > 0 && spec.input_schema && typeof spec.input_schema === 'object');
  }
  // fetch_page 是唯一联网工具：network_read 副作用、不可撤销、参数只有 url/purpose
  const fetchSpec = getAgentToolSpec('fetch_page');
  assert.ok(fetchSpec, 'fetch_page 必须在注册表里');
  assert.equal(fetchSpec.side_effect, 'network_read');
  assert.equal(fetchSpec.permission, 'network_read');
  assert.equal(fetchSpec.undoable, false);
  assert.deepEqual(fetchSpec.input_schema.required, ['url']);
  assert.deepEqual(Object.keys(fetchSpec.input_schema.properties as object).sort(), ['purpose', 'url']);
  assert.equal(isAgentWriteTool('fetch_page'), false);
  assert.equal(isAgentWriteTool('create_object'), true);
  assert.equal(isAgentWriteTool('search_objects'), false);
  assert.equal(getAgentToolSpec('set_reminder')?.undoable, true);
});

test('renderAgentToolCatalog injects the whole registry as the single source of truth', () => {
  const catalog = renderAgentToolCatalog();
  for (const name of AGENT_TOOL_NAMES) {
    assert.ok(catalog.includes(name), `catalog 应包含 ${name}`);
  }
  for (const forbidden of ['merge_objects', 'delete_object', 'convert_object', 'purge_object']) {
    assert.equal(catalog.includes(forbidden), false, `catalog 不得出现 ${forbidden}`);
  }
  assert.match(catalog, /side_effect=write, permission=local_write, undoable=true/);
});

test('tool descriptions carry per-object applicability notes (9 built-ins + custom objects)', () => {
  // 不新增工具：仍然是 9 个白名单工具，C5 工具无处可寻。
  assert.equal(AGENT_TOOL_NAMES.length, 9);
  for (const name of [
    'search_objects',
    'get_object',
    'create_object',
    'patch_object',
    'set_relation',
    'set_reminder',
    'create_task',
    'answer',
  ]) {
    const spec = getAgentToolSpec(name);
    assert.ok(spec, `${name} 必须在注册表里`);
    assert.match(spec.description, /适用对象/, `${name} 描述需含「适用对象」说明`);
  }
  // create_object 的描述逐个点名 9 个内置对象与自定义对象 URN 形状。
  const createDescription = getAgentToolSpec('create_object')?.description ?? '';
  for (const word of ['todo', 'note', 'media', 'idea', 'task', 'clip', 'bill', 'event', 'contact', 'custom']) {
    assert.ok(createDescription.includes(word), `create_object 描述应覆盖 ${word}`);
  }
  // set_relation 描述守住 attendee 的唯一合法组合（event → contact）。
  const relationDescription = getAgentToolSpec('set_relation')?.description ?? '';
  assert.match(relationDescription, /attendee 仅 日程\(event\) → 联系人\(contact\)/);
  assert.match(relationDescription, /references 任意类型/);
  // set_reminder 描述点名无 reminder_at 字段的 media / clip。
  assert.match(getAgentToolSpec('set_reminder')?.description ?? '', /media 与 clip 无此字段/);
});

test('sanitizeAgentSteps keeps legal steps and records corrections for illegal ones', () => {
  const { steps, corrections } = sanitizeAgentSteps([
    { tool: 'search_objects', args: { query: '会议纪要', limit: 99 } },
    { tool: 'create_object', args: { spec_urn: 'urn:shiguang:object:event:1', payload: { title: '开会' }, temp_id: 'ev1', tags: ['会议'] } },
    { tool: 'set_relation', args: { src: { temp_id: 'ev1' }, dst: { object_id: 'obj_contact_1' }, kind: 'attendee' } },
    { tool: 'merge_objects', args: { source_ids: ['a'], target_id: 'b' } },
    { tool: 'set_relation', args: { src: { object_id: 'a' }, dst: { object_id: 'b' }, kind: 'derived_from' } },
    { tool: 'get_object', args: { object_id: '' } },
    { tool: 'answer', args: { text: '补充说明' } },
  ]);
  assert.equal(steps.length, 4);
  assert.deepEqual(steps[0], { tool: 'search_objects', args: { query: '会议纪要', limit: 8 } });
  assert.equal(steps[1].tool, 'create_object');
  assert.equal(steps[1].args.temp_id, 'ev1');
  assert.deepEqual(steps[2], {
    tool: 'set_relation',
    args: { src: { temp_id: 'ev1' }, dst: { object_id: 'obj_contact_1' }, kind: 'attendee' },
  });
  assert.deepEqual(steps[3], { tool: 'answer', args: { text: '补充说明' } });
  assert.ok(corrections.some((line) => line.includes('merge_objects') && line.includes('白名单')));
  assert.ok(corrections.some((line) => line.includes('derived_from')));
  assert.ok(corrections.some((line) => line.includes('get_object') && line.includes('object_id')));
});

test('sanitizeAgentSteps drops steps beyond AGENT_MAX_STEPS and non-array input', () => {
  const raw = Array.from({ length: AGENT_MAX_STEPS + 2 }, (_, i) => ({
    tool: 'search_objects',
    args: { query: `q${i}` },
  }));
  const { steps, corrections } = sanitizeAgentSteps(raw);
  assert.equal(steps.length, AGENT_MAX_STEPS);
  assert.equal(corrections.length, 2);
  assert.ok(corrections.every((line) => line.includes('步数上限')));

  assert.deepEqual(sanitizeAgentSteps(null), { steps: [], corrections: ['steps 不是数组，已忽略'] });
  assert.deepEqual(sanitizeAgentSteps('oops'), { steps: [], corrections: ['steps 不是数组，已忽略'] });
});

test('sanitizeAgentSteps enforces arg shape and create_task permission scope', () => {
  const { steps, corrections } = sanitizeAgentSteps([
    { tool: 'create_object', args: { spec_urn: 'urn:shiguang:object:event:1', payload: 'not-an-object' } },
    { tool: 'set_relation', args: { src: { object_id: 'a' }, dst: { object_id: 'b' }, kind: 'attendee' } },
    { tool: 'set_reminder', args: { object_id: 'obj_1', reminder_at: 'not-a-date' } },
    { tool: 'set_reminder', args: { object_id: 'obj_1', reminder_at: null } },
    { tool: 'create_task', args: { content: '整理账单', permission_scope: 'network' } },
    { tool: 'create_task', args: { content: '整理账单', permission_scope: 'local_write' } },
  ]);
  assert.equal(steps.length, 3);
  assert.equal(steps[0].tool, 'set_relation');
  assert.deepEqual(steps[1], { tool: 'set_reminder', args: { object_id: 'obj_1', reminder_at: null } });
  assert.equal(steps[2].tool, 'create_task');
  assert.equal(steps[2].args.permission_scope, 'local_write');
  assert.equal(corrections.length, 3);
  assert.ok(corrections.some((line) => line.includes('payload')));
  assert.ok(corrections.some((line) => line.includes('permission_scope')));
  assert.deepEqual([...AGENT_RELATION_KINDS].sort(), ['attendee', 'references', 'related_to']);
});

test('TOOLS_BY_PERMISSION: local_read/local_write have no fetch_page, network_read adds only fetch_page, network/exec stay closed (D4)', () => {
  assert.deepEqual([...TOOLS_BY_PERMISSION.local_read].sort(), ['answer', 'get_object', 'search_objects']);
  // 本地档位绝不包含联网工具（ADR-013）
  assert.equal(TOOLS_BY_PERMISSION.local_read.includes('fetch_page'), false);
  assert.equal(TOOLS_BY_PERMISSION.local_write.includes('fetch_page'), false);
  // network_read = 只读工具 + fetch_page（唯一联网工具）
  assert.deepEqual(
    [...TOOLS_BY_PERMISSION.network_read].sort(),
    ['answer', 'fetch_page', 'get_object', 'search_objects']
  );
  assert.equal(isToolAllowedForPermission('fetch_page', 'network_read'), true);
  assert.equal(isToolAllowedForPermission('fetch_page', 'local_write'), false);
  assert.equal(isToolAllowedForPermission('fetch_page', 'local_read'), false);
  assert.equal(isToolAllowedForPermission('create_object', 'network_read'), false);
  // 并集授予：对话路径 = local_write + network_read
  const union = [...toolWhitelistForScopes(['local_write', 'network_read'])].sort();
  assert.ok(union.includes('fetch_page'));
  assert.ok(union.includes('create_object'));
  assert.equal(isToolAllowedForScopes('fetch_page', ['local_write', 'network_read']), true);
  assert.equal(isToolAllowedForScopes('fetch_page', ['local_write']), false);
  assert.ok(TOOLS_BY_PERMISSION.local_write.includes('create_object'));
  assert.ok(TOOLS_BY_PERMISSION.local_write.includes('patch_object'));
  assert.ok(TOOLS_BY_PERMISSION.local_write.includes('set_relation'));
  assert.ok(TOOLS_BY_PERMISSION.local_write.includes('create_task'));
  assert.equal(isToolAllowedForPermission('create_object', 'local_read'), false);
  assert.equal(isToolAllowedForPermission('create_object', 'local_write'), true);
  assert.equal(isToolAllowedForPermission('search_objects', 'local_write'), true);
  // network / exec 在 Agent v1 不开放（D4）：白名单为空
  assert.deepEqual([...TOOLS_BY_PERMISSION.network], []);
  assert.deepEqual([...TOOLS_BY_PERMISSION.exec], []);
  assert.equal(isToolAllowedForPermission('search_objects', 'network'), false);
  assert.equal(isToolAllowedForPermission('search_objects', 'exec'), false);
  assert.deepEqual(
    visibleAgentToolSpecs('local_read').map((spec) => spec.name).sort(),
    [...TOOLS_BY_PERMISSION.local_read].sort()
  );
  assert.equal(visibleAgentToolSpecs('exec').length, 0);
});

test('sanitizeAgentSteps cleans fetch_page args (url required, purpose clipped, no local payload keys)', () => {
  const { steps, corrections } = sanitizeAgentSteps([
    { tool: 'fetch_page', args: { url: '  https://example.com/a  ', purpose: '  取正文写笔记  ' } },
    { tool: 'fetch_page', args: { url: 'https://b.com', purpose: 'x', payload: { secret: 'local' } } },
    { tool: 'fetch_page', args: { url: '   ' } },
  ]);
  assert.equal(steps.length, 2);
  assert.deepEqual(steps[0], {
    tool: 'fetch_page',
    args: { url: 'https://example.com/a', purpose: '取正文写笔记' },
  });
  // 模型多塞的本地 payload 字段被丢弃（出站门禁：只有 url / purpose）
  assert.deepEqual(Object.keys(steps[1]!.args).sort(), ['purpose', 'url']);
  assert.ok(corrections.some((line) => line.includes('fetch_page') && line.includes('url')));
});

test('sanitizeAgentSteps honours a caller-supplied step budget', () => {
  const raw = [
    { tool: 'search_objects', args: { query: 'a' } },
    { tool: 'search_objects', args: { query: 'b' } },
    { tool: 'search_objects', args: { query: 'c' } },
  ];
  const limited = sanitizeAgentSteps(raw, 2);
  assert.equal(limited.steps.length, 2);
  assert.ok(limited.corrections.some((line) => line.includes('步数上限 2')));
  assert.equal(sanitizeAgentSteps(raw, 0).steps.length, 0);
  // 越界的预算被钳制到 AGENT_MAX_STEPS
  const huge = sanitizeAgentSteps(
    Array.from({ length: AGENT_MAX_STEPS + 1 }, (_, i) => ({
      tool: 'search_objects',
      args: { query: `q${i}` },
    })),
    99
  );
  assert.equal(huge.steps.length, AGENT_MAX_STEPS);
});

test('loop caps are 3 rounds / 5 steps (ADR-007 D5)', () => {
  assert.equal(AGENT_MAX_ROUNDS, 3);
  assert.equal(AGENT_MAX_STEPS, 5);
});

test('sanitizeAgentObservations shape-cleans observations and clips summaries', () => {
  const { observations, corrections } = sanitizeAgentObservations([
    { step_index: 1, tool: 'search_objects', ok: true, result_summary: 'x'.repeat(900), extra: 'drop me' },
    { step_index: 2, tool: 'create_object', ok: false, result_summary: '缺少必填字段' },
    { step_index: 2, tool: 'patch_object', ok: true, result_summary: '重复 step_index' },
    { step_index: 0, tool: 'answer', ok: true, result_summary: '非法 step_index' },
    { step_index: 3, tool: '', ok: true, result_summary: '缺少 tool' },
    { step_index: 4, tool: 'answer', ok: 'yes', result_summary: 'ok 不是布尔值' },
    'not-an-object',
  ]);
  assert.equal(observations.length, 2);
  assert.equal(observations[0]!.step_index, 1);
  assert.equal(observations[0]!.ok, true);
  assert.equal(observations[0]!.result_summary.length, AGENT_MAX_OBSERVATION_CHARS);
  assert.deepEqual(observations[1], {
    step_index: 2,
    tool: 'create_object',
    ok: false,
    result_summary: '缺少必填字段',
  });
  assert.equal('extra' in (observations[0] as unknown as Record<string, unknown>), false);
  assert.equal(corrections.length, 5);

  assert.deepEqual(sanitizeAgentObservations(undefined), { observations: [], corrections: [] });
  assert.deepEqual(sanitizeAgentObservations('oops'), {
    observations: [],
    corrections: ['observations 不是数组，已忽略'],
  });
});
