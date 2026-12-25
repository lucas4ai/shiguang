/**
 * 输入框前置快捷推荐（composer suggestion chips）。
 *
 * 纯函数、零 DOM 依赖：按当前作用域 / spec / 目标对象给出 2–4 个可点击的
 * 指令模板；点击后只把模板写入输入框（不自动提交），用户可继续编辑再发送。
 *
 * 模板与各 spec 的确定性 scope handler 对齐（`src/features/<spec>/scopeHandler.ts`、
 * `parseLocalObjectCommand`、`parseConvertCommand`……），未命中确定性命令时由
 * AI triage 兜底（type / home 作用域带候选对象注入），所以模板始终是「当前
 * 范围内可执行」的说法。
 */
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';

export interface ComposerSuggestionScope {
  kind: 'home' | 'type' | 'object' | 'search';
  specUrn?: string;
  objectId?: string;
}

export interface ComposerSuggestion {
  /** chip 短文案（≤8 字）。 */
  label: string;
  /** 点击后写入输入框的指令模板。 */
  template: string;
}

/** Home / 自由输入：不限类型的常见入口。 */
const HOME_SUGGESTIONS: readonly ComposerSuggestion[] = [
  { label: '记一笔账单', template: '记一笔账单：' },
  { label: '明天提醒我', template: '明天提醒我：' },
  { label: '新建日程', template: '新建日程：' },
  { label: '整理成笔记', template: '整理成笔记：' },
];

/** 类型页：按 spec 差异化的快捷入口。 */
function typeSuggestions(urn: string): ComposerSuggestion[] {
  switch (urn) {
    case SPEC_URNS.TODO:
      return [
        { label: '新建待办', template: '新建待办：' },
        { label: '加子任务', template: '加子任务：' },
        { label: '改截止日', template: '改到明天' },
      ];
    case SPEC_URNS.BILL:
      return [
        { label: '新建账单', template: '新建账单：' },
        { label: '标记已付', template: '把未付账单标记已付' },
        { label: '到期提醒', template: '到期提醒：' },
      ];
    case SPEC_URNS.EVENT:
      return [
        { label: '新建日程', template: '新建日程：' },
        { label: '加参与者', template: '加参与者：' },
        { label: '设提醒', template: '设提醒：' },
      ];
    case SPEC_URNS.CONTACT:
      return [
        { label: '新建联系人', template: '新建联系人：' },
        { label: '记生日', template: '记生日：' },
        { label: '记电话', template: '记电话：' },
      ];
    case SPEC_URNS.NOTE:
      return [
        { label: '新建笔记', template: '新建笔记：' },
        { label: '加摘要', template: '加摘要：' },
        { label: '追加备注', template: '追加备注：' },
      ];
    case SPEC_URNS.IDEA:
      return [
        { label: '记录灵感', template: '记录灵感：' },
        { label: '推进成熟度', template: '推进成熟度' },
      ];
    case SPEC_URNS.TASK:
      return [
        { label: '新建任务', template: '新建任务：' },
        { label: '设为进行中', template: '标记为进行中' },
      ];
    case SPEC_URNS.CLIP:
      return [
        { label: '剪藏链接', template: '剪藏：' },
        { label: '加摘录', template: '追加摘录：' },
      ];
    case SPEC_URNS.MEDIA:
      return [
        { label: '新建视觉', template: '新建视觉：' },
        { label: '记 OCR', template: '记 OCR：' },
        { label: '标记已回看', template: '标记已回看' },
      ];
    default:
      return [{ label: '新增记录', template: '新增记录：' }];
  }
}

