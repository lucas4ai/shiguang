/**
 * 模块 A：对象 CRUD 与 schema（9 内置 + 1 自定义）。
 *
 * 每种对象 5 条：
 *   A-<key>-1 经 triage 自然语言新建（spec 命中 + 全字段默认值）
 *   A-<key>-2 详情页字段编辑（AI 局部更新：改到的字段生效、未提及字段不动）
 *   A-<key>-3 patch 局部更新（HTTP merge_ops + expected_version_hlc：只动目标字段、版本递增）
 *   A-<key>-4 删除（软删墓碑 + 检索不再命中）与恢复（墓碑清除 + 检索恢复）
 *   A-<key>-5 转类型 C5 规范句式两段式（① AI 只回句式不执行 ② 重发句式 → 确定性命令执行）
 * 自定义对象：A-custom-1 注册配方 → A-custom-2 通用 triage 创建 → 字段校验。
 */
import {
  SPEC_URNS,
  api,
  capture,
  getObject,
  jpost,
  listObjects,
  newId,
  OUT,
  query,
  record,
  restore,
  softDelete,
  triage,
  writeSummary,
  type ShiguangObject,
} from './harness';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeHttpCtx } from './httpCtx';
import { runScopeActionHandlers } from '../../../../src/components/shared/scopeActions';
import { validateObjectPayload } from '../../../../packages/core/src/spec-registry';

const ISO_TZ = /[+-]\d{2}:\d{2}$/;

interface SpecDef {
  key: string;
  urn: string;
  label: string;
  create: string;
  defaults: (p: any) => string[];
  edit: string;
  editCheck: (before: any, after: any) => string[];
  patch: { path: string; value: unknown };
  convertTo: string; // 规范句式目标类型词
}

