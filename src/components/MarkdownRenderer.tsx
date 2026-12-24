import React from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import { MermaidBlock } from './MermaidBlock';
import {
  FENCE_RE,
  HEADING_RE,
  extractMarkdownHeadings,
  isSafeImageUrl,
  isSafeRenderUrl,
  type MarkdownHeading,
} from '../utils/markdown';

export interface MarkdownRendererProps {
  markdown: string;
  renderMode?: 'markdown' | 'plain';
  blobsById?: Record<string, { data_url?: string; filename?: string; mime_type?: string }>;
  className?: string;
}

type BlobMap = NonNullable<MarkdownRendererProps['blobsById']>;

const INLINE_RE =
  /(\$(?=\S)[^$\n]*?(?<=\S)\$|!\[[^\]]*\]\((?:[^()]|\([^()]*\))*\)|\[[^\]]*\]\((?:[^()]|\([^()]*\))*\)|`[^`\n]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|\*[^*\n]+\*|_[^_\n]+_)/g;
const MATH_BLOCK_RE = /^\s*\$\$\s*(.*?)\s*\$\$\s*$/;
const HR_RE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE_RE = /^\s{0,3}>\s?/;
const UL_RE = /^\s*([-*+])\s+(.*)$/;
const OL_RE = /^\s*(\d+)[.)]\s+(.*)$/;
const TASK_RE = /^\[([ xX])\]\s+(.*)$/;
const TABLE_SEPARATOR_RE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)+\|?\s*$/;

function renderMath(tex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(tex, { displayMode, throwOnError: false, strict: false });
  } catch {
    return tex;
  }
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim();
  const body = trimmed.replace(/^\|/, '').replace(/\|$/, '');
  return body.split('|').map((cell) => cell.trim());
}

function renderPlainText(text: string, key: string): React.ReactNode[] {
  return text.split('\n').map((part, idx) => (
    <React.Fragment key={`${key}-${idx}`}>
      {idx > 0 && <br />}
      {part}
    </React.Fragment>
  ));
}

function renderInline(text: string, blobsById: BlobMap | undefined, key: string, depth = 0): React.ReactNode[] {
  if (!text) return [];
  if (depth > 4) return renderPlainText(text, key);

  const nodes: React.ReactNode[] = [];
  let cursor = 0;
  const re = new RegExp(INLINE_RE.source, 'g');
  let match: RegExpExecArray | null;

  while ((match = re.exec(text)) !== null) {
    if (match.index > cursor) {
      nodes.push(...renderPlainText(text.slice(cursor, match.index), `${key}-t${match.index}`));
    }
    const token = match[0];
    const tokenKey = `${key}-m${match.index}`;
    cursor = match.index + token.length;

    if (token.startsWith('$') && token.endsWith('$')) {
      nodes.push(
        <span
          key={tokenKey}
          className="inline-block align-middle"
          dangerouslySetInnerHTML={{ __html: renderMath(token.slice(1, -1), false) }}
        />
      );
      continue;
    }

    if (token.startsWith('![')) {
      const imgMatch = /^!\[([^\]]*)\]\(((?:[^()]|\([^()]*\))*)\)$/.exec(token);
      if (imgMatch) {
        const [, alt, rawUrl] = imgMatch;
        const url = rawUrl.trim();
        if (isSafeImageUrl(url, blobsById)) {
          const src = blobsById?.[url]?.data_url ?? url;
          nodes.push(
            <img
              key={tokenKey}
              src={src}
              alt={alt || blobsById?.[url]?.filename || '图片'}
              referrerPolicy="no-referrer"
              loading="lazy"
              className="my-3 max-w-full rounded-xl border border-line bg-surface-muted"
            />
          );
        } else {
          nodes.push(<span key={tokenKey}>{alt}</span>);
        }
      } else {
        nodes.push(token);
      }
      continue;
    }

    if (token.startsWith('[')) {
      const linkMatch = /^\[([^\]]*)\]\(((?:[^()]|\([^()]*\))*)\)$/.exec(token);
      if (linkMatch) {
        const [, label, rawUrl] = linkMatch;
        const url = rawUrl.trim();
        if (isSafeRenderUrl(url)) {
          const external = /^https?:\/\//i.test(url);
          nodes.push(
            <a
              key={tokenKey}
              href={url}
              target={external ? '_blank' : undefined}
              rel={external ? 'noopener noreferrer' : undefined}
              className="text-accent underline decoration-accent/30 underline-offset-4 transition-colors hover:decoration-accent break-words"
            >
              {renderInline(label, blobsById, `${tokenKey}-l`, depth + 1)}
            </a>
          );
        } else {
          nodes.push(...renderInline(label, blobsById, `${tokenKey}-s`, depth + 1));
        }
      } else {
        nodes.push(token);
      }
      continue;
    }

    if (token.startsWith('`')) {
      nodes.push(
        <code
          key={tokenKey}
          className="rounded-md border border-line/70 bg-surface-muted px-1.5 py-0.5 font-mono text-[0.85em] text-ink"
        >
          {token.slice(1, -1)}
        </code>
      );
      continue;
    }

    if (token.startsWith('**') || token.startsWith('__')) {
      nodes.push(
        <strong key={tokenKey} className="font-semibold text-ink">
          {renderInline(token.slice(2, -2), blobsById, `${tokenKey}-b`, depth + 1)}
        </strong>
      );
      continue;
    }

    if (token.startsWith('~~')) {
      nodes.push(
        <del key={tokenKey} className="text-ink-muted">
          {renderInline(token.slice(2, -2), blobsById, `${tokenKey}-d`, depth + 1)}
        </del>
      );
      continue;
    }

    nodes.push(
      <em key={tokenKey}>
        {renderInline(token.slice(1, -1), blobsById, `${tokenKey}-i`, depth + 1)}
      </em>
    );
  }

  if (cursor < text.length) {
    nodes.push(...renderPlainText(text.slice(cursor), `${key}-end`));
  }
  return nodes;
}