/** 详情页：只给当前对象可执行（确定性命令优先）的 2–3 个快捷动作。 */
function objectSuggestions(
  urn: string,
  target: ShiguangObject | null | undefined
): ComposerSuggestion[] {
  const status = typeof target?.payload?.status === 'string' ? target.payload.status : '';
  switch (urn) {
    case SPEC_URNS.BILL: {
      if (status === 'paid') {
        return [
          { label: '改金额', template: '改金额为' },
          { label: '追加备注', template: '追加备注：' },
          { label: '取消订阅', template: '取消订阅' },
        ];
      }
      return [
        { label: '标记已付', template: '标记已付' },
        { label: '改金额', template: '改金额为' },
        { label: '到期提醒', template: '到期后提醒续费' },
      ];
    }
    case SPEC_URNS.TODO: {
      if (status === 'done' || status === 'cancelled') {
        return [
          { label: '追加备注', template: '追加备注：' },
          { label: '加子任务', template: '加子任务：' },
          { label: '重新打开', template: '设为未开始' },
        ];
      }
      return [
        { label: '标记完成', template: '标记为已完成' },
        { label: '加子任务', template: '加子任务：' },
        { label: '追加备注', template: '追加备注：' },
      ];
    }
    case SPEC_URNS.NOTE:
      return [
        { label: '追加备注', template: '追加备注：' },
        { label: '转成待办', template: '转成待办' },
        { label: '转成灵感', template: '转成灵感' },
      ];
    case SPEC_URNS.IDEA:
      return [
        { label: '推进成熟度', template: '推进成熟度' },
        { label: '追加想法', template: '追加：' },
        { label: '孵化笔记', template: '孵化为笔记' },
      ];
    case SPEC_URNS.TASK:
      return [
        { label: '标记完成', template: '标记完成' },
        { label: '追加日志', template: '追加日志：' },
        { label: '授权执行', template: '授权执行' },
      ];
    case SPEC_URNS.CLIP:
      return [
        { label: '加摘录', template: '追加摘录：' },
        { label: '标记已回看', template: '标记已回看' },
        { label: '取消回看', template: '取消已回看' },
      ];
    case SPEC_URNS.MEDIA:
      return [
        { label: '追加描述', template: '追加描述：' },
        { label: '标记已回看', template: '标记已回看' },
      ];
    case SPEC_URNS.EVENT: {
      if (status === 'done') {
        return [
          { label: '标记进行中', template: '标记为进行中' },
          { label: '恢复已安排', template: '标记为已安排' },
          { label: '追加备注', template: '追加备注：' },
        ];
      }
      return [
        { label: '标记已完成', template: '标记已完成' },
        { label: '标记进行中', template: '标记为进行中' },
        { label: '取消日程', template: '取消这条日程' },
      ];
    }
    case SPEC_URNS.CONTACT: {
      if (status === 'archived') {
        return [
          { label: '记生日', template: '生日设成：' },
          { label: '恢复活跃', template: '恢复活跃' },
        ];
      }
      return [
        { label: '记生日', template: '生日设成：' },
        { label: '记电话', template: '记电话：' },
        { label: '归档', template: '归档' },
      ];
    }
    default:
      return [
        { label: '追加备注', template: '追加备注：' },
        { label: '转成待办', template: '转成待办' },
        { label: '转成笔记', template: '转成笔记' },
      ];
  }
}

/**
 * Returns the 2–4 quick-suggestion chips for the current composer scope.
 * `specUrn` wins over `scope.specUrn`, then `target.spec_urn`.
 */
export function getComposerSuggestions(
  scope: ComposerSuggestionScope,
  specUrn?: string,
  target?: ShiguangObject | null
): ComposerSuggestion[] {
  if (scope.kind === 'search') return [];
  if (scope.kind === 'home') return [...HOME_SUGGESTIONS];
  const urn = specUrn || scope.specUrn || target?.spec_urn || '';
  if (scope.kind === 'object') return objectSuggestions(urn, target);
  return typeSuggestions(urn);
}

/**
 * Inserts a suggestion template into the current composer text (never submits).
 * Chooses the caret position: templates ending with「：」/「:」leave the caret
 * right after the colon (= end of text here); otherwise the caret lands at the end.
 */
export function applyComposerSuggestion(
  currentText: string,
  template: string
): { text: string; caret: number } {
  const tpl = template.trim();
  if (!tpl) return { text: currentText, caret: currentText.length };
  const base = currentText.trimEnd();
  const text = base ? `${base} ${tpl}` : tpl;
  return { text, caret: text.length };
}
