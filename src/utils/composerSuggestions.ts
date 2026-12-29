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

export type ComposerSuggestionIcon =
  | 'todo'
  | 'note'
  | 'media'
  | 'idea'
  | 'task'
  | 'clip'
  | 'bill'
  | 'event'
  | 'contact'
  | 'reminder'
  | 'deadline'
  | 'subtask'
  | 'archive'
  | 'convert'
  | 'check'
  | 'restore';

export interface ComposerSuggestion {
  /** 短标签（≤8 字，供兼容与 aria 使用）。 */
  label: string;
  /** 点击后写入输入框的指令模板。 */
  template: string;
  /** 完整可读建议句（推荐卡主文案，不是抽象短语）。 */
  sentence: string;
  /** 专属对象/动作 icon（推荐卡左侧图标）。 */
  icon: ComposerSuggestionIcon;
}

/** 推荐卡主文案 + 图标：按 label 统一映射，补齐所有作用域。 */
const SUGGESTION_META: Record<string, { icon: ComposerSuggestionIcon; sentence: string }> = {
  记一笔账单: { icon: 'bill', sentence: '记一笔账单：把这笔支出记下来' },
  明天提醒我: { icon: 'reminder', sentence: '明天提醒我：给重要的事设个提醒' },
  新建日程: { icon: 'event', sentence: '新建日程：明天下午 3 点开会' },
  整理成笔记: { icon: 'note', sentence: '整理成笔记：把这段想法整理成笔记' },
  新建待办: { icon: 'todo', sentence: '新建待办：整理本周要完成的事项' },
  加子任务: { icon: 'subtask', sentence: '加子任务：把这件事拆成更小的步骤' },
  改截止日: { icon: 'deadline', sentence: '改截止日：把这批待办改到明天' },
  新建账单: { icon: 'bill', sentence: '新建账单：记录一笔固定订阅支出' },
  标记已付: { icon: 'bill', sentence: '标记已付：把这笔账单标为已支付' },
  到期提醒: { icon: 'reminder', sentence: '到期提醒：在扣款前提醒我续费' },
  加参与者: { icon: 'contact', sentence: '加参与者：把联系人加入这场日程' },
  设提醒: { icon: 'reminder', sentence: '设提醒：在开始前提醒我' },
  新建联系人: { icon: 'contact', sentence: '新建联系人：记下姓名、电话与关系' },
  记生日: { icon: 'contact', sentence: '记生日：把对方的生日存进档案' },
  记电话: { icon: 'contact', sentence: '记电话：记下对方的联系电话' },
  新建笔记: { icon: 'note', sentence: '新建笔记：记录一段完整的想法' },
  加摘要: { icon: 'note', sentence: '加摘要：给这篇笔记补一句摘要' },
  追加备注: { icon: 'note', sentence: '追加备注：补充一条说明或进展' },
  记录灵感: { icon: 'idea', sentence: '记录灵感：抓住一闪而过的念头' },
  推进成熟度: { icon: 'idea', sentence: '推进成熟度：把灵感往可落地推进一步' },
  新建任务: { icon: 'task', sentence: '新建任务：把这件事交给助理执行' },
  设为进行中: { icon: 'task', sentence: '设为进行中：开始推进这条任务' },
  剪藏链接: { icon: 'clip', sentence: '剪藏链接：把这篇好文章收藏起来' },
  加摘录: { icon: 'clip', sentence: '加摘录：把值得回看的句子存进来' },
  新建视觉: { icon: 'media', sentence: '新建视觉：记下照片或白板里的内容' },
  '记 OCR': { icon: 'media', sentence: '记 OCR：把图片里的文字提取出来' },
  标记已回看: { icon: 'check', sentence: '标记已回看：这条内容已经看过' },
  新增记录: { icon: 'note', sentence: '新增记录：给这个对象添加一条内容' },
  改金额: { icon: 'bill', sentence: '改金额：把这笔账单的金额更正' },
  取消订阅: { icon: 'archive', sentence: '取消订阅：停掉这项自动续费' },
  重新打开: { icon: 'restore', sentence: '重新打开：把这条待办恢复为未开始' },
  标记完成: { icon: 'check', sentence: '标记完成：把这件事标为已完成' },
  转成待办: { icon: 'convert', sentence: '转成待办：把这条内容变成可执行事项' },
  转成灵感: { icon: 'convert', sentence: '转成灵感：把它收进灵感库继续孵化' },
  转成笔记: { icon: 'convert', sentence: '转成笔记：把它整理成一篇完整笔记' },
  追加想法: { icon: 'idea', sentence: '追加想法：给这条灵感补一段新思考' },
  孵化笔记: { icon: 'convert', sentence: '孵化笔记：把灵感展开成一篇笔记' },
  追加日志: { icon: 'task', sentence: '追加日志：记录一条执行进展' },
  授权执行: { icon: 'check', sentence: '授权执行：允许助理继续执行这条任务' },
  取消回看: { icon: 'restore', sentence: '取消回看：把它重新标为未回看' },
  追加描述: { icon: 'media', sentence: '追加描述：给这份视觉素材补充说明' },
  标记已完成: { icon: 'check', sentence: '标记已完成：这场日程已经结束' },
  标记进行中: { icon: 'event', sentence: '标记进行中：这场日程正在进行' },
  取消日程: { icon: 'archive', sentence: '取消日程：这场安排不去了' },
  恢复已安排: { icon: 'restore', sentence: '恢复已安排：把日程重新排回待办' },
  归档: { icon: 'archive', sentence: '归档：把这位联系人收起保存' },
  恢复活跃: { icon: 'restore', sentence: '恢复活跃：把联系人重新放回活跃列表' },
};

