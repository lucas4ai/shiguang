/**
 * 通用对象页壳（architecture-v3 §2.1 · design.md §24 + §26 · Item 134）。
 *
 * 结构（布局铁律 §4.4）：页头（标题 20/600 + 计数 tabular + 顶栏「新建」→ 打开对象表单弹窗）固定 +
 * DataView（标签条 / 工具栏 / 唯一滚动内容区 `[data-object-content]`）；**不接管底部 composer**
 * （composer 由 App 渲染在页面 flex 列的 shrink-0 最后成员，本组件只渲染 flex-1 数据区）。
 *
 * Item 157（design.md §24.6.1 #2）：DataView 表格 `+ 新建行` / 空态「新建」→ 本壳在**当前 pane 内**
 * 打开 `ObjectFormModal`（分组显示时 `initialPayload` 预填 `groupBy` 当前分组值）。
 * 弹窗由本壳渲染而非 App root 的原因是：验收脚本的可见 pane 作用域（`.sg-view-pane:not([hidden])`）
 * 需要 `[role="dialog"]` 落在 pane 内；创建走与 App `handleCreateObject` 同一套纯函数 + 仓储写入
 * （putObject + appendOp；日程补「我」参与者关系），并用本地行暂存保证新建行即时可见。
 */
import { useCallback, useMemo, useState, type ComponentType, type ReactNode } from 'react';
import {
  SPEC_URNS,
  buildDefaultSelfAttendeeRelation,
  buildNotePayload,
  deriveContactReminderAt,
  getSpec,
  tickHLC,
  type ShiguangObject,
  type SyncOp,
} from '@shiguang/core';
import { Plus } from 'lucide-react';
import { repository } from '../adapters/repository';
import { DENSITY } from '../design/designTokens';
import { applySpecCreationDefaults } from '../utils/objectDefaults';
import { randomId } from '../utils/crypto';
import {
  DataView,
  type DataViewFilterApi,
} from '../components/dataview/DataView';
import type { ExtraDataView, ObjectViewSchema } from '../components/dataview/types';
import { ObjectFormModal } from './ObjectFormModal';

export interface ObjectPageProps<T extends ShiguangObject = ShiguangObject> {
  schema: ObjectViewSchema<T>;
  rows: T[];
  loading?: boolean;
  readOnly?: boolean;
  icon?: ComponentType<{ className?: string }>;
  /** 顶部计数文案（缺省 `共 N 条`）。 */
  countText?: ReactNode;
  onOpen: (obj: T) => void;
  onMutate?: (obj: T, fieldKey: string, value: string) => void | Promise<void>;
  /** 顶栏「新建」→ 打开 ObjectFormModal（§26.1 允许保留，不展开内联输入）。 */
  onCreate?: () => void;
  createLabel?: string;
  /** 空态「跳到输入框」/ 跳转 composer。 */
  onGoCapture?: () => void;
  /** 注入固定快捷条（如待办状态计数条 + 优先级下拉）。 */
  toolbarExtras?: (api: DataViewFilterApi) => ReactNode;
  /** 对象专属视图例外（如灵感图谱）：额外视图标签 + 内容区渲染（可选扩展）。 */
  extraViews?: ExtraDataView<T>[];
  /** 页头右侧额外操作（可选）。 */
  headerActions?: ReactNode;
  /** 页头下固定摘要条（HeaderStrip：账单统计 / 联系人生日横幅等），不随内容区滚动。 */
  headerStrip?: ReactNode;
}

/** 联系人庆典派生提醒（与 App 创建路径一致）。 */
function withContactReminderDerived(
  payload: Record<string, unknown>,
  now: Date
): Record<string, unknown> {
  const derived = deriveContactReminderAt(payload, now, -now.getTimezoneOffset());
  return derived ? { ...payload, reminder_at: derived } : payload;
}

/**
 * Item 159：`+ 新建行` 创建成功后广播事件，让 App 的 objects 切片在**当前会话内**也合并新对象
 * （此前 App 的 objects 切片需刷新才可见；事件只带最小负载，合并走 App 既有 `refreshObjectSlices`）。
 */
export const OBJECT_CREATED_EVENT = 'sg:object-created';

export interface ObjectCreatedDetail {
  object: ShiguangObject;
  op: SyncOp;
}

/**
 * `+ 新建行` 弹窗创建：与 App `handleCreateObject` 同一套纯函数 + 仓储写入。
 * 返回新建对象 + 写入的 op，供本页即时显示与 App 切片合并（`OBJECT_CREATED_EVENT`）。
 */
