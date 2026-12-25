/**
 * Import-bundle and custom-spec validation (ADR-005 定稿 §3.2 / §4.1).
 *
 * Pure functions over plain data so they run in Node tests and in the
 * browser repository alike:
 * - `validateImportBundle` guards `importBundle` against malformed exports
 *   (wrong format tag, empty `objects`, illegal `spec_urn`, objects missing
 *   required schema fields, illegal custom specs). A rejected bundle must
 *   never reach a single store write — the old code happily imported an
 *   empty bundle and then wiped the search index via `rebuildAll([])`.
 * - `validateCustomSpecRow` is the gate every user-defined recipe must pass
 *   before it is registered or persisted (URN shape, non-builtin URN,
 *   properties/merge_rules coverage, ≤32 fields, title ≤40 chars).
 */
import { validateObjectPayload } from './spec-registry';

/** Legal Shiguang object URN shape: urn:shiguang:object:<kind>:<version>. */
const SPEC_URN_RE = /^urn:shiguang:object:[a-z0-9-]+:\d+$/;

/** Legal custom-spec URN shape (ADR-005 定稿 §4.1). */
export const CUSTOM_SPEC_URN_RE = /^urn:shiguang:object:custom:[a-z0-9-]+:1$/;

/** Maximum payload properties a user-defined recipe may declare. */
export const CUSTOM_SPEC_MAX_FIELDS = 32;

/** Maximum display title length for a user-defined recipe. */
export const CUSTOM_SPEC_MAX_TITLE = 40;

export interface ImportBundleIssue {
  /** Location inside the bundle, e.g. `objects[3].spec_urn`. */
  path: string;
  message: string;
}

export interface ImportBundleValidation {
  ok: boolean;
  issues: ImportBundleIssue[];
}