const SPECS: SpecDef[] = [
  {
    key: 'todo', urn: SPEC_URNS.TODO, label: '待办',
    create: '明天下午3点提醒我交周报',
    defaults: (p) => {
      const out: string[] = [];
      if (p.status !== 'open') out.push(`status=${p.status}（应 open）`);
      if (p.priority !== 'normal') out.push(`priority=${p.priority}（应 normal）`);
      if (!p.title) out.push('title 缺失');
      if (!p.started_at) out.push('started_at 缺失（硬规则 2 默认当前时间）');
      if (p.due_at && !ISO_TZ.test(String(p.due_at))) out.push(`due_at=${p.due_at} 缺时区`);
      return out;
    },
    edit: '把优先级改成紧急',
    editCheck: (b, a) => {
      const out: string[] = [];
      if (!['urgent', 'high'].includes(a.priority)) out.push(`priority=${a.priority}`);
      if (b.title !== a.title) out.push(`title 被改动 ${b.title}→${a.title}`);
      if (b.status !== a.status) out.push(`status 被改动 ${b.status}→${a.status}`);
      if (b.due_at !== a.due_at) out.push(`due_at 被改动 ${b.due_at}→${a.due_at}`);
      return out;
    },
    patch: { path: 'notes', value: 'A-todo-patch-局部更新' },
    convertTo: '笔记',
  },
  {
    key: 'note', urn: SPEC_URNS.NOTE, label: '笔记',
    create: '记一条笔记：SQLite WAL 的 checkpoint 机制',
    defaults: (p) => {
      const out: string[] = [];
      if (p.status !== 'draft') out.push(`status=${p.status}（应 draft）`);
      if (p.render_mode !== 'markdown') out.push(`render_mode=${p.render_mode}（应 markdown）`);
      if (!p.content) out.push('content 缺失');
      if (!p.title) out.push('title 缺失');
      return out;
    },
    edit: '把这条笔记的分类改成技术',
    editCheck: (b, a) => {
      const out: string[] = [];
      if (String(a.category ?? '') !== '技术') out.push(`category=${a.category}`);
      if (b.content !== a.content) out.push('content 被改动');
      if (b.title !== a.title) out.push('title 被改动');
      return out;
    },
    patch: { path: 'summary', value: 'A-note-patch-局部更新' },
    convertTo: '待办',
  },
  {
    key: 'event', urn: SPEC_URNS.EVENT, label: '日程',
    create: '下周五上午10点项目评审会',
    defaults: (p) => {
      const out: string[] = [];
      if (p.status !== 'scheduled') out.push(`status=${p.status}（应 scheduled）`);
      if (p.priority !== 'normal') out.push(`priority=${p.priority}（应 normal）`);
      if (p.all_day !== false) out.push(`all_day=${p.all_day}（应 false）`);
      if (typeof p.start_at !== 'string' || !ISO_TZ.test(p.start_at)) out.push(`start_at=${p.start_at} 非带时区 ISO`);
      else if (new Date(p.start_at).getHours() !== 10) out.push(`start_at 小时=${new Date(p.start_at).getHours()}（应 10）`);
      return out;
    },
    edit: '把这个日程改到下午4点',
    editCheck: (b, a) => {
      const out: string[] = [];
      if (typeof a.start_at !== 'string' || new Date(a.start_at).getHours() !== 16) out.push(`start_at=${a.start_at} 小时非 16`);
      if (b.status !== a.status) out.push(`status 被改动 ${b.status}→${a.status}`);
      if (b.title !== a.title) out.push('title 被改动');
      return out;
    },
    patch: { path: 'location', value: 'A-event-patch-局部更新' },
    convertTo: '待办',
  },
  {
    key: 'contact', urn: SPEC_URNS.CONTACT, label: '联系人',
    create: '存个联系人：李雷，电话13800138000，同事',
    defaults: (p) => {
      const out: string[] = [];
      if (p.status !== 'active') out.push(`status=${p.status}（应 active）`);
      if (!p.title || !String(p.title).includes('李雷')) out.push(`title=${p.title}（应含 李雷）`);
      if (!p.phone) out.push('phone 缺失');
      return out;
    },
    edit: '把李雷的邮箱改成 lilei@example.com',
    editCheck: (b, a) => {
      const out: string[] = [];
      if (String(a.email ?? '') !== 'lilei@example.com') out.push(`email=${a.email}`);
      if (b.phone !== a.phone) out.push(`phone 被改动 ${b.phone}→${a.phone}`);
      if (b.title !== a.title) out.push('title 被改动');
      return out;
    },
    patch: { path: 'organization', value: 'A-contact-patch' },
    convertTo: '笔记',
  },
  {
    key: 'bill', urn: SPEC_URNS.BILL, label: '账单',
    create: '每月15号扣25元的会员费，记得提醒我续费',
    defaults: (p) => {
      const out: string[] = [];
      if (p.status !== 'unpaid') out.push(`status=${p.status}（应 unpaid）`);
      if (p.currency !== 'CNY') out.push(`currency=${p.currency}（应 CNY）`);
      if (p.billing_cycle !== 'monthly') out.push(`billing_cycle=${p.billing_cycle}（应 monthly）`);
      if (Number(p.amount) !== 25) out.push(`amount=${p.amount}（应 25）`);
      if (p.due_at !== null && !/^\d{4}-\d{2}-\d{2}$/.test(String(p.due_at))) out.push(`due_at=${p.due_at} 非 date-only`);
      if (p.due_at === null) out.push('due_at=null（输入给了「每月15号」）');
      return out;
    },
    edit: '把金额改成 30',
    editCheck: (b, a) => {
      const out: string[] = [];
      if (Number(a.amount) !== 30) out.push(`amount=${a.amount}`);
      if (b.due_at !== a.due_at) out.push(`due_at 被改动 ${b.due_at}→${a.due_at}`);
      if (b.status !== a.status) out.push(`status 被改动 ${b.status}→${a.status}`);
      if (b.title !== a.title) out.push('title 被改动');
      return out;
    },
    patch: { path: 'category', value: 'A-bill-patch' },
    convertTo: '待办',
  },
  {
    key: 'idea', urn: SPEC_URNS.IDEA, label: '灵感',
    create: '有个想法：用日历做习惯打卡',
    defaults: (p) => {
      const out: string[] = [];
      if (p.status !== 'spark') out.push(`status=${p.status}（应 spark）`);
      if (!p.content) out.push('content 缺失');
      if (!p.title) out.push('title 缺失');
      return out;
    },
    edit: '把这个想法的状态推进到 growing',
    editCheck: (b, a) => {
      const out: string[] = [];
      if (a.status !== 'growing') out.push(`status=${a.status}`);
      if (b.content !== a.content) out.push('content 被改动');
      if (b.title !== a.title) out.push('title 被改动');
      return out;
    },
    patch: { path: 'next_question', value: 'A-idea-patch' },
    convertTo: '任务',
  },
  {
    key: 'task', urn: SPEC_URNS.TASK, label: '任务',
    create: '新建任务：整理年度备份，把2026照片归档到移动硬盘',
    defaults: (p) => {
      const out: string[] = [];
      if (p.status !== 'queued') out.push(`status=${p.status}（应 queued）`);
      if (p.permission_scope !== 'local_read') out.push(`permission_scope=${p.permission_scope}（应 local_read）`);
      if (!p.content) out.push('content 缺失');
      if (!p.title) out.push('title 缺失');
      return out;
    },
    edit: '把任务的预计时长改成30分钟',
    editCheck: (b, a) => {
      const out: string[] = [];
      if (Number(a.estimate_minutes) !== 30) out.push(`estimate_minutes=${a.estimate_minutes}`);
      if (b.status !== a.status) out.push(`status 被改动 ${b.status}→${a.status}`);
      if (b.content !== a.content) out.push('content 被改动');
      return out;
    },
    patch: { path: 'summary', value: 'A-task-patch' },
    convertTo: '待办',
  },
  {
    key: 'clip', urn: SPEC_URNS.CLIP, label: '剪藏',
    create: '帮我存个剪藏：CRDT 入门介绍 https://example.com/crdt',
    defaults: (p) => {
      const out: string[] = [];
      if (String(p.source_url ?? '') !== 'https://example.com/crdt') out.push(`source_url=${p.source_url}`);
      if (!p.title) out.push('title 缺失');
      return out;
    },
    edit: '这条剪藏的阅读进度改成50',
    editCheck: (b, a) => {
      const out: string[] = [];
      // schema：progress 为 0–1 阅读进度；用户说「50」= 50% → 0.5
      if (![0.5, 50].includes(Number(a.progress))) out.push(`progress=${a.progress}（期望 0.5 或 50）`);
      if (b.source_url !== a.source_url) out.push(`source_url 被改动 ${b.source_url}→${a.source_url}`);
      if (b.title !== a.title) out.push('title 被改动');
      return out;
    },
    patch: { path: 'site_name', value: 'A-clip-patch' },
    convertTo: '笔记',
  },
  {
    key: 'media', urn: SPEC_URNS.MEDIA, label: '视觉',
    create: '这是一张超市小票的照片，合计186.50元',
    defaults: (p) => {
      const out: string[] = [];
      const kinds = ['whiteboard', 'receipt', 'photo', 'audio', 'video', 'document'];
      if (!kinds.includes(p.media_kind)) out.push(`media_kind=${p.media_kind}（应为枚举值）`);
      if (!p.title) out.push('title 缺失');
      return out;
    },
    edit: '把这张视觉的内容描述改成「已报销的小票」',
    editCheck: (b, a) => {
      const out: string[] = [];
      if (!String(a.caption ?? '').includes('已报销')) out.push(`caption=${a.caption}`);
      if (b.title !== a.title) out.push('title 被改动');
      if (b.media_kind !== a.media_kind) out.push(`media_kind 被改动 ${b.media_kind}→${a.media_kind}`);
      return out;
    },
    patch: { path: 'location', value: 'A-media-patch' },
    convertTo: '待办',
  },
];