async function createObjectFromRowForm(
  specUrn: string,
  rawPayload: Record<string, unknown>,
  tags: string[]
): Promise<{ object: ShiguangObject; op: SyncOp }> {
  const meta = (await repository.getMeta<{ device_id?: string } | null>('sync_settings')) ?? null;
  const deviceId = meta?.device_id ?? 'shiguang-web';
  const now = new Date();
  const nowIso = now.toISOString();
  const hlc = tickHLC(null, deviceId);
  const objectId = randomId('obj');
  const spec = getSpec(specUrn);
  const basePayload =
    specUrn === SPEC_URNS.NOTE
      ? buildNotePayload(rawPayload)
      : applySpecCreationDefaults(specUrn, rawPayload);
  const payload =
    specUrn === SPEC_URNS.CONTACT ? withContactReminderDerived(basePayload, now) : basePayload;
  const newObj: ShiguangObject = {
    object_id: objectId,
    spec_urn: specUrn,
    schema_version: spec?.schema_version ?? '1.0.0',
    raw_entry_ids: [],
    tags,
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: hlc,
    created_at: nowIso,
    updated_at: nowIso,
  };
  const op: SyncOp = {
    op_id: randomId('op'),
    object_id: objectId,
    spec_urn: specUrn,
    hlc,
    device_id: deviceId,
    app_id: 'shiguang-web',
    actor_kind: 'human',
    op_type: 'set',
    path: 'payload',
    merge_hint: 'lww',
    value_json: JSON.stringify(payload),
    created_at: nowIso,
  };
  await repository.putObject(newObj);
  await repository.appendOp(op);
  // 手动创建日程默认带上「我」（attendee 关系）；失败不影响主体创建。
  if (specUrn === SPEC_URNS.EVENT) {
    try {
      const all = await repository.listObjects();
      const relation = buildDefaultSelfAttendeeRelation(objectId, all, 'human', nowIso);
      if (relation) await repository.putRelation(relation);
    } catch {
      /* 关系写入为 best-effort */
    }
  }
  return { object: newObj, op };
}

export function ObjectPage<T extends ShiguangObject = ShiguangObject>({
  schema,
  rows,
  loading = false,
  readOnly = false,
  icon: Icon,
  countText,
  onOpen,
  onMutate,
  onCreate,
  createLabel,
  onGoCapture,
  toolbarExtras,
  extraViews,
  headerActions,
  headerStrip,
}: ObjectPageProps<T>) {
  const label = createLabel ?? `新建${schema.label}`;
  const [newRowForm, setNewRowForm] = useState<{ prefill?: Record<string, unknown> } | null>(null);
  const [createdRows, setCreatedRows] = useState<T[]>([]);

  const mergedRows = useMemo(() => {
    if (createdRows.length === 0) return rows;
    const existing = new Set(rows.map((obj) => schema.getId(obj)));
    const extra = createdRows.filter((obj) => !existing.has(schema.getId(obj)));
    return extra.length > 0 ? [...extra, ...rows] : rows;
  }, [createdRows, rows, schema]);

  const handleCreateRow = useCallback((prefill?: Record<string, unknown>) => {
    setNewRowForm({ prefill });
  }, []);

  const handleNewRowCreate = useCallback(
    async (specUrn: string, payload: Record<string, unknown>, tags: string[]) => {
      const { object: created, op } = await createObjectFromRowForm(specUrn, payload, tags);
      setCreatedRows((prev) => [created as unknown as T, ...prev]);
      // Item 159：通知 App 合并 objects 切片（新行在当前会话内立即可见于详情/搜索/其它页）。
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent<ObjectCreatedDetail>(OBJECT_CREATED_EVENT, {
            detail: { object: created, op },
          })
        );
      }
    },
    []
  );

  return (
    <div data-object-page className="flex h-full min-h-0 min-w-0 flex-col">
      <header
        data-object-page-header
        data-chrome
        className="flex shrink-0 items-center justify-between gap-2 pb-2"
      >
        <div className="flex min-w-0 items-center gap-2">
          {Icon ? <Icon className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" /> : null}
          <h1 className="truncate text-hero font-semibold tracking-normal text-ink">{schema.label}</h1>
          <span
            data-page-count
            className="sg-count shrink-0 whitespace-nowrap text-meta tabular-nums text-ink-muted"
          >
            {countText ?? `共 ${mergedRows.length} 条`}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {headerActions}
          {onCreate ? (
            <button
              type="button"
              onClick={onCreate}
              data-object-create
              data-todo-create
              aria-label={label}
              title={`${label}（打开对象表单弹窗；快速创建请用底部 AI 输入框）`}
              className={DENSITY.button.primary}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span className="sg-page-cta-label">{label}</span>
            </button>
          ) : null}
        </div>
      </header>
      {headerStrip ? (
        <div data-object-header-strip className="shrink-0">
          {headerStrip}
        </div>
      ) : null}
      <DataView
        schema={schema}
        rows={mergedRows}
        loading={loading}
        readOnly={readOnly}
        onOpen={onOpen}
        onMutate={onMutate}
        onGoCapture={onGoCapture}
        onCreateRow={readOnly ? undefined : handleCreateRow}
        toolbarExtras={toolbarExtras}
        extraViews={extraViews}
      />
      {newRowForm ? (
        <ObjectFormModal
          initialSpecUrn={schema.specUrn}
          initialPayload={newRowForm.prefill}
          onClose={() => setNewRowForm(null)}
          onCreate={handleNewRowCreate}
        />
      ) : null}
    </div>
  );
}
