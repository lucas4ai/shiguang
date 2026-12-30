import { getSpec, SPEC_URNS } from '@shiguang/core';
import { fieldLabelFor } from './schemaForm';

/**
 * 对象类型级（数据级）字段配置（R13 / 需求 5）：
 * 每个对象类型一份配置（显示名 / 显示顺序 / 可见性 / 必填 / 是否在详情展示），
 * 所有视图（表格、列表、卡片、图谱、日历、详情页、新建表单）统一读取同一配置渲染。
 *
 * 表格列顺序 / 列宽仍由各表格视图自身偏好（`ColumnPrefs.order / widths`）覆盖，
 * 但字段的**定义与显示名**以这里为准。配置持久化在服务端 meta
 * `object_field_config_v1`（{ [specUrn]: ObjectFieldConfig }），并用 localStorage
 * 镜像做同步首帧读取；旧数据（无该 meta）按内置默认自动生成，向后兼容。
 */
export interface ObjectFieldConfigItem {
  key: string;
  label: string;
  visible: boolean;
  order: number;
  /** 是否必填（新建表单 / 校验提示用；缺省取协议 required）。 */
  required?: boolean;
  /** 是否在详情页展示（缺省 true）。 */
  detail?: boolean;
}

export type ObjectFieldConfig = Record<string, ObjectFieldConfigItem>;
/** 全部对象类型的字段配置表（按 specUrn 索引）。 */
export type ObjectFieldConfigMap = Record<string, ObjectFieldConfig>;

export const OBJECT_FIELD_CONFIG_META_KEY = 'object_field_config_v1';
export const OBJECT_FIELD_CONFIG_STORAGE_KEY = 'shiguang_field_config_v1';

/** 内部 / 系统元数据字段：默认不打扰用户（表格里默认隐藏，详情里归入只读附录）。 */
const META_KEYS: Record<string, string[]> = {
  [SPEC_URNS.TODO]: ['started_at', 'completed_at', 'cancelled_at', 'reminder_at', 'recurrence_rule'],
  [SPEC_URNS.NOTE]: ['render_mode', 'word_count', 'reading_minutes', 'last_edited_at', 'pinned_at', 'reviewed_at', 'reminder_at', 'media_refs', 'cover_ref'],
  [SPEC_URNS.MEDIA]: ['extracted_meta', 'timestamps', 'reviewed_at'],
  [SPEC_URNS.IDEA]: ['reminder_at', 'pinned_at'],
  [SPEC_URNS.TASK]: ['requested_by', 'estimate_minutes', 'reminder_at', 'completed_at', 'logs', 'artifacts'],
  [SPEC_URNS.CLIP]: ['reviewed_at', 'captured_at', 'progress'],
  [SPEC_URNS.BILL]: ['account', 'auto_renew', 'reminder_at'],
  [SPEC_URNS.EVENT]: ['captured_at', 'reviewed_at', 'recurrence', 'recurrence_rule', 'media_refs', 'key_points'],
  [SPEC_URNS.CONTACT]: ['location', 'reminder_at', 'media_refs', 'key_points'],
};

function specProperties(specUrn: string): Record<string, unknown> {
  return getSpec(specUrn)?.payload_schema.properties ?? {};
}

function specRequired(specUrn: string): Set<string> {
  const required = getSpec(specUrn)?.payload_schema.required;
  return new Set(Array.isArray(required) ? required.map(String) : []);
}

/**
 * 构建某对象类型的字段配置：以协议 schema 为全集，叠加已存配置（显示名 / 顺序 /
 * 可见性 / 必填 / 详情展示）。旧数据（缺字段）沿用默认值，保证向后兼容。
 */
