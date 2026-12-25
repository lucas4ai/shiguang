import { SPEC_URNS } from './types';
import { getSpec } from './spec-registry';

/**
 * Search field configuration (ADR-003 §3.2 + 检索字段与粒度最终决策).
 *
 * `packages/spec/schemas/*.json` `search_index` is the source of truth for
 * WHICH fields are searchable; this module is the per-object WEIGHT override
 * table derived from those declarations (envelope `tags` and spec_urn are
 * implicit). `search-config.test.ts` enforces 同源: every overridden field
 * must be declared by its spec's search_index (or be an envelope field).
 *
 * Postings carry a string `field` id (payload field path, or one of the
 * structural buckets below), and `weight` is resolved via
 * `getSearchFieldWeight(specUrn, field)` at index time.
 */

/** Structural bucket ids kept for legacy docs / envelope metadata. */
export type SearchBucket = 'title' | 'tags' | 'facets' | 'spec' | 'body' | 'history';

/** Bucket defaults; per-object overrides take precedence. */
export const SEARCH_FIELD_WEIGHTS: Record<string, number> = {
  title: 3,
  tags: 2.5,
  facets: 2,
  spec: 1,
  body: 1,
  history: 0.5,
};

/** Per-object field weights (relative baseline; final order is summed score + updated_at). */
export const SEARCH_FIELD_WEIGHT_OVERRIDES: Record<string, Record<string, number>> = {
  [SPEC_URNS.TODO]: {
    title: 3,
    tags: 2.5,
    notes: 1,
    'subtasks[].text': 1.2,
    location: 1,
    recurrence: 0.5,
  },
  [SPEC_URNS.NOTE]: {
    title: 3,
    summary: 2,
    aliases: 2.5,
    content: 1,
    key_points: 1.2,
    category: 1.5,
    tags: 2.5,
  },
  [SPEC_URNS.MEDIA]: {
    title: 3,
    caption: 2,
    ocr_text: 1,
    tags: 2.5,
    location: 1,
    extracted_meta: 0.8,
  },
  [SPEC_URNS.IDEA]: {
    title: 3,
    content: 1,
    trigger_context: 1.5,
    next_question: 2,
    tags: 2.5,
  },
  [SPEC_URNS.TASK]: {
    title: 3,
    content: 1.5,
    summary: 2,
    'artifacts[].name': 1.5,
    logs: 0.8,
    tags: 2.5,
  },
  [SPEC_URNS.CLIP]: {
    title: 3,
    key_points: 1.5,
    content: 0.8,
    site_name: 2,
    source_url: 1.5,
    tags: 2.5,
  },
  [SPEC_URNS.BILL]: {
    title: 3,
    category: 1.5,
    account: 1.5,
    notes: 1,
    tags: 2.5,
  },
  [SPEC_URNS.EVENT]: {
    title: 3,
    content: 1,
    key_points: 1.2,
    location: 1.5,
    recurrence: 0.5,
    tags: 2.5,
  },
  [SPEC_URNS.CONTACT]: {
    title: 3,
    summary: 2,
    content: 1,
    key_points: 1.2,
    organization: 2,
    category: 1.5,
    phone: 2,
    email: 1.8,
    location: 1,
    'anniversaries[].label': 1.5,
    tags: 2.5,
  },
};

/** Bonus when a query's contiguous >=3 CJK char phrase matches a doc field verbatim. */
export const SEARCH_PHRASE_BONUS = 3;

export function getSearchFieldWeight(specUrn: string, fieldId: string): number {
  const override = SEARCH_FIELD_WEIGHT_OVERRIDES[specUrn]?.[fieldId];
  if (override !== undefined) return override;
  const spec = getSpec(specUrn);
  if (spec?.search_index.facet_fields.includes(fieldId)) return SEARCH_FIELD_WEIGHTS.facets;
  return SEARCH_FIELD_WEIGHTS[fieldId] ?? 1;
}

/** Human-readable labels for the UI's "命中：…" badges. */
export const SEARCH_FIELD_LABELS: Record<string, string> = {
  title: '标题',
  tags: '标签',
  spec: '类型',
  body: '正文',
  facets: '属性',
  history: '历史输入',
  notes: '备注',
  'subtasks[].text': '子任务',
  location: '位置',
  recurrence: '重复规则',
  summary: '摘要',
  aliases: '别名',
  content: '正文/内容',
  key_points: '要点/摘录',
  category: '分类',
  caption: '说明',
  ocr_text: '识别文字',
  extracted_meta: '提取信息',
  trigger_context: '触发场景',
  next_question: '待验证',
  'artifacts[].name': '产物',
  logs: '日志',
  site_name: '来源',
  source_url: '链接',
  status: '状态',
  priority: '优先级',
  media_kind: '类型',
  render_mode: '格式',
  permission_scope: '权限',
  due_at: '截止/扣款',
  account: '账号',
  billing_cycle: '周期',
  paid_at: '支付时间',
  amount: '金额',
  currency: '币种',
  auto_renew: '自动续费',
  start_at: '开始时间',
  end_at: '结束时间',
  all_day: '全天',
  organization: '公司/机构',
  phone: '电话',
  email: '邮箱',
  birthday: '生日',
  anniversaries: '纪念日',
  'anniversaries[].label': '纪念日',
};

export function getSearchFieldLabel(fieldId: string): string {
  return SEARCH_FIELD_LABELS[fieldId] ?? fieldId;
}

/** All searchable field paths declared by a spec's search_index (envelope tags excluded). */
export function collectSchemaSearchablePaths(specUrn: string): Set<string> {
  const spec = getSpec(specUrn);
  if (!spec) return new Set();
  const { title_field, body_fields, facet_fields, media_refs_field } = spec.search_index;
  const paths = new Set<string>([title_field, ...body_fields, ...facet_fields]);
  if (media_refs_field) paths.add(media_refs_field);
  return paths;
}