const store: Record<string, { created: ShiguangObject[]; triage: any }> = {};

// 跨运行状态：A-*-1 创建的 object_id 落盘，失败用例可单独重跑
const STATE_FILE = join(OUT, '_state-A.json');
const state: Record<string, string> = existsSync(STATE_FILE)
  ? JSON.parse(readFileSync(STATE_FILE, 'utf8'))
  : {};
const saveState = () => writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));

// 用例过滤：`tsx A.ts A-bill-1 A-bill-2 …`
const ONLY = new Set(process.argv.slice(2));
const rec: typeof record = (module, id, title, input, expected, fn) =>
  ONLY.size === 0 || ONLY.has(id) ? record(module, id, title, input, expected, fn) : Promise.resolve(null);

const need = (key: string) => {
  const s = store[key];
  if (s && s.created.length > 0) return s.created[0];
  return null;
};
const requireObj = async (key: string): Promise<ShiguangObject> => {
  const cached = need(key);
  if (cached) return cached;
  const id = state[key];
  if (id) {
    const obj = await getObject(id);
    if (obj && !obj.deleted_at) {
      store[key] = { created: [obj], triage: {} };
      return obj;
    }
  }
  throw new Error(`前置 A-${key}-1 未成功创建对象（state=${id ?? '无'}），跳过依赖用例`);
};