export function buildObjectFieldConfig(
  specUrn: string,
  stored?: ObjectFieldConfig | null
): ObjectFieldConfig {
  const properties = specProperties(specUrn);
  const required = specRequired(specUrn);
  const storedRecord = stored && typeof stored === 'object' ? stored : {};
  const storedValid = new Set(
    Object.entries(storedRecord)
      .filter(([key, item]) => Boolean(item) && typeof item === 'object' && (key in properties || key === 'title'))
      .map(([key]) => key)
  );
  const configured = Object.entries(storedRecord)
    .filter(([key]) => storedValid.has(key))
    .map(([key, item]) => ({
      key,
      label: typeof item.label === 'string' && item.label.trim() ? item.label.trim() : fieldLabelFor(specUrn, key),
      visible: item.visible !== false,
      order: Number.isFinite(item.order) ? Number(item.order) : Number.MAX_SAFE_INTEGER,
      required: typeof item.required === 'boolean' ? item.required : required.has(key),
      detail: item.detail !== false,
    }));
  configured.sort((a, b) => a.order - b.order || a.key.localeCompare(b.key));
  const usedKeys = new Set(configured.map((item) => item.key));
  const extraKeys = Object.keys(properties).filter((key) => !usedKeys.has(key));
  const orderedKeys = [...configured.map((item) => item.key), ...extraKeys];
  const hasStored = storedValid.size > 0;
  const out: ObjectFieldConfig = {
    title: {
      key: 'title',
      label:
        typeof storedRecord.title?.label === 'string' && storedRecord.title.label.trim()
          ? storedRecord.title.label.trim()
          : '标题',
      visible: hasStored ? storedRecord.title?.visible !== false : true,
      order: 0,
      required: true,
      detail: storedRecord.title?.detail !== false,
    },
  };
  orderedKeys.forEach((key, index) => {
    if (key === 'title') return;
    const saved = storedRecord[key];
    const defaultVisible = hasStored ? true : !META_KEYS[specUrn]?.includes(key);
    out[key] = {
      key,
      label: saved?.label?.trim() || fieldLabelFor(specUrn, key),
      visible: saved ? saved.visible !== false : defaultVisible,
      order: index + 1,
      required: typeof saved?.required === 'boolean' ? saved.required : required.has(key),
      detail: saved ? saved.detail !== false : true,
    };
  });
  return out;
}

/** 仅保留协议声明的字段（+ title），重排成规范顺序后落库。 */
export function saveObjectFieldConfig(
  specUrn: string,
  next: ObjectFieldConfig
): ObjectFieldConfig {
  const properties = specProperties(specUrn);
  const items = Object.values(next)
    .filter((item) => Boolean(item?.key) && (item.key === 'title' || item.key in properties))
    .sort((a, b) => a.order - b.order || a.key.localeCompare(b.key));
  const out: ObjectFieldConfig = {};
  if (!items.some((item) => item.key === 'title')) {
    out.title = { key: 'title', label: '标题', visible: true, order: 0, required: true, detail: true };
  }
  items.forEach((item, index) => {
    out[item.key] = {
      key: item.key,
      label: (item.label || fieldLabelFor(specUrn, item.key)).trim(),
      visible: item.key === 'title' ? true : item.visible !== false,
      order: item.key === 'title' ? 0 : index,
      required: item.key === 'title' ? true : item.required === true,
      detail: item.key === 'title' ? true : item.detail !== false,
    };
  });
  return out;
}

export function isFieldVisible(config: ObjectFieldConfig, key: string): boolean {
  return config[key]?.visible !== false;
}

export function isFieldDetailVisible(config: ObjectFieldConfig, key: string): boolean {
  return config[key]?.detail !== false;
}

export function isFieldRequired(config: ObjectFieldConfig, key: string): boolean {
  return config[key]?.required === true;
}

export function fieldConfigLabel(config: ObjectFieldConfig, key: string): string {
  return config[key]?.label ?? (key === 'title' ? '标题' : key);
}

