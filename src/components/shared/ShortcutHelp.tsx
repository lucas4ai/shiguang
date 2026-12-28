/**
 * `?` 只读快捷键总表（P1-10 / C11）：Jira / Reader / Google Calendar 同款。
 * 只读（不做重绑定，D4/D5 边界）、无动作、Esc / 关闭按钮 / 遮罩点击关闭；
 * 打开时聚焦层内首元素、Tab 循环、关闭归还焦点（复用 P0-11 useFocusTrap）。
 */
import { useId, useRef } from 'react';
import { X } from 'lucide-react';
import { useFocusTrap } from './useFocusTrap';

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
  const titleId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  useFocusTrap(containerRef, { active: open, onEscape: onClose });
  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-shortcut-help
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={containerRef}
        tabIndex={-1}
        className="w-full max-w-md overflow-hidden rounded-xl border border-line bg-surface shadow-xl"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-line px-4 py-3">
          <h2 id={titleId} className="text-title font-semibold text-ink">
            键盘快捷键
          </h2>
          <button
            type="button"
            aria-label="关闭快捷键总表"
            onClick={onClose}
            className="rounded-md p-1 text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        <div className="max-h-[70vh] overflow-y-auto px-4 py-3" data-shortcut-help-table>
          {GROUPS.map((group) => (
            <section key={group.title} className="mb-3 last:mb-0" data-shortcut-help-group={group.title}>
              <h3 className="mb-1.5 text-meta font-semibold uppercase tracking-wide text-ink-muted">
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
      </div>
    </div>
  );
}
