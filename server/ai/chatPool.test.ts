import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregatedFailureStatus,
  createPoolState,
  describePoolFailures,
  isCandidateCoolingDown,
  isRetryableChatFailure,
  pickNextEntry,
  recordCandidateFailure,
  recordCandidateSuccess,
  scrubChatSecrets,
  type PoolEntry,
} from './chatPool';
import { createRotatingChatProvider } from './chat/rotating';
import { parseChatCandidateEnv, readAIEngineConfig } from './config';
import { describeAIEngines, resolveChatProvider } from './registry';
import { AIProviderError, type ChatProvider } from './types';

type Entry = PoolEntry & { name: string };
const entries = (...names: string[]): Entry[] =>
  names.map((name) => ({ key: `https://api.example.test/${name}`, configured: true, name }));

const CANDIDATE_ENV_KEYS = [
  'AI_CHAT_CANDIDATES',
  'AI_CHAT_MODELS',
  'AI_CHAT_BASE_URL',
  'AI_CHAT_API_KEY',
  'AI_CHAT_MODEL',
  'AI_CHAT_PROVIDER',
  'AI_CHAT_LABEL',
  'AI_CHAT_COOLDOWN_MS',
  'BYO_AI_API_KEY',
] as const;

function setEnv(values: Partial<Record<(typeof CANDIDATE_ENV_KEYS)[number], string>>): () => void {
  const previous = new Map<string, string | undefined>();
  for (const key of CANDIDATE_ENV_KEYS) previous.set(key, process.env[key]);
  for (const key of CANDIDATE_ENV_KEYS) {
    const value = values[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  return () => {
    for (const key of CANDIDATE_ENV_KEYS) {
      const value = previous.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
}

/* ----------------------------- 配置解析 ----------------------------- */
const MS_URL = 'https://api-inference.modelscope.cn/v1';
const MS_KEY = 'ms-6bedaf9e-6ac7-4946-bf0d-9af1cf51292d';

test('parseChatCandidateEnv: 分号分隔 base_url|model|api_key[|label] 按序解析', () => {
  const raw = [
    `${MS_URL}|deepseek-ai/DeepSeek-V4.1-Flash-1214|${MS_KEY}|ModelScope DS 1214`,
    `${MS_URL}|deepseek-ai/DeepSeek-V4.1-Flash-1017|${MS_KEY}`,
    `${MS_URL}|ZhipuAI/GLM-5.3-Flash|${MS_KEY}`,
  ].join(';');
  const list = parseChatCandidateEnv(raw, '', {
    base_url: 'https://open.bigmodel.cn/api/coding/paas/v4',
    api_key: 'sk-legacy',
    timeout_ms: 120_000,
    supports_vision: true,
  });
  assert.equal(list.length, 3);
  assert.deepEqual(
    list.map((c) => c.model),
    [
      'deepseek-ai/DeepSeek-V4.1-Flash-1214',
      'deepseek-ai/DeepSeek-V4.1-Flash-1017',
      'ZhipuAI/GLM-5.3-Flash',
    ]
  );
  assert.equal(list[0]!.label, 'ModelScope DS 1214');
  assert.equal(list[0]!.api_key, MS_KEY);
  assert.equal(list[0]!.base_url, MS_URL);
  assert.equal(list[0]!.supports_vision, false);
  assert.equal(list[0]!.configured, true);
  assert.equal(list[0]!.key, `${MS_URL}::deepseek-ai/DeepSeek-V4.1-Flash-1214`);
  assert.ok(!JSON.stringify(list.map((c) => c.label)).includes(MS_KEY));
});

test('parseChatCandidateEnv: JSON 数组、继承共享 key、去重与非法行忽略', () => {
  const raw = JSON.stringify([
    { base_url: MS_URL, model: 'deepseek-ai/DeepSeek-V4.1-Flash-1214', api_key: MS_KEY },
    { base_url: 'https://open.bigmodel.cn/api/coding/paas/v4', model: 'glm-4.5' },
    { base_url: MS_URL, model: 'deepseek-ai/DeepSeek-V4.1-Flash-1214', api_key: 'dup' },
    { base_url: '', model: 'ignored' },
    { base_url: 'http://169.254.169.254/v1', model: 'blocked', api_key: 'x' },
  ]);
  const list = parseChatCandidateEnv(raw, '', {
    base_url: 'https://open.bigmodel.cn/api/coding/paas/v4',
    api_key: 'sk-legacy',
    timeout_ms: 90_000,
    supports_vision: true,
  });
  assert.equal(list.length, 2);
  assert.equal(list[0]!.api_key, MS_KEY);
  assert.equal(list[1]!.api_key, 'sk-legacy', '相同 base_url 继承共享 key');
  assert.equal(list[1]!.label.includes('sk-legacy'), false);
  assert.equal(list[0]!.configured, true);
});

test('parseChatCandidateEnv: 兼容 docker --env-file 保留的整串引号', () => {
  const raw = `"${MS_URL}|deepseek-ai/DeepSeek-V4.1-Flash-1214:auto|${MS_KEY}|ModelScope DS-1214;${MS_URL}|ZhipuAI/GLM-5.3-Flash:auto|${MS_KEY}|ModelScope GLM-5.3"`;
  const restore = setEnv({ AI_CHAT_CANDIDATES: raw });
  try {
    const config = readAIEngineConfig();
    assert.equal(config.chat.candidates.length, 2);
    assert.equal(config.chat.candidates[0]!.base_url, MS_URL);
    assert.equal(config.chat.candidates[1]!.label, 'ModelScope GLM-5.3');
    assert.ok(config.chat.candidates.every((c) => c.configured));
  } finally {
    restore();
  }
});

test('parseChatCandidateEnv: AI_CHAT_MODELS + 共享 base/key 兼容旧配置', () => {
  const list = parseChatCandidateEnv('', 'glm-4.5;glm-4.6,glm-4.5v', {
    base_url: 'https://open.bigmodel.cn/api/coding/paas/v4',
    api_key: 'sk-legacy',
    timeout_ms: 120_000,
    supports_vision: true,
  });
  assert.deepEqual(
    list.map((c) => c.model),
    ['glm-4.5', 'glm-4.6', 'glm-4.5v']
  );
  assert.equal(list[2]!.supports_vision, true);
  assert.ok(list.every((c) => c.api_key === 'sk-legacy' && c.configured));
});

/* ----------------------------- 纯状态机 ----------------------------- */
test('pickNextEntry: 按 cursor 轮转、跳过未配置候选、不修改传入 state', () => {
  const list: Entry[] = [
    { key: 'a', configured: true, name: 'A' },
    { key: 'b', configured: false, name: 'B' },
    { key: 'c', configured: true, name: 'C' },
  ];
  let state = createPoolState();
  const original = JSON.stringify(state);
  const seen: string[] = [];
  for (let i = 0; i < 4; i += 1) {
    const picked = pickNextEntry(list, state, 1000);
    assert.ok(picked);
    seen.push(picked!.entry.name);
    state = picked!.state;
  }
  assert.deepEqual(seen, ['A', 'C', 'A', 'C']);
  assert.equal(JSON.stringify(createPoolState()), original, 'pickNextEntry 是纯函数');
});

test('失败冷却：429 触发短期降权、到期后重新参与；成功立即清除冷却', () => {
  const list = entries('A', 'B', 'C');
  let state = createPoolState();
  const t0 = 10_000;
  assert.equal(pickNextEntry(list, state, t0)!.entry.name, 'A');

  state = recordCandidateFailure(state, 'https://api.example.test/A', new AIProviderError('chat', '429', 429), t0, 60_000);
  assert.equal(isCandidateCoolingDown(state, 'https://api.example.test/A', t0 + 1), true);
  const p1 = pickNextEntry(list, state, t0 + 1)!;
  assert.equal(p1.entry.name, 'B');
  const p2 = pickNextEntry(list, p1.state, t0 + 2)!;
  assert.equal(p2.entry.name, 'C');
  const p3 = pickNextEntry(list, p2.state, t0 + 3)!;
  assert.equal(p3.entry.name, 'B', 'A 仍在冷却');

  // 冷却到期：A 重新回到轮转
  assert.equal(isCandidateCoolingDown(p3.state, 'https://api.example.test/A', t0 + 60_001), false);
  assert.equal(pickNextEntry(list, { ...p3.state, cursor: 0 }, t0 + 60_001)!.entry.name, 'A');

  // 成功清除冷却
  state = recordCandidateFailure(state, 'https://api.example.test/A', new AIProviderError('chat', '429', 429), t0 + 60_001, 60_000);
  state = recordCandidateSuccess(state, 'https://api.example.test/A');
  assert.equal(isCandidateCoolingDown(state, 'https://api.example.test/A', t0 + 60_002), false);
});

test('400 请求错误切换下一个但不冷却；全部冷却取最早到期者兜底', () => {
  const list = entries('A', 'B', 'C');
  let state = createPoolState();
  const first = pickNextEntry(list, state, 1000)!;
  assert.equal(first.entry.name, 'A');
  state = recordCandidateFailure(first.state, 'https://api.example.test/A', new AIProviderError('chat', 'bad model', 400), 1000, 60_000);
  assert.equal(isCandidateCoolingDown(state, 'https://api.example.test/A', 1001), false);
  assert.equal(pickNextEntry(list, state, 1001)!.entry.name, 'B');

  state = {
    cursor: 0,
    cooldowns: {
      'https://api.example.test/A': 5000,
      'https://api.example.test/B': 9000,
      'https://api.example.test/C': 7000,
    },
  };
  const fallback = pickNextEntry(list, state, 1000);
  assert.ok(fallback!.fromCooldownFallback);
  assert.equal(fallback!.entry.name, 'A', 'A 最早到期');
  assert.equal(isRetryableChatFailure(new AIProviderError('chat', 'timeout', 504)), true);
  assert.equal(isRetryableChatFailure(new AIProviderError('chat', 'bad', 400)), false);
});

test('聚合失败原因并脱敏，不泄漏 API key', () => {
  const failures = [
    { key: 'k1', label: 'ModelScope', model: 'DS-1214', error: new Error(`401 ${MS_KEY}`) },
    { key: 'k2', label: 'Zhipu', model: 'glm-4.5', error: new AIProviderError('chat', '429 rate limited', 429) },
  ];
  const summary = describePoolFailures(failures, [MS_KEY]);
  assert.ok(summary.includes('ModelScope（DS-1214）'));
  assert.ok(summary.includes('Zhipu（glm-4.5）'));
  assert.ok(summary.includes('429 rate limited'));
  assert.equal(summary.includes(MS_KEY), false);
  assert.equal(scrubChatSecrets(`key=${MS_KEY}`, [MS_KEY]).includes(MS_KEY), false);
  assert.equal(aggregatedFailureStatus(failures), 502);
  assert.equal(aggregatedFailureStatus([failures[1]!]), 429);
});

/* ----------------------------- 轮询 Provider ----------------------------- */
function stubProvider(
  name: string,
  opts: { supports_vision?: boolean; complete?: () => Promise<{ text: string }> } = {}
): ChatProvider {
  return {
    id: 'openai_compatible',
    label: name,
    model: `${name}-model`,
    base_url: `https://${name}.example.test/v1`,
    configured: true,
    supports_vision: opts.supports_vision ?? false,
    complete: async () => {
      const res = opts.complete ? await opts.complete() : { text: `ok:${name}` };
      return {
        text: res.text,
        provider_id: 'openai_compatible',
        provider_label: name,
        model: `${name}-model`,
        latency_ms: 1,
      };
    },
  };
}

test('RotatingChatProvider: 连续请求按候选顺序轮转并返回实际胜出模型', async () => {
  const provider = createRotatingChatProvider({
    candidates: [stubProvider('A'), stubProvider('B'), stubProvider('C')],
    state: createPoolState(),
    now: () => 1000,
  });
  const req = { messages: [{ role: 'user' as const, content: 'ping' }] };
  const results = [await provider.complete(req), await provider.complete(req), await provider.complete(req)];
  assert.deepEqual(
    results.map((r) => r.model),
    ['A-model', 'B-model', 'C-model']
  );
  assert.deepEqual(
    results.map((r) => r.provider_label),
    ['A', 'B', 'C']
  );
});

test('RotatingChatProvider: 429 自动切换下一个并冷却，到期恢复；视觉混合池不声称支持视觉', async () => {
  let clock = 1000;
  let aCalls = 0;
  const a = stubProvider('A', {
    complete: async () => {
      aCalls += 1;
      throw new AIProviderError('openai_compatible', `HTTP 429 ${MS_KEY}`, 429);
    },
  });
  const provider = createRotatingChatProvider({
    candidates: [a, stubProvider('B', { supports_vision: true }), stubProvider('C')],
    state: createPoolState(),
    cooldown_ms: 60_000,
    now: () => clock,
    secrets: [MS_KEY],
  });
  const req = { messages: [{ role: 'user' as const, content: 'ping' }] };
  assert.equal(provider.supports_vision, false, '混合池视觉交给 AI_VISION_*');

  const r1 = await provider.complete(req);
  assert.equal(r1.provider_label, 'B', 'A 429 → 自动切到 B');
  assert.equal(aCalls, 1);
  assert.equal(isCandidateCoolingDown(provider.pool_state, 'https://A.example.test/v1::A-model', clock), true);

  const r2 = await provider.complete(req);
  assert.equal(r2.provider_label, 'C', 'A 冷却期跳过');
  assert.equal(aCalls, 1);

  clock += 60_001;
  provider.pool_state.cursor = 0;
  const r3 = await provider.complete(req);
  assert.equal(r3.provider_label, 'B', 'A 冷却到期重新参与（仍失败则切到下一个）');
  assert.equal(aCalls, 2, 'A 已重新参与轮转');
});

test('RotatingChatProvider: 全部失败保留各候选原因且 429 全失败返回 429', async () => {
  const provider = createRotatingChatProvider({
    candidates: [
      stubProvider('A', { complete: async () => { throw new AIProviderError('chat', 'A limited', 429); } }),
      stubProvider('B', { complete: async () => { throw new AIProviderError('chat', 'B limited', 429); } }),
    ],
    state: createPoolState(),
    cooldown_ms: 1000,
  });
  await assert.rejects(
    provider.complete({ messages: [{ role: 'user', content: 'ping' }] }),
    (err: unknown) => {
      assert.ok(err instanceof AIProviderError);
      assert.equal(err.status, 429);
      assert.ok(err.message.includes('全部 2 个 AI 候选均失败'));
      assert.ok(err.message.includes('A limited') && err.message.includes('B limited'));
      return true;
    }
  );
});

/* ----------------------------- 注册表 / 描述 ----------------------------- */
test('resolveChatProvider: 候选池 + 旧模型兜底，describeAIEngines 不泄漏密钥', () => {
  const raw = `${MS_URL}|deepseek-ai/DeepSeek-V4.1-Flash-1214|${MS_KEY};${MS_URL}|ZhipuAI/GLM-5.3-Flash|${MS_KEY}`;
  const restore = setEnv({
    AI_CHAT_PROVIDER: 'openai_compatible',
    AI_CHAT_BASE_URL: 'https://open.bigmodel.cn/api/coding/paas/v4',
    AI_CHAT_API_KEY: 'sk-zhipu-legacy-secret',
    AI_CHAT_MODEL: 'glm-4.5',
    AI_CHAT_CANDIDATES: raw,
    AI_CHAT_COOLDOWN_MS: '45000',
  });
  try {
    const config = readAIEngineConfig();
    assert.equal(config.chat.candidates.length, 2);
    assert.equal(config.chat.candidate_cooldown_ms, 45_000);
    const resolved = resolveChatProvider(undefined, config);
    assert.ok('candidate_labels' in resolved.provider, '多候选返回轮询 Provider');
    const labels = (resolved.provider as unknown as { candidate_labels: string[] }).candidate_labels;
    assert.equal(labels.length, 3, '2 个 ModelScope 候选 + 1 个旧智谱兜底');
    assert.ok(labels.some((l) => l.includes('glm-4.5')));

    const description = describeAIEngines(config);
    assert.equal(description.chat.pool.length, 2);
    assert.deepEqual(
      description.chat.pool.map((c) => c.model),
      ['deepseek-ai/DeepSeek-V4.1-Flash-1214', 'ZhipuAI/GLM-5.3-Flash']
    );
    assert.ok(description.chat.pool.every((c) => c.has_api_key && c.key_source === 'server_env'));
    assert.equal(JSON.stringify(description).includes(MS_KEY), false);
    assert.equal(JSON.stringify(description).includes('sk-zhipu-legacy-secret'), false);
  } finally {
    restore();
  }
});

test('无 AI_CHAT_CANDIDATES / AI_CHAT_MODELS 时保持原有单引擎链路', () => {
  const restore = setEnv({
    AI_CHAT_PROVIDER: 'openai_compatible',
    AI_CHAT_BASE_URL: 'https://open.bigmodel.cn/api/coding/paas/v4',
    AI_CHAT_API_KEY: 'sk-zhipu-only',
    AI_CHAT_MODEL: 'glm-4.5',
  });
  try {
    const config = readAIEngineConfig();
    assert.equal(config.chat.candidates.length, 0);
    const resolved = resolveChatProvider(undefined, config);
    assert.equal('candidate_labels' in resolved.provider, false, '单引擎不包轮询层');
    assert.equal(resolved.provider.model, 'glm-4.5');
    assert.equal(describeAIEngines(config).chat.pool.length, 0);
  } finally {
    restore();
  }
});
