import React, { useRef, useState } from 'react';
import { Download, Upload, RotateCcw, Sun, Moon } from 'lucide-react';
import {
  listSpecs,
  type AISettings,
  type ExportBundle,
  type SyncSettings,
} from '@shiguang/core';
import { PERMISSION_LABELS } from '../utils/format';

interface SettingsViewProps {
  aiSettings: AISettings;
  syncSettings: SyncSettings;
  theme: 'light' | 'dark';
  stats: {
    objects: number;
    rawEntries: number;
    blobs: number;
    ops: number;
  };
  onSaveAISettings: (next: AISettings) => Promise<void>;
  onSaveSyncSettings: (next: SyncSettings) => Promise<void>;
  onToggleTheme: () => void;
  onExportJSON: () => Promise<void>;
  onExportMarkdown: () => Promise<void>;
  onImportJSON: (bundle: ExportBundle) => Promise<{ objects: number; rawEntries: number; ops: number }>;
  onResetSeed: () => Promise<void>;
}

export function SettingsView({
  aiSettings,
  syncSettings,
  theme,
  stats,
  onSaveAISettings,
  onSaveSyncSettings,
  onToggleTheme,
  onExportJSON,
  onExportMarkdown,
  onImportJSON,
  onResetSeed,
}: SettingsViewProps) {
  const specs = listSpecs();
  const [selectedSpecUrn, setSelectedSpecUrn] = useState(specs[0]?.spec_urn ?? '');
  const [aiDraft, setAiDraft] = useState<AISettings>(aiSettings);
  const [syncDraft, setSyncDraft] = useState<SyncSettings>(syncSettings);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const importInputRef = useRef<HTMLInputElement>(null);

  const selectedSpec = specs.find((s) => s.spec_urn === selectedSpecUrn) ?? specs[0];

  const handleSaveAI = async () => {
    await onSaveAISettings(aiDraft);
    setFeedback('已保存 AI 路由配置。');
  };

  const handleSaveSync = async () => {
    await onSaveSyncSettings(syncDraft);
    setFeedback('已保存本地节点与同步通道配置。');
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as ExportBundle;
      if (parsed.format !== 'shiguang-export-v1') {
        setFeedback('导入失败：文件格式不是有效的 shiguang-export-v1 JSON 包。');
        return;
      }
      const res = await onImportJSON(parsed);
      setFeedback(
        `导入完成：已合并 ${res.objects} 个对象、${res.rawEntries} 条原始输入与 ${res.ops} 条操作日志。`
      );
    } catch (err) {
      setFeedback(`导入失败：${err instanceof Error ? err.message : '无法解析 JSON 文件'}`);
    }
  };

  return (
    <div className="space-y-8 max-w-4xl">
      <div className="space-y-1">
        <h2 className="text-2xl font-semibold tracking-tight text-ink">协议规范与数据主权</h2>
        <p className="text-sm text-ink-secondary">
          浏览 @shiguang/spec v1 对象契约，管理本地优先数据导出、BYO-AI 引擎路由与同步通道。
        </p>
      </div>

      {feedback && (
        <p className="text-xs text-accent bg-accent-soft rounded-md px-3.5 py-2">{feedback}</p>
      )}

      {/* Data sovereignty & Export */}
      <section className="rounded-lg border border-line bg-surface p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-ink">本地存储与无损导出</h3>
            <p className="text-xs text-ink-muted tabular-nums">
              当前 IndexedDB 仓库：{stats.objects} 个对象 · {stats.rawEntries} 条原始输入 · {stats.blobs} 个内容寻址附件 · {stats.ops} 条 OpLog
            </p>
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-muted transition-colors"
          >
            {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            {theme === 'dark' ? '切换为浅色' : '切换为深色'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={onExportJSON}
            className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3.5 py-2 text-xs font-medium text-white dark:text-slate-950 hover:bg-accent-hover transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            导出 JSON 全量包
          </button>
          <button
            type="button"
            onClick={onExportMarkdown}
            className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:bg-surface-muted transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            导出 Markdown 归档
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              handleImportFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:bg-surface-muted transition-colors"
          >
            <Upload className="w-3.5 h-3.5" />
            导入 JSON 包
          </button>

          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="ml-auto inline-flex items-center gap-1.5 text-xs text-ink-muted hover:text-red-600 dark:hover:text-red-400 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              重置示例数据
            </button>
          ) : (
            <div className="ml-auto flex items-center gap-2 text-xs">
              <span className="text-red-600 dark:text-red-400">将清空本地记录并重新加载示例</span>
              <button
                type="button"
                onClick={async () => {
                  await onResetSeed();
                  setConfirmReset(false);
                  setFeedback('已重置为初始示例数据。');
                }}
                className="rounded bg-red-600 px-2.5 py-1 text-white font-medium hover:bg-red-700"
              >
                确认重置
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="text-ink-muted hover:text-ink"
              >
                取消
              </button>
            </div>
          )}
        </div>
      </section>

      {/* AI Engine Routing (no Gemini API key UI input) */}
      <section className="rounded-lg border border-line bg-surface p-5 space-y-4">
        <div className="space-y-1">
          <h3 className="text-base font-semibold text-ink">AI 理解引擎路由（BYO-AI）</h3>
          <p className="text-xs text-ink-muted leading-relaxed">
            默认通过服务端内置 AI 分流路由处理文本与多模态附件；也可切换至兼容 OpenAI 协议的本地开源节点（如 Ollama / vLLM，由服务端代理转发防 CORS）。
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-surface-muted rounded-lg w-fit">
          <button
            type="button"
            onClick={() => setAiDraft({ ...aiDraft, mode: 'builtin', provider_label: '内置云端 AI' })}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
              aiDraft.mode === 'builtin'
                ? 'bg-surface text-ink border border-line'
                : 'text-ink-secondary hover:text-ink'
            }`}
          >
            内置服务端 AI
          </button>
          <button
            type="button"
            onClick={() =>
              setAiDraft({ ...aiDraft, mode: 'custom_openai', provider_label: 'OpenAI 兼容节点' })
            }
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
              aiDraft.mode === 'custom_openai'
                ? 'bg-surface text-ink border border-line'
                : 'text-ink-secondary hover:text-ink'
            }`}
          >
            自定义 OpenAI 兼容
          </button>
        </div>

        {aiDraft.mode === 'custom_openai' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <div className="space-y-1.5">
              <label htmlFor="byo-base-url" className="text-xs font-medium text-ink-secondary">
                Base URL
              </label>
              <input
                id="byo-base-url"
                type="url"
                value={aiDraft.base_url}
                onChange={(e) => setAiDraft({ ...aiDraft, base_url: e.target.value })}
                placeholder="http://localhost:11434/v1"
                className="w-full rounded-md border border-line bg-canvas px-3 py-2 font-mono text-xs text-ink focus:border-accent focus:outline-none"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="byo-model" className="text-xs font-medium text-ink-secondary">
                模型名称
              </label>
              <input
                id="byo-model"
                type="text"
                value={aiDraft.model_name}
                onChange={(e) => setAiDraft({ ...aiDraft, model_name: e.target.value })}
                placeholder="qwen3:8b"
                className="w-full rounded-md border border-line bg-canvas px-3 py-2 font-mono text-xs text-ink focus:border-accent focus:outline-none"
              />
            </div>
            <p className="sm:col-span-2 text-xs text-ink-muted">
              如需访问带鉴权的自定义 OpenAI 兼容网关，请在服务端环境变量或 Secrets 中配置 BYO_AI_API_KEY。
            </p>
          </div>
        )}

        <div className="flex flex-wrap items-end justify-between gap-4 pt-1">
          <div className="flex flex-wrap items-end gap-5">
            <div className="space-y-1.5">
              <label htmlFor="prompt-version" className="text-xs font-medium text-ink-secondary">
                提示词版本标签（参与幂等键计算）
              </label>
              <input
                id="prompt-version"
                type="text"
                value={aiDraft.prompt_version}
                onChange={(e) => setAiDraft({ ...aiDraft, prompt_version: e.target.value })}
                className="w-40 rounded-md border border-line bg-canvas px-3 py-2 font-mono text-xs text-ink focus:border-accent focus:outline-none"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-ink-secondary pb-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={aiDraft.auto_triage_on_capture}
                onChange={(e) =>
                  setAiDraft({ ...aiDraft, auto_triage_on_capture: e.target.checked })
                }
                className="rounded border-line-strong text-accent focus:ring-accent"
              />
              <span>记录时自动 AI 分流</span>
            </label>
          </div>
          <button
            type="button"
            onClick={handleSaveAI}
            className="rounded-md border border-line-strong bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:bg-surface-muted transition-colors"
          >
            保存 AI 配置
          </button>
        </div>
      </section>

      {/* Sync channel */}
      <section className="rounded-lg border border-line bg-surface p-5 space-y-4">
        <div className="space-y-1">
          <h3 className="text-base font-semibold text-ink">多端同步通道（Phase 2 预留）</h3>
          <p className="text-xs text-ink-muted">
            当前运行在 Local-First 纯本地模式；以下通道与设备 ID 会在导入/导出包及同步日志中保持一致。
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="sync-channel" className="text-xs font-medium text-ink-secondary">
              同步模式
            </label>
            <select
              id="sync-channel"
              value={syncDraft.channel}
              onChange={(e) =>
                setSyncDraft({ ...syncDraft, channel: e.target.value as SyncSettings['channel'] })
              }
              className="w-full rounded-md border border-line bg-canvas px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
            >
              <option value="local_only">仅本地运行（IndexedDB）</option>
              <option value="webdav">WebDAV 加密增量包（预留）</option>
              <option value="s3">S3 对象存储（预留）</option>
              <option value="self_hosted">自托管中继节点（预留）</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="device-id" className="text-xs font-medium text-ink-secondary">
              当前设备标识（HLC 节点名）
            </label>
            <input
              id="device-id"
              type="text"
              value={syncDraft.device_id}
              onChange={(e) => setSyncDraft({ ...syncDraft, device_id: e.target.value })}
              className="w-full rounded-md border border-line bg-canvas px-3 py-2 font-mono text-xs text-ink focus:border-accent focus:outline-none"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="button"
            onClick={handleSaveSync}
            className="rounded-md border border-line-strong bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:bg-surface-muted transition-colors"
          >
            保存节点配置
          </button>
        </div>
      </section>

      {/* Spec Registry Browser */}
      <section className="rounded-lg border border-line bg-surface p-5 space-y-4">
        <div className="space-y-1">
          <h3 className="text-base font-semibold text-ink">已注册对象规范（@shiguang/spec v1）</h3>
          <p className="text-xs text-ink-muted">
            遵循只增不减原则：未知字段原样透传，第三方或高版本未知 spec_urn 自动降级为通用只读卡片。
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {specs.map((spec) => (
            <button
              key={spec.spec_urn}
              type="button"
              onClick={() => setSelectedSpecUrn(spec.spec_urn)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                selectedSpec?.spec_urn === spec.spec_urn
                  ? 'bg-accent text-white dark:text-slate-950'
                  : 'bg-surface-muted text-ink-secondary hover:text-ink'
              }`}
            >
              {spec.title}
            </button>
          ))}
        </div>

        {selectedSpec && (
          <div className="space-y-4 border-t border-line pt-4">
            <div className="space-y-1">
              <p className="font-mono text-xs text-ink">{selectedSpec.spec_urn}</p>
              <p className="text-sm text-ink-secondary">{selectedSpec.description}</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="space-y-1.5">
                <p className="font-medium text-ink-muted">声明动作（actions）</p>
                <ul className="space-y-1 text-ink-secondary">
                  {selectedSpec.actions.map((act) => (
                    <li key={act.name} className="font-mono">
                      {act.name} · {act.mode} · {PERMISSION_LABELS[act.permission] ?? act.permission}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="space-y-1.5">
                <p className="font-medium text-ink-muted">合并策略（merge_rules）</p>
                <ul className="space-y-1 text-ink-secondary font-mono">
                  {Object.entries(selectedSpec.merge_rules).map(([field, rule]) => (
                    <li key={field}>
                      {field}: {rule}
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <pre className="font-mono text-[11px] text-ink-secondary bg-surface-muted rounded-md p-3.5 overflow-x-auto max-h-64 leading-relaxed">
              {JSON.stringify(selectedSpec, null, 2)}
            </pre>
          </div>
        )}
      </section>
    </div>
  );
}
