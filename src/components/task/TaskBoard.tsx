import { Plus } from 'lucide-react';
import { SPEC_URNS, type ShiguangObject, type TaskState } from '@shiguang/core';
import { Board, type BoardColumn } from '../shared';
import { StatusBadge } from '../shared';
import { TaskBoardCard } from './TaskBoardCard';
import { DATA_BOARD } from '../../design/dataView';
import { TASK_BOARD_COLUMNS, taskStateOfObject } from '../../features/task/taskUtils';

export interface TaskBoardProps {
  objects: ShiguangObject[];
  onSelect: (obj: ShiguangObject) => void;
  /** 列头「+」：按该列状态预填新建表单（Plane 式）。缺省时隐藏。 */
  onCreateInStatus?: (status: TaskState) => void;
  /** 拖拽换列 / 卡片内快捷流转的持久化入口；缺省时看板只读。 */
  onSetState?: (obj: ShiguangObject, next: TaskState) => void | Promise<void>;
}

/**
 * 任务看板（Linear 式 5 态列）—— 走共享 `Board`（dnd-kit 拖拽 + 键盘 + 触屏），
 * 本文件只声明列（状态枚举）与卡片字段，不再自写布局 / 拖拽 / 外壳。
 */
export function TaskBoard({ objects, onSelect, onCreateInStatus, onSetState }: TaskBoardProps) {
  const columns: BoardColumn<ShiguangObject>[] = TASK_BOARD_COLUMNS.map((col) => {
    const items = objects.filter((obj) => taskStateOfObject(obj) === col.status);
    return {
      id: col.status,
      label: <StatusBadge specUrn={SPEC_URNS.TASK} status={col.status} />,
      ariaLabel: col.label,
      aside: <span className={DATA_BOARD.columnCount}>{items.length}</span>,
      action: onCreateInStatus ? (
        <button
          type="button"
          onClick={() => onCreateInStatus(col.status)}
          aria-label={`新建${col.label}任务`}
          title={`按「${col.label}」状态新建任务`}
          className={DATA_BOARD.columnAction}
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      ) : undefined,
      items,
      emptyText: '暂无任务',
    };
  });

  return (
    <Board
      ariaLabel="按任务状态分列的看板"
      columns={columns}
      getId={(obj) => obj.object_id}
      getItemLabel={(obj) => String(obj.payload?.title ?? '未命名任务')}
      onOpen={onSelect}
      onMove={
        onSetState
          ? (obj, _from, to) => onSetState(obj, to as TaskState)
          : undefined
      }
      renderCard={(obj) => <TaskBoardCard obj={obj} onSetState={onSetState} />}
      dataAttributes={{ 'data-task-board': 'true' }}
      emptyText="暂无任务"
    />
  );
}
