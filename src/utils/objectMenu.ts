/**
 * Dynamic object menu derivation (ADR-005 §2.3 / §4).
 *
 * Single source of truth for the "9 built-in + runtime custom specs" lists
 * consumed by App.tsx navigation/filters, ScopeSelector and scope actions.
 * Pure function over `listSpecs()` so it is unit-testable without React.
 */
import { SPEC_URNS, listSpecs, type SpecDefinition } from '@shiguang/core';

export const CUSTOM_SPEC_PREFIX = 'urn:shiguang:object:custom:';

export interface BuiltinNavSpec {
  viewId: string;
  specUrn: string;
  label: string;
}

export const BUILTIN_NAV_SPECS: readonly BuiltinNavSpec[] = [
  { viewId: 'todo', specUrn: SPEC_URNS.TODO, label: '待办' },
  { viewId: 'note', specUrn: SPEC_URNS.NOTE, label: '笔记' },
  { viewId: 'media', specUrn: SPEC_URNS.MEDIA, label: '视觉' },
  { viewId: 'idea', specUrn: SPEC_URNS.IDEA, label: '灵感' },
  { viewId: 'task', specUrn: SPEC_URNS.TASK, label: '任务' },
  { viewId: 'clip', specUrn: SPEC_URNS.CLIP, label: '剪藏' },
  { viewId: 'bill', specUrn: SPEC_URNS.BILL, label: '账单' },
  { viewId: 'event', specUrn: SPEC_URNS.EVENT, label: '日程' },
  { viewId: 'contact', specUrn: SPEC_URNS.CONTACT, label: '联系人' },
];

export const BUILTIN_SPEC_URNS: readonly string[] = BUILTIN_NAV_SPECS.map((s) => s.specUrn);

export function isCustomSpecUrn(specUrn: string | null | undefined): boolean {
  return typeof specUrn === 'string' && specUrn.startsWith(CUSTOM_SPEC_PREFIX);
}

export function buildCustomSpecUrn(slug: string): string {
  return `${CUSTOM_SPEC_PREFIX}${slug}:1`;
}

export function customViewIdForSpec(specUrn: string): string {
  return `custom:${specUrn}`;
}

export interface NavSpecEntry {
  id: string;
  specUrn: string;
  label: string;
  custom: boolean;
}

export interface DynamicObjectMenu {
  /** viewId → spec_urn (plus `objects: null` for 全部对象). */
  objectViewSpec: Record<string, string | null>;
  /** spec_urn → viewId (built-in dedicated views + custom generic views). */
  specToView: Record<string, string>;
  /** Ordered keep-alive view ids. */
  objectViewList: string[];
  /** Sidebar object entries: 9 built-in + custom specs. */
  navSpecViews: NavSpecEntry[];
  /** 全部对象 tab filters: 全部 + 9 built-in + custom specs + 扩展. */
  specFilters: Array<{ id: string; label: string }>;
  /** Home ScopeSelector options: 9 built-in + custom specs. */
  scopeSpecUrns: string[];
  /** Every currently registered spec_urn (built-in + custom). */
  knownSpecUrns: Set<string>;
}

export function deriveObjectMenu(specs: readonly SpecDefinition[] = listSpecs()): DynamicObjectMenu {
  const objectViewSpec: Record<string, string | null> = {};
  const specToView: Record<string, string> = {};
  const navSpecViews: NavSpecEntry[] = [];
  for (const entry of BUILTIN_NAV_SPECS) {
    objectViewSpec[entry.viewId] = entry.specUrn;
    specToView[entry.specUrn] = entry.viewId;
    navSpecViews.push({
      id: entry.viewId,
      specUrn: entry.specUrn,
      label: entry.label,
      custom: false,
    });
  }
  objectViewSpec.objects = null;

  const customSpecs = specs.filter((spec) => isCustomSpecUrn(spec.spec_urn));
  for (const spec of customSpecs) {
    const id = customViewIdForSpec(spec.spec_urn);
    objectViewSpec[id] = spec.spec_urn;
    specToView[spec.spec_urn] = id;
    navSpecViews.push({ id, specUrn: spec.spec_urn, label: spec.title, custom: true });
  }

  const specFilters: Array<{ id: string; label: string }> = [
    { id: 'all', label: '全部' },
    ...BUILTIN_NAV_SPECS.map((entry) => ({ id: entry.specUrn, label: entry.label })),
    ...customSpecs.map((spec) => ({ id: spec.spec_urn, label: spec.title })),
    { id: 'unknown', label: '扩展' },
  ];

  return {
    objectViewSpec,
    specToView,
    objectViewList: Object.keys(objectViewSpec),
    navSpecViews,
    specFilters,
    scopeSpecUrns: [
      ...BUILTIN_SPEC_URNS,
      ...customSpecs.map((spec) => spec.spec_urn),
    ],
    knownSpecUrns: new Set(specs.map((spec) => spec.spec_urn)),
  };
}

