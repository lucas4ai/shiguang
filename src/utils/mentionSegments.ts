/**
 * 输入框内 @ 提及的「一块」呈现（唯一呈现：正文内联高亮块）。
 *
 * 输入框仍是原生 `<textarea>`，提交文本不变（`@标题 前缀`）；本模块只负责把
 * 文本切成「普通片段 / 提及片段」，供 `CaptureComposer` 渲染一层与 textarea
 * 完全同字体、同换行规则的高亮镜像层。每个提及整块只渲染一次（不再有额外的
 * chip 条），整块自身可点击（×）一次性移除。
 *
 * 纯函数，零 DOM 依赖 —— 可直接单测。
 */
import { formatMention, objectIdPrefix } from '@shiguang/core';
import type { MentionCandidate } from '../components/shared/ObjectMentionPopover';

export interface MentionSegment {
  /** `text`: 普通正文；`mention`: 一次 @ 引用的整块（如 `@OpenAI会员续费 b1a2`）。 */
  kind: 'text' | 'mention';
  text: string;
  /** 命中的对象 id（仅 mention 段）；无法对应到候选对象时为 null。 */
  objectId: string | null;
  /** 该整块在原文中的起始偏移（移除时据此精确替换）；text 段为 -1。 */
  start: number;
  /** 该整块在原文中的结束偏移（exclusive）；text 段为 -1。 */
  end: number;
}

/**
 * 把输入文本切成片段：优先按候选对象的 `formatMention` 精确匹配（含 id 前缀），
 * 找不到对象时退回匹配裸 `@token`，保证手工输入的引用也高亮成一块。
 */
export function splitMentionSegments(
  text: string,
  candidates: readonly MentionCandidate[] = []
): MentionSegment[] {
  if (!text) return [];
  const mentions: Array<{ start: number; end: number; objectId: string | null }> = [];

  // 1) 精确匹配候选对象（长标题优先，避免 "abc" 抢先匹配 "abc def"）。
  const exactTokens = candidates
    .map((obj) => ({
      obj,
      token: formatMention({
        object_id: obj.object_id,
        title: obj.title,
        spec_urn: obj.spec_urn,
        updated_at: obj.updated_at,
      }),
    }))
    .sort((a, b) => b.token.length - a.token.length);

  for (const { obj, token } of exactTokens) {
    if (!token) continue;
    let from = 0;
    for (;;) {
      const found = text.indexOf(token, from);
      if (found === -1) break;
      const overlaps = mentions.some(
        (m) => found < m.end && found + token.length > m.start
      );
      if (!overlaps) {
        mentions.push({ start: found, end: found + token.length, objectId: obj.object_id });
      }
      from = found + token.length;
    }
  }

  // 2) 兜底：裸 `@token`（手工输入或被删掉 id 前缀）也算一块。
  for (const match of text.matchAll(/@[^\s@]{1,40}/g)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (mentions.some((m) => start < m.end && end > m.start)) continue;
    const title = match[0].slice(1);
    const hit = candidates.find(
      (c) => (c.title || '').toLowerCase() === title.toLowerCase() || objectIdPrefix(c.object_id) === title
    );
    mentions.push({ start, end, objectId: hit ? hit.object_id : null });
  }

  mentions.sort((a, b) => a.start - b.start);

  const segments: MentionSegment[] = [];
  let cursor = 0;
  for (const m of mentions) {
    if (m.start > cursor) {
      segments.push({
        kind: 'text',
        text: text.slice(cursor, m.start),
        objectId: null,
        start: -1,
        end: -1,
      });
    }
    segments.push({
      kind: 'mention',
      text: text.slice(m.start, m.end),
      objectId: m.objectId,
      start: m.start,
      end: m.end,
    });
    cursor = m.end;
  }
  if (cursor < text.length) {
    segments.push({ kind: 'text', text: text.slice(cursor), objectId: null, start: -1, end: -1 });
  }
  return segments;
}

/**
 * 从文本里移除 `[start, end)` 这一块（含两侧多余空格收敛，整段只剩空白时返回 ''）。
 * 位置优先于字符串查找：同一个对象被引用两次时，移除的就是用户点的那一块。
 */
export function removeMentionRange(text: string, start: number, end: number): string {
  if (!text) return text;
  if (!Number.isInteger(start) || !Number.isInteger(end)) return text;
  if (start < 0 || end > text.length || end <= start) return text;
  const before = text.slice(0, start).replace(/[ \t]+$/, '');
  const after = text.slice(end).replace(/^[ \t]+/, '');
  if (!before.trim()) return after.trim();
  if (!after.trim()) return before.trimEnd();
  return `${before} ${after}`.trimEnd();
}

/** 移除某个提及整块（`splitMentionSegments` 产出的 mention 段）。 */
export function removeMentionSegment(text: string, segment: MentionSegment): string {
  if (segment.kind !== 'mention') return text;
  return removeMentionRange(text, segment.start, segment.end);
}
