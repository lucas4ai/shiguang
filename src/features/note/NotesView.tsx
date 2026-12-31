/**
 * 笔记页（Item 135 · v3.0 阶段 3A 对象接入）。
 *
 * 瘦身为：数据过滤 + `createNoteSchema({ blobsById })` + `<ObjectPage/>`：
 * - 六视图（表格/看板/画廊/列表/动态/时间线）由 `DataView` 提供；旧「卡片」视图 = 画廊
 *   （旧 `shiguang_view_<note urn>` 存 `card` 经 `legacyViewAliases` 映射到 `gallery`）；
 * - 笔记流时间线由 `DataView` 的 `timeline` 视图承载；
 * - 内联新建输入已下线（统一底部 AI composer + 顶栏表单弹窗）——不渲染内联输入 DOM；
 * - 顶栏「新建笔记」打开既有 ObjectFormModal（`onCreate`，§26.1）；
 * - 旧 AppFlowy 六视图 / CardView / ObjectTable 不再引用（旧文件保留可回退）；
 * - 表格不再有左侧行选择键（DataViewTable 无选择列，仅行拖拽手柄）；
 * - 阅读态 Markdown 详情仍在 App 页详情（`ObjectWorkspace` / `NoteBodyPanel`），本列表页只负责打开；
 * - Item 155（阶段 2G hook 注入）：`createNoteSchema({ blobsById })` → 恢复 blob 封面
 *   （`cover_ref` → `media_refs` 首个图片 blob，缺省首字）+ 标题 Pin 徽标；默认视图 `list + gallery`。
 */
import { useMemo } from 'react';
import { FileText } from 'lucide-react';
import { SPEC_URNS, type BlobRecord, type ShiguangObject } from '@shiguang/core';
import { ObjectPage } from '../ObjectPage';
import { objectCountText } from '../../components/shared/ObjectPageShell';
import { createNoteSchema } from './noteSchema';

export interface NotesViewProps {
  objects: ShiguangObject[];
  blobsById: Record<string, BlobRecord>;
  onSelect: (obj: ShiguangObject) => void;
  onCreate?: () => void;
  /** 旧一行式快速新建回调（阶段 3A 起不再渲染内联输入；保留以兼容 App 既有 props）。 */
  onQuickCreate?: (payload: Record<string, unknown>, tags: string[]) => void | Promise<void>;
}

export function NotesView({ objects, blobsById, onSelect, onCreate }: NotesViewProps) {
  const notes = useMemo(
    () => objects.filter((obj) => obj.spec_urn === SPEC_URNS.NOTE && !obj.deleted_at),
    [objects]
  );
  const schema = useMemo(() => createNoteSchema({ blobsById }), [blobsById]);

  return (
    <ObjectPage
      schema={schema}
      rows={notes}
      icon={FileText}
      countText={objectCountText(notes.length, notes.length)}
      onOpen={onSelect}
      onCreate={onCreate}
      createLabel="新建笔记"
    />
  );
}
