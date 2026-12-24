import { countNoteWords, estimateReadingMinutes } from '@shiguang/core';

export interface MarkdownHeading {
  level: number;
  text: string;
  anchor: string;
  /** 0-based line index in the source Markdown. */
  line: number;
}

export const FENCE_RE = /^\s{0,3}(`{3,}|~{3,})/;
export const HEADING_RE = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/;

/** Strips inline Markdown syntax while keeping the human-readable text. */
export function stripInlineMarkdown(text: string): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/[`*_~]/g, '')
    .replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, '$1');
}

export function slugifyHeading(text: string): string {
  const slug = stripInlineMarkdown(text)
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^\p{L}\p{N}-]+/gu, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return slug || 'section';
}

/**
 * Extracts ATX headings with stable, deduplicated anchors. Fenced code blocks
 * are skipped so an example `# heading` inside code never pollutes the TOC.
 */
export function extractMarkdownHeadings(markdown: string): MarkdownHeading[] {
  const lines = markdown.split(/\r?\n/);
  const headings: MarkdownHeading[] = [];
  const used = new Map<string, number>();
  let fence: string | null = null;

  lines.forEach((line, lineIndex) => {
    const fenceMatch = FENCE_RE.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1][0];
      if (!fence) {
        fence = marker;
      } else if (fence === marker) {
        fence = null;
      }
      return;
    }
    if (fence) return;

    const match = HEADING_RE.exec(line);
    if (!match) return;
    const text = stripInlineMarkdown(match[2]).trim();
    const base = slugifyHeading(text);
    const seen = used.get(base) ?? 0;
    used.set(base, seen + 1);
    headings.push({
      level: match[1].length,
      text,
      anchor: seen === 0 ? base : `${base}-${seen + 1}`,
      line: lineIndex,
    });
  });

  return headings;
}

/** True for links that cannot execute scripts or trigger unintended protocols. */
export function isSafeRenderUrl(url: string): boolean {
  // Browsers strip ASCII tab/newline and leading/trailing C0 controls before
  // parsing a URL, so "java\tscript:" would execute as javascript: unless the
  // scheme check normalizes the same way first.
  const trimmed = url
    .replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, '')
    .replace(/[\t\n\r]/g, '');
  if (!trimmed) return false;
  if (trimmed.startsWith('#')) return true;
  if (trimmed.startsWith('//')) return false;
  if (/^(https?:|mailto:)/i.test(trimmed)) return true;
  if (/^(\/|\.\/|\.\.\/)/.test(trimmed)) return true;
  // Relative paths without a scheme (e.g. "docs/guide.md")
  return !/^[a-z][a-z0-9+.-]*:/i.test(trimmed);
}

/** True for inline images that are safe to render directly. */
export function isSafeImageUrl(
  url: string,
  blobsById?: Record<string, { data_url?: string; mime_type?: string }>
): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (blobsById?.[trimmed]?.data_url) return true;
  if (/^blob:/i.test(trimmed)) return true;
  if (/^data:image\/(png|jpeg|jpg|gif|webp|avif);base64,/i.test(trimmed)) return true;
  return /^https?:\/\//i.test(trimmed);
}

/** Plain-text preview for note cards, with Markdown syntax removed. */
export function stripMarkdown(markdown: string): string {
  const flattened = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/~~~[\s\S]*?~~~/g, ' ')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/^\s*[-*+]\s+\[[ xX]\]\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+[.)]\s+/gm, '')
    .replace(/^\s*[-*_]{3,}\s*$/gm, ' ')
    .replace(/\|/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return stripInlineMarkdown(flattened);
}

export { countNoteWords, estimateReadingMinutes };