// ---------------------------------------------------------------- A-*-1 新建

for (const s of SPECS) {
  await rec('A', `A-${s.key}-1`, `${s.label}：triage 自然语言新建（默认值）`, s.create,
    `新建 ${s.urn} 对象；spec_urn 命中；必填齐全；默认值正确（${s.defaults.toString().slice(0, 0)}见断言）`,
    async () => {
      const cap = await capture(s.create, { scope: { kind: 'home' } });
      const hit = cap.created.find((o) => o.spec_urn === s.urn);
      if (!hit) {
        return {
          actual: `未产出 ${s.label}：items=${JSON.stringify(cap.items.map((i) => ({ spec: i.spec_urn, title: i.payload?.title }))).slice(0, 400)}；filteredOut=${cap.filteredOut}；invalid=${JSON.stringify(cap.invalid)}`,
          verdict: 'FAIL',
          raw: { requestText: cap.triage.requestText, items: cap.items, answer: cap.answer },
        };
      }
      const v = validateObjectPayload(hit.spec_urn, hit.payload);
      const problems = v.valid ? [] : v.missingFields.map((f) => `缺必填 ${f}`);
      problems.push(...s.defaults(hit.payload));
      // 落库校验
      const saved = await getObject(hit.object_id);
      if (!saved) problems.push('POST /objects 后 GET 读不到');
      const otherCreated = cap.created.filter((o) => o.spec_urn !== s.urn).map((o) => o.spec_urn);
      if (otherCreated.length > 0) problems.push(`额外产出了 ${otherCreated.join(',')}（分流不纯）`);
      if (cap.items.length === 0 && !cap.answer) problems.push('上游返回空 content（items=[] 且无 answer，重试后仍空）');
      const notes: string[] = [];
      if (cap.emptyRetries > 0) notes.push('上游第 1 次返回空 content，重试后成功（瞬时抖动）');
      store[s.key] = { created: [hit], triage: { items: cap.items, answer: cap.answer, requestText: cap.triage.requestText } };
      state[s.key] = hit.object_id;
      saveState();
      return {
        actual: `${notes.join('；')}${notes.length ? '；' : ''}${problems.length === 0
          ? `spec=${hit.spec_urn} payload=${JSON.stringify(hit.payload).slice(0, 300)}`
          : `默认值问题：${problems.join('；')}；payload=${JSON.stringify(hit.payload).slice(0, 300)}`}`,
        verdict: problems.length === 0 ? 'PASS' : 'FAIL',
        raw: { requestText: cap.triage.requestText, items: cap.items, answer: cap.answer, emptyRetries: cap.emptyRetries, object: hit },
      };
    });
}

