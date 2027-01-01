import { STATUS_SEMANTICS, resolveStatus } from '../../design/statusSemantics';
import { STATUS_TONE_CLASS, TABLE_TEXT } from '../../design/designTokens';

/**
 * 语义状态窄版（StatusBadge 的表格格）：语义色点 + 标签，无边框。
 * Item 164：自旧 `ObjectTable.tsx` 抽出为独立小模块（日历右栏 / 全站日历仍消费；旧表已删）。
 */
export function StatusCell({ specUrn, status }: { specUrn: string; status: string }) {
  const semantic = resolveStatus(specUrn, status);
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap ${TABLE_TEXT.tag} text-ink-secondary`}>
      <span
        className={`h-1.5 w-1.5 rounded-full ${STATUS_TONE_CLASS[semantic.tone] ?? STATUS_TONE_CLASS.neutral}`}
        aria-hidden="true"
      />
      {semantic.label}
    </span>
  );
}

/** hasStatus 派生（media/clip 用 reviewed_at 派生已/未回看）。 */
export function hasStatusSemantics(specUrn: string): boolean {
  return Boolean(STATUS_SEMANTICS[specUrn]);
}
