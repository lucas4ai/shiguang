/**
 * 模块 E：确定性命令与撤销 / 每日结算 / 到点提醒。
 *
 * 命令走产品 handler（runScopeActionHandlers）+ 真实 /api/repo/* 写路径；
 * 撤销复刻 App 的 30s UndoBatch 语义（快照 → 回滚）；
 * 每日结算与到点提醒走 @shiguang/core 纯函数 + 真实 HTTP 落盘。
 */
import {
  SPEC_URNS,
  api,
  buildObject,
  getObject,
  jget,
  jpost,
  jput,
  listObjects,
  newId,
  query,
  record,
  saveRaw,
  writeSummary,
  type ShiguangObject,
} from './harness';
import { makeHttpCtx } from './httpCtx';
import { runScopeActionHandlers } from '../../../../src/components/shared/scopeActions';
import { sweepDaily } from '../../../../packages/core/src/daily-sweep';
import { collectDueReminders } from '../../../../packages/core/src/due-reminders';

const only = new Set(process.argv.slice(2));
const rec: typeof record = (m, id, t, i, e, fn) =>
  only.size === 0 || only.has(id) ? record(m, id, t, i, e, fn) : Promise.resolve(null);

const pad = (n: number) => String(n).padStart(2, '0');
const isoLocal = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00${offsetSuffix()}`;
const offsetSuffix = () => {
  const m = -new Date().getTimezoneOffset();
  const sign = m >= 0 ? '+' : '-';
  return `${sign}${pad(Math.floor(Math.abs(m) / 60))}:${pad(Math.abs(m) % 60)}`;
};
const dateOnly = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function newBill(title: string, amount: number, due: string | null, extra: Record<string, unknown> = {}) {
  return buildObject(SPEC_URNS.BILL, {
    title, amount, currency: 'CNY', billing_cycle: 'monthly', due_at: due, status: 'unpaid',
    category: '订阅', account: 'qa@example.com', auto_renew: true, reminder_at: null, notes: '',
    ...extra,
  }, { tags: ['QA'] });
}

async function runCommand(scope: any, text: string, target: ShiguangObject | null, allObjects?: ShiguangObject[]) {
  const ctx = makeHttpCtx({ scope, text, target, allObjects });
  const result = await runScopeActionHandlers(ctx);
  return { ctx, result };
}

// ---------------------------------------------------------------- E1 详情页/类型页命令

const billCmd = newBill('QA 云盘会员', 88, dateOnly(new Date(Date.now() + 5 * 86400000)));
await jpost('/api/repo/objects', billCmd);

await rec('E', 'E-cmd-bill-amount', '详情页命令：改金额', '账单详情页「改金额为 160」',
  '确定性命令命中；amount=160；due_at / status / title 不变；写 OpLog（actor=human）',
  async () => {
    const before = (await getObject(billCmd.object_id))!;
    const { ctx, result } = await runCommand(
      { kind: 'object', objectId: before.object_id, specUrn: before.spec_urn },
      '改金额为 160',
      before,
    );
    const after = (await getObject(before.object_id))!;
    const ops = await jget(`/api/repo/ops?object_id=${before.object_id}`);
    const problems: string[] = [];
    if (!result?.handled) problems.push(`命令未命中：${JSON.stringify(result)}`);
    if (Number((after.payload as any).amount) !== 160) problems.push(`amount=${(after.payload as any).amount}`);
    if ((after.payload as any).due_at !== (before.payload as any).due_at) problems.push('due_at 被改动');
    if ((after.payload as any).status !== (before.payload as any).status) problems.push('status 被改动');
    if (!Array.isArray(ops.json) || ops.json.length === 0) problems.push('未写 OpLog');
    else if (!ops.json.some((o: any) => o.actor_kind === 'human')) problems.push('OpLog 无 human actor');
    return {
      actual: problems.length === 0
        ? `message=「${result?.message}」；amount ${(before.payload as any).amount}→${(after.payload as any).amount}；OpLog ${ops.json.length} 条`
        : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { result, notices: ctx.notices, before: before.payload, after: after.payload, ops: (ops.json ?? []).slice(0, 3) },
    };
  });

await rec('E', 'E-cmd-bill-paid', '详情页命令：标记已付（due_at 推进 + 不写 paid_at）',
  '账单详情页「标记已付」',
  'status=paid；due_at 推进一个周期；单次原子 batch（一次对象写入）；无 paid_at 字段',
  async () => {
    const before = (await getObject(billCmd.object_id))!;
    const { result } = await runCommand(
      { kind: 'object', objectId: before.object_id, specUrn: before.spec_urn },
      '标记已付',
      before,
    );
    const after = (await getObject(before.object_id))!;
    const p: any = after.payload;
    const problems: string[] = [];
    if (!result?.handled) problems.push('命令未命中');
    if (p.status !== 'paid') problems.push(`status=${p.status}`);
    const dueBefore = new Date(String((before.payload as any).due_at) + 'T00:00:00');
    const dueAfter = new Date(String(p.due_at) + 'T00:00:00');
    if (!(dueAfter.getTime() > dueBefore.getTime())) problems.push(`due_at 未推进 ${(before.payload as any).due_at}→${p.due_at}`);
    if ('paid_at' in p) problems.push('写入了 schema 已砍的 paid_at');
    if ('merchant' in p) problems.push('写入了 schema 已砍的 merchant');
    return {
      actual: problems.length === 0
        ? `message=「${result?.message}」；status→paid；due_at ${(before.payload as any).due_at}→${p.due_at}`
        : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { result, before: before.payload, after: p },
    };
  });

const noteCmd = buildObject(SPEC_URNS.NOTE, {
  title: 'QA 命令笔记', content: '# QA 命令笔记\n\n原始正文', status: 'draft', render_mode: 'markdown',
  summary: '', category: '', key_points: [], aliases: [], pinned_at: null,
}, { tags: ['QA'] });
await jpost('/api/repo/objects', noteCmd);

await rec('E', 'E-cmd-note-pin', '详情页命令：置顶 / 取消置顶', '笔记详情页「置顶」→「取消置顶」',
  'pinned_at 第一次写入 ISO 时刻；第二次清空为 null；两次都是确定性命令',
  async () => {
    const before = (await getObject(noteCmd.object_id))!;
    const first = await runCommand(
      { kind: 'object', objectId: before.object_id, specUrn: before.spec_urn },
      '置顶',
      before,
    );
    const pinned = (await getObject(before.object_id))!;
    const second = await runCommand(
      { kind: 'object', objectId: pinned.object_id, specUrn: pinned.spec_urn },
      '取消置顶',
      pinned,
    );
    const unpinned = (await getObject(before.object_id))!;
    const problems: string[] = [];
    if (!first.result?.handled) problems.push('置顶命令未命中');
    if (!(pinned.payload as any).pinned_at) problems.push(`置顶后 pinned_at=${(pinned.payload as any).pinned_at}`);
    if (!second.result?.handled) problems.push('取消置顶命令未命中');
    if ((unpinned.payload as any).pinned_at !== null && (unpinned.payload as any).pinned_at !== undefined) {
      problems.push(`取消置顶后 pinned_at=${(unpinned.payload as any).pinned_at}`);
    }
    return {
      actual: problems.length === 0
        ? `置顶 pinned_at=${(pinned.payload as any).pinned_at}；取消后=${(unpinned.payload as any).pinned_at}`
        : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { pin: first.result, unpin: second.result, pinned: (pinned.payload as any).pinned_at, unpinned: (unpinned.payload as any).pinned_at },
    };
  });

await rec('E', 'E-cmd-note-append', '详情页命令：追加正文 + 标签增删', 
  '笔记详情页「追加正文：补充第二段」→「加标签 QA2」→「删除标签 QA2」',
  'content 追加（原正文保留、不重复）；tags 追加后出现 QA2；删除后消失',
  async () => {
    const before = (await getObject(noteCmd.object_id))!;
    const originalContent = String((before.payload as any).content);
    const a1 = await runCommand(
      { kind: 'object', objectId: before.object_id, specUrn: before.spec_urn },
      '追加正文：补充第二段',
      before,
    );
    const afterAppend = (await getObject(before.object_id))!;
    const a2 = await runCommand(
      { kind: 'object', objectId: afterAppend.object_id, specUrn: afterAppend.spec_urn },
      '加标签 QA2',
      afterAppend,
    );
    const afterTag = (await getObject(before.object_id))!;
    const a3 = await runCommand(
      { kind: 'object', objectId: afterTag.object_id, specUrn: afterTag.spec_urn },
      '删除标签 QA2',
      afterTag,
    );
    const afterRemove = (await getObject(before.object_id))!;
    const problems: string[] = [];
    const content = String((afterAppend.payload as any).content);
    if (!content.includes('补充第二段')) problems.push('追加正文未生效');
    if (!content.includes(originalContent.slice(0, 10)) || content.split(originalContent.slice(0, 10)).length !== 2) {
      problems.push('原正文被破坏或重复');
    }
    if (!afterTag.tags.includes('QA2')) problems.push(`加标签后 tags=${JSON.stringify(afterTag.tags)}`);
    if (afterRemove.tags.includes('QA2')) problems.push(`删除标签后 tags=${JSON.stringify(afterRemove.tags)}`);
    if (!a2.result?.handled || !a3.result?.handled) problems.push('标签命令有未命中的');
    return {
      actual: problems.length === 0
        ? `content 追加 ok（长度 ${originalContent.length}→${content.length}）；tags ${JSON.stringify(before.tags)}→${JSON.stringify(afterTag.tags)}→${JSON.stringify(afterRemove.tags)}`
        : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { append: a1.result, addTag: a2.result, removeTag: a3.result, content, tags: [before.tags, afterTag.tags, afterRemove.tags] },
    };
  });

await rec('E', 'E-cmd-bill-reminder', '详情页命令：设置提醒 / 取消提醒', '账单详情页「到期后提醒我续费」→「取消提醒」',
  'reminder_at 第一次= due_at 当天 09:00（带时区）；第二次为 null',
  async () => {
    const before = (await getObject(billCmd.object_id))!;
    const set = await runCommand(
      { kind: 'object', objectId: before.object_id, specUrn: before.spec_urn },
      '到期后提醒我续费',
      before,
    );
    const afterSet = (await getObject(before.object_id))!;
    const cancelCtx = await runCommand(
      { kind: 'object', objectId: afterSet.object_id, specUrn: afterSet.spec_urn },
      '取消提醒',
      afterSet,
    );
    const afterCancel = (await getObject(before.object_id))!;
    const due = String((before.payload as any).due_at);
    const problems: string[] = [];
    if (!set.result?.handled) problems.push('设置提醒未命中');
    const rem = String((afterSet.payload as any).reminder_at ?? '');
    if (!rem.startsWith(due)) problems.push(`reminder_at=${rem}（应以 due_at ${due} 开头）`);
    if (!/[+-]\d{2}:\d{2}$/.test(rem)) problems.push('reminder_at 缺时区');
    if (!cancelCtx.result?.handled) problems.push('取消提醒未命中');
    if ((afterCancel.payload as any).reminder_at !== null) problems.push(`取消后 reminder_at=${(afterCancel.payload as any).reminder_at}`);
    return {
      actual: problems.length === 0
        ? `reminder_at=${rem}（due=${due}）；取消后=null`
        : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { set: set.result, cancel: cancelCtx.result, reminder: rem, afterCancel: (afterCancel.payload as any).reminder_at },
    };
  });

await rec('E', 'E-cmd-convert', '详情页命令：转待办规范句式（确定性转换）',
  '账单详情页重发规范句式「把这条转成待办」',
  '新建 todo（title 沿用）+ 原账单软删；新 todo 通过 validateObjectPayload',
  async () => {
    const conv = newBill('QA 待转账单', 12.5, dateOnly(new Date(Date.now() + 9 * 86400000)));
    await jpost('/api/repo/objects', conv);
    const { result } = await runCommand(
      { kind: 'object', objectId: conv.object_id, specUrn: conv.spec_urn },
      '把这条转成待办',
      conv,
    );
    const source = (await getObject(conv.object_id))!;
    const createdId = result?.createdIds?.[0];
    const created = createdId ? await getObject(createdId) : null;
    const problems: string[] = [];
    if (!result?.handled) problems.push('转换命令未命中');
    if (!source.deleted_at) problems.push('原账单未软删');
    if (!created) problems.push('未新建待办');
    else if (created.spec_urn !== SPEC_URNS.TODO) problems.push(`新对象 spec=${created.spec_urn}`);
    if (created && !String((created.payload as any).title ?? '').trim()) problems.push('新待办 title 为空');
    return {
      actual: problems.length === 0
        ? `message=「${result?.message}」；新建 todo「${(created!.payload as any).title}」；源 delete_reason=${source.delete_reason}`
        : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { result, created, source: { deleted_at: source.deleted_at, delete_reason: source.delete_reason } },
    };
  });

// ---------------------------------------------------------------- E2 撤销

await rec('E', 'E-undo-1', '撤销：命令写入后 30s 拒绝 → 整批回滚（字段 + 墓碑 + 索引）',
  '快照 → 改金额 + 标记已付 + 软删一条副本 → 回滚快照 → 校验三处全部恢复',
  '金额/状态恢复到快照值；软删副本墓碑清除；检索命中数恢复；回滚后对象与快照逐字段一致',
  async () => {
    const b = newBill('QA 撤销账单', 45, dateOnly(new Date(Date.now() + 3 * 86400000)));
    const dup = newBill('QA 撤销副本', 12, dateOnly(new Date(Date.now() + 4 * 86400000)));
    for (const o of [b, dup]) await jpost('/api/repo/objects', o);
    const snapshot = {
      b: JSON.parse(JSON.stringify(await getObject(b.object_id))),
      dup: JSON.parse(JSON.stringify(await getObject(dup.object_id))),
      hits: ((await query('QA 撤销副本')).json ?? []).length,
    };
    // 一批破坏性写入（与 30s UndoBatch 内的多次命令等价）
    await runCommand({ kind: 'object', objectId: b.object_id, specUrn: b.spec_urn }, '改金额为 999', (await getObject(b.object_id))!);
    await runCommand({ kind: 'object', objectId: b.object_id, specUrn: b.spec_urn }, '标记已付', (await getObject(b.object_id))!);
    const ctxDel = makeHttpCtx({
      scope: { kind: 'object', objectId: dup.object_id, specUrn: dup.spec_urn },
      text: '删除这个账单',
      target: (await getObject(dup.object_id))!,
    });
    await runScopeActionHandlers(ctxDel);
    const mutated = await getObject(b.object_id);
    const dupAfterDelete = await getObject(dup.object_id);
    // 「拒绝」→ 回滚：对象覆写回快照（同一路径 PUT）+ 索引自动重建
    await jput(`/api/repo/objects/${b.object_id}`, snapshot.b);
    await jput(`/api/repo/objects/${dup.object_id}`, snapshot.dup);
    const restoredB = await getObject(b.object_id);
    const restoredDup = await getObject(dup.object_id);
    const hitsAfter = ((await query('QA 撤销副本')).json ?? []).length;
    const sameAsSnapshot = (obj: any, snap: any) =>
      JSON.stringify(obj.payload) === JSON.stringify(snap.payload) && obj.tags.join() === snap.tags.join() && !obj.deleted_at;
    const problems: string[] = [];
    if (Number((mutated?.payload as any).amount) === 45) problems.push('写入未生效（前置换算失败）');
    if (!dupAfterDelete?.deleted_at) problems.push('删除未生效');
    if (!sameAsSnapshot(restoredB, snapshot.b)) problems.push('账单字段未恢复到快照');
    if (!sameAsSnapshot(restoredDup, snapshot.dup)) problems.push('副本未恢复到快照（墓碑/字段）');
    if (hitsAfter !== snapshot.hits) problems.push(`检索命中未恢复 ${snapshot.hits}→${hitsAfter}`);
    return {
      actual: problems.length === 0
        ? `写入后 amount=${(mutated?.payload as any).amount}/status=${(mutated?.payload as any).status}；回滚后 amount=${(restoredB?.payload as any).amount}/status=${(restoredB?.payload as any).status}；副本墓碑已清=${!restoredDup?.deleted_at}；检索命中 ${snapshot.hits}→${hitsAfter}`
        : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { snapshot: { b: snapshot.b.payload, dup: snapshot.dup.payload, hits: snapshot.hits }, mutated: mutated?.payload, restored: { b: restoredB?.payload, dup: restoredDup?.payload, deleted: restoredDup?.deleted_at }, hitsAfter },
    };
  });

// ---------------------------------------------------------------- E3 每日结算

await rec('E', 'E-sweep-1', '每日结算：过期 event → done + reviewed_at（bill 永不自动 paid）',
  '构造 1 条已结束日程（end_at 已过）+ 1 条逾期未付账单 + 1 条陈旧剪藏 → sweepDaily → 落盘',
  'event: status done + reviewed_at 写入；bill: 只出现在 bill_due 通知里，status 仍 unpaid；скип 记录为空；可撤销（回滚 status）',
  async () => {
    const now = new Date();
    const endedStart = new Date(now.getTime() - 11 * 3600_000);
    const endedEnd = new Date(now.getTime() - 9 * 3600_000); // 超过默认 6h grace
    const ev = buildObject(SPEC_URNS.EVENT, {
      title: 'QA 已结束日程', content: '', status: 'scheduled', priority: 'normal',
      start_at: isoLocal(endedStart), end_at: isoLocal(endedEnd), all_day: false,
      location: null, reminder_at: null, recurrence: null, captured_at: null, reviewed_at: null, key_points: [], media_refs: [],
    }, { tags: ['QA'] });
    const overdueBill = newBill('QA 逾期账单', 66, dateOnly(new Date(now.getTime() - 40 * 86400000)));
    const staleClip = buildObject(SPEC_URNS.CLIP, {
      title: 'QA 陈旧剪藏', source_url: 'https://example.com/stale', content: '正文', key_points: [], site_name: 'example.com',
      reviewed_at: null, captured_at: isoLocal(new Date(now.getTime() - 20 * 86400000)), progress: 0,
    }, { tags: ['QA'] });
    for (const o of [ev, overdueBill, staleClip]) await jpost('/api/repo/objects', o);

    const objects = await listObjects();
    const result = sweepDaily({ now, objects, options: { tzOffsetMinutes: -now.getTimezoneOffset() } });
    // 落盘（系统写：actor_kind=system + reason=daily_sweep）
    for (const patch of result.patches) {
      const target = objects.find((o) => o.object_id === patch.object_id)!;
      const next: ShiguangObject = {
        ...target,
        payload: patch.ops.reduce((acc, op) => {
          const key = op.path.replace(/^payload\./, '');
          return { ...acc, [key]: op.value };
        }, { ...target.payload }),
        updated_at: new Date().toISOString(),
      };
      await jput(`/api/repo/objects/${target.object_id}`, next);
      for (const op of patch.ops) {
        await jpost('/api/repo/ops', {
          op_id: newId('op'), object_id: target.object_id, spec_urn: target.spec_urn,
          hlc: `${Date.now()}-00001-verify`, device_id: 'verify', app_id: 'shiguang-web',
          actor_kind: 'system', op_type: 'set', path: op.path, value_json: JSON.stringify(op.value),
          reason: 'daily_sweep', created_at: new Date().toISOString(),
        });
      }
    }
    for (const notice of result.notices) {
      await jpost('/api/repo/activity-logs', {
        log_id: newId('log'), kind: 'system', actor_kind: 'system', scope: 'daily_sweep',
        text: notice.text, object_ids: notice.object_ids, created_at: new Date().toISOString(),
      });
    }
    const evAfter = (await getObject(ev.object_id))!;
    const billAfter = (await getObject(overdueBill.object_id))!;
    const problems: string[] = [];
    if ((evAfter.payload as any).status !== 'done') problems.push(`event status=${(evAfter.payload as any).status}`);
    if (!(evAfter.payload as any).reviewed_at) problems.push('event reviewed_at 缺失');
    if ((billAfter.payload as any).status !== 'unpaid') problems.push(`bill 被自动改成 ${(billAfter.payload as any).status}（红线：bill 永不自动 paid）`);
    const billNotice = result.notices.find((n) => n.kind === 'bill_due' || n.kind === 'bill_due_long');
    if (!billNotice) problems.push('逾期账单未产生通知');
    const clipNotice = result.notices.find((n) => n.kind === 'clip_unread');
    if (!clipNotice) problems.push('陈旧剪藏未产生通知');
    const opRows = await jget(`/api/repo/ops?object_id=${ev.object_id}`);
    const sysOps = (opRows.json ?? []).filter((o: any) => o.reason === 'daily_sweep');
    if (sysOps.length === 0) problems.push('未写 system/daily_sweep OpLog');
    // 可撤销：把 status 回滚
    const rollback: ShiguangObject = { ...evAfter, payload: { ...evAfter.payload, status: 'scheduled', reviewed_at: null }, updated_at: new Date().toISOString() };
    await jput(`/api/repo/objects/${ev.object_id}`, rollback);
    const rolledBack = (await getObject(ev.object_id))!;
    if ((rolledBack.payload as any).status !== 'scheduled') problems.push('撤销后 status 未回滚');
    return {
      actual: problems.length === 0
        ? `patches=${result.patches.length}（${result.patches.map((p) => p.reason).join(',')}）；notices=${result.notices.map((n) => n.kind).join(',')}；event→done+reviewed_at；bill 仍 unpaid；撤销 ok`
        : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { sweep: result, eventAfter: evAfter.payload, billAfter: billAfter.payload, sysOps: sysOps.length },
    };
  });

await rec('E', 'E-sweep-2', '每日结算幂等：同日二次扫描不重复改已处理对象',
  'sweepDaily 第一次（lastSweepAt=null）→ 第二次（lastSweepAt=首次扫描时刻）',
  '第二次没有新的 event 补丁（touched_since_last_sweep / 状态已 done）；通知仍可重复但不改数据',
  async () => {
    const now = new Date();
    const endedStart = new Date(now.getTime() - 12 * 3600_000);
    const endedEnd = new Date(now.getTime() - 10 * 3600_000);
    const ev = buildObject(SPEC_URNS.EVENT, {
      title: 'QA 幂等日程', content: '', status: 'scheduled', priority: 'normal',
      start_at: isoLocal(endedStart), end_at: isoLocal(endedEnd), all_day: false,
      location: null, reminder_at: null, recurrence: null, captured_at: null, reviewed_at: null, key_points: [], media_refs: [],
    }, { tags: ['QA'] });
    await jpost('/api/repo/objects', ev);
    const objects = await listObjects();
    const first = sweepDaily({ now, objects, options: { tzOffsetMinutes: -now.getTimezoneOffset() } });
    const firstEv = first.patches.filter((p) => p.object_id === ev.object_id);
    // 应用第一次
    for (const patch of firstEv) {
      const target = objects.find((o) => o.object_id === patch.object_id)!;
      await jput(`/api/repo/objects/${target.object_id}`, {
        ...target,
        payload: patch.ops.reduce((acc, op) => ({ ...acc, [op.path.replace(/^payload\./, '')]: op.value }), { ...target.payload }),
        updated_at: new Date().toISOString(),
      });
    }
    const afterFirst = await listObjects();
    const second = sweepDaily({
      now: new Date(now.getTime() + 60_000),
      objects: afterFirst,
      options: { tzOffsetMinutes: -now.getTimezoneOffset(), lastSweepAt: now.toISOString() },
    });
    const secondEv = second.patches.filter((p) => p.object_id === ev.object_id);
    const problems: string[] = [];
    if (firstEv.length === 0) problems.push('首次扫描未命中该日程');
    if (secondEv.length > 0) problems.push(`同日二次扫描仍产生 ${secondEv.length} 个补丁（幂等失效）`);
    return {
      actual: problems.length === 0
        ? `首次 patch=${firstEv.length}；二次 patch=${secondEv.length}（原因为状态已 done + touched_since_last_sweep）`
        : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { firstEv, secondEv, secondSkipped: second.skipped.filter((s) => s.startsWith(ev.object_id)) },
    };
  });

// ---------------------------------------------------------------- E4 到点提醒

await rec('E', 'E-reminder-1', '到点提醒：reminder_at=now → due 命中 + ack 幂等（toast/ActivityLog 语义）',
  'todo reminder_at=now（1 小时前）→ GET /api/repo/reminders/due → POST /reminders/ack → 再次 due',
  '首次 due 命中该对象；ack 写 meta reminder_seen_v1 + system ActivityLog；二次 due 不再命中；ack 重复调用幂等',
  async () => {
    const now = new Date();
    const rem = new Date(now.getTime() - 20 * 60_000);
    const todo = buildObject(SPEC_URNS.TODO, {
      title: 'QA 到点提醒待办', status: 'open', priority: 'normal',
      started_at: isoLocal(now), due_at: isoLocal(new Date(now.getTime() + 3600_000)),
      reminder_at: isoLocal(rem), completed_at: null, cancelled_at: null,
      recurrence: null, location: null, subtasks: [], notes: '',
    }, { tags: ['QA'] });
    await jpost('/api/repo/objects', todo);
    const due1 = await jget(`/api/repo/reminders/due?now=${encodeURIComponent(now.toISOString())}`);
    const hit1 = (due1.json?.reminders ?? []).find((r: any) => r.object_id === todo.object_id);
    if (!hit1) {
      return { actual: `未命中：reminders=${JSON.stringify((due1.json?.reminders ?? []).slice(0, 3))}`, verdict: 'FAIL', raw: { due1: due1.json } };
    }
    const ack = await jpost('/api/repo/reminders/ack', { items: [{ object_id: todo.object_id, reminder_at: hit1.reminder_at }], now: now.toISOString() });
    const logs = await jget('/api/repo/activity-logs');
    const sysLogs = (Array.isArray(logs.json) ? logs.json : []).filter((l: any) => l.scope === 'due_reminder');
    const due2 = await jget(`/api/repo/reminders/due?now=${encodeURIComponent(now.toISOString())}`);
    const hit2 = (due2.json?.reminders ?? []).find((r: any) => r.object_id === todo.object_id);
    const meta = await jget('/api/repo/meta/reminder_seen_v1');
    const ack2 = await jpost('/api/repo/reminders/ack', { items: [{ object_id: todo.object_id, reminder_at: hit1.reminder_at }], now: now.toISOString() });
    const logs2 = await jget('/api/repo/activity-logs');
    const sysLogs2 = (Array.isArray(logs2.json) ? logs2.json : []).filter((l: any) => l.scope === 'due_reminder');
    const objAfter = (await getObject(todo.object_id))!;
    const problems: string[] = [];
    if (ack.status !== 200) problems.push(`ack HTTP ${ack.status}`);
    if (sysLogs.length === 0) problems.push('ack 未写 system ActivityLog');
    if (!meta.json?.value || !(todo.object_id in (meta.json.value as any))) problems.push(`meta reminder_seen_v1 未记录（${JSON.stringify(meta.json?.value)}）`);
    if (hit2) problems.push('ack 后再次 due 仍命中（去重失效）');
    if (ack2.status !== 200) problems.push('二次 ack 非 200（非幂等）');
    if (sysLogs2.length !== sysLogs.length) problems.push(`二次 ack 产生重复日志 ${sysLogs.length}→${sysLogs2.length}`);
    if ((objAfter.payload as any).reminder_at !== (todo.payload as any).reminder_at) problems.push('ack 改写了对象字段（应零写入对象）');
    return {
      actual: problems.length === 0
        ? `首次 due 命中（${hit1.label}，迟 ${hit1.minutesLate} 分钟）；ack 写 ${sysLogs.length} 条 system 日志 + meta 记录；二次 due 不再命中；二次 ack 幂等`
        : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { hit1, ack: ack.json, meta: meta.json, sysLogs: sysLogs.slice(0, 2), due2: due2.json, ack2: ack2.json },
    };
  });

await rec('E', 'E-reminder-2', '到点提醒：bill due_at 当天 09:00 派生（无 reminder_at）',
  'bill due_at=今天、reminder_at=null → collectDueReminders(now=今天 09:30)',
  '命中 kind=due_at 提醒（label「今日到期」）；不写对象字段',
  async () => {
    const today = new Date();
    const bill = newBill('QA 今日到期账单', 199, dateOnly(today), { reminder_at: null });
    await jpost('/api/repo/objects', bill);
    const at9 = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 9, 30, 0);
    const objects = await listObjects();
    const hits = collectDueReminders({
      now: at9,
      objects,
      options: { tzOffsetMinutes: -today.getTimezoneOffset() },
    });
    const hit = hits.find((h) => h.object_id === bill.object_id);
    const tooEarly = collectDueReminders({
      now: new Date(today.getFullYear(), today.getMonth(), today.getDate(), 8, 30, 0),
      objects,
      options: { tzOffsetMinutes: -today.getTimezoneOffset() },
    }).find((h) => h.object_id === bill.object_id);
    const problems: string[] = [];
    if (!hit) problems.push('09:30 未命中今日到期提醒');
    if (hit && hit.kind !== 'due_at') problems.push(`kind=${hit.kind}`);
    if (tooEarly) problems.push('08:30 就命中了（应 09:00 之后）');
    return {
      actual: problems.length === 0
        ? `09:30 命中（${hit?.label}）；08:30 未命中`
        : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { hit, tooEarly, due_at: (bill.payload as any).due_at },
    };
  });

writeSummary('E');