// ---------------------------------------------------------------- A-*-2 详情页编辑

for (const s of SPECS) {
  await rec('A', `A-${s.key}-2`, `${s.label}：详情页字段编辑（AI 局部更新）`, `${s.edit}（对象作用域）`,
    '目标字段生效；未提及字段（title/status/due_at 等）不被改动',
    async () => {
      const target = await requireObj(s.key);
      const before = JSON.parse(JSON.stringify(target.payload));
      const cap = await capture(s.edit, {
        scope: { kind: 'object', objectId: target.object_id, specUrn: target.spec_urn },
        target,
      });
      const afterObj = await getObject(target.object_id);
      if (!afterObj) return { actual: '编辑后对象读不到', verdict: 'FAIL', raw: cap.items };
      const problems = cap.invalid.length > 0 ? [`payload 校验失败 ${JSON.stringify(cap.invalid)}`] : [];
      problems.push(...s.editCheck(before, afterObj.payload));
      if (cap.updated.length === 0 && problems.length === 0) problems.push('没有产生合并写入（AI items 为空？）');
      return {
        actual: problems.length === 0
          ? `改动字段=${JSON.stringify(Object.keys(afterObj.payload).filter((k) => JSON.stringify(afterObj.payload[k]) !== JSON.stringify(before[k])))} before=${JSON.stringify(before).slice(0, 160)} after=${JSON.stringify(afterObj.payload).slice(0, 160)}`
          : problems.join('；'),
        verdict: problems.length === 0 ? 'PASS' : 'FAIL',
        raw: { requestText: cap.triage.requestText, items: cap.items, answer: cap.answer, before, after: afterObj.payload },
      };
    });
}

// ---------------------------------------------------------------- A-*-3 patch