/**
 * Sidebar 结构骨架（二级菜单，ADR-005 定稿 §5 修订）：一级是「记录」+「对象」
 * （带 children：9 内置 + 自定义对象类型）+ 工具区（检索 / 历史 / 设置）。
 * 具体对象类型不再平铺为一级项；新建自定义对象的入口在设置页
 * （`CustomObjectPanel`），侧边栏不再有 `custom-create` 命令项。
 * 纯函数，图标由渲染层按 id 映射，便于单测。
 */
export interface SidebarNavSkeletonItem {
  id: string;
  label: string;
  section?: string;
  /** 仅二级对象类型项携带：true 表示运行时注册的自定义 spec。 */
  custom?: boolean;
  children?: SidebarNavSkeletonItem[];
}

export function buildSidebarNavSkeleton(
  navSpecViews: readonly NavSpecEntry[]
): SidebarNavSkeletonItem[] {
  return [
    { id: 'capture', label: '记录' },
    { id: 'calendar', label: '日历', section: '视图' },
    { id: 'pending', label: '待确认' },
    {
      id: 'objects',
      label: '对象',
      children: navSpecViews.map((entry) => ({
        id: entry.id,
        label: entry.label,
        custom: entry.custom,
      })),
    },
    { id: 'search', label: '检索', section: '工具' },
    { id: 'history', label: '历史' },
    { id: 'trash', label: '回收站' },
    { id: 'settings', label: '设置' },
  ];
}

/** Resolves the pane id for any object spec; unregistered specs fall back to 全部对象. */
export function getViewIdForSpec(
  specUrn: string,
  specs: readonly SpecDefinition[] = listSpecs()
): string {
  const builtin = BUILTIN_NAV_SPECS.find((entry) => entry.specUrn === specUrn);
  if (builtin) return builtin.viewId;
  if (isCustomSpecUrn(specUrn) && specs.some((spec) => spec.spec_urn === specUrn)) {
    return customViewIdForSpec(specUrn);
  }
  return 'objects';
}

/** Scope options: 9 built-in + custom specs currently registered. */
export function listScopeSpecUrns(specs: readonly SpecDefinition[] = listSpecs()): string[] {
  return [
    ...BUILTIN_SPEC_URNS,
    ...specs.filter((spec) => isCustomSpecUrn(spec.spec_urn)).map((spec) => spec.spec_urn),
  ];
}

const FIXED_NAV_VIEW_IDS = new Set<string>([
  'capture',
  'calendar',
  'pending',
  'objects',
  'search',
  'history',
  'trash',
  'settings',
]);

/**
 * Registry-membership validation for the persisted `shiguang_last_view`
 * whitelist (ADR-005 定稿 §4.4): fixed views + built-in dedicated views +
 * custom views whose spec is still registered. The boot-time read accepts
 * unknown custom ids optimistically (specs register after mount) and the
 * post-sync re-validation effect enforces this function.
 */
export function isValidSavedNavView(
  viewId: string,
  specs: readonly SpecDefinition[] = listSpecs()
): boolean {
  if (FIXED_NAV_VIEW_IDS.has(viewId)) return true;
  if (BUILTIN_NAV_SPECS.some((entry) => entry.viewId === viewId)) return true;
  if (viewId.startsWith('custom:')) {
    const specUrn = viewId.slice('custom:'.length);
    return specs.some((spec) => spec.spec_urn === specUrn);
  }
  return false;
}

/**
 * Registry-membership validation for the persisted `shiguang_spec_filter`
 * whitelist (ADR-005 定稿 §4.4): 全部 / 扩展 / any registered spec urn.
 */
export function isValidSpecFilterValue(
  value: string,
  specs: readonly SpecDefinition[] = listSpecs()
): boolean {
  if (value === 'all' || value === 'unknown') return true;
  return specs.some((spec) => spec.spec_urn === value);
}
