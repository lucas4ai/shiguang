// @ts-nocheck
/**
 * QA fixture objects used by the offline mirrors and the browser seed.
 * Shapes mirror ShiguangObject (packages/core/src/types.ts).
 */
export interface Fixture { object_id: string; spec_urn: string; tags: string[]; payload: Record<string, unknown> }

const now = '2026-12-24T10:00:00+08:00';

export function fx(object_id: string, spec_urn: string, tags: string[], payload: Record<string, unknown>): Fixture & Record<string, unknown> {
  return {
    object_id,
    spec_urn,
    schema_version: '1.0.0',
    raw_entry_ids: [`raw_${object_id}`],
    tags,
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: '0000000000001:dev',
    created_at: now,
    updated_at: now,
    ...{},
  };
}

export const URN = {
  todo: 'urn:shiguang:object:todo:1',
  note: 'urn:shiguang:object:note:1',
  media: 'urn:shiguang:object:media:1',
  idea: 'urn:shiguang:object:idea:1',
  task: 'urn:shiguang:object:task:1',
  clip: 'urn:shiguang:object:clip:1',
  bill: 'urn:shiguang:object:bill:1',
};

export const BILL_OPENAI_A = fx('obj_bill_openai_a', URN.bill, ['订阅', 'AI'], {
  title: 'OpenAI会员续费',
  amount: 145,
  currency: 'CNY',
  billing_cycle: 'monthly',
  next_due_at: '2027-01-20',
  status: 'unpaid',
  category: '软件订阅',
  account: 'team@example.com',
  auto_renew: true,
  reminder_at: null,
  notes: '团队版，5 人席位',
});

export const BILL_OPENAI_B = fx('obj_bill_openai_b', URN.bill, ['订阅'], {
  title: 'OpenAI 会员续费',
  amount: 145,
  currency: 'CNY',
  billing_cycle: 'monthly',
  next_due_at: '2027-01-20',
  status: 'unpaid',
  category: '软件订阅',
  account: 'team@example.com',
  auto_renew: true,
  reminder_at: null,
  notes: 'ChatGPT Team 月付',
});

export const BILL_RENT = fx('obj_bill_rent', URN.bill, ['生活'], {
  title: '房租',
  amount: 3200,
  currency: 'CNY',
  billing_cycle: 'monthly',
  next_due_at: '2027-01-05',
  status: 'unpaid',
  category: '房租',
  account: '微信',
  auto_renew: false,
  reminder_at: null,
  notes: '',
});

export const BILL_DOMAIN = fx('obj_bill_domain', URN.bill, ['订阅'], {
  title: '域名续费',
  amount: 75,
  currency: 'CNY',
  billing_cycle: 'yearly',
  next_due_at: '2027-03-01',
  status: 'unpaid',
  category: '软件订阅',
  account: '',
  auto_renew: false,
  reminder_at: null,
  notes: 'shiguang.app',
});

export const TODO_REPORT = fx('obj_todo_report', URN.todo, ['工作'], {
  title: '提交周报',
  status: 'open',
  priority: 'normal',
  started_at: '2026-12-24T09:00:00+08:00',
  due_at: '2026-12-25T18:00:00+08:00',
  reminder_at: null,
  notes: '',
  subtasks: [{ id: 'sub_a', text: '整理本周数据', done: false }],
});

export const TODO_DUP_A = fx('obj_todo_dup_a', URN.todo, ['工作'], {
  title: '预约牙医',
  status: 'open',
  priority: 'normal',
  started_at: '2026-12-24T09:00:00+08:00',
  due_at: '2026-12-28T10:00:00+08:00',
  reminder_at: null,
  notes: '周一上午诊所',
});

export const TODO_DUP_B = fx('obj_todo_dup_b', URN.todo, ['生活'], {
  title: '预约牙医',
  status: 'open',
  priority: 'high',
  started_at: '2026-12-24T09:00:00+08:00',
  due_at: '2026-12-28T10:00:00+08:00',
  reminder_at: null,
  notes: '记得带医保卡',
});

export const NOTE_SQLITE = fx('obj_note_sqlite', URN.note, ['技术'], {
  title: 'SQLite WAL 笔记',
  body_md: '# WAL\n\n- 读写可并发\n- checkpoint 自动触发',
  note_status: 'writing',
});

export const IDEA_PARK = fx('obj_idea_park', URN.idea, ['产品'], {
  title: '多Agent协作看板',
  body: '把每个 agent 当作可预约的同事',
  maturity: 'spark',
});

export const CLIP_URL = fx('obj_clip_url', URN.clip, ['技术'], {
  title: 'CRDT 入门',
  source_url: 'https://example.com/crdt-intro',
  site_name: 'example.com',
  snapshot_md: 'CRDT 入门文章快照',
  highlights: [],
});

export const TASK_BACKUP = fx('obj_task_backup', URN.task, ['运维'], {
  title: '整理年度备份',
  goal: '把 2026 年照片按月份归档到移动硬盘',
  state: 'queued',
  permission_scope: 'local_read',
  logs: [],
});

export const MEDIA_RECEIPT = fx('obj_media_receipt', URN.media, ['票据'], {
  title: '超市小票',
  media_kind: 'receipt',
  caption: '周末采购小票',
  ocr_text: '合计 186.50 元',
});

export function contractOf(o: any) {
  return {
    object_id: o.object_id,
    spec_urn: o.spec_urn,
    title: o.payload?.title,
    tags: o.tags,
    payload: o.payload,
  };
}
