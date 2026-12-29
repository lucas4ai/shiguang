import { getSpec, SPEC_URNS } from '@shiguang/core';

export interface ObjectFieldConfigItem {
  key: string;
  label: string;
  visible: boolean;
  order: number;
}

export type ObjectFieldConfig = Record<string, ObjectFieldConfigItem>;

export const OBJECT_FIELD_CONFIG_META_KEY = 'object_field_config_v1';

const META_KEYS: Record<string, string[]> = {
  [SPEC_URNS.TODO]: ['started_at', 'completed_at', 'cancelled_at', 'reminder_at'],
  [SPEC_URNS.NOTE]: ['render_mode', 'word_count', 'reading_minutes', 'last_edited_at', 'pinned_at', 'reviewed_at', 'reminder_at', 'media_refs', 'cover_ref'],
  [SPEC_URNS.MEDIA]: ['extracted_meta', 'timestamps', 'reviewed_at'],
  [SPEC_URNS.IDEA]: ['reminder_at', 'pinned_at'],
  [SPEC_URNS.TASK]: ['requested_by', 'estimate_minutes', 'reminder_at', 'completed_at', 'logs', 'artifacts'],
  [SPEC_URNS.CLIP]: ['reviewed_at', 'captured_at', 'progress'],
  [SPEC_URNS.BILL]: ['account', 'auto_renew', 'reminder_at'],
  [SPEC_URNS.EVENT]: ['captured_at', 'reviewed_at', 'recurrence', 'media_refs', 'key_points'],
  [SPEC_URNS.CONTACT]: ['location', 'reminder_at', 'media_refs', 'key_points'],
};

function specProperties(specUrn: string): Record<string, unknown> {
  return getSpec(specUrn)?.payload_schema.properties ?? {};
}

/** Builds a per-object-type config; schema fields default to user-facing visibility. */
export function buildObjectFieldConfig(
  specUrn: string,
  stored?: ObjectFieldConfig | null
): ObjectFieldConfig {
  const properties = specProperties(specUrn);
  if (Object.keys(properties).length === 0) return stored ?? {};
  const storedValid = new Set(
    Object.entries(stored ?? {})
      .filter(([key, item]) => Boolean(item) && typeof item === 'object' && (key in properties || key === 'title'))
      .map(([key]) => key)
  );
  const configured = Object.entries(stored ?? {})
    .filter(([key]) => storedValid.has(key))
    .map(([key, item]) => ({
      key,
      label: typeof item.label === 'string' && item.label.trim() ? item.label.trim() : key,
      visible: item.visible !== false,
      order: Number.isFinite(item.order) ? Number(item.order) : Number.MAX_SAFE_INTEGER,
    }));
  configured.sort((a, b) => a.order - b.order || a.key.localeCompare(b.key));
  const usedKeys = new Set(configured.map((item) => item.key));
  const extraKeys = Object.keys(properties)
    .filter((key) => !usedKeys.has(key))
    .sort((a, b) => a.localeCompare(b));
  const orderedKeys = [...configured.map((item) => item.key), ...extraKeys];
  const out: ObjectFieldConfig = {
    title: {
      key: 'title',
      label: '标题',
      visible: storedValid.size === 0 ? true : stored?.title?.visible !== false,
      order: 0,
    },
  };
  orderedKeys.forEach((key, index) => {
    if (key === 'title') return;
    const saved = stored?.[key];
    const defaultVisible = storedValid.size === 0 ? !META_KEYS[specUrn]?.includes(key) : true;
    out[key] = {
      key,
      label: saved?.label?.trim() || key,
      visible: saved ? saved.visible !== false : defaultVisible,
      order: index + 1,
    };
  });
  return out;
}

/** Keeps only schema-declared fields (plus title), renumbering storage into a canonical config. */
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
    out.title = { key: 'title', label: '标题', visible: true, order: 0 };
  }
  items.forEach((item, index) => {
    out[item.key] = { ...item, order: item.key === 'title' ? 0 : index };
  });
  return out;
}

export function isFieldVisible(config: ObjectFieldConfig, key: string): boolean {
  return config[key]?.visible !== false;
}

export function fieldConfigLabel(config: ObjectFieldConfig, key: string): string {
  return config[key]?.label ?? (key === 'title' ? '标题' : key);
}

export function objectTaggedByAI(obj: { field_locks?: unknown }): boolean {
  return Boolean((obj.field_locks as Record<string, unknown> | undefined)?.ai_tags);
}
