import { useState } from 'react';
import { Plus, RotateCcw, Trash2 } from 'lucide-react';
import { listSpecs } from '@shiguang/core';
import {
  formatKeywordsInput,
  INTENT_RULE_SCOPE_LABELS,
  makeCustomIntentRule,
  parseKeywordsInput,
  restoreDefaultIntentRules,
  type IntentRule,
  type IntentRuleScope,
} from '../../utils/intentRules';
import { randomId } from '../../utils/crypto';

export interface IntentRulePanelProps {
  rules: IntentRule[];
  onSave: (rules: IntentRule[]) => Promise<void>;
}

const SCOPE_OPTIONS: IntentRuleScope[] = ['any', 'home', 'type', 'object', 'search'];

/**
 * 设置页「意图规则库」面板（ADR-004 意图规则库）。
 *
 * 每条规则 = 关键词触发 + 作用域 + 首选对象类型 + 一句处理指令。命中后由
 * `buildIntentRulesBlock` 拼进 `scopeHint`，随原件一起发给 `/api/ai/triage`，
 * 帮 AI 区分相似说法（例如「会员到期提醒」应落到账单而不是新建待办）。
 * 修改即刻写入 meta `intent_rules`（服务端数据目录 / 逃生阀时为本机 IndexedDB）。
 */
