export interface TextSegment {
  text: string;
  match: boolean;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Splits `text` into matched and unmatched segments for safe React highlighting
 * without raw HTML injection.
 */
export function splitHighlightSegments(text: string, query: string): TextSegment[] {
  if (!text) return [];
  const terms = Array.from(
    new Set(
      query
        .trim()
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length > 0)
    )
  ).sort((a, b) => b.length - a.length);

  if (terms.length === 0) {
    return [{ text, match: false }];
  }

  const pattern = new RegExp(`(${terms.map(escapeRegExp).join('|')})`, 'gi');
  const rawParts = text.split(pattern);
  const lowerSet = new Set(terms.map((t) => t.toLowerCase()));

  const segments: TextSegment[] = [];
  for (const part of rawParts) {
    if (!part) continue;
    segments.push({
      text: part,
      match: lowerSet.has(part.toLowerCase()),
    });
  }
  return segments;
}
