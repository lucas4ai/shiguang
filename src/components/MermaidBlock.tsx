import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, GitBranch } from 'lucide-react';

export interface MermaidBlockProps {
  code: string;
}

/**
 * Lazy Mermaid diagram renderer for ```mermaid fenced blocks. Rendering is
 * debounced so live split-view editing stays responsive; invalid syntax falls
 * back to the raw source with an inline error.
 */
export function MermaidBlock({ code }: MermaidBlockProps) {
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showSource, setShowSource] = useState(false);
  const idRef = useRef(`mmd_${Math.random().toString(36).slice(2, 10)}`);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    const timer = window.setTimeout(async () => {
      try {
        const { default: mermaid } = await import('mermaid');
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme: 'base',
          themeVariables: {
            primaryColor: '#eaf0ee',
            primaryBorderColor: '#2d6a62',
            primaryTextColor: '#1f2933',
            lineColor: '#2d6a62',
            fontFamily: 'inherit',
          },
        });
        const { svg: rendered } = await mermaid.render(
          `${idRef.current}_${Date.now().toString(36)}`,
          code
        );
        if (!cancelled) setSvg(rendered);
      } catch (err) {
        if (!cancelled) {
          setSvg(null);
          setError(err instanceof Error ? err.message : '流程图渲染失败');
        }
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [code]);

  return (
    <div className="overflow-hidden rounded-xl border border-line/80 bg-surface-muted/30">
      <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-1.5 text-[10px] text-ink-muted">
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

      {error ? (
        <div className="space-y-2 p-3 text-xs">
          <p className="text-red-600 dark:text-red-400">渲染失败：{error}</p>
          <pre className="overflow-x-auto font-mono text-[11px] text-ink-secondary">{code}</pre>
        </div>
      ) : svg ? (
        <div
          className="overflow-x-auto px-4 py-5 [&_svg]:mx-auto [&_svg]:max-w-full"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      ) : (
        <p className="p-4 text-center text-[11px] text-ink-muted">流程图渲染中…</p>
      )}

      {showSource && (
        <pre className="overflow-x-auto border-t border-line bg-surface p-3 font-mono text-[11px] text-ink-secondary">
          {code}
        </pre>
      )}
    </div>
  );
}
