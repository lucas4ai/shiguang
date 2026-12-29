import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, GitBranch } from 'lucide-react';
import {
  buildMermaidConfig,
  createRenderIdFactory,
  createSerialQueue,
  formatMermaidError,
  MERMAID_DARK_CLASS,
  resolveMermaidTheme,
  type MermaidDiagramTheme,
} from '../utils/mermaidDiagram';

export interface MermaidBlockProps {
  code: string;
}

type MermaidApi = typeof import('mermaid').default;

/**
 * mermaid 的 initialize / render 共享模块级全局状态（config、临时 DOM 容器）。
 * 同屏多个 MermaidBlock 并发布局时如果各自 initialize + render 会互相踩（表现之一就是
 * 渲染期抛 “x is not a function”），所以这里：
 *   - 动态 import 只做一次，模块级缓存；
 *   - initialize 按主题只做一次（主题变化时重做）；
 *   - 所有 render 进同一条串行队列，每次用唯一 id。
 */
let mermaidLoader: Promise<MermaidApi> | null = null;
let appliedTheme: MermaidDiagramTheme | null = null;
const enqueueRender = createSerialQueue();
const nextRenderId = createRenderIdFactory();

function loadMermaid(): Promise<MermaidApi> {
  if (!mermaidLoader) {
    mermaidLoader = import('mermaid')
      .then((mod) => mod.default)
      .catch((err) => {
        // 失败（例如分包加载失败）不要永久缓存，下次进来重试。
        mermaidLoader = null;
        throw err;
      });
  }
  return mermaidLoader;
}

function readCurrentTheme(): MermaidDiagramTheme {
  if (typeof document === 'undefined') return 'light';
  return resolveMermaidTheme(document.documentElement.classList.contains(MERMAID_DARK_CLASS));
}

function ensureInitialized(mermaid: MermaidApi, theme: MermaidDiagramTheme): void {
  if (appliedTheme === theme) return;
  mermaid.initialize(buildMermaidConfig(theme));
  appliedTheme = theme;
}

/**
 * Lazy Mermaid diagram renderer for ```mermaid fenced blocks. Rendering is
 * debounced so live split-view editing stays responsive; invalid syntax falls
 * back to the raw source with an inline error. Follows light / dark theme.
 */
export function MermaidBlock({ code }: MermaidBlockProps) {
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showSource, setShowSource] = useState(false);
  const [theme, setTheme] = useState<MermaidDiagramTheme>(() => readCurrentTheme());

  // 跟随 App 的主题切换（root 上增删 `dark` 类），切主题后重新渲染以换配色。
  useEffect(() => {
    if (typeof MutationObserver === 'undefined') return;
    const root = document.documentElement;
    const observer = new MutationObserver(() => {
      const next = readCurrentTheme();
      setTheme((prev) => (prev === next ? prev : next));
    });
    observer.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    const timer = window.setTimeout(() => {
      void enqueueRender(async () => {
        if (cancelled) return;
        try {
          const mermaid = await loadMermaid();
          if (cancelled) return;
          ensureInitialized(mermaid, theme);
          const { svg: rendered } = await mermaid.render(nextRenderId(), code);
          if (cancelled) return;
          setSvg(rendered);
        } catch (err) {
          if (cancelled) return;
          setSvg(null);
          setError(formatMermaidError(err));
        }
      });
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [code, theme]);

  const errorBlock = error ? error.trim() : null;

  return (
    <div className="overflow-hidden rounded-xl border border-line/80 bg-surface-muted/30">
      <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-1.5 text-meta text-ink-muted">
        <span className="inline-flex items-center gap-1.5 font-medium">
          <GitBranch className="w-3 h-3" />
          流程图
        </span>
        <button
          type="button"
          onClick={() => setShowSource((open) => !open)}
          className="inline-flex items-center gap-0.5 hover:text-ink"
        >
          {showSource ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
          {showSource ? '收起源码' : '查看源码'}
        </button>
      </div>

      {errorBlock ? (
        <div className="space-y-2 p-3 text-meta">
          <p className="text-red-600 dark:text-red-400">渲染失败：{errorBlock}</p>
          <pre className="overflow-x-auto font-mono text-meta text-ink-secondary">{code}</pre>
        </div>
      ) : svg ? (
        <div
          // 视口 ≥640px 时把 svg 收进卡片宽度（保持原行为不出现横向滚动）；
          // 手机上保持自然尺寸 + 卡片内横向滚动，避免压缩到 ~6px 高看不清。
          className="overflow-x-auto px-4 py-5 [&_svg]:mx-auto [&_svg]:h-auto [&_svg]:max-w-none sm:[&_svg]:max-w-full"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      ) : (
        <p className="p-4 text-center text-meta text-ink-muted">流程图渲染中…</p>
      )}

      {showSource && (
        <pre className="overflow-x-auto border-t border-line bg-surface p-3 font-mono text-meta text-ink-secondary">
          {code}
        </pre>
      )}
    </div>
  );
}
