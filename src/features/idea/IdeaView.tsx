/**
 * 灵感页（Item 135 · v3.0 阶段 3A 对象接入）。
 *
 * 瘦身为：数据过滤 + 回调装配 + `createIdeaSchema` + `<ObjectPage/>`：
 * - 六视图（表格/看板/画廊/列表/动态/时间线）由 `DataView` 提供；
 * - `IdeaGraphView`（Cytoscape 懒加载）保留为 `graph` 例外：经 `extraViews` 参与视图标签条切换，
 *   内容仍走 React.lazy（不进首屏 bundle），移动端沿用列表降级提示；
 * - 内联新建输入（ObjectQuickAdd / QuickAddShell）不再渲染——创建统一走底部 AI composer；
 * - 顶栏「新建灵感」打开既有 ObjectFormModal（`onCreate`，§26.1）；
 * - 旧 AppFlowy 六视图入口与旧控件不再引用（旧文件保留可回退）；
 * - 详情（selectedObjectId）仍走既有 `IdeaDetailView`。
 */
import { Suspense, lazy, useEffect, useMemo } from 'react';
import { Lightbulb, Network } from 'lucide-react';
import {
  SPEC_URNS,
  type BlobRecord,
  type IdeaMaturity,
  type ObjectRelation,
  type ShiguangObject,
} from '@shiguang/core';
import { ObjectPage } from '../ObjectPage';
import type { ExtraDataView } from '../../components/dataview/types';
import { objectCountText } from '../../components/shared/ObjectPageShell';
import { IdeaDetailView } from '../../components/idea/IdeaDetailView';
import { ideaDisplayTitle, ideaMaturityOf } from '../../components/idea/ideaMaturity';
import { useMobileViewport } from '../../design';
import { fieldDisplay } from '../../utils/fieldDisplay';
import { registerIdeaScopeHandlers } from './scopeHandler';
import { IDEA_STATUS_OPTIONS, createIdeaSchema } from './ideaSchema';

/**
 * 图谱视图按需加载（React.lazy）：Cytoscape.js 与布局 worker 只在使用者切到
 * 「图谱」时才下载，不进入首屏 bundle（见 docs/design/data-view-components.md）。
 */
const IdeaGraphView = lazy(() =>
  import('./graph/IdeaGraphView').then((module) => ({ default: module.IdeaGraphView }))
);

