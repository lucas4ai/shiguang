/**
 * 统一计数文案（R7）：所有对象页同一格式，筛选态可见 shown / total。
 * Item 164：自旧 `ObjectPageShell.tsx` 抽出为独立小模块（各对象 View 仍消费；旧骨架已删）。
 */
export function objectCountText(shown: number, total: number): string {
  return shown === total ? `共 ${total} 条` : `共 ${shown} / ${total} 条`;
}