export function IntentRulePanel({ rules, onSave }: IntentRulePanelProps) {
  const specs = listSpecs();
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const persist = async (next: IntentRule[], message: string) => {
    setSaving(true);
    try {
      await onSave(next);
      setNotice(message);
    } catch (err) {
      setNotice(err instanceof Error ? `保存失败：${err.message}` : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const patchRule = (id: string, patch: Partial<IntentRule>) =>
    persist(
      rules.map((rule) =>
        rule.id === id
          ? {
              ...rule,
              ...patch,
              trigger: { ...rule.trigger, ...(patch.trigger ?? {}) },
            }
          : rule
      ),
      '已保存意图规则。'
    );

  const handleAdd = () =>
    persist([...rules, makeCustomIntentRule(`custom_${randomId('rule')}`)], '已新增一条自定义规则。');

  const handleDelete = (id: string) =>
    persist(
      rules.filter((rule) => rule.id !== id),
      '已删除该规则。'
    );

  const handleRestore = () => persist(restoreDefaultIntentRules(rules), '已恢复预置规则（自定义规则保留）。');

  const enabledCount = rules.filter((rule) => rule.enabled !== false).length;

  return (
    <section
      className="rounded-lg border border-line bg-surface p-5 space-y-4"
      data-intent-rules-panel
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-strong font-semibold text-ink">意图规则库</h3>
          <p className="text-meta text-ink-muted leading-relaxed">
            规则在 AI 意图分析时注入（附在原件之后、随 triage 请求发送），帮助区分相似说法：
            例如「会员到期提醒」按账单处理并写 reminder_at，而不是新建待办。
            命中多条规则会一并注入；规则只影响提示，不直接改数据，且以当前输入目标为准。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleAdd}
            disabled={saving}
            data-intent-rules-add
            className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-meta font-medium text-white dark:text-slate-950 hover:bg-accent-hover transition-colors disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            新增规则
          </button>
          <button
            type="button"
            onClick={handleRestore}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 py-1.5 text-meta font-medium text-ink hover:bg-surface-muted transition-colors disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            恢复预置规则
          </button>
        </div>
      </div>

      <p className="text-meta text-ink-muted tabular-nums" data-intent-rules-counter>
        共 {rules.length} 条规则 · 已启用 {enabledCount} 条 · 对应上方 {rules.length} 张规则卡，
        修改即保存到当前数据目录（服务端）
        {notice ? ` · ${notice}` : ''}
      </p>

      <ul className="space-y-3">
        {rules.map((rule) => (
          <li
            key={rule.id}
            data-intent-rule={rule.id}
            data-intent-rule-enabled={rule.enabled ? 'true' : 'false'}
            className="rounded-md border border-line bg-canvas p-3.5 space-y-3"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <label className="flex items-center gap-2 text-meta cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rule.enabled}
                  onChange={(e) => void patchRule(rule.id, { enabled: e.target.checked })}
                  className="h-4 w-4 accent-[var(--sg-accent)]"
                  data-intent-rule-toggle={rule.id}
                  aria-label={`启用规则 ${rule.name}`}
                />
                <input
                  type="text"
                  value={rule.name}
                  onChange={(e) => void patchRule(rule.id, { name: e.target.value })}
                  aria-label="规则名称"
                  className="w-44 rounded border border-line bg-surface px-2 py-1 text-meta font-medium text-ink focus:border-accent focus:outline-none"
                />
                <span className="rounded bg-surface-muted px-1.5 py-0.5 text-meta text-ink-muted">
                  {rule.builtin ? '预置' : '自定义'}
                </span>
              </label>
              <button
                type="button"
                onClick={() => void handleDelete(rule.id)}
                disabled={saving}
                data-intent-rule-delete={rule.id}
                aria-label={`删除规则 ${rule.name}`}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-meta text-ink-muted hover:text-red-600 dark:hover:text-red-400 transition-colors disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                删除
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label
                  htmlFor={`intent-rule-keywords-${rule.id}`}
                  className="text-meta font-medium text-ink-secondary"
                >
                  关键词（用「、」或逗号分隔，任一命中即触发）
                </label>
                <input
                  id={`intent-rule-keywords-${rule.id}`}
                  type="text"
                  value={formatKeywordsInput(rule.trigger.keywords)}
                  onChange={(e) =>
                    void patchRule(rule.id, {
                      trigger: { ...rule.trigger, keywords: parseKeywordsInput(e.target.value) },
                    })
                  }
                  placeholder="到期、续费、扣款"
                  className="w-full rounded-md border border-line bg-surface px-2.5 py-1.5 text-meta text-ink focus:border-accent focus:outline-none"
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor={`intent-rule-spec-${rule.id}`}
                  className="text-meta font-medium text-ink-secondary"
                >
                  首选对象类型
                </label>
                <select
                  id={`intent-rule-spec-${rule.id}`}
                  value={rule.trigger.spec_urn ?? ''}
                  onChange={(e) =>
                    void patchRule(rule.id, {
                      trigger: { ...rule.trigger, spec_urn: e.target.value || undefined },
                    })
                  }
                  className="w-full rounded-md border border-line bg-surface px-2.5 py-1.5 text-meta text-ink focus:border-accent focus:outline-none"
                >
                  <option value="">不限定（由 AI 自主判断）</option>
                  {specs.map((spec) => (
                    <option key={spec.spec_urn} value={spec.spec_urn}>
                      {spec.title}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1 sm:col-span-2">
                <label
                  htmlFor={`intent-rule-scope-${rule.id}`}
                  className="text-meta font-medium text-ink-secondary"
                >
                  生效作用域
                </label>
                <select
                  id={`intent-rule-scope-${rule.id}`}
                  value={rule.trigger.scope ?? 'any'}
                  onChange={(e) =>
                    void patchRule(rule.id, {
                      trigger: { ...rule.trigger, scope: e.target.value as IntentRuleScope },
                    })
                  }
                  className="w-full sm:w-56 rounded-md border border-line bg-surface px-2.5 py-1.5 text-meta text-ink focus:border-accent focus:outline-none"
                >
                  {SCOPE_OPTIONS.map((scope) => (
                    <option key={scope} value={scope}>
                      {INTENT_RULE_SCOPE_LABELS[scope]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1 sm:col-span-2">
                <label
                  htmlFor={`intent-rule-instruction-${rule.id}`}
                  className="text-meta font-medium text-ink-secondary"
                >
                  处理指令（命中后注入 AI 提示）
                </label>
                <textarea
                  id={`intent-rule-instruction-${rule.id}`}
                  value={rule.instruction}
                  onChange={(e) => void patchRule(rule.id, { instruction: e.target.value })}
                  rows={2}
                  placeholder="按账单处理，补充 due_at 并设置 reminder_at …"
                  className="w-full resize-y rounded-md border border-line bg-surface px-2.5 py-1.5 text-meta leading-relaxed text-ink focus:border-accent focus:outline-none"
                />
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