interface BundleLike {
  format?: unknown;
  objects?: unknown;
  raw_entries?: unknown;
  blobs?: unknown;
  processing_runs?: unknown;
  relations?: unknown;
  sync_ops?: unknown;
  snapshots?: unknown;
  custom_specs?: unknown;
  ai_debug_logs?: unknown;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isRecordArray(value: unknown): value is Array<Record<string, unknown>> {
  return Array.isArray(value) && value.every((item) => isPlainObject(item));
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function validateObjectEntry(obj: Record<string, unknown>, index: number, issues: ImportBundleIssue[]): void {
  const at = `objects[${index}]`;
  const objectId = obj.object_id;
  if (typeof objectId !== 'string' || !objectId.trim()) {
    issues.push({ path: `${at}.object_id`, message: '缺少 object_id' });
  }
  const specUrn = obj.spec_urn;
  if (typeof specUrn !== 'string' || !SPEC_URN_RE.test(specUrn)) {
    issues.push({ path: `${at}.spec_urn`, message: `spec_urn 非法：${String(specUrn)}` });
    return;
  }
  const payload = obj.payload;
  if (!isPlainObject(payload)) {
    issues.push({ path: `${at}.payload`, message: 'payload 必须是对象' });
    return;
  }
  const check = validateObjectPayload(specUrn, payload as Record<string, unknown>);
  if (!check.valid) {
    issues.push({
      path: `${at}.payload`,
      message: `缺少必填字段：${check.missingFields.join('、')}`,
    });
  }
  for (const key of ['created_at', 'updated_at'] as const) {
    const value = obj[key];
    if (typeof value !== 'string' || !value.trim()) {
      issues.push({ path: `${at}.${key}`, message: `缺少 ${key}` });
    }
  }
}

function validateCustomSpecEntry(spec: unknown, index: number, builtinUrns: readonly string[], issues: ImportBundleIssue[]): void {
  const at = `custom_specs[${index}]`;
  if (!isPlainObject(spec)) {
    issues.push({ path: at, message: 'custom spec 必须是对象' });
    return;
  }
  const check = validateCustomSpecRow(spec, builtinUrns);
  if (!check.valid) {
    issues.push({ path: at, message: check.reason ?? '不合规定的自定义对象定义' });
  }
}

/**
 * Validates an export bundle BEFORE any store write. Known-spec objects must
 * satisfy their schema required fields; well-formed unknown URNs are accepted
 * (forward-compatibility, read-only fallback projection).
 */
export function validateImportBundle(
  bundle: unknown,
  options?: { builtinUrns?: readonly string[] }
): ImportBundleValidation {
  const issues: ImportBundleIssue[] = [];
  if (!isPlainObject(bundle)) {
    return { ok: false, issues: [{ path: '', message: '导入包必须是 JSON 对象' }] };
  }
  const b = bundle as BundleLike;
  if (b.format !== 'shiguang-export-v1') {
    issues.push({ path: 'format', message: 'format 必须为 shiguang-export-v1' });
  }
  if (!Array.isArray(b.objects) || b.objects.length === 0) {
    issues.push({ path: 'objects', message: 'objects 为空，拒绝导入空对象集合' });
  } else if (isRecordArray(b.objects)) {
    b.objects.forEach((obj, index) => validateObjectEntry(obj, index, issues));
  } else {
    issues.push({ path: 'objects', message: 'objects 必须是对象数组' });
  }
  for (const [key, checker] of [
    ['raw_entries', isRecordArray],
    ['blobs', isRecordArray],
    ['processing_runs', isRecordArray],
    ['relations', isRecordArray],
    ['sync_ops', isRecordArray],
    ['snapshots', isRecordArray],
  ] as const) {
    const value = b[key];
    if (value !== undefined && value !== null && !checker(value)) {
      issues.push({ path: key, message: `${key} 必须是对象数组` });
    }
  }
  if (b.custom_specs !== undefined && b.custom_specs !== null) {
    if (!Array.isArray(b.custom_specs)) {
      issues.push({ path: 'custom_specs', message: 'custom_specs 必须是数组' });
    } else {
      const builtinUrns = options?.builtinUrns ?? [];
      b.custom_specs.forEach((spec, index) =>
        validateCustomSpecEntry(spec, index, builtinUrns, issues)
      );
    }
  }
  if (b.ai_debug_logs !== undefined && b.ai_debug_logs !== null) {
    // ADR-008 §4：AI 调试日志是排查用的旁路数据，校验宽松 —— 必须是数组；
    // 单行缺 log_id / input_text 时由 repository 逐行跳过，不让它拖死整个导入包。
    if (!isRecordArray(b.ai_debug_logs)) {
      issues.push({ path: 'ai_debug_logs', message: 'ai_debug_logs 必须是对象数组' });
    }
  }
  return { ok: issues.length === 0, issues };
}

export interface CustomSpecValidation {
  valid: boolean;
  reason?: string;
}

/**
 * Row-by-row gate for user-defined recipes (ADR-005 定稿 §4.1):
 * URN shape, non-builtin URN, mutual coverage of payload properties and
 * merge_rules, ≤32 fields, title ≤40 chars. Invalid rows are quarantined
 * (never registered, never persisted) with the returned reason.
 */
export function validateCustomSpecRow(
  spec: unknown,
  builtinUrns: readonly string[] = []
): CustomSpecValidation {
  if (!isPlainObject(spec)) {
    return { valid: false, reason: 'custom spec 必须是对象' };
  }
  const urn = spec.spec_urn;
  if (typeof urn !== 'string' || !CUSTOM_SPEC_URN_RE.test(urn)) {
    return {
      valid: false,
      reason: `spec_urn 必须匹配 urn:shiguang:object:custom:<slug>:1，实际为 ${String(urn)}`,
    };
  }
  if (builtinUrns.includes(urn)) {
    return { valid: false, reason: '不得冒用内置 spec_urn' };
  }
  const title = spec.title;
  if (typeof title !== 'string' || !title.trim() || title.trim().length > CUSTOM_SPEC_MAX_TITLE) {
    return {
      valid: false,
      reason: `标题必须为 1-${CUSTOM_SPEC_MAX_TITLE} 字`,
    };
  }
  const payloadSchema = spec.payload_schema;
  if (!isPlainObject(payloadSchema)) {
    return { valid: false, reason: '缺少 payload_schema' };
  }
  const properties = payloadSchema.properties;
  if (!isPlainObject(properties)) {
    return { valid: false, reason: 'payload_schema.properties 必须是对象' };
  }
  const propertyKeys = Object.keys(properties);
  if (propertyKeys.length === 0) {
    return { valid: false, reason: 'payload_schema.properties 不能为空' };
  }
  if (propertyKeys.length > CUSTOM_SPEC_MAX_FIELDS) {
    return {
      valid: false,
      reason: `字段数超过上限 ${CUSTOM_SPEC_MAX_FIELDS}（当前 ${propertyKeys.length}）`,
    };
  }
  const mergeRules = spec.merge_rules;
  if (!isPlainObject(mergeRules)) {
    return { valid: false, reason: '缺少 merge_rules' };
  }
  const mergeKeys = Object.keys(mergeRules);
  const missingMerge = propertyKeys.filter((key) => !mergeKeys.includes(key));
  if (missingMerge.length > 0) {
    return { valid: false, reason: `merge_rules 缺少字段：${missingMerge.join('、')}` };
  }
  const extraMerge = mergeKeys.filter((key) => !propertyKeys.includes(key));
  if (extraMerge.length > 0) {
    return { valid: false, reason: `merge_rules 含未声明字段：${extraMerge.join('、')}` };
  }
  const searchIndex = spec.search_index;
  if (isPlainObject(searchIndex)) {
    const bodyFields = searchIndex.body_fields;
    const facetFields = searchIndex.facet_fields;
    if (bodyFields !== undefined && !isStringArray(bodyFields)) {
      return { valid: false, reason: 'search_index.body_fields 必须是字符串数组' };
    }
    if (facetFields !== undefined && !isStringArray(facetFields)) {
      return { valid: false, reason: 'search_index.facet_fields 必须是字符串数组' };
    }
  }
  return { valid: true };
}
