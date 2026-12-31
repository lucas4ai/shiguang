/**
 * 账单视图（ADR-005 定稿 §0/§5）：列表 + 页头三行统计 + 应用内待扣横幅。
 * 日历视图已按仲裁删除（180 行无增量价值）；统计按币种分组，禁止跨币种相加；
 * `now` 不冻结（keep-alive 面板跨天后依然正确）。
 */
import { useMemo, useState } from 'react';
import {
  BellRing,
  Check,
  LayoutGrid,
  Plus,
  Table2,
  Wallet,
} from 'lucide-react';
import { SPEC_URNS, type ShiguangObject, type SyncOp } from '@shiguang/core';
import {
  Board,
  BoardCardMeta,
  BoardCardTitle,
  CategoryChip,
  EmptyState,
  HeaderStrip,
  ListTools,
  ObjectTable,
  SearchInput,
  ObjectPageShell,
  objectCountText,
  StatusCell,
  TagChips,
  TagList,
  ViewSwitcher,
  type BoardColumn,
  type ObjectTableColumn,
  ObjectQuickAdd,
} from '../../components/shared';
import { DATA_BOARD, DENSITY, MOTION, type ObjectViewOption } from '../../design';
import './scopeHandler';
import {
  billAmountOf,
  billStatusOf,
  formatBillDueMeta,
  formatMoney,
  BILL_SORT_OPTIONS,
  sortBillsBy,
  type BillSortKey,
} from './billUtils';
import { computeBillStats, formatMoneyByCurrency } from './billStats';
import { useObjectFilters } from '../../components/shared/useObjectFilters';
import { filterByQuery } from '../../components/shared/SearchInput';
import { readSortValue, SortSelect } from '../../components/shared/SortSelect';
import { useObjectFieldConfig } from '../../design/fieldConfig';
import { buildObjectFilterFields, objectFilterValue } from '../../utils/objectFilterFields';
import {
  AppFlowyViewActions,
  AppFlowyViewContent,
  AppFlowyViewToolbar,
  useAppFlowyViewIntegration,
} from '../views';

type BillViewMode = 'table' | 'board';

const BILL_VIEWS: readonly ObjectViewOption<BillViewMode>[] = [
  { id: 'table', label: '表格', icon: Table2 },
  { id: 'board', label: '看板', icon: LayoutGrid },
];

const BILL_BOARD_STATUSES = ['unpaid', 'overdue', 'paid', 'cancelled'] as const;

export interface BillViewProps {
  objects: ShiguangObject[];
  /** OpLog 留痕：本月已付由 status=paid 操作派生（payload 不再存 paid_at）。 */
  ops: SyncOp[];
  /** 打开一条账单（行点击）。 */
  onSelect: (obj: ShiguangObject) => void;
  /** 标记已付：单次原子 patch 写 status=paid + 锚定 due_at。 */
  onMarkPaid?: (obj: ShiguangObject) => void | Promise<void>;
  /** 新建账单（弹窗表单）。 */
  onCreate?: () => void;
  /** Item 115（P1-3）：一行式复合新建（与表格/看板一致；不跳弹窗）。 */
  onQuickCreate?: (payload: Record<string, unknown>, tags: string[]) => void | Promise<void>;
  /** 去记录页（空状态引导）。 */
  onGoCapture?: () => void;
}

