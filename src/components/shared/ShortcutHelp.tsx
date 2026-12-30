/**
 * `?` 只读快捷键总表（P1-10 / C11）：Jira / Reader / Google Calendar 同款。
 * 只读（不做重绑定，D4/D5 边界）、无动作；Esc / 关闭按钮 / 遮罩点击关闭，
 * 焦点陷阱与焦点归还由统一 `ui/Dialog`（Radix Dialog 基座）承担。
 */
import { Suspense, lazy } from 'react';

/**
 * 对话框（Radix Dialog 基座 + 焦点陷阱）按需加载：只有真正按下 `?` 打开快捷键
 * 总表时才下载 Dialog/Radix 那一段（~40KB gzip），不占首屏 bundle。
 */
const Dialog = lazy(() => import('../ui/Dialog').then((module) => ({ default: module.Dialog })));

interface ShortcutRow {
  keys: string;
  label: string;
}

interface ShortcutGroup {
  title: string;
  rows: readonly ShortcutRow[];
}

const GROUPS: readonly ShortcutGroup[] = [
  {
    title: '全局',
    rows: [
      { keys: '⌘/Ctrl K', label: '全局查找：跳到检索页并聚焦输入框' },
      { keys: '⌘/Ctrl N', label: '新建对象：打开新建弹窗（默认当前类型，光标在 AI 输入框）' },
      { keys: '⌘/Ctrl Z', label: '撤回最近一次处理（30 秒撤销窗口内）' },
      { keys: 'N', label: '新建：聚焦底部输入框（一句话即建）' },
      { keys: '?', label: '打开 / 关闭这张快捷键总表' },
      { keys: 'Esc', label: '退出：关弹层 / 清筛选 / 返回列表' },
    ],
  },
  {
    title: '日历与视图',
    rows: [
      { keys: 'T', label: '回到今天（日历可用时）' },
      { keys: 'V', label: '循环切换当前对象的视图（列表 ⇄ 看板 ⇄ 日历）' },
    ],
  },
  {
    title: '输入框',
    rows: [
      { keys: 'Enter', label: '提交（底部单行输入框）' },
      { keys: 'Shift Enter', label: '换行' },
      { keys: '⌘/Ctrl Enter', label: '提交（首页多行输入框保留）' },
      { keys: 'Esc', label: '关闭 @ 提及候选 / 取消合成' },
    ],
  },
  {
    title: '侧栏',
    rows: [
      { keys: '⌘/Ctrl B', label: '折叠 / 展开侧边栏' },
    ],
  },
];

export interface ShortcutHelpProps {
  open: boolean;
  onClose: () => void;
}

export function ShortcutHelp({ open, onClose }: ShortcutHelpProps) {
  if (!open) return null;
  return (
    <Suspense fallback={null}>
    <Dialog
      open={open}
      onClose={onClose}
      title="键盘快捷键"
      closeLabel="关闭快捷键总表"
      contentClassName="max-w-md"
      dataAttributes={{ 'data-shortcut-help': '' }}
    >
      <div data-shortcut-help-table>
        {GROUPS.map((group) => (
          <section key={group.title} className="mb-3 last:mb-0" data-shortcut-help-group={group.title}>
            <h3 className="mb-1.5 text-label font-semibold uppercase tracking-wide text-ink-muted">
              {group.title}
            </h3>
            <ul className="space-y-1">
              {group.rows.map((row) => (
                <li
                  key={row.keys}
                  data-shortcut-help-row
                  className="flex items-baseline justify-between gap-3 rounded-md px-1 py-1 text-meta"
                >
                  <span className="text-ink-secondary">{row.label}</span>
                  <kbd className="shrink-0 rounded border border-line bg-surface-muted/60 px-1.5 py-0.5 font-mono text-meta text-ink-muted">
                    {row.keys}
                  </kbd>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Dialog>
    </Suspense>
  );
}
