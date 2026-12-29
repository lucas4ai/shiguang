/**
 * 数据级字段配置上下文（R13 / 需求 5）：
 * App 在根节点注入「全部对象类型字段配置 + 更新回调」，所有视图/详情/新建表单
 * 通过 `useObjectFieldConfig(specUrn)` 读取同一份配置（显示名 / 顺序 / 可见性 /
 * 必填 / 详情展示）。缺省（无 Provider，如单测）时回退到本地缓存 + 协议默认。
 */
import { createContext, useContext, useMemo } from 'react';
import type { ObjectFieldConfig, ObjectFieldConfigMap } from '../utils/objectFieldConfig';
import { buildObjectFieldConfig, loadCachedFieldConfigs } from '../utils/objectFieldConfig';

export interface FieldConfigContextValue {
  map: ObjectFieldConfigMap;
  updateConfig: (specUrn: string, next: ObjectFieldConfig | null) => void;
}

const FieldConfigContext = createContext<FieldConfigContextValue>({
  map: {},
  updateConfig: () => undefined,
});

export const FieldConfigProvider = FieldConfigContext.Provider;

/** 读某对象类型的字段配置（未配置时按协议默认生成）。 */
export function useObjectFieldConfig(specUrn: string | undefined): {
  config: ObjectFieldConfig;
  update?: (next: ObjectFieldConfig | null) => void;
} {
  const ctx = useContext(FieldConfigContext);
  return useMemo(() => {
    if (!specUrn) return { config: {} };
    const stored = ctx.map[specUrn] ?? loadCachedFieldConfigs()[specUrn];
    const config = buildObjectFieldConfig(specUrn, stored);
    return { config, update: (next: ObjectFieldConfig | null) => ctx.updateConfig(specUrn, next) };
  }, [ctx, specUrn]);
}