export default function BillView({
  objects,
  ops,
  onSelect,
  onMarkPaid,
  onCreate,
  onQuickCreate,
  onGoCapture,
}: BillViewProps) {
  const [quickAddSignal, setQuickAddSignal] = useState(0);
  const quickAdd = onQuickCreate ? (
    <ObjectQuickAdd
      specUrn={SPEC_URNS.BILL}
      onCreate={onQuickCreate}
      onOpenAdvanced={onCreate ? () => onCreate() : undefined}
      focusSignal={quickAddSignal}
    />
  ) : null;
  const handleCreateClick = () => {
    if (onQuickCreate) {
      setQuickAddSignal((value) => value + 1);
      return;
    }
    onCreate?.();
  };
  // 「标记已付」保留为详情页与 composer 确定性命令路径；列表表格化后行内不再放按钮。
  void onMarkPaid;
  const [sortBy, setSortBy] = useState<BillSortKey>(() => readSortValue(BILL_SORT_OPTIONS, SPEC_URNS.BILL));
  const [searchQuery, setSearchQuery] = useState('');

  const bills = useMemo(
    () =>
      sortBillsBy(
        objects.filter((obj) => obj.spec_urn === SPEC_URNS.BILL && !obj.deleted_at),
        sortBy
      ),
    [objects, sortBy]
  );

  /** 页内搜索（P2-3）：名称 / 分类 / 账户 / 计费周期 / 标签。 */
  const { config: filterFieldConfig } = useObjectFieldConfig(SPEC_URNS.BILL);
  const filterFields = useMemo(
    () => buildObjectFilterFields(SPEC_URNS.BILL, filterFieldConfig, bills),
    [filterFieldConfig, bills]
  );
  const af = useAppFlowyViewIntegration(SPEC_URNS.BILL, BILL_VIEWS, filterFields);
  const { viewId, setViewId, animationKey } = af;
  const filter = useObjectFilters(SPEC_URNS.BILL, filterFields);

  const visibleBills = useMemo(
    () =>
      filterByQuery(
        bills.filter((obj) =>
          filter.matches(obj, (b, key) => objectFilterValue(SPEC_URNS.BILL, b, key))
        ),
        searchQuery,
        (obj) =>
          [
            String(obj.payload?.title ?? ''),
            String(obj.payload?.category ?? ''),
            String(obj.payload?.account ?? ''),
            String(obj.payload?.billing_cycle ?? ''),
            ...(Array.isArray(obj.tags) ? obj.tags : []),
          ].join(' ')
      ),
    [bills, searchQuery, filter.matches]
  );

  // 不冻结：keep-alive 面板不会重挂载，每次渲染都取当前时间。
  const now = new Date();
  const stats = useMemo(
    () => computeBillStats(bills, ops, now),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bills, ops]
  );

  /** S1.5 摘要槽：只保留 label+value 两行紧凑 stat（无 hint 解释行）。 */
  const renderStats = () => (
    <HeaderStrip
      name="bill"
      stats={[
        {
          label: '本月已付',
          value: formatMoneyByCurrency(stats.monthPaidByCurrency, formatMoney),
          icon: Check,
        },
        {
          label: '未来 7 天待扣',
          value: formatMoneyByCurrency(stats.upcoming7ByCurrency, formatMoney),
          tone: stats.upcoming7Count > 0 ? 'accent' : 'default',
          icon: BellRing,
        },
        {
          label: '订阅年化成本',
          value: formatMoneyByCurrency(stats.annualSubscriptionByCurrency, formatMoney),
        },
      ]}
    />
  );

  const renderList = () => {
    if (bills.length === 0) {
      return (
        <EmptyState
          icon={Wallet}
          title="还没有账单"
          description="点「新建账单」或直接说一句话。"
          action={
            <>
              {onGoCapture && (
                <button
                  type="button"
                  onClick={onGoCapture}
                  className="text-label text-ink-muted underline-offset-2 hover:text-ink hover:underline"
                >
                  去记录
                </button>
              )}
            </>
          }
        />
      );
    }

    if (visibleBills.length === 0) {
      return (
        <EmptyState
          icon={Wallet}
          title="没有符合筛选条件的账单"
          description="清除筛选条件看看全部账单。"
          action={
            <button
              type="button"
              onClick={() => {
                filter.clearFilters();
                setSearchQuery('');
              }}
              className="text-label font-medium text-accent hover:underline"
            >
              查看全部账单
            </button>
          }
        />
      );
    }

    /** 账单多列表格列（对象 UI 反馈 R6）：状态 / 名称 / 金额 / 周期 / 分类 /
     *  账户 / 扣款日 / 标签；金额右对齐等宽，扣款日逾期红、临近 accent。 */
    const billColumns: ReadonlyArray<ObjectTableColumn> = [
      {
        key: 'status',
        label: '状态',
        sortValue: (obj) => billStatusOf(obj),
        render: (obj) => <StatusCell specUrn={SPEC_URNS.BILL} status={billStatusOf(obj)} />,
      },
      {
        key: 'title',
        label: '名称',
        cellTitle: (obj) => String(obj.payload?.title ?? '未命名账单'),
        render: (obj) => (
          <span
            className="min-w-0 truncate font-medium text-ink"
            title={String(obj.payload?.title ?? '未命名账单')}
          >
            {String(obj.payload?.title ?? '未命名账单')}
          </span>
        ),
      },
      {
        key: 'amount',
        label: '金额',
        align: 'right',
        sortValue: (obj) => billAmountOf(obj),
        render: (obj) => {
          const status = billStatusOf(obj);
          return (
            <span
              className={`whitespace-nowrap text-right text-body font-semibold tabular-nums ${
                status === 'cancelled' ? 'text-ink-muted line-through' : 'text-ink'
              }`}
            >
              {formatMoney(billAmountOf(obj),
                typeof obj.payload?.currency === 'string' && obj.payload.currency
                  ? obj.payload.currency
                  : 'CNY')}
            </span>
          );
        },
      },
      {
        key: 'cycle',
        label: '周期',
        secondary: true,
        sortValue: (obj) =>
          typeof obj.payload?.billing_cycle === 'string' ? obj.payload.billing_cycle : '',
        render: (obj) => {
          const cycle = typeof obj.payload?.billing_cycle === 'string' ? obj.payload.billing_cycle : '';
          return cycle ? <CategoryChip>{cycle}</CategoryChip> : <span className="text-ink-muted/50">—</span>;
        },
      },
      {
        key: 'category',
        label: '分类',
        secondary: true,
        sortValue: (obj) =>
          typeof obj.payload?.category === 'string' ? obj.payload.category : '',
        render: (obj) => {
          const category = typeof obj.payload?.category === 'string' ? obj.payload.category.trim() : '';
          return category ? <CategoryChip>{category}</CategoryChip> : <span className="text-ink-muted/50">—</span>;
        },
      },
      {
        key: 'account',
        label: '账户',
        secondary: true,
        sortValue: (obj) =>
          typeof obj.payload?.account === 'string' ? obj.payload.account : '',
        render: (obj) => {
          const account = typeof obj.payload?.account === 'string' ? obj.payload.account.trim() : '';
          return account ? <span className="truncate" title={account}>{account}</span> : <span className="text-ink-muted/50">—</span>;
        },
      },
      {
        key: 'due',
        label: '扣款日',
        sortValue: (obj) => (typeof obj.payload?.due_at === 'string' ? obj.payload.due_at : ''),
        render: (obj) => {
          const dueRaw = typeof obj.payload?.due_at === 'string' ? obj.payload.due_at : '';
          const due = dueRaw ? formatBillDueMeta(dueRaw, now) : null;
          if (!due) return <span className="text-ink-muted/50">—</span>;
          return (
            <span
              className={`whitespace-nowrap tabular-nums text-label ${
                due.overdue
                  ? 'font-medium text-status-danger'
                  : due.soon
                    ? 'font-medium text-accent'
                    : 'text-ink-muted'
              }`}
            >
              {due.text}
            </span>
          );
        },
      },
      {
        key: 'tags',
        label: '标签',
        secondary: true,
        sortValue: (obj) => (obj.tags ?? []).join(' '),
        render: (obj) => <TagChips tags={obj.tags ?? []} max={2} />,
      },
    ];

    return (
      <>
        {/* 手机端紧凑卡片降级（<md）：保留原行式关键信息。 */}
        <div className="space-y-1.5 md:hidden" data-bill-table-cards>
          {visibleBills.map((obj) => {
            const status = billStatusOf(obj);
            const dueRaw = typeof obj.payload?.due_at === 'string' ? obj.payload.due_at : '';
            const due = dueRaw ? formatBillDueMeta(dueRaw, now) : null;
            return (
              <button
                key={obj.object_id}
                type="button"
                data-object-row={obj.object_id}
                onClick={() => onSelect(obj)}
                className="w-full rounded-lg border border-line bg-surface px-2 py-2 text-left transition-colors hover:bg-surface-muted/60 focus-visible:outline-none focus-visible:bg-surface-muted/60"
              >
                <span className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-body font-medium text-ink">
                    {String(obj.payload?.title ?? '未命名账单')}
                  </span>
                  <span
                    className={`shrink-0 text-body font-semibold tabular-nums ${
                      status === 'cancelled' ? 'text-ink-muted line-through' : 'text-ink'
                    }`}
                  >
                    {formatMoney(billAmountOf(obj),
                      typeof obj.payload?.currency === 'string' && obj.payload.currency
                        ? obj.payload.currency
                        : 'CNY')}
                  </span>
                </span>
                <span className="mt-1 flex items-center gap-1.5">
                  <StatusCell specUrn={SPEC_URNS.BILL} status={status} />
                  {due && (
                    <span className={`text-meta tabular-nums ${due.overdue ? 'font-medium text-status-danger' : 'text-ink-muted'}`}>
                      {due.text}
                    </span>
                  )}
                  <TagChips tags={obj.tags ?? []} max={2} />
                </span>
              </button>
            );
          })}
        </div>
        <ObjectTable
        specUrn={SPEC_URNS.BILL}
          name="bill"
          columns={billColumns}
          rows={visibleBills}
          rowKey={(obj) => obj.object_id}
          onRowOpen={onSelect}
        />
      </>
    );
  };

  const renderBoard = () => {
    if (bills.length === 0) return renderList();
    if (visibleBills.length === 0) return renderList();
    const columns: BoardColumn<ShiguangObject>[] = BILL_BOARD_STATUSES.map((status) => {
      const items = visibleBills.filter((obj) => billStatusOf(obj) === status);
      return {
        id: status,
        label: <StatusCell specUrn={SPEC_URNS.BILL} status={status} />,
        ariaLabel: status,
        aside: <span className={DATA_BOARD.columnCount}>{items.length}</span>,
        items,
        emptyText: '暂无',
      };
    });
    return (
      <Board
        ariaLabel="按账单状态分列的看板"
        columns={columns}
        layout="grid"
        gridClass="grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
        getId={(obj) => obj.object_id}
        getItemLabel={(obj) => String(obj.payload?.title ?? '未命名账单')}
        onOpen={onSelect}
        renderCard={(obj) => {
          const status = billStatusOf(obj);
          const dueRaw = typeof obj.payload?.due_at === 'string' ? obj.payload.due_at : '';
          const due = dueRaw ? formatBillDueMeta(dueRaw, now) : null;
          const currency =
            typeof obj.payload?.currency === 'string' && obj.payload.currency
              ? obj.payload.currency
              : 'CNY';
          const title = String(obj.payload?.title ?? '未命名账单');
          return (
            <>
              <div className="flex items-start justify-between gap-2">
                <BoardCardTitle muted={status === 'cancelled'} title={title}>
                  {title}
                </BoardCardTitle>
                <span
                  className={`shrink-0 whitespace-nowrap text-body font-semibold tabular-nums ${
                    status === 'cancelled' ? 'text-ink-muted line-through' : 'text-ink'
                  }`}
                >
                  {formatMoney(billAmountOf(obj), currency)}
                </span>
              </div>
              <BoardCardMeta>
                {due && (
                  <span
                    className={`shrink-0 whitespace-nowrap tabular-nums ${
                      due.overdue
                        ? 'font-medium text-status-danger'
                        : due.soon
                          ? 'font-medium text-accent'
                          : 'text-ink-muted'
                    }`}
                    title={`截止：${due.text}`}
                  >
                    {due.text}
                  </span>
                )}
                {(obj.tags ?? []).length > 0 && <TagList tags={obj.tags ?? []} max={2} />}
              </BoardCardMeta>
            </>
          );
        }}
        dataAttributes={{ 'data-bill-board': 'true' }}
      />
    );
  };
  return (
    <ObjectPageShell
      activeFilters={filter.filterChips}
      icon={Wallet}
      label="账单"
      count={objectCountText(visibleBills.length, bills.length)}
      views={
        <ViewSwitcher
          views={af.allViews}
          activeId={viewId}
          onChange={setViewId}
          ariaLabel="账单视图切换"
          inline

          rightSlot={
            <AppFlowyViewActions
              specUrn={SPEC_URNS.BILL}
              fields={filterFields}
              activeViewId={viewId}
              label="账单"
              onSwitchView={setViewId}
            />
          }
        />
      }
      tools={
        af.customView ? (
          <AppFlowyViewToolbar
            specUrn={SPEC_URNS.BILL}
            view={af.customView}
            fields={filterFields}
            label="账单"
          />
        ) : (
        <>
        <ListTools
          name="bill"
          search={
            <SearchInput
              value={searchQuery}
              onChange={setSearchQuery}
              ariaLabel="在账单中搜索"
              name="bill"
              resultAnnouncement={`账单：${visibleBills.length} 笔`}
              onClear={() => setSearchQuery('')}
            />
          }
          sort={
            <SortSelect
              options={BILL_SORT_OPTIONS}
              value={sortBy}
              onChange={setSortBy}
              ariaLabel="账单排序方式"
              specUrn={SPEC_URNS.BILL}
            />
          }
          activeCount={filter.activeCount}
            onReset={filter.clearFilters}
          extra={filter.filterNodes}
        />
        </>
        )
      }
      create={
        onCreate ? (
          <button
            type="button"
            onClick={handleCreateClick}
            aria-label="新建账单"
            title="新建账单（⌘/Ctrl+N）"
            className={DENSITY.button.primary}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span className="sg-page-cta-label">新建账单</span>
          </button>
        ) : undefined
      }
    >
      {af.customView ? (
        <AppFlowyViewContent
          specUrn={SPEC_URNS.BILL}
          label="账单"
          view={af.customView}
          objects={bills}
          fields={filterFields}
          onSelect={onSelect}
          animationKey={af.animationKey}
        />
      ) : (
        <>

      <div
        key={`${animationKey}::${JSON.stringify(filter.values)}::${sortBy}::${searchQuery}`}
        className={`min-w-0 space-y-2 sm:space-y-3 ${MOTION.viewEnterClass}`}
      >
        {renderStats()}
        {viewId === 'board' ? renderBoard() : renderList()}
      </div>
        </>
      )}
      {quickAdd}
    </ObjectPageShell>
  );
}