function isBlockStart(line: string): boolean {
  return Boolean(
    !line.trim() ||
      FENCE_RE.test(line) ||
      line.trim().startsWith('$$') ||
      HEADING_RE.test(line) ||
      HR_RE.test(line) ||
      QUOTE_RE.test(line) ||
      UL_RE.test(line) ||
      OL_RE.test(line) ||
      TABLE_SEPARATOR_RE.test(line)
  );
}

function renderBlocks(
  markdown: string,
  headings: MarkdownHeading[],
  blobsById: BlobMap | undefined,
  keyPrefix: string
): React.ReactNode[] {
  const lines = markdown.split(/\r?\n/);
  const headingByLine = new Map(headings.map((h) => [h.line, h]));
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let seq = 0;

  while (i < lines.length) {
    const line = lines[i];
    const key = `${keyPrefix}-b${seq++}`;

    if (!line.trim()) {
      i += 1;
      continue;
    }

    if (line.trim().startsWith('$$')) {
      const singleLine = MATH_BLOCK_RE.exec(line);
      let tex: string;
      if (singleLine && singleLine[1]) {
        tex = singleLine[1];
        i += 1;
      } else {
        const mathLines: string[] = [];
        const first = line.trim().replace(/^\$\$/, '').trim();
        if (first) mathLines.push(first);
        i += 1;
        while (i < lines.length && !lines[i].trim().endsWith('$$')) {
          mathLines.push(lines[i]);
          i += 1;
        }
        if (i < lines.length) {
          const last = lines[i].trim().replace(/\$\$\s*$/, '').trim();
          if (last) mathLines.push(last);
          i += 1;
        }
        tex = mathLines.join('\n');
      }
      blocks.push(
        <div
          key={key}
          className="overflow-x-auto rounded-xl border border-line/80 bg-surface-muted/40 px-5 py-4 text-center text-ink"
          dangerouslySetInnerHTML={{ __html: renderMath(tex, true) }}
        />
      );
      continue;
    }

    const fenceMatch = FENCE_RE.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1][0];
      const lang = line.slice(fenceMatch[0].length).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length) {
        const close = FENCE_RE.exec(lines[i]);
        if (close && close[1][0] === marker) {
          i += 1;
          break;
        }
        codeLines.push(lines[i]);
        i += 1;
      }
      if (lang.toLowerCase() === 'mermaid') {
        blocks.push(<MermaidBlock key={key} code={codeLines.join('\n')} />);
        continue;
      }
      blocks.push(
        <div key={key} className="relative overflow-hidden rounded-xl border border-line/80 bg-surface-muted/60">
          {lang && (
            <span className="absolute right-3 top-2 font-mono text-[10px] uppercase tracking-wide text-ink-muted">
              {lang}
            </span>
          )}
          <pre className="overflow-x-auto px-4 pb-4 pt-7 font-mono text-[12.5px] leading-6 text-ink">
            <code>{codeLines.join('\n')}</code>
          </pre>
        </div>
      );
      continue;
    }

    const headingMatch = HEADING_RE.exec(line);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const anchor = headingByLine.get(i)?.anchor;
      const content = renderInline(headingMatch[2], blobsById, `${key}-h`);
      const headingClass = [
        'scroll-mt-24',
        level <= 1
          ? 'font-display text-[1.85rem] font-bold leading-tight tracking-tight text-ink pt-3'
          : level === 2
            ? 'font-display text-[1.4rem] font-semibold leading-snug tracking-tight text-ink border-b border-line/70 pb-2 pt-4'
            : level === 3
              ? 'font-display text-[1.15rem] font-semibold leading-snug text-ink pt-2'
              : level === 4
                ? 'text-[1rem] font-semibold text-ink pt-1'
                : 'text-[0.82rem] font-semibold uppercase tracking-wide text-ink-muted pt-1',
      ].join(' ');
      const Tag = `h${level}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
      blocks.push(
        <Tag key={key} id={anchor} className={headingClass} data-md-heading={level}>
          {content}
        </Tag>
      );
      i += 1;
      continue;
    }

    if (HR_RE.test(line)) {
      blocks.push(<hr key={key} className="border-t border-line my-8" />);
      i += 1;
      continue;
    }

    if (QUOTE_RE.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && QUOTE_RE.test(lines[i])) {
        quoteLines.push(lines[i].replace(QUOTE_RE, ''));
        i += 1;
      }
      blocks.push(
        <blockquote
          key={key}
          className="border-l-2 border-accent/60 pl-4 pr-2 py-1 text-ink-secondary space-y-2"
        >
          {renderBlocks(quoteLines.join('\n'), [], blobsById, `${key}-q`)}
        </blockquote>
      );
      continue;
    }

    // GFM pipe table: header row followed by a delimiter row.
    if (line.includes('|') && i + 1 < lines.length && TABLE_SEPARATOR_RE.test(lines[i + 1])) {
      const headers = splitTableRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      blocks.push(
        <div key={key} className="overflow-x-auto rounded-xl border border-line/80 bg-surface">
          <table className="w-full border-collapse text-[13px] leading-6">
            <thead>
              <tr>
                {headers.map((cell, idx) => (
                  <th
                    key={idx}
                    className="border-b border-line bg-surface-muted/60 px-3 py-2 text-left font-semibold text-ink"
                  >
                    {renderInline(cell, blobsById, `${key}-th${idx}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIdx) => (
                <tr key={rowIdx}>
                  {headers.map((_, colIdx) => (
                    <td key={colIdx} className="border-t border-line/60 px-3 py-2 align-top text-ink-secondary">
                      {renderInline(row[colIdx] ?? '', blobsById, `${key}-td${rowIdx}-${colIdx}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    const ulMatch = UL_RE.exec(line);
    const olMatch = OL_RE.exec(line);
    if (ulMatch || olMatch) {
      const ordered = Boolean(olMatch);
      const items: string[] = [];
      while (i < lines.length) {
        const match = ordered ? OL_RE.exec(lines[i]) : UL_RE.exec(lines[i]);
        if (match) {
          items.push(match[2]);
          i += 1;
          continue;
        }
        // Lazy continuation of the previous item.
        if (lines[i].trim() && !isBlockStart(lines[i]) && items.length > 0) {
          items[items.length - 1] += ` ${lines[i].trim()}`;
          i += 1;
          continue;
        }
        break;
      }

      const taskItems = items.map((item) => TASK_RE.exec(item));
      const isTaskList = taskItems.every(Boolean);
      if (isTaskList) {
        blocks.push(
          <ul key={key} className="space-y-2">
            {items.map((_item, idx) => {
              const task = taskItems[idx]!;
              const checked = task[1].toLowerCase() === 'x';
              return (
                <li key={idx} className="flex items-start gap-2.5 leading-[1.75] text-ink-secondary">
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled
                    readOnly
                    aria-label={task[2]}
                    className="mt-[0.35rem] h-4 w-4 shrink-0 accent-[var(--sg-accent)]"
                  />
                  <span className={checked ? 'line-through text-ink-muted' : ''}>
                    {renderInline(task[2], blobsById, `${key}-task${idx}`)}
                  </span>
                </li>
              );
            })}
          </ul>
        );
      } else {
        const ListTag = ordered ? 'ol' : 'ul';
        blocks.push(
          <ListTag
            key={key}
            className={`${ordered ? 'list-decimal' : 'list-disc'} space-y-1.5 pl-6 text-ink-secondary marker:text-ink-muted`}
          >
            {items.map((item, idx) => (
              <li key={idx} className="pl-1 leading-[1.75]">
                {renderInline(item, blobsById, `${key}-li${idx}`)}
              </li>
            ))}
          </ListTag>
        );
      }
      continue;
    }

    const paraLines: string[] = [line];
    i += 1;
    while (i < lines.length && !isBlockStart(lines[i])) {
      paraLines.push(lines[i]);
      i += 1;
    }
    blocks.push(
      <p key={key} className="leading-[1.75] text-ink-secondary">
        {renderInline(paraLines.join('\n'), blobsById, `${key}-p`)}
      </p>
    );
  }

  return blocks;
}

/**
 * Safe Markdown renderer for note bodies. Everything is emitted as React
 * elements (raw HTML is escaped, dangerous link protocols are dropped).
 */
export function MarkdownRenderer({
  markdown,
  renderMode = 'markdown',
  blobsById,
  className = '',
}: MarkdownRendererProps) {
  if (renderMode === 'plain') {
    return (
      <div className={`sg-md whitespace-pre-wrap text-[15px] leading-[1.75] text-ink-secondary ${className}`}>
        {markdown}
      </div>
    );
  }
  const headings = extractMarkdownHeadings(markdown);
  return (
    <div className={`sg-md space-y-5 text-[15px] leading-[1.75] text-ink-secondary ${className}`}>
      {renderBlocks(markdown, headings, blobsById, 'md')}
    </div>
  );
}