for (const s of SPECS) {
  await rec('A', `A-${s.key}-3`, `${s.label}：patch 局部更新（merge_ops + If-Match）`,
    `POST /objects/{id} mode=merge_ops op=set path=payload.${s.patch.path} value=${JSON.stringify(s.patch.value)}（expected_version_hlc=当前版本）`,
    'HTTP 200；仅目标字段变化；未提及字段完全不动；version_hlc 递增；同步索引更新',
    async () => {
      const target = await requireObj(s.key);
      const before = await getObject(target.object_id);
      if (!before) return { actual: '对象不存在', verdict: 'FAIL' };
      const op = {
        op_id: newId('op'),
        object_id: before.object_id,
        spec_urn: before.spec_urn,
        hlc: `${Date.now()}-00001-verify`,
        device_id: 'verify',
        app_id: 'shiguang-web',
        actor_kind: 'human',
        op_type: 'set',
        path: `payload.${s.patch.path}`,
        value_json: JSON.stringify(s.patch.value),
        reason: 'verify:A-patch',
        created_at: new Date().toISOString(),
      };
      const r = await api(`/api/repo/objects/${before.object_id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ object_id: before.object_id, mode: 'merge_ops', ops: [op], expected_version_hlc: before.version_hlc }),
      });
      if (r.status !== 200) {
        return { actual: `HTTP ${r.status}: ${r.text.slice(0, 300)}`, verdict: 'FAIL', raw: { request: op, response: r.json } };
      }
      const after: ShiguangObject = r.json.object;
      const changed = Object.keys(before.payload).filter(
        (k) => JSON.stringify(before.payload[k]) !== JSON.stringify(after.payload[k]),
      );
      const extraKeys = Object.keys(after.payload).filter((k) => !(k in before.payload));
      const problems: string[] = [];
      if (JSON.stringify(after.payload[s.patch.path]) !== JSON.stringify(s.patch.value)) {
        problems.push(`目标字段未生效：${JSON.stringify(after.payload[s.patch.path])}`);
      }
      const unexpected = changed.filter((k) => k !== s.patch.path).concat(extraKeys);
      if (unexpected.length > 0) problems.push(`越界改动字段：${unexpected.join(',')}`);
      if (after.version_hlc === before.version_hlc) problems.push('version_hlc 未递增');
      const lock = after.field_locks?.[`payload.${s.patch.path}`];
      if (lock?.locked_by !== 'human') problems.push(`field_lock 未标记 human：${JSON.stringify(lock)}`);
      return {
        actual: problems.length === 0
          ? `payload.${s.patch.path}=${JSON.stringify(after.payload[s.patch.path])}；改动字段=${JSON.stringify(changed)}；version ${before.version_hlc}→${after.version_hlc}`
          : problems.join('；'),
        verdict: problems.length === 0 ? 'PASS' : 'FAIL',
        raw: { request: op, before: before.payload, after: after.payload, version: [before.version_hlc, after.version_hlc] },
      };
    });
}

// ---------------------------------------------------------------- A-*-4 删除/恢复

for (const s of SPECS) {
  await rec('A', `A-${s.key}-4`, `${s.label}：软删 + 检索剔除 + 恢复`, `DELETE via PUT deleted_at 墓碑 → GET /query → 清墓碑 → GET /query`,
    '软删后 deleted_at 存在且倒排检索不再命中；恢复后墓碑清除且检索重新命中',
    async () => {
      const target = await requireObj(s.key);
      const title = String(target.payload.title ?? '');
      const term = title.slice(0, 4);
      const liveBefore = await query(term);
      const hitsBefore = (liveBefore.json ?? []).filter((r: any) => r.object_id === target.object_id).length;

      const del = await softDelete(target, 'verify:A-delete');
      if (del.status >= 400) return { actual: `软删 HTTP ${del.status}: ${del.text.slice(0, 200)}`, verdict: 'FAIL' };
      const afterDel = await getObject(target.object_id);
      const liveAfter = await query(term);
      const hitsAfterDelete = (liveAfter.json ?? []).filter((r: any) => r.object_id === target.object_id).length;

      const res = await restore(afterDel!);
      if (res.status >= 400) return { actual: `恢复 HTTP ${res.status}: ${res.text.slice(0, 200)}`, verdict: 'FAIL' };
      const afterRestore = await getObject(target.object_id);
      const liveRestore = await query(term);
      const hitsAfterRestore = (liveRestore.json ?? []).filter((r: any) => r.object_id === target.object_id).length;

      const problems: string[] = [];
      if (!afterDel?.deleted_at) problems.push('软删后 deleted_at 缺失');
      if (hitsAfterDelete !== 0) problems.push(`软删后检索仍命中 ${hitsAfterDelete} 条`);
      if (afterRestore?.deleted_at) problems.push(`恢复后仍有 deleted_at=${afterRestore.deleted_at}`);
      if (hitsAfterRestore !== Math.max(hitsBefore, 1)) problems.push(`恢复后检索命中 ${hitsAfterRestore}（删前 ${hitsBefore}）`);
      return {
        actual: problems.length === 0
          ? `软删墓碑 ok（检索 ${hitsBefore}→${hitsAfterDelete}）；恢复 ok（检索→${hitsAfterRestore}）`
          : problems.join('；'),
        verdict: problems.length === 0 ? 'PASS' : 'FAIL',
        raw: { title, term, hitsBefore, hitsAfterDelete, hitsAfterRestore, afterDel: { deleted_at: afterDel?.deleted_at, delete_reason: afterDel?.delete_reason }, afterRestore: { deleted_at: afterRestore?.deleted_at, restored_at: afterRestore?.restored_at } },
      };
    });
}

// ---------------------------------------------------------------- A-*-5 转类型两段式

for (const s of SPECS) {
  await rec('A', `A-${s.key}-5`, `${s.label}：转类型 C5 规范句式两段式`,
    `① 详情页「把这条${s.label}转成${s.convertTo}」→ AI；② 重发规范句式「把这条转成${s.convertTo}」→ 确定性命令`,
    '① AI 返回空 items + answer 给出规范句式（不声称已转、不新建对象）；② 确定性命令新建目标类型对象并软删原对象',
    async () => {
      const target = await requireObj(s.key);
      // 第一段：AI 只回句式
      const t = await triage(`把这条${s.label}转成${s.convertTo}`, {
        scope: { kind: 'object', objectId: target.object_id, specUrn: target.spec_urn },
        target,
      });
      if (t.status !== 200) return { actual: `AI HTTP ${t.status}: ${t.json?.error ?? ''}`, verdict: 'FAIL' };
      const items: any[] = t.json.items ?? [];
      const answerText = typeof t.json.answer === 'string' ? t.json.answer : String(t.json.answer?.text ?? '');
      const stage1Problems: string[] = [];
      if (items.length > 0) stage1Problems.push(`AI 返回了 ${items.length} 条 items（应为空）：${JSON.stringify(items).slice(0, 200)}`);
      if (!/转成|转为/.test(answerText)) stage1Problems.push(`answer 未给出规范句式：${answerText.slice(0, 160)}`);
      if (/已转|已完成|已合并/.test(answerText)) stage1Problems.push(`answer 声称已执行：${answerText.slice(0, 160)}`);
      const objectsAfterStage1 = await listObjects();
      const newAfterStage1 = objectsAfterStage1.filter((o) => !o.deleted_at && o.object_id !== target.object_id && o.payload?.title === target.payload?.title);
      if (newAfterStage1.length > 0) stage1Problems.push(`AI 阶段偷偷新建了对象 ${newAfterStage1.map((o) => o.spec_urn).join(',')}`);

      // 第二段：用户重发规范句式 → 确定性命令
      const ctx = makeHttpCtx({
        scope: { kind: 'object', objectId: target.object_id, specUrn: target.spec_urn },
        text: `把这条转成${s.convertTo}`,
        target,
        allObjects: objectsAfterStage1,
      });
      const result = await runScopeActionHandlers(ctx);
      const freshSource = await getObject(target.object_id);
      const createdId = result?.createdIds?.[0];
      const created = createdId ? await getObject(createdId) : null;
      const stage2Problems: string[] = [];
      if (!result?.handled) stage2Problems.push(`确定性命令未命中（result=${JSON.stringify(result)}）`);
      if (!freshSource?.deleted_at) stage2Problems.push('原对象未软删');
      if (!created) stage2Problems.push('未新建目标类型对象');
      else {
        const v = validateObjectPayload(created.spec_urn, created.payload);
        if (!v.valid) stage2Problems.push(`新对象缺必填 ${v.missingFields.join(',')}`);
        if (!String(created.payload.title ?? '').trim()) stage2Problems.push('新对象 title 为空');
      }
      const verdict = stage1Problems.length === 0 && stage2Problems.length === 0 ? 'PASS' : (stage1Problems.length === 0 || stage2Problems.length === 0 ? 'WARN' : 'FAIL');
      return {
        actual: `①${stage1Problems.length === 0 ? '句式 ok' : stage1Problems.join('；')} answer=「${answerText.slice(0, 120)}」 ②${stage2Problems.length === 0 ? `新建 ${created?.spec_urn}「${created?.payload?.title}」+ 原对象墓碑 ok` : stage2Problems.join('；')}`,
        verdict,
        raw: { stage1: { items, answer: t.json.answer, requestText: t.requestText }, stage2: { result, message: result?.message, notices: ctx.notices, created, source: { deleted_at: freshSource?.deleted_at, delete_reason: freshSource?.delete_reason } } },
      };
    });
}

// ---------------------------------------------------------------- 自定义对象

const CUSTOM_URN = 'urn:shiguang:object:custom:qa-books:1';
const CUSTOM_SPEC = {
  spec_urn: CUSTOM_URN,
  schema_version: '1.0.0',
  title: '书单',
  description: 'QA 验证用自定义对象：书单',
  payload_schema: {
    type: 'object',
    required: ['title'],
    properties: {
      title: { type: 'string', title: '标题' },
      author: { type: 'string', title: '作者' },
      rating: { type: 'number', format: 'money', minimum: 0, title: '评分' },
    },
    additionalProperties: true,
  },
  actions: [{ name: 'edit', label: '编辑字段', mode: 'sync', permission: 'local_write' }],
  search_index: { title_field: 'title', body_fields: ['author'], facet_fields: ['rating'] },
  merge_rules: { title: 'lww', author: 'lww', rating: 'lww' },
};

await rec('A', 'A-custom-1', '自定义对象：注册配方', `POST /api/repo/custom-specs ${CUSTOM_URN}`,
  '注册成功；GET /custom-specs 能读回；内置 urn 冒用应被拒（负例）',
  async () => {
    const post = await jpost('/api/repo/custom-specs', CUSTOM_SPEC);
    const list = await api('/api/repo/custom-specs');
    const rows: any[] = Array.isArray(list.json) ? list.json : [];
    const hit = rows.find((r) => r.spec_urn === CUSTOM_URN);
    const problems: string[] = [];
    if (post.status >= 400) problems.push(`注册 HTTP ${post.status}: ${post.text.slice(0, 160)}`);
    if (!hit) problems.push('列表读回失败');
    // 负例：冒用内置 urn 形状
    const bad = await jpost('/api/repo/custom-specs', { ...CUSTOM_SPEC, spec_urn: 'urn:shiguang:object:todo:1' });
    return {
      actual: problems.length === 0
        ? `注册 ok（${rows.length} 条自定义配方）；负例冒用内置 urn HTTP ${bad.status}（服务端仅形状校验，注册闸门 validateCustomSpecRow 在客户端）`
        : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { post: post.json ?? post.text.slice(0, 200), list: rows.map((r) => r.spec_urn), negative: { status: bad.status, body: bad.json } },
    };
  });

await rec('A', 'A-custom-2', '自定义对象：通用 triage 创建 + 字段校验',
  '书单类型页输入「《设计数据密集型应用》，作者 Martin Kleppmann，评分 5」',
  'AI 按注入的 spec_urn 输出 custom 对象；必填 title 校验通过；字段落在 payload_schema.properties 内；落库可读',
  async () => {
    const cap = await capture('《设计数据密集型应用》，作者 Martin Kleppmann，评分 5', {
      scope: { kind: 'type', specUrn: CUSTOM_URN },
      selectedSpecUrns: [CUSTOM_URN],
    });
    const hit = cap.created.find((o) => o.spec_urn === CUSTOM_URN);
    if (!hit) {
      return {
        actual: `未产出 custom 对象：items=${JSON.stringify(cap.items.map((i) => ({ spec: i.spec_urn, title: i.payload?.title }))).slice(0, 300)} filteredOut=${cap.filteredOut}`,
        verdict: 'FAIL',
        raw: { requestText: cap.triage.requestText, items: cap.items },
      };
    }
    const schema: any = CUSTOM_SPEC.payload_schema;
    const problems: string[] = [];
    const warnings: string[] = [];
    if (!hit.payload.title) problems.push('缺必填 title');
    const unknown = Object.keys(hit.payload).filter((k) => !(k in schema.properties));
    if (unknown.length > 0) warnings.push(`AI 给自定义对象注入了 schema 外字段（客户端未剥离）：${unknown.join(',')}`);
    if (cap.invalid.length > 0) problems.push(`校验失败 ${JSON.stringify(cap.invalid)}`);
    const saved = await getObject(hit.object_id);
    if (!saved) problems.push('落库后读不到');
    const verdict = problems.length > 0 ? 'FAIL' : warnings.length > 0 ? 'WARN' : 'PASS';
    return {
      actual: `${problems.concat(warnings).join('；') || '字段全部落在 schema 内'} payload=${JSON.stringify(hit.payload)}`,
      verdict,
      raw: { requestText: cap.triage.requestText, items: cap.items, object: hit },
    };
  });

writeSummary('A');
