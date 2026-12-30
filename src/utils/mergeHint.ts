/**
 * Item 112（P2-4）：把内部合并策略 key（lww / crdt / append）翻译成用户可读中文。
 * 全站可见文本不再出现 lww / crdt 等技术缩写；未知值也不回显原始 key。
 */
const MERGE_HINT_LABELS: Record<string, string> = {
  lww: '最后写入生效',
  crdt: '文本合并',
  append: '追加合并',
};

export function mergeHintLabel(hint?: string | null): string {
  const key = (hint ?? '').trim().toLowerCase();
  if (!key) return MERGE_HINT_LABELS.lww;
  return MERGE_HINT_LABELS[key] ?? '自定义合并';
}