export interface IdeaViewProps {
  objects: ShiguangObject[];
  blobsById: Record<string, BlobRecord>;
  /** 打开一条灵感（卡片 / 行点击）。 */
  onSelect: (obj: ShiguangObject) => void;
  /**
   * 当前详情对象 id（可选）。传入时灵感详情页内嵌在本视图中渲染；
   * 缺省（undefined）时仅渲染列表，onSelect 冒泡给宿主（如 ObjectWorkspace）。
   */
  selectedObjectId?: string | null;
  /** 详情页返回列表。 */
  onBack?: () => void;
  /** 推进成熟度（spark→growing→ready，等价现有 handleAdvanceIdea）。 */
  onAdvanceIdea?: (obj: ShiguangObject) => void | Promise<void>;
  /** 显式设置成熟度（含 archived / 恢复；建议接 applyHumanFieldPatch）。 */
  onSetMaturity?: (obj: ShiguangObject, next: IdeaMaturity) => void | Promise<void>;
  /** 详情字段保存（同 ObjectWorkspace 的 onSaveField）。缺省时详情只读。 */
  onSaveField?: (obj: ShiguangObject, path: string, value: unknown) => Promise<void>;
  /** 详情标签保存。 */
  onSaveTags?: (obj: ShiguangObject, tags: string[]) => Promise<void>;
  /** R13：一键确认 AI 标签（转为用户已确认标签）。 */
  onConfirmAITags?: (obj: ShiguangObject) => void | Promise<void>;
  /** 孵化为笔记（等价现有 handlePromoteIdeaToNote）。 */
  onPromoteToNote?: (obj: ShiguangObject) => void | Promise<void>;
  /** 新建灵感（页头按钮打开对象表单弹窗）。 */
  onCreate?: () => void;
  /** 旧一行式快速新建回调（阶段 3A 起不再渲染内联输入；保留以兼容 App 既有 props）。 */
  onQuickCreate?: (payload: Record<string, unknown>, tags: string[]) => void | Promise<void>;
  /** 去记录页（空状态引导）。 */
  onGoCapture?: () => void;
  /** 打开 App 层元数据档案抽屉（可选）。 */
  onOpenMetadata?: () => void;
  /** 元数据面板是否已打开（三图标组的 aria-pressed / 文案）。 */
  metaPanelOpen?: boolean;
  /** 删除灵感（侧边栏三图标组的删除，二次确认后回调 App）。 */
  onDelete?: (obj: ShiguangObject) => void | Promise<void>;
  /** 用 AI 重新整理灵感（无 raw_entry_ids 时禁用置灰）。 */
  onReparseObject?: (obj: ShiguangObject) => void | Promise<void>;
  reparseBusy?: boolean;
  /** 点击关联对象时跳转（可选）。 */
  onOpenObjectById?: (objectId: string) => void;
  /** 共享 relations store：详情页关联对象从 relations 读取。 */
  relations?: ObjectRelation[];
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

export default function IdeaView({
  objects,
  onSelect,
  selectedObjectId,
  onBack,
  onAdvanceIdea,
  onSetMaturity,
  onSaveField,
  onSaveTags,
  onConfirmAITags,
  onPromoteToNote,
  onCreate,
  onGoCapture,
  onOpenMetadata,
  metaPanelOpen,
  onDelete,
  onReparseObject,
  reparseBusy,
  onOpenObjectById,
  relations = [],
}: IdeaViewProps) {
  const isMobileViewport = useMobileViewport();

  // 灵感专属命令处理（type: 新建灵感/推进；object: 推进成熟度/追加）。
  useEffect(() => registerIdeaScopeHandlers(), []);

  const ideas = useMemo(
    () => objects.filter((obj) => obj.spec_urn === SPEC_URNS.IDEA && !obj.deleted_at),
    [objects]
  );
  const schema = useMemo(() => createIdeaSchema({ onSetMaturity }), [onSetMaturity]);

  const selected =
    selectedObjectId != null ? (ideas.find((o) => o.object_id === selectedObjectId) ?? null) : null;

  const statusFieldDef = {
    key: 'status',
    label: '成熟度',
    kind: 'status' as const,
    options: IDEA_STATUS_OPTIONS,
  };

  /** 图谱例外视图（懒加载 Cytoscape；移动端沿用列表降级提示）。 */
  const extraViews: ExtraDataView<ShiguangObject>[] = [
    {
      id: 'graph',
      label: '图谱',
      icon: Network,
      render: ({ rows }) => {
        if (isMobileViewport) {
          return (
            <div className="space-y-2" data-idea-graph-mobile-fallback>
              <p className="px-1 text-meta text-ink-muted">
                移动端以列表呈现灵感图谱（完整关系图请在桌面查看）。
              </p>
              {rows.map((obj) => {
                const title = ideaDisplayTitle(obj);
                const status = fieldDisplay(statusFieldDef, ideaMaturityOf(obj));
                const updated = fieldDisplay(
                  { key: 'updated_at', label: '更新时间', kind: 'datetime' },
                  obj.updated_at
                );
                return (
                  <button
                    key={obj.object_id}
                    type="button"
                    data-object-row={obj.object_id}
                    onClick={() => onSelect(obj)}
                    className="flex min-h-12 w-full items-center gap-2 rounded-lg border border-line bg-surface px-2 py-1.5 text-left transition-colors hover:bg-surface-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                  >
                    <span className="min-w-0 flex-1 truncate text-body font-medium text-ink">
                      {title}
                    </span>
                    <span className="shrink-0 text-meta text-ink-muted">{status.text}</span>
                    <span className="shrink-0 text-meta tabular-nums text-ink-muted">
                      {updated.text}
                    </span>
                  </button>
                );
              })}
            </div>
          );
        }
        return (
          <Suspense
            fallback={
              <div
                data-idea-graph-loading
                className="flex h-[min(64vh,620px)] min-h-[340px] items-center justify-center rounded-lg border border-line bg-surface text-meta text-ink-muted"
              >
                正在加载图谱…
              </div>
            }
          >
            <IdeaGraphView
              objects={rows}
              relations={relations}
              onSelect={onSelect}
              selectedObjectId={selectedObjectId}
            />
          </Suspense>
        );
      },
    },
  ];

  if (selectedObjectId != null && selected) {
    return (
      <IdeaDetailView
        obj={selected}
        objects={objects}
        relations={relations}
        onBack={onBack ?? (() => onSelect(selected))}
        onAdvanceIdea={onAdvanceIdea}
        onSetMaturity={onSetMaturity}
        onSaveField={onSaveField}
        onSaveTags={onSaveTags}
        onConfirmAITags={onConfirmAITags}
        onPromoteToNote={onPromoteToNote}
        onOpenMetadata={onOpenMetadata}
        metaPanelOpen={metaPanelOpen}
        onDelete={onDelete}
        onReparseObject={onReparseObject}
        reparseBusy={reparseBusy}
        onOpenObjectById={onOpenObjectById}
      />
    );
  }

  return (
    <ObjectPage
      schema={schema}
      rows={ideas}
      icon={Lightbulb}
      countText={objectCountText(ideas.length, ideas.length)}
      onOpen={onSelect}
      onMutate={(obj, fieldKey, value) => {
        if (fieldKey === 'status' && onSetMaturity) {
          return onSetMaturity(obj, value as IdeaMaturity);
        }
        return undefined;
      }}
      onCreate={onCreate}
      createLabel="新建灵感"
      onGoCapture={() => focusBottomComposer(onGoCapture)}
      extraViews={extraViews}
    />
  );
}
