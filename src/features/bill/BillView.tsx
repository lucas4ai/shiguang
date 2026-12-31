/**
 * 账单页（Item 136 · 阶段 3B 对象接入）。
 *
 * 瘦身为：数据加载 + 摘要条 + 回调装配 + `billSchema` + `<ObjectPage/>`：
 * - 六视图（表格/看板/画廊/列表/动态/时间线）由 `DataView` 提供，全部走 `fieldDisplay`
 *   （金额/日期 tabular 右对齐，零 raw 枚举 / ISO / `[object Object]`）；
 * - 看板只读（`boardField: 'status'` 只读分列展示，不可跨列拖拽，无拖拽手柄；工具栏分组提示
 *   「该对象无可用状态字段」）；
 * - 内联「新建账单」输入（旧内联 QuickAdd）不再渲染——创建统一走底部 AI composer；
 *   顶栏「新建账单」打开既有 ObjectFormModal（`onCreate`）；
 * - 旧 AppFlowy 六视图 / 旧 TableConfig / 旧 BoardConfig / 旧表格列定义不再引用（旧文件保留可回退）；
 * - 页头固定摘要条（本月已付 / 未来 7 天待扣 / 订阅年化成本，按币种分组）保留为 `headerStrip`。
 */
import { useMemo } from 'react';
import { BellRing, Check, Wallet } from 'lucide-react';
import { SPEC_URNS, type ShiguangObject, type SyncOp } from '@shiguang/core';
import { ObjectPage } from '../ObjectPage';
import { HeaderStrip } from '../../components/shared/HeaderStrip';
import { objectCountText } from '../../components/shared/ObjectPageShell';
import { readSortValue } from '../../components/shared/SortSelect';
// Side-effect import: registers the bill scope handlers at module load.
import './scopeHandler';
import {
  BILL_SORT_OPTIONS,
  formatMoney,
  sortBillsBy,
} from './billUtils';
import { computeBillStats, formatMoneyByCurrency } from './billStats';
import { createBillSchema } from './billSchema';

export interface BillViewProps {
  objects: ShiguangObject[];
  /** OpLog 留痕：本月已付由 status=paid 操作派生（payload 不再存 paid_at）。 */
  ops: SyncOp[];
  /** 打开一条账单（行点击）。 */
  onSelect: (obj: ShiguangObject) => void;
  /** 标记已付：单次原子 patch 写 status=paid + 锚定 due_at（详情页 / composer 确定性命令路径）。 */
  onMarkPaid?: (obj: ShiguangObject) => void | Promise<void>;
  /** 新建账单（弹窗表单）。 */
  onCreate?: () => void;
  /** 旧一行式快速新建回调（阶段 3B 起不再渲染内联输入；保留以兼容 App 既有 props）。 */
  onQuickCreate?: (payload: Record<string, unknown>, tags: string[]) => void | Promise<void>;
  /** 去记录页（空状态引导）。 */
  onGoCapture?: () => void;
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

export default function BillView({
  objects,
  ops,
  onSelect,
  onMarkPaid,
  onCreate,
  onGoCapture,
}: BillViewProps) {
  const bills = useMemo(
    () =>
      sortBillsBy(
        objects.filter((obj) => obj.spec_urn === SPEC_URNS.BILL && !obj.deleted_at),
        readSortValue(BILL_SORT_OPTIONS, SPEC_URNS.BILL)
      ),
    [objects]
  );
  const schema = useMemo(() => createBillSchema({ onMarkPaid }), [onMarkPaid]);

  // 不冻结：keep-alive 面板不会重挂载，每次渲染都取当前时间。
  const now = new Date();
  const stats = useMemo(
    () => computeBillStats(bills, ops, now),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bills, ops]
  );

  /** S1.5 摘要槽：只保留 label+value 两行紧凑 stat（无 hint 解释行）。 */
  const headerStrip = (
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

  return (
    <ObjectPage
      schema={schema}
      rows={bills}
      icon={Wallet}
      countText={objectCountText(bills.length, bills.length)}
      onOpen={onSelect}
      onMutate={onMarkPaid ? (obj, fieldKey, value) => {
        if (fieldKey === 'status' && value === 'paid') return onMarkPaid(obj);
        return undefined;
      } : undefined}
      onCreate={onCreate}
      createLabel="新建账单"
      onGoCapture={onGoCapture ? () => focusBottomComposer(onGoCapture) : undefined}
      headerStrip={headerStrip}
    />
  );
}
