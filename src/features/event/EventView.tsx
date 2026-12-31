/**
 * 日程 / 事件（event）页（Item 136 · 阶段 3B 对象接入）。
 *
 * 瘦身为：数据加载 + 回调装配 + `eventSchema` + `<ObjectPage/>`：
 * - 六视图（表格/看板/画廊/列表/动态/时间线）由 `DataView` 提供，全部走 `fieldDisplay`；
 * - 看板只读：按派生时间桶（今天 / 即将 / 已过）只读分列展示，不可跨列拖拽、无拖拽手柄；
 *   时间桶只放 `filterOnlyFields`（派生字段只进筛选，不进字段配置 / 数据列）；
 * - 参与者 / 地点 / 时间范围（含全天）/ 循环（含下次触发）保留为 schema 字段（关系 + 联系人解析）；
 * - 内联「新建日程」输入（旧内联 QuickAdd）不再渲染——创建统一走底部 AI composer；
 *   顶栏「新建日程」打开既有 ObjectFormModal（`onCreate`）；
 * - 旧 AppFlowy 六视图 / 旧表格列定义不再引用（旧文件保留可回退）。
 */
import { useMemo } from 'react';
import { CalendarDays } from 'lucide-react';
import {
  SPEC_URNS,
  type ObjectRelation,
  type ShiguangObject,
} from '@shiguang/core';
import { ObjectPage } from '../ObjectPage';
import { objectCountText } from '../../components/shared/ObjectPageShell';
import { readSortValue } from '../../components/shared/SortSelect';
// Side-effect import: registers the event scope handlers at module load.
import './scopeHandler';
import { EVENT_SORT_OPTIONS, sortEventsBy } from './eventUtils';
import { createEventSchema } from './eventSchema';

export interface EventViewProps {
  objects: ShiguangObject[];
  /** Relations store snapshot (attendee: src=event, dst=contact). */
  relations?: ObjectRelation[];
  /** Contact objects used to resolve attendee names. */
  contacts?: ShiguangObject[];
  onSelect: (obj: ShiguangObject) => void;
  onCreate?: () => void;
  /** 旧一行式快速新建回调（阶段 3B 起不再渲染内联输入；保留以兼容 App 既有 props）。 */
  onQuickCreate?: (payload: Record<string, unknown>, tags: string[]) => void | Promise<void>;
  onGoCapture?: () => void;
  /** 既有状态快捷入口（只读看板口径：日程无通用状态写入口，保留 props 兼容 App）。 */
  onSetStatus?: (obj: ShiguangObject, next: string) => void | Promise<void>;
}

/** 聚焦底部 AI composer（§26.1 空态「跳到输入框」）；找不到时退回 onGoCapture。 */
function focusBottomComposer(fallback: () => void): void {
  if (typeof document !== 'undefined') {
    const candidates = [...document.querySelectorAll<HTMLTextAreaElement>('[data-scope-kind] textarea')];
    const visible = candidates.find((el) => el.offsetParent !== null);
    if (visible) {
      visible.focus();
      return;
    }
  }
  fallback();
}

export default function EventView({
  objects,
  relations,
  contacts,
  onSelect,
  onCreate,
  onGoCapture,
}: EventViewProps) {
  const events = useMemo(
    () =>
      sortEventsBy(
        objects.filter((obj) => obj.spec_urn === SPEC_URNS.EVENT && !obj.deleted_at),
        readSortValue(EVENT_SORT_OPTIONS, SPEC_URNS.EVENT)
      ),
    [objects]
  );
  const schema = useMemo(
    () => createEventSchema({ relations, contacts }),
    [relations, contacts]
  );

  return (
    <ObjectPage
      schema={schema}
      rows={events}
      icon={CalendarDays}
      countText={objectCountText(events.length, events.length)}
      onOpen={onSelect}
      onCreate={onCreate}
      createLabel="新建日程"
      onGoCapture={onGoCapture ? () => focusBottomComposer(onGoCapture) : undefined}
    />
  );
}