/**
 * 数据级字段配置 → 非表格视图（卡片 / 图谱 / 日历 / 详情摘要）字段定义：
 * - label 以数据级配置为准（显示名全站同步）；
 * - visible=false 的字段（title 除外）从视图字段清单里移除；
 * - reorder=true 时已知字段按配置顺序排列，配置里没有的视图派生列
 *   （如标签 / 更新时间）保持原有相对顺序排在末尾。
 */
export function applyFieldConfigToFields<T extends { key: string }>(
  config: ObjectFieldConfig,
  fields: ReadonlyArray<T>,
  options: { reorder?: boolean } = {}
): T[] {
  const { reorder = true } = options;
  const kept = fields
    .filter((field) => {
      const item = config[field.key];
      return !item || field.key === 'title' || item.visible !== false;
    })
    .map((field) => {
      const item = config[field.key];
      if (!item || !item.label) return field;
      const label = item.label;
      const current = (field as { label?: string }).label;
      return current === label ? field : ({ ...field, label } as T);
    });
  if (!reorder) return kept;
  const known = kept.filter((field) => Boolean(config[field.key]));
  const unknown = kept.filter((field) => !config[field.key]);
  known.sort(
    (a, b) =>
      (config[a.key]?.order ?? 0) - (config[b.key]?.order ?? 0) || a.key.localeCompare(b.key)
  );
  return [...known, ...unknown];
}

/** 按配置顺序排列的字段条目（含不可见项；调用方按需过滤 visible）。 */
export function orderedFieldConfigItems(config: ObjectFieldConfig): ObjectFieldConfigItem[] {
  return Object.values(config).sort((a, b) => a.order - b.order || a.key.localeCompare(b.key));
}

/** 读本地镜像（同步首帧；服务端 meta 加载后覆盖）。 */
export function loadCachedFieldConfigs(): ObjectFieldConfigMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(OBJECT_FIELD_CONFIG_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as ObjectFieldConfigMap)
      : {};
  } catch {
    return {};
  }
}

export function saveCachedFieldConfigs(map: ObjectFieldConfigMap): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(OBJECT_FIELD_CONFIG_STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* 存储不可用时忽略（服务端 meta 仍是权威） */
  }
}

/** 已存配置表 → 覆盖某 spec 的配置（保留其它 spec 的已存配置）。 */
export function withSpecFieldConfig(
  map: ObjectFieldConfigMap,
  specUrn: string,
  next: ObjectFieldConfig | null
): ObjectFieldConfigMap {
  const out = { ...map };
  if (next === null) delete out[specUrn];
  else out[specUrn] = saveObjectFieldConfig(specUrn, next);
  return out;
}

/** 规范化整张配置表（只保留已注册 spec，把每项补全为完整配置）。 */
export function normalizeFieldConfigMap(raw: unknown): ObjectFieldConfigMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: ObjectFieldConfigMap = {};
  for (const [specUrn, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!getSpec(specUrn)) continue;
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    out[specUrn] = saveObjectFieldConfig(specUrn, buildObjectFieldConfig(specUrn, value as ObjectFieldConfig));
  }
  return out;
}

/**
 * 数据级字段配置 → 某视图列定义的标签 / 可见性覆盖：
 * - label 以数据级配置为准（用户改了显示名，所有视图同步）；
 * - visible=false 的字段加入 `forcedHidden`（视图自身 prefs 只能在其上再隐藏，不能强行显示）；
 * - `detail=false` 的字段也视为非表格主字段。
 */
export function applyFieldConfigToColumns<
  T extends { key?: string; label: string },
>(
  config: ObjectFieldConfig,
  columns: ReadonlyArray<T>
): { columns: T[]; forcedHidden: string[] } {
  const forcedHidden: string[] = [];
  const mapped = columns.map((col) => {
    const key = col.key ?? col.label;
    const item = config[key];
    const label = item?.label ?? col.label;
    if (key !== 'title' && item && item.visible === false) forcedHidden.push(key);
    return label === col.label ? col : { ...col, label };
  });
  return { columns: mapped, forcedHidden };
}