function enrich(list: ReadonlyArray<{ label: string; template: string }>): ComposerSuggestion[] {
  return list.map((item) => {
    const meta = SUGGESTION_META[item.label];
    return {
      label: item.label,
      template: item.template,
      sentence: meta?.sentence ?? item.label,
      icon: meta?.icon ?? 'note',
    };
  });
}

/** Home / 自由输入：不限类型的常见入口。 */
const HOME_SUGGESTIONS: ReadonlyArray<{ label: string; template: string }> = [
  { label: '记一笔账单', template: '记一笔账单：' },
  { label: '明天提醒我', template: '明天提醒我：' },
  { label: '新建日程', template: '新建日程：' },
  { label: '整理成笔记', template: '整理成笔记：' },
];

/** 类型页：按 spec 差异化的快捷入口。 */
function typeSuggestions(urn: string): ReadonlyArray<{ label: string; template: string }> {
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
): ReadonlyArray<{ label: string; template: string }> {
  const status = typeof target?.payload?.status === 'string' ? target.payload.status : '';
  switch (urn) {
    case SPEC_URNS.BILL: {
      // 已付 / 已取消都是终态：不再提示「标记已付」。
      if (status === 'paid' || status === 'cancelled') {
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
      // 已完成 / 失败 / 已取消（用户取消写 failed）都不再提示「标记完成」。
      if (status === 'completed' || status === 'failed' || status === 'cancelled' || status === 'done') {
        return [
          { label: '追加日志', template: '追加日志：' },
          { label: '追加说明', template: '追加执行说明：' },
        ];
      }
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
      // 已完成 / 已取消都是终态：不再提示「标记已完成」。
      if (status === 'done' || status === 'cancelled') {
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
  if (scope.kind === 'home') return enrich(HOME_SUGGESTIONS);
  const urn = specUrn || scope.specUrn || target?.spec_urn || '';
  if (scope.kind === 'object') return enrich(objectSuggestions(urn, target));
  return enrich(typeSuggestions(urn));
}

/**
 * R12：推荐项左侧语义圆点的对象色（与 GlobalCalendarView
 * `SPEC_CALENDAR_VISUAL[*].accent` 同一色板 / 明暗成对）。
 *
 * 只靠颜色做「对象语义」提示：低饱和、尺寸小（6px 圆点），不添加任何
 * 底色块；没有专属对象语义的动作（check/convert/restore/archive…）回落
 * 弱化墨色，保持整排推荐不抢输入框焦点。
 */
const SUGGESTION_ICON_ACCENT: Record<ComposerSuggestionIcon, string> = {
  todo: 'text-emerald-600 dark:text-emerald-400',
  bill: 'text-rose-600 dark:text-rose-400',
  event: 'text-accent',
  reminder: 'text-accent',
  contact: 'text-teal-600 dark:text-teal-400',
  note: 'text-violet-600 dark:text-violet-400',
  task: 'text-cyan-600 dark:text-cyan-400',
  idea: 'text-amber-600 dark:text-amber-400',
  clip: 'text-orange-600 dark:text-orange-400',
  media: 'text-pink-600 dark:text-pink-400',
  subtask: 'text-ink-muted',
  deadline: 'text-ink-muted',
  check: 'text-ink-muted',
  convert: 'text-ink-muted',
  restore: 'text-ink-muted',
  archive: 'text-ink-muted',
};

/** 推荐项语义色 class（供圆点 `bg-current` 使用）。 */
export function suggestionAccentClass(icon: ComposerSuggestionIcon): string {
  return SUGGESTION_ICON_ACCENT[icon] ?? 'text-ink-muted';
}

/**
 * R12：把推荐句按全角冒号拆成「指令标签：」+「说明」两段做双色调层级
 * （同 12px / 400，仅靠 `text-ink-secondary` / `text-ink-muted` 区分）。
 * `head + tail` 与原文逐字符相等，保证按钮 `textContent` 不变。
 */
export function splitSuggestionSentence(sentence: string): { head: string; tail: string } {
  const idx = sentence.indexOf('：');
  if (idx < 0) return { head: sentence, tail: '' };
  const head = sentence.slice(0, idx + 1);
  const tail = sentence.slice(idx + 1);
  return tail ? { head, tail } : { head: sentence, tail: '' };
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
