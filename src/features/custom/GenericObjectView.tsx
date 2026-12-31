/**
 * 通用对象页（Item 137 · 阶段 3C · 自定义对象接入 DataView）。
 *
 * 原 Item 115/134 兼容模式：按 `custom_specs` 配方动态构造 schema（`buildCustomSchema`），
 * 再交给 `<ObjectPage/>`：
 * - 字段完全由配方 property 推导（string→text / date→date·datetime / enum→enum+options /
 *   array(string)→tags / number→number / money→money / boolean→bool / longtext→longtext）；
 * - 配方增删字段后 schema / 视图跟随（memo 以配方签名失效，不改 specUrn）；
 * - 六视图由 `DataView` 提供，全部经 `fieldDisplay`（无 `[object Object]` / raw 枚举 / ISO）；
 * - 看板按第一个 enum 字段分组（只读：自定义页无字段写入口）；
 * - 内联新建输入不再渲染——创建统一走底部 AI composer + 顶栏表单弹窗。
 */
import { useMemo } from 'react';
import { Boxes } from 'lucide-react';
import { getSpec, type ShiguangObject } from '@shiguang/core';
import { objectCountText } from '../../components/shared/ObjectPageShell';
import { ObjectPage } from '../ObjectPage';
import { buildCustomSchema, customSpecSignature } from './customSchema';

export interface GenericObjectViewProps {
  specUrn: string;
  objects: ShiguangObject[];
  onSelect: (obj: ShiguangObject) => void;
  onCreate?: () => void;
  /** 旧一行式快速新建回调（阶段 3 起不再渲染内联输入；保留以兼容 App 既有 props）。 */
  onQuickCreate?: (payload: Record<string, unknown>, tags: string[]) => void | Promise<void>;
  onGoCapture?: () => void;
}

/** 聚焦底部 AI composer（§26.1 空态「跳到输入框」）；找不到时退回 onGoCapture。 */
function focusBottomComposer(fallback?: () => void): void {
  if (typeof document !== 'undefined') {
    const candidates = [...document.querySelectorAll<HTMLTextAreaElement>('[data-scope-kind] textarea')];
    const visible = candidates.find((el) => el.offsetParent !== null);
    if (visible) {
      visible.focus();
      return;
    }
  }
  fallback?.();
}

export default function GenericObjectView({
  specUrn,
  objects,
  onSelect,
  onCreate,
  onGoCapture,
}: GenericObjectViewProps) {
  const spec = getSpec(specUrn) ?? null;
  const signature = customSpecSignature(spec);
  // 配方字段增删 / 改名后签名变化 → schema 重新构造（其余渲染走 memo 缓存）。
  const schema = useMemo(
    () => buildCustomSchema(spec, { specUrn }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [specUrn, signature]
  );
  const list = useMemo(
    () => objects.filter((obj) => obj.spec_urn === specUrn && !obj.deleted_at),
    [objects, specUrn]
  );
  const title = schema.label;

  return (
    <ObjectPage
      schema={schema}
      rows={list}
      icon={Boxes}
      countText={objectCountText(list.length, list.length)}
      onOpen={onSelect}
      onCreate={onCreate}
      createLabel={`新建${title}`}
      onGoCapture={() => focusBottomComposer(onGoCapture)}
    />
  );
}
