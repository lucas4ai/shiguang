import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Image as ImageIcon,
  Video,
  AudioLines,
  Paperclip,
  Mic,
  Square,
  ArrowUp,
  X,
  FileText,
  Loader2,
  Layers,
  Link2,
  Camera,
  Plus,
  Archive,
  Bell,
  Bookmark,
  CalendarDays,
  Check,
  CheckSquare,
  Clock,
  Cpu,
  Lightbulb,
  ListTodo,
  RefreshCw,
  RotateCcw,
  Users,
  Wallet,
} from 'lucide-react';
import type { BlobRecord, Modality } from '@shiguang/core';
import { fileToBlobRecord, sha256Hex } from '../utils/crypto';
import { streamTranscribeAudio } from '../services/aiClient';
import { isParseableDoc, parseDoc, rememberExtractedText } from '../services/docParseClient';
import { repository } from '../adapters/repository';
import {
  ATTACHMENT_TOO_LARGE_LABEL,
  buildAttachmentSummaryLine,
  describeAttachmentState,
  stateFromParseFailure,
  uploadPercent,
  withAttachmentState,
  withoutAttachmentState,
  type AttachmentState,
  type AttachmentStatusMap,
} from '../utils/attachmentStatus';
import { DocPreviewModal } from '../components/shared/DocPreviewModal';
import { formatBytes } from '../utils/format';
import { formatMention } from '@shiguang/core';
import { ObjectMentionPopover, type MentionCandidate } from '../components/shared/ObjectMentionPopover';
import {
  removeMentionSegment,
  splitMentionSegments,
  type MentionSegment,
} from '../utils/mentionSegments';
import { CameraCaptureModal } from '../components/CameraCaptureModal';
import {
  blobToDataUrl,
  formatCaptureFilename,
  pickAudioExtension,
} from '../utils/mediaCapture';
import {
  buildValidationMessage,
  classifyFileModality,
  detectDragPreview,
  DROP_KIND_META,
  SUPPORTED_FILE_ACCEPT,
  validateIncomingFiles,
  type DropKind,
} from '../utils/dropFormats';
import {
  applyComposerSuggestion,
  type ComposerSuggestion,
  type ComposerSuggestionIcon,
} from '../utils/composerSuggestions';

export interface CaptureSubmitPayload {
  text: string;
  modality: Modality;
  blobs: BlobRecord[];
  localOnly: boolean;
  runTriage: boolean;
}
/** Imperative draft controller used by the toast「拒绝」action to restore input. */
export interface ComposerDraftHandle {
  restoreDraft: (text: string, blobs: BlobRecord[]) => void;
  focus: () => void;
  /**
   * `/api/ai/triage` 的 `unreadable`（P0-4 视觉降级）回写到对应附件的可见徽标：
   * 「当前引擎不支持视觉输入」。按文件名匹配，未命中的附件保持原状态。
   */
  markUnreadable: (filenames: readonly string[]) => void;
}

interface CaptureComposerProps {
  submitting: boolean;
  autoTriage: boolean;
  /** Whether the capture view is visible; pauses idle animations while hidden. */
  active?: boolean;
  /** `full` (home page) keeps the full idle diorama; `bottom` is the compact sticky bar. */
  variant?: 'full' | 'bottom';
  /** Input placeholder override (e.g. search scope). */
  placeholder?: string;
  /** Controlled text value (search scope shares state with the hero input). */
  textValue?: string;
  onTextChange?: (value: string) => void;
  /** Keep the text after submit (search scope retains the query). */
  clearOnSubmit?: boolean;
  /** Enables the `@` object reference picker (ScopeComposer). */
  mentionCandidates?: MentionCandidate[];
  /** Optional scope selector injected by ScopeComposer (home scope). */
  scopeControl?: React.ReactNode;
  /**
   * Quick-suggestion chips rendered in front of the toolbar. Clicking a chip
   * only fills the input with its template (never auto-submits).
   */
  suggestions?: readonly ComposerSuggestion[];
  /** Exposes restoreDraft/focus for the toast「拒绝」undo action. */
  controllerRef?: React.RefObject<ComposerDraftHandle | null>;
  /**
   * ADR-019：当前 AI 引擎能否读图。`false` 时图片附件 tile 打上「图片不可读」
   * 标记，事先告知用户这次只会按文字/文档处理（原件仍然保存）。
   */
  visionAvailable?: boolean;
  onSubmit: (payload: CaptureSubmitPayload) => Promise<void>;
}

const IDLE_PROMPTS = [
  '一句话，AI 替你记下、分流、归档…',
  '今天待办、最近账单、刚记的灵感，都能从这里继续推进…',
  '拖入白板或截图，转成可检索的结构化记录…',
  '点麦克风说一段，自动转文字并整理成条目…',
];

/** 推荐卡 icon ↔ 对象/动作色（与平台日历对象色同一语义）。 */
const SUGGESTION_ICON_VISUAL: Record<
  ComposerSuggestionIcon,
  { icon: React.ComponentType<{ className?: string }>; tint: string }
> = {
  todo: { icon: CheckSquare, tint: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' },
  note: { icon: FileText, tint: 'border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300' },
  media: { icon: ImageIcon, tint: 'border-pink-500/30 bg-pink-500/10 text-pink-700 dark:text-pink-300' },
  idea: { icon: Lightbulb, tint: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300' },
  task: { icon: Cpu, tint: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300' },
  clip: { icon: Bookmark, tint: 'border-orange-500/30 bg-orange-500/10 text-orange-700 dark:text-orange-300' },
  bill: { icon: Wallet, tint: 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300' },
  event: { icon: CalendarDays, tint: 'border-accent/30 bg-accent-soft text-accent' },
  contact: { icon: Users, tint: 'border-teal-500/30 bg-teal-500/10 text-teal-700 dark:text-teal-300' },
  reminder: { icon: Bell, tint: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300' },
  deadline: { icon: Clock, tint: 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300' },
  subtask: { icon: ListTodo, tint: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' },
  archive: { icon: Archive, tint: 'border-line-strong/60 bg-surface-muted text-ink-secondary' },
  convert: { icon: RefreshCw, tint: 'border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300' },
  check: { icon: Check, tint: 'border-status-success/40 bg-status-success/10 text-status-success' },
  restore: { icon: RotateCcw, tint: 'border-line-strong/60 bg-surface-muted text-ink-secondary' },
};

/** ADR-019：视觉未启用时的 tile 标记文案（与服务端 unreadable 文案同义）。 */
export const IMAGE_UNREADABLE_LABEL = '图片不可读';

/** Enter 键在 composer 里的动作（P1-10 / 契约 §4.2：Enter 提交、Shift+Enter 换行）。 */
export type ComposerEnterAction = 'submit' | 'newline' | 'none';

/**
 * 纯函数：给定按键状态与 composer 变体，决定 Enter 的动作。
 * - IME 合成期（nativeEvent.isComposing / keyCode 229 / React 合成缓存）→ none；
 * - ⌘/Ctrl+Enter → submit（全变体保留）；
 * - bottom/search 变体（单行）：裸 Enter → submit，Shift+Enter → newline；
 * - full 变体（首页多行）：裸 Enter / Shift+Enter 都换行，提交走 ⌘/Ctrl+Enter。
 * 提交还需 canSubmit（有空内容 / 附件在上传中时不提交）。
 */
export function resolveComposerEnterAction(input: {
  isBottom: boolean;
  canSubmit: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  /** IME 合成中（三信号任一为真即合成期）。 */
  composing: boolean;
}): ComposerEnterAction {
  if (input.composing) return 'none';
  if ((input.metaKey || input.ctrlKey) && !input.altKey) {
    return input.canSubmit ? 'submit' : 'none';
  }
  if (!input.isBottom) return 'newline';
  if (input.shiftKey || input.altKey) return 'newline';
  return input.canSubmit ? 'submit' : 'none';
}

export function detectModality(currentText: string, blobs: BlobRecord[]): Modality {
  const hasText = currentText.trim().length > 0;
  const isUrlOnly = /^https?:\/\/\S+$/i.test(currentText.trim());
  if (blobs.length === 0) {
    return isUrlOnly ? 'url' : 'text';
  }
  const kinds = new Set(
    blobs.map((b) =>
      b.mime_type.startsWith('image/')
        ? 'image'
        : b.mime_type.startsWith('video/')
          ? 'video'
          : b.mime_type.startsWith('audio/')
            ? 'voice'
            : 'file'
    )
  );
  if (kinds.size > 1 || (hasText && kinds.size === 1)) return 'mixed';
  return Array.from(kinds)[0] as Modality;
}

function getAttachmentKind(mime: string): 'image' | 'video' | 'audio' | 'file' {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  return 'file';
}

function MiniWaveform() {
  return (
    <span className="inline-flex items-center gap-[2px] h-3.5" aria-hidden="true">
      <span className="sg-wave-bar" style={{ animationDelay: '0ms' }} />
      <span className="sg-wave-bar" style={{ animationDelay: '160ms' }} />
      <span className="sg-wave-bar" style={{ animationDelay: '320ms' }} />
      <span className="sg-wave-bar" style={{ animationDelay: '120ms' }} />
    </span>
  );
}

/**
 * 镜像层里的引用块：**纯文本镜像**（P0-10）。
 *
 * 度量铁律（object-ui-contract §4.5）：这个块与 textarea 重叠，所以不得改变任何字符进深
 * ——它只是一串与原文逐个字符相同的文本。高亮底色只用 background + 1px 描边（outline）外扩，
 * **不放任何可聚焦控件**：旧实现在 `aria-hidden="true"` 镜像层里渲染真 `<button>`，
 * 对屏幕阅读器不可见且键盘无法到达。移除入口已移到 composer 下方真实的引用按钮条
 * （`MentionReferenceBar`），镜像层只剩纯文本度量。
 */
function MentionMirrorToken({ segment }: { segment: MentionSegment }) {
  return (
    <span className="sg-mention-token-wrap" data-mention-segment="mention">
      <span className="sg-mention-token">{segment.text}</span>
    </span>
  );
}

/**
 * composer 下方的「引用：@A ×、@B ×」真实按钮条（P0-10）。
 * 每个可移除引用一个真 `<button aria-label="移除引用 @A">`，与镜像层解耦：
 * 镜像层仍是 aria-hidden 的纯文本度量层，这里才是键盘与读屏的移除入口。
 */
function MentionReferenceBar({
  segments,
  onRemove,
  className = '',
}: {
  segments: MentionSegment[];
  onRemove: (segment: MentionSegment) => void;
  className?: string;
}) {
  if (segments.length === 0) return null;
  return (
    <div
      data-mention-reference-bar
      role="group"
      aria-label={`已引用 ${segments.length} 个对象`}
      className={`flex flex-wrap items-center gap-1.5 ${className}`}
    >
      <span className="text-meta text-ink-muted">引用：</span>
      {segments.map((segment) => {
        const label = segment.text.replace(/^@/, '');
        return (
          <button
            key={`${segment.start}-${segment.objectId ?? 'raw'}`}
            type="button"
            data-mention-remove={segment.objectId ?? 'raw'}
            aria-label={`移除引用 ${label}`}
            title={`移除引用 ${label}`}
            onClick={() => onRemove(segment)}
            className="inline-flex max-w-full items-center gap-1 rounded-full border border-line bg-surface px-2 py-0.5 text-meta text-ink-secondary hover:border-accent/40 hover:bg-accent-soft hover:text-accent transition-colors"
          >
            <span className="truncate max-w-[160px]">{segment.text}</span>
            <X className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}

export function CaptureComposer({
  submitting,
  autoTriage,
  active = true,
  variant = 'full',
  placeholder = '记点什么…',
  textValue,
  onTextChange,
  clearOnSubmit = true,
  mentionCandidates,
  scopeControl,
  suggestions,
  controllerRef,
  visionAvailable,
  onSubmit,
}: CaptureComposerProps) {
  const isBottom = variant === 'bottom';
  // P0-10：KeepAlivePane 保活会让多个 composer 同时存在（首页/类型页/对象页/搜索页），
  // 固定 id 会重复并把 `<label htmlFor>` 绑到 DOM 中首个（可能是 hidden 的）实例。
  // useId 保证每个实例唯一，label 关联不再错乱。
  const inputId = useId();
  const addMenuId = useId();
  /** `@` 弹层键盘提示行的 id（P2-7 ⑨）：textarea `aria-describedby` 指向它。 */
  const mentionHintId = useId();
  // All internal text updates also notify a controlled parent (search scope).
  const setText = (next: string | ((prev: string) => string)) => {
    const resolved = typeof next === 'function' ? next(text) : next;
    setTextState(resolved);
    onTextChange?.(resolved);
  };
  useEffect(() => {
    if (textValue !== undefined && textValue !== text) setTextState(textValue);
  }, [textValue]);
  const [text, setTextState] = useState('');
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);

  // ---- 附件状态（P0-3）：必须先于 composer handle 声明，handle.markUnreadable 会读它 ----
  const [attachments, setAttachments] = useState<BlobRecord[]>([]);
  /** 每个附件的可见状态：上传中 / 已上传 / 解析中 / 已解析 / 解析失败 / 不可读 / 超限。 */
  const [attachmentStatus, setAttachmentStatus] = useState<AttachmentStatusMap>(() => new Map());
  // 派生值（容器 aria-busy / 提交可用性 / 最终汇总播报）
  const attachmentStates = attachments
    .map((att) => attachmentStatus.get(att.blob_id))
    .filter((state): state is AttachmentState => Boolean(state));
  const attachmentBusy = attachmentStates.some(
    (state) => describeAttachmentState(state)?.pending ?? false
  );
  const attachmentSummary = buildAttachmentSummaryLine(attachmentStates);
  const attachmentsRef = useRef(attachments);
  attachmentsRef.current = attachments;

  // Expose imperative draft restoration (rejecting an AI result puts the
  // original text + attachments back into this composer).
  useEffect(() => {
    if (!controllerRef) return;
    const handle: ComposerDraftHandle = {
      restoreDraft: (nextText, nextBlobs) => {
        setTextState(nextText);
        onTextChange?.(nextText);
        setAttachments(nextBlobs.map((blob) => ({ ...blob })));
        setErrorMsg(null);
        setMentionQuery(null);
        setIsTyping(false);
        setCaretIdx(nextText.length);
        setCaretPos(null);
        setTypeBeatParity(null);
      },
      focus: () => textareaRef.current?.focus(),
      markUnreadable: (filenames) => {
        const targets = filenames
          .map((name) => name.trim())
          .filter((name): name is string => Boolean(name));
        if (targets.length === 0) return;
        setAttachmentStatus((prev) => {
          let next: AttachmentStatusMap = prev;
          for (const att of attachmentsRef.current) {
            const filename = (att.filename || '').trim();
            if (!filename || !targets.includes(filename)) continue;
            next = withAttachmentState(next, att.blob_id, { status: 'unreadable' });
          }
          return next;
        });
      },
    };
    controllerRef.current = handle;
    return () => {
      if (controllerRef.current === handle) controllerRef.current = null;
    };
  }, [controllerRef, onTextChange]);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [dragKind, setDragKind] = useState<DropKind | null>(null);
  const [buttonDropTarget, setButtonDropTarget] = useState<'file' | null>(null);
  const [focused, setFocused] = useState(false);
  const [isTyping, setIsTyping] = useState(false);
  const [mediaPulse, setMediaPulse] = useState<'image' | 'video' | 'audio' | 'file' | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordMode, setRecordMode] = useState<'attach' | 'transcribe'>('attach');
  const [transcribing, setTranscribing] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const addMenuRef = useRef<HTMLDivElement>(null);
  const [cameraModal, setCameraModal] = useState<{ open: boolean; mode: 'photo' | 'video' }>({
    open: false,
    mode: 'photo',
  });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [previewBlob, setPreviewBlob] = useState<BlobRecord | null>(null);
  /** textarea 内部滚动偏移：镜像层取同一个值，超过 3 行的多行输入也能对齐。 */
  const [mentionScrollTop, setMentionScrollTop] = useState(0);

  // Calm crossfading idle prompt & zero-allocation coalesced caret typing telemetry
  const [hintIdx, setHintIdx] = useState(0);
  const [caretIdx, setCaretIdx] = useState(0);
  const [caretPos, setCaretPos] = useState<{ x: number; y: number } | null>(null);
  const [typeBeatParity, setTypeBeatParity] = useState<0 | 1 | null>(null);
  const [washKey, setWashKey] = useState(0);

  const shellRef = useRef<HTMLDivElement>(null);
  const targetSpeedRef = useRef(26);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const mirrorRef = useRef<HTMLDivElement>(null);
  const mirrorMarkerRef = useRef<HTMLSpanElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const livePassBusyRef = useRef(false);
  const livePassQueuedRef = useRef(false);
  const liveStopRef = useRef(false);
  const liveTextRef = useRef('');
  const baseTextRef = useRef('');
  const typingTimerRef = useRef<number | null>(null);
  const mediaPulseTimerRef = useRef<number | null>(null);
  const caretMeasureRafRef = useRef<number | null>(null);
  const isComposingRef = useRef(false);
  const dragCounterRef = useRef(0);

  const showAnimatedHint =
    !isBottom &&
    !focused &&
    !text &&
    !recording &&
    !transcribing &&
    attachments.length === 0;

  // 移动端输入框高度自适应（rows 2 → 最高 30vh）：仅全变体（首页）在 ≤767px 生效；
  // 桌面与底部单行变体不改高度。超过 30vh 后在 textarea 内部滚动（镜像层同步 scrollTop）。
  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta || typeof window === 'undefined') return;
    const mobile = window.matchMedia('(max-width: 767px)').matches;
    if (!mobile || isBottom) {
      ta.style.height = '';
      return;
    }
    ta.style.height = 'auto';
    const maxHeight = Math.max(96, Math.floor(window.innerHeight * 0.3));
    const next = Math.min(Math.max(ta.scrollHeight, 56), maxHeight);
    ta.style.height = `${next}px`;
  }, [text, isBottom, attachments.length]);

  useEffect(() => {
    if (!active || !showAnimatedHint) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setHintIdx(0);
      return;
    }
    const timer = window.setInterval(() => {
      setHintIdx((prev) => (prev + 1) % IDLE_PROMPTS.length);
    }, 3600);
    return () => window.clearInterval(timer);
  }, [active, showAnimatedHint]);

  useEffect(() => {
    if (!active) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    let rafId = 0;
    let lastTime = performance.now();
    let angle = 0;
    let currentSpeed = 26;

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      // Asymmetric smoothing: snappy acceleration on user input, slow calm drift when settling
      const target = targetSpeedRef.current;
      const rate = target > currentSpeed ? 11.5 : 2.8;
      currentSpeed += (target - currentSpeed) * (1 - Math.exp(-dt * rate));
      angle = (angle + currentSpeed * dt) % 360;
      shellRef.current?.style.setProperty('--sg-angle', `${angle.toFixed(2)}deg`);
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [active]);

  useEffect(() => {
    return () => {
      if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
      if (mediaPulseTimerRef.current) window.clearTimeout(mediaPulseTimerRef.current);
      if (caretMeasureRafRef.current) window.cancelAnimationFrame(caretMeasureRafRef.current);
    };
  }, []);

  useEffect(() => {
    if (!recording) {
      setRecordSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setRecordSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [recording]);

  const measureCaret = () => {
    const ta = textareaRef.current;
    const mirror = mirrorRef.current;
    const marker = mirrorMarkerRef.current;
    if (!ta || !mirror || !marker) return null;
    const x = marker.offsetLeft - ta.scrollLeft;
    const y = marker.offsetTop - ta.scrollTop + 12;
    const clampedX = Math.max(12, Math.min(x, ta.clientWidth - 12));
    const clampedY = Math.max(12, Math.min(y, ta.clientHeight - 8));
    return { x: clampedX, y: clampedY };
  };

  const scheduleCaretSync = () => {
    if (caretMeasureRafRef.current !== null) return;
    caretMeasureRafRef.current = window.requestAnimationFrame(() => {
      caretMeasureRafRef.current = null;
      const coords = measureCaret();
      if (coords) setCaretPos(coords);
    });
  };

  const pulseMedia = (kind: 'image' | 'video' | 'audio' | 'file') => {
    setMediaPulse(kind);
    setWashKey((k) => k + 1);
    if (mediaPulseTimerRef.current) window.clearTimeout(mediaPulseTimerRef.current);
    mediaPulseTimerRef.current = window.setTimeout(() => setMediaPulse(null), 1500);
  };

  const pulseTyping = (triggerPulse = true) => {
    setIsTyping(true);
    if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    typingTimerRef.current = window.setTimeout(() => setIsTyping(false), 900);
    const idx = textareaRef.current?.selectionStart ?? text.length;
    setCaretIdx(idx);
    if (triggerPulse) {
      setTypeBeatParity((prev) => (prev === 0 ? 1 : 0));
    }
    scheduleCaretSync();
  };

  const handleFiles = async (
    fileList: FileList | File[] | null,
    expectedKind?: 'image' | 'video' | 'audio' | 'file'
  ) => {
    if (!fileList) return;
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const validation = validateIncomingFiles(files, attachments.length, { expectedKind });
    const noticeMsg = buildValidationMessage(validation);
    setErrorMsg(noticeMsg);

    if (validation.accepted.length === 0) return;

    const next: BlobRecord[] = [];
    for (const file of validation.accepted) {
      // F-03: files >4MB on the HTTP repo path become metadata-only records
      // (no base64 data_url); fileToBlobRecord registers the File so
      // HttpRepository.putBlob uploads the original bytes via /blobs/raw.
      const record = await fileToBlobRecord(file);
      next.push(record);
    }
    if (next.length > 0) {
      const last = next[next.length - 1];
      pulseMedia(classifyFileModality({ name: last.filename || '', type: last.mime_type }));
    }
    setAttachments((prev) => {
      const seen = new Set(prev.map((x) => x.blob_id));
      const merged = [...prev];
      for (const item of next) {
        if (!seen.has(item.blob_id)) {
          seen.add(item.blob_id);
          merged.push(item);
        }
      }
      return merged;
    });
    for (const item of next) {
      void runAttachmentPipeline(item);
    }
    textareaRef.current?.focus();
  };

  /**
   * 单个附件的可见流水线（P0-3，失败绝不静默）：
   * 上传（>4MB 原始字节通道带百分比）→ 已上传 → 解析正文 → 已解析 / 解析失败。
   * 解析失败保留下「未解析正文，AI 仅能读文件名」+ 重试（重调 `parseDoc`）。
   */
  const runAttachmentPipeline = async (item: BlobRecord) => {
    const blobId = item.blob_id;
    setAttachmentStatus((prev) =>
      withAttachmentState(prev, blobId, { status: 'uploading', progress: 0 })
    );
    try {
      const outcome = await repository.uploadBlobWithProgress(
        item,
        (written, total, percent) => {
          setAttachmentStatus((prev) =>
            withAttachmentState(prev, blobId, {
              status: 'uploading',
              progress: percent ?? uploadPercent(written, total),
            })
          );
        }
      );
      setAttachmentStatus((prev) =>
        withAttachmentState(prev, blobId, {
          status: 'uploaded',
          ...(outcome === 'inline' ? { message: '提交后随本轮一并落库' } : {}),
        })
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : '网络异常';
      // 服务端 413 / payload_too_large 归入「超限」，不混成通用的「解析失败」。
      const tooLarge = /413|payload_too_large|超过.*MB/i.test(message);
      setAttachmentStatus((prev) =>
        withAttachmentState(prev, blobId, {
          status: tooLarge ? 'too_large' : 'parse_failed',
          message: tooLarge ? ATTACHMENT_TOO_LARGE_LABEL : `上传失败：${message}`,
        })
      );
      return;
    }
    if (!isParseableDoc(item)) return;
    await parseAttachmentDocument(item);
  };

  /**
   * 解析正文（ADR-016）：成功记住正文供本轮 triage 注入；失败落到可见的
   * `parse_failed`（「未解析正文，AI 仅能读文件名」）并给出重试入口。
   */
  const parseAttachmentDocument = async (item: BlobRecord) => {
    const blobId = item.blob_id;
    setAttachmentStatus((prev) => withAttachmentState(prev, blobId, { status: 'parsing' }));
    try {
      const result = await parseDoc(blobId);
      if (result.ok) {
        if (result.text_markdown) rememberExtractedText(blobId, result.text_markdown);
        setAttachmentStatus((prev) => withAttachmentState(prev, blobId, { status: 'parsed' }));
        return;
      }
      setAttachmentStatus((prev) =>
        withAttachmentState(prev, blobId, stateFromParseFailure(result.reason, result.message))
      );
    } catch (err) {
      setAttachmentStatus((prev) =>
        withAttachmentState(prev, blobId, stateFromParseFailure(undefined, err instanceof Error ? err.message : undefined))
      );
    }
  };

  const retryAttachmentParse = (item: BlobRecord) => {
    void parseAttachmentDocument(item);
  };

  const handleDropPayload = async (
    e: React.DragEvent<HTMLElement>,
    expectedKind?: 'image' | 'video' | 'audio' | 'file'
  ) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current = 0;
    setDragKind(null);
    setButtonDropTarget(null);

    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length > 0) {
      await handleFiles(files, expectedKind);
      return;
    }

    // Fallback: dragging a URL or highlighted text snippet directly into the composer
    if (!expectedKind) {
      const droppedUri = e.dataTransfer.getData('text/uri-list')?.trim();
      const droppedText = e.dataTransfer.getData('text/plain')?.trim();
      const snippet = droppedUri || droppedText;
      if (snippet) {
        setErrorMsg(null);
        setText((prev) => (prev.trim() ? `${prev.trimEnd()}\n${snippet}` : snippet));
        pulseTyping(true);
        textareaRef.current?.focus();
      }
    }
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(e.clipboardData.files ?? []);
    if (files.length > 0) {
      await handleFiles(files);
    }
  };

  /**
   * 语音输入收尾：action 为 'send' 直接合入输入框，'cancel' 丢弃本次转写。
   */
  const finalizeVoiceInput = (action: 'send' | 'cancel') => {
    const finalText = liveTextRef.current.trim();
    liveStopRef.current = false;
    liveTextRef.current = '';
    baseTextRef.current = '';
    setLiveTranscript('');
    setTranscribing(false);
    if (action === 'cancel' || !finalText) {
      if (action === 'send') setErrorMsg('未识别到清晰语音，请重试。');
      return;
    }
    // 追加到既有输入内容之上，不覆盖用户已键入的文字。
    setText((prev) => (prev.trim() ? `${prev.trimEnd()}\n${finalText}` : finalText));
    pulseTyping();
    textareaRef.current?.focus();
  };

  /**
   * 实时转写：把当前累计的录音分片整体送 ASR（累计 webm 自带头部，可独立
   * 解码），全量文本直接拼进输入框（liveTranscript 是 baseText 之上的
   * 叠加段）。同一时刻只跑一个请求，新分片只排队。
   */
  const runLivePass = async () => {
    if (livePassBusyRef.current) {
      livePassQueuedRef.current = true;
      return;
    }
    const chunks = chunksRef.current;
    if (chunks.length === 0) {
      if (liveStopRef.current) finalizeVoiceInput('cancel');
      return;
    }
    livePassBusyRef.current = true;
    try {
      const blob = new Blob(chunks, { type: chunks[0]?.type || 'audio/webm' });
      const result = await streamTranscribeAudio(blob, (cumulative) => setLiveTranscript(cumulative));
      if (result.text.trim()) liveTextRef.current = result.text;
      setLiveTranscript(liveTextRef.current);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '实时转写失败。');
    } finally {
      livePassBusyRef.current = false;
      if (livePassQueuedRef.current) {
        livePassQueuedRef.current = false;
        void runLivePass();
      } else if (liveStopRef.current) {
        finalizeVoiceInput('send');
      }
    }
  };
  const startRecording = async (mode: 'attach' | 'transcribe') => {
    setErrorMsg(null);

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setErrorMsg(
        mode === 'transcribe'
          ? '当前浏览器不支持麦克风录音。'
          : '当前浏览器不支持麦克风录音；本地音频请通过“文件”上传。'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      if (mode === 'transcribe') {
        liveStopRef.current = false;
        liveTextRef.current = '';
        livePassQueuedRef.current = false;
        // 当前输入框内容作为底稿，实时转写文本叠加在其上展示。
        baseTextRef.current = text;
        setLiveTranscript('');
      }
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) {
          chunksRef.current.push(ev.data);
          if (mode === 'transcribe') void runLivePass();
        }
      };
      recorder.onstop = async () => {
        const audioBlob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        stream.getTracks().forEach((t) => t.stop());

        if (mode === 'transcribe') {
          // 停止后跑最后一次全量转写，完成后由 finalizeVoiceInput 收尾。
          if (chunksRef.current.length === 0) {
            finalizeVoiceInput('cancel');
          } else {
            void runLivePass();
          }
          return;
        }

        const data_url = await blobToDataUrl(audioBlob);
        const buf = await audioBlob.arrayBuffer();
        const digest = await sha256Hex(buf);
        const mimeType = audioBlob.type || 'audio/webm';
        const record: BlobRecord = {
          blob_id: `blob:sha256:${digest}`,
          mime_type: mimeType,
          size_bytes: audioBlob.size,
          filename: formatCaptureFilename('audio', pickAudioExtension(mimeType)),
          data_url,
          local_state: 'present',
          created_at: new Date().toISOString(),
        };
        setAttachments((prev) => [...prev, record]);
        pulseMedia('audio');
      };
      setRecordMode(mode);
      mediaRecorderRef.current = recorder;
      // 1s timeslice：转写模式下每个分片都会触发一次实时转写。
      recorder.start(1000);
      setRecording(true);
    } catch {
      setErrorMsg(
        mode === 'transcribe'
          ? '未获得麦克风权限。'
          : '未获得麦克风权限；本地音频请通过“文件”上传。'
      );
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && recording) {
      if (recordMode === 'transcribe') {
        liveStopRef.current = true;
      }
      mediaRecorderRef.current.stop();
      setRecording(false);
    }
  };

  const canSubmit =
    !submitting &&
    !recording &&
    !transcribing &&
    !attachmentBusy &&
    (text.trim().length > 0 ||
      attachments.some(
        (att) => attachmentStatus.get(att.blob_id)?.status !== 'uploading'
      ));

  const mentionFiltered = mentionCandidates && mentionQuery !== null
    ? mentionCandidates
        .filter((c) => !mentionQuery.trim() || (c.title || '').toLowerCase().includes(mentionQuery.trim().toLowerCase()))
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
        .slice(0, 6)
    : [];

  const insertMention = (obj: MentionCandidate) => {
    const ta = textareaRef.current;
    const caret = ta?.selectionStart ?? text.length;
    const before = text.slice(0, caret);
    const after = text.slice(caret);
    const replaced = before.replace(/@([^\s@]{0,40})$/, `${formatMention(obj)} `);
    setText(replaced + after);
    setMentionQuery(null);
    setMentionIndex(0);
    window.requestAnimationFrame(() => {
      ta?.focus();
      ta?.setSelectionRange(replaced.length, replaced.length);
    });
  };

  /**
   * @ 引用分两层（P0-10）：
   * - `mentionSegments`：**镜像层**只画与 textarea 逐字符对齐的纯文本高亮块（度量铁律 §4.5）；
   * - `mentionRefs`：composer 下方真实的「引用：@A ×」按钮条，键盘与读屏的移除入口。
   * 提交文本保持 `@标题 前缀` 不变，`parseObjectReferences` 链路无需改动。
   */
  const mentionSegments = useMemo(
    () => (mentionCandidates?.length ? splitMentionSegments(text, mentionCandidates) : []),
    [text, mentionCandidates]
  );
  const hasMentionSegments = mentionSegments.some((seg) => seg.kind === 'mention');
  // 语音转写实时叠加时 textarea 显示的是另一个字符串，镜像层映射不上，先关掉高亮。
  const liveTranscribing = recording && recordMode === 'transcribe';
  const showMentionLayer = hasMentionSegments && !liveTranscribing;
  /** 可移除的引用（同一对象被引用两次时逐块列出，按 start 定位删除）。 */
  const mentionRefs = useMemo(
    () => (liveTranscribing ? [] : mentionSegments.filter((seg) => seg.kind === 'mention')),
    [liveTranscribing, mentionSegments]
  );

  // textarea 内部滚动（超过 3 行的多行输入）时同步镜像层偏移；换行/换字导致
  // scrollTop 变化也跟着走，避免两个层错行。
  useEffect(() => {
    if (!showMentionLayer) {
      setMentionScrollTop((prev) => (prev === 0 ? prev : 0));
      return;
    }
    const ta = textareaRef.current;
    if (!ta) return;
    if (ta.scrollTop !== mentionScrollTop) setMentionScrollTop(ta.scrollTop);
  }, [showMentionLayer, text, mentionScrollTop]);

  /**
   * 快捷推荐 chip：只把模板写入输入框并聚焦（用户可继续编辑，不自动提交）。
   * 模板以「：」结尾时光标落在冒号后（= 文本末尾）。
   */
  const applySuggestion = (template: string) => {
    const next = applyComposerSuggestion(text, template);
    setText(next.text);
    setMentionQuery(null);
    if (errorMsg) setErrorMsg(null);
    pulseTyping(true);
    window.requestAnimationFrame(() => {
      const ta = textareaRef.current;
      ta?.focus();
      ta?.setSelectionRange(next.caret, next.caret);
    });
  };

  const removeMentionBlock = (segment: MentionSegment) => {
    const next = removeMentionSegment(text, segment);
    setText(next);
    setMentionQuery(null);
    const caret = Math.max(0, Math.min(segment.start, next.length));
    window.requestAnimationFrame(() => {
      const ta = textareaRef.current;
      ta?.focus();
      ta?.setSelectionRange(caret, caret);
    });
  };

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setErrorMsg(null);
    const modality = detectModality(text, attachments);
    await onSubmit({
      text: text.trim(),
      modality,
      blobs: attachments,
      localOnly: false,
      runTriage: autoTriage,
    });
    if (clearOnSubmit) setText('');
    setAttachments([]);
    setAttachmentStatus(new Map());
    setIsTyping(false);
    setCaretIdx(0);
    setCaretPos(null);
    setTypeBeatParity(null);
    setMentionQuery(null);
  };

  const formatTimer = (sec: number) => {
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
  };

  // ADR-019：视觉引擎未启用（或状态未知）时，图片附件全部预标「图片不可读」。
  const unreadableImageIds = useMemo(() => {
    if (visionAvailable !== false) return new Set<string>();
    return new Set(
      attachments
        .filter((att) => (att.mime_type ?? '').startsWith('image/'))
        .map((att) => att.blob_id)
    );
  }, [visionAvailable, attachments]);

  // 附件状态派生：容器 `aria-busy`、提交可用性、最终汇总播报文本（P0-3）。

  const shellState = dragKind
    ? DROP_KIND_META[dragKind].stateAttr
    : recording
      ? 'recording'
      : transcribing
        ? 'transcribing'
        : mediaPulse
          ? `media-${mediaPulse}`
          : isTyping
            ? 'typing'
            : 'active';

  // Feed smooth rotational velocity target (deg/sec) to the rAF marquee loop
  targetSpeedRef.current =
    shellState.startsWith('dragging') ||
    shellState === 'recording' ||
    shellState === 'transcribing' ||
    shellState.startsWith('media-')
      ? 140
      : shellState === 'typing'
        ? 76
        : shellState === 'active'
          ? 44
          : 20;

  // 手机「+」附件菜单：点外部 / Esc 关闭（不抢 textarea 焦点）。
  useEffect(() => {
    if (!addMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!addMenuRef.current?.contains(event.target as Node)) setAddMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAddMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [addMenuOpen]);

  return (
    <div
      className="sg-composer-stack flex flex-col"
    >
      {/* 快捷推荐 chips：紧贴输入框上沿、在输入框外部上方（不叠进输入框内部）。 */}
      {suggestions && suggestions.length > 0 && (
        <div
          data-composer-suggestions="true"
          role="group"
          aria-label="快捷指令推荐"
          className={`sg-composer-suggestions mb-1.5 flex flex-nowrap items-stretch gap-1.5 overflow-x-auto overflow-y-hidden rounded-xl border border-line/70 bg-surface-muted/35 px-1.5 py-1.5 no-scrollbar sm:px-2 ${
            isBottom ? 'sm:flex-nowrap sm:overflow-x-auto sm:overflow-y-hidden' : 'sm:flex-wrap sm:overflow-visible'
          }`}
        >
          {suggestions.map((item, idx) => {
            const visual = SUGGESTION_ICON_VISUAL[item.icon];
            const Icon = visual.icon;
            const primary = idx === 0;
            return (
              <button
                key={`${item.label}-${item.template}`}
                type="button"
                data-suggestion={item.label}
                data-suggestion-template={item.template}
                data-suggestion-primary={primary ? 'true' : 'false'}
                disabled={submitting || recording || transcribing}
                title={`填入：${item.template}`}
                onMouseDown={(e) => {
                  // 不让按钮抢走 textarea 的焦点 / 选区
                  e.preventDefault();
                }}
                onClick={() => applySuggestion(item.template)}
                className={`inline-flex min-h-9 shrink-0 items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left transition-all disabled:opacity-45 disabled:cursor-not-allowed ${
                  primary
                    ? 'border-accent/45 bg-accent-soft/70 text-ink hover:border-accent hover:bg-accent-soft'
                    : 'border-line bg-surface text-ink-secondary hover:-translate-y-px hover:border-accent/50 hover:bg-accent-soft hover:text-accent'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border ${visual.tint}`}
                >
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <span className="text-meta font-medium leading-4 sm:max-w-[260px] sm:whitespace-normal">
                  {item.sentence}
                </span>
              </button>
            );
          })}
        </div>
      )}
      <div
        ref={shellRef}
        className="sg-composer-shell"
        data-variant={variant}
        data-state={shellState}
        onDragEnter={(e) => {
        e.preventDefault();
        dragCounterRef.current += 1;
        const preview = detectDragPreview(e.dataTransfer.items, e.dataTransfer.types);
        if (preview) setDragKind(preview);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        const preview = detectDragPreview(e.dataTransfer.items, e.dataTransfer.types);
        if (preview && preview !== dragKind) setDragKind(preview);
      }}
      onDragLeave={(e) => {
        dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
        if (dragCounterRef.current === 0 || !e.currentTarget.contains(e.relatedTarget as Node)) {
          dragCounterRef.current = 0;
          setDragKind(null);
          setButtonDropTarget(null);
        }
      }}
      onDrop={(e) => {
        void handleDropPayload(e);
      }}
    >
      {mentionCandidates && mentionQuery !== null && (
        <ObjectMentionPopover
          query={mentionQuery}
          candidates={mentionCandidates}
          activeIndex={mentionIndex}
          onPick={insertMention}
          hintId={mentionHintId}
        />
      )}
      <div
        className="sg-composer-card"
        onMouseDown={(e) => {
          // Clicking anywhere on the empty blurred aurora focuses the input seamlessly
          if (e.target === e.currentTarget) {
            e.preventDefault();
            textareaRef.current?.focus();
          }
        }}
      >
        {/* Full-area subtle modality wash background + origin wake ripple/sweep (clipped cleanly to card radius) */}
        <div className="sg-composer-bg" aria-hidden="true">
          <div className="sg-aurora-orb sg-aurora-orb--a" />
          <div className="sg-aurora-orb sg-aurora-orb--b" />
          {washKey > 0 && <div key={washKey} className="sg-media-wash" />}
        </div>

        {/* Format-aware translucent drop overlay */}
        {dragKind && (
          <div className="sg-drop-stage absolute inset-0 z-30 flex flex-col items-center justify-center gap-1.5 rounded-[12px] px-4 text-center pointer-events-none">
            <span className="sg-drop-icon-float">
              {dragKind === 'image' ? (
                <ImageIcon className="w-6 h-6" aria-hidden="true" />
              ) : dragKind === 'video' ? (
                <Video className="w-6 h-6" aria-hidden="true" />
              ) : dragKind === 'audio' ? (
                <AudioLines className="w-6 h-6" aria-hidden="true" />
              ) : dragKind === 'mixed' ? (
                <Layers className="w-6 h-6" aria-hidden="true" />
              ) : dragKind === 'link' ? (
                <Link2 className="w-6 h-6" aria-hidden="true" />
              ) : (
                <FileText className="w-6 h-6" aria-hidden="true" />
              )}
            </span>
            <span className="text-title font-medium">{DROP_KIND_META[dragKind].label}</span>
            <span className="text-meta opacity-75">{DROP_KIND_META[dragKind].hint}</span>
          </div>
        )}

        <div className="sg-composer-content">

        {/* Single unified local-file input (images, videos, recordings/audio, office documents) */}
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={SUPPORTED_FILE_ACCEPT}
          className="hidden"
          onChange={(e) => {
            void handleFiles(e.target.files);
            e.target.value = '';
          }}
        />

        {/* Mixed attachment previews：每个附件一行可见状态（P0-3） */}
        {attachments.length > 0 && (
          <div
            data-attachment-strip
            aria-busy={attachmentBusy}
            className="flex flex-wrap gap-2.5 px-4 sm:px-5 pt-4"
          >
            {attachments.map((att) => {
              const kind = getAttachmentKind(att.mime_type);
              const state = attachmentStatus.get(att.blob_id);
              const described = describeAttachmentState(state);
              return (
                <div
                  key={att.blob_id}
                  data-attachment-tile={att.blob_id}
                  data-attachment-status={state?.status ?? 'pending'}
                  className="sg-media-tile relative group rounded-lg border border-line bg-canvas overflow-hidden flex flex-col"
                >
                  {kind === 'image' && att.data_url ? (
                    <img
                      src={att.data_url}
                      alt={att.filename || '图片'}
                      className="h-20 w-20 object-cover block"
                    />
                  ) : kind === 'video' && att.data_url ? (
                    <video
                      src={att.data_url}
                      muted
                      className="h-20 w-28 object-cover block bg-black"
                    />
                  ) : kind === 'audio' && att.data_url ? (
                    <div className="flex items-center gap-2 px-3 py-2.5 pr-8 max-w-[240px]">
                      <AudioLines className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                      <div className="min-w-0">
                        <p className="text-meta font-medium text-ink truncate">
                          {att.filename || '音频'}
                        </p>
                        <audio controls src={att.data_url} className="h-7 w-40 mt-1" />
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 px-3 py-2.5 pr-8 max-w-[220px]">
                      <FileText className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
                      <div className="min-w-0">
                        <p className="text-meta font-medium text-ink truncate">
                          {att.filename || '文件'}
                        </p>
                        <p className="text-meta text-ink-muted tabular-nums">
                          {formatBytes(att.size_bytes)}
                        </p>
                        {isParseableDoc(att) && (
                          <button
                            type="button"
                            onClick={() => setPreviewBlob(att)}
                            className="text-meta text-accent hover:underline"
                          >
                            在线阅读
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* 逐文件状态行：上传百分比 / 解析中 / 失败徽标 / 不可读 / 超限。 */}
                  {described && (
                    <div
                      data-attachment-status-line
                      className={`flex flex-wrap items-center gap-1.5 border-t border-line px-2 py-1 text-meta leading-tight ${
                        described.tone === 'failed'
                          ? 'text-red-600 dark:text-red-400 bg-red-50/60 dark:bg-red-950/30'
                          : described.tone === 'degraded'
                            ? 'text-amber-700 dark:text-amber-300 bg-amber-50/60 dark:bg-amber-950/30'
                            : described.tone === 'pending'
                              ? 'text-ink-secondary'
                              : 'text-ink-muted'
                      }`}
                    >
                      {described.pending && (
                        <Loader2 className="w-3 h-3 shrink-0 animate-spin" aria-hidden="true" />
                      )}
                      <span>{described.label}</span>
                      {described.retryable && (
                        <button
                          type="button"
                          data-attachment-retry={att.blob_id}
                          onClick={() => retryAttachmentParse(att)}
                          className="font-medium text-accent hover:underline"
                        >
                          重试
                        </button>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    aria-label={`移除 ${att.filename || '附件'}`}
                    onClick={() => {
                      setAttachments((prev) =>
                        prev.filter((item) => item.blob_id !== att.blob_id)
                      );
                      setAttachmentStatus((prev) => withoutAttachmentState(prev, att.blob_id));
                    }}
                    className="absolute z-10 right-1.5 top-1.5 rounded-full bg-ink/75 p-1 text-surface hover:bg-ink transition-colors"
                  >
                    <X className="w-3 h-3" />
                  </button>
                  {/* ADR-019：当前引擎不支持视觉 → 事先标出「图片不可读」，避免期待落空。 */}
                  {kind === 'image' && unreadableImageIds.has(att.blob_id) && (
                    <span
                      data-attachment-unreadable="true"
                      title={IMAGE_UNREADABLE_LABEL}
                      className="absolute inset-x-0 bottom-0 z-10 bg-ink/80 px-1 py-0.5 text-meta leading-tight text-surface text-center"
                    >
                      {IMAGE_UNREADABLE_LABEL}
                    </span>
                  )}
                </div>
              );
            })}
            {/* 状态汇总：中间态不预先播报，全部结束后只播报一次。 */}
            <p
              role="status"
              aria-live="polite"
              data-attachment-summary
              className={`basis-full text-meta leading-tight ${attachmentSummary ? 'text-ink-muted' : 'sr-only'}`}
            >
              {attachmentSummary ?? ''}
            </p>
          </div>
        )}

        {/* Minimal text input with calm crossfade idle prompt + real caret spotlight & keystroke ripple */}
        <div
          className={`sg-reveal-input relative overflow-hidden ${
            isBottom ? 'px-3 sm:px-5 pt-1.5 pb-0.5 sm:pt-2 sm:pb-1' : 'px-5 sm:px-6 pt-5 pb-2.5'
          }`}
        >
          <label htmlFor={inputId} className="sr-only">
            输入内容
          </label>

          {/* Minimalist GPU-composited caret halo & single-node keybeat pulse (zero per-keystroke DOM churn) */}
          {focused && caretPos && !isBottom && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-5 sm:left-6 right-5 sm:right-6 top-5 bottom-2.5 overflow-hidden"
            >
              <div
                className="sg-caret-anchor"
                data-typing={isTyping ? 'true' : 'false'}
                style={{
                  transform: `translate3d(${caretPos.x}px, ${caretPos.y}px, 0)`,
                }}
              >
                <div className="sg-caret-spotlight" />
                {typeBeatParity !== null && (
                  <span
                    className={`sg-type-pulse ${
                      typeBeatParity === 0 ? 'sg-type-pulse--a' : 'sg-type-pulse--b'
                    }`}
                  />
                )}
              </div>
            </div>
          )}

          {/* Hidden mirror used strictly to measure the real caret coordinate without breaking Chinese IME */}
          {!isBottom && (
            <div
              ref={mirrorRef}
              aria-hidden="true"
              className="pointer-events-none invisible absolute left-5 sm:left-6 right-5 sm:right-6 top-5 text-strong leading-relaxed whitespace-pre-wrap break-words font-sans"
            >
              {text.slice(0, caretIdx)}
              <span ref={mirrorMarkerRef}>{'\u200b'}</span>
            </div>
          )}

          {showAnimatedHint && (
            <div
              aria-hidden="true"
              className="pointer-events-none select-none absolute left-5 sm:left-6 right-5 sm:right-6 top-5 text-strong leading-relaxed text-ink-secondary/85 truncate"
            >
              <span key={hintIdx} className="inline-block sg-hint-crossfade">
                {IDLE_PROMPTS[hintIdx]}
              </span>
            </div>
          )}

          {/* 输入区：textarea 与高亮镜像层共用这个 relative 容器，两者 padding/字号/
              行高完全一致，镜像层只负责给 `@标题 前缀` 整块铺上 accent-soft 底色。
              这是 @ 引用的唯一呈现（没有额外的 chip 条）；整块自带 × 可一次性移除。
              textarea 超过 3 行后内部滚动，镜像层必须跟随同一个 scrollTop，
              否则多行时会与 textarea 错行。 */}
          <div className="relative z-10">
            {showMentionLayer && (
              <div
                aria-hidden="true"
                data-mention-layer="true"
                className={`sg-mention-layer absolute inset-0 z-20 overflow-hidden text-ink leading-relaxed whitespace-pre-wrap break-words font-sans ${
                  isBottom ? 'py-0.5 sm:py-1 text-strong sm:text-title' : 'text-strong'
                }`}
              >
                {/* 内层随 textarea 的 scrollTop 平移；外层只负责裁剪到 textarea 同高。 */}
                <div className="sg-mention-layer-inner" style={{ transform: `translateY(${-mentionScrollTop}px)` }}>
                {mentionSegments.map((seg, i) =>
                  seg.kind === 'mention' ? (
                    <MentionMirrorToken key={`${i}-${seg.start}`} segment={seg} />
                  ) : (
                    <span key={i}>{seg.text}</span>
                  )
                )}
                </div>
              </div>
            )}

            <textarea
            ref={textareaRef}
            id={inputId}
            rows={isBottom ? 1 : 3}
            enterKeyHint={isBottom ? 'send' : 'enter'}
            aria-describedby={mentionQuery !== null ? mentionHintId : undefined}
            value={
              recording && recordMode === 'transcribe'
                ? [baseTextRef.current, liveTranscript].filter(Boolean).join('\n')
                : text
            }
            onFocus={() => {
              setFocused(true);
              setCaretIdx(textareaRef.current?.selectionStart ?? text.length);
              scheduleCaretSync();
            }}
            onBlur={() => {
              setFocused(false);
              setMentionQuery(null);
            }}
            onPaste={handlePaste}
            onCompositionStart={() => {
              isComposingRef.current = true;
            }}
            onCompositionEnd={() => {
              isComposingRef.current = false;
              pulseTyping(true);
            }}
            onSelect={() => {
              if (!focused) return;
              setCaretIdx(textareaRef.current?.selectionStart ?? text.length);
              scheduleCaretSync();
            }}
            onScroll={() => {
              if (textareaRef.current) setMentionScrollTop(textareaRef.current.scrollTop);
              if (!focused) return;
              scheduleCaretSync();
            }}
            onChange={(e) => {
              if (recording && recordMode === 'transcribe') {
                // 语音输入中：输入框内容由实时转写驱动，不接受手工编辑，避免覆盖叠加段。
                return;
              }
              setText(e.target.value);
              pulseTyping(!isComposingRef.current);
              const before = e.target.value.slice(0, e.target.selectionStart ?? e.target.value.length);
              const mentionMatch = /@([^\s@]{0,40})$/.exec(before);
              setMentionQuery(mentionMatch ? mentionMatch[1] : null);
              setMentionIndex(0);
              if (errorMsg) setErrorMsg(null);
            }}
            onKeyDown={(e) => {
              if (mentionQuery !== null && mentionFiltered.length > 0) {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setMentionIndex((i) => (i + 1) % mentionFiltered.length);
                  return;
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setMentionIndex((i) => (i - 1 + mentionFiltered.length) % mentionFiltered.length);
                  return;
                }
                if (e.key === 'Enter' || e.key === 'Tab') {
                  e.preventDefault();
                  insertMention(mentionFiltered[mentionIndex] ?? mentionFiltered[0]!);
                  return;
                }
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setMentionQuery(null);
                  return;
                }
              } else if (e.key === 'Escape' && mentionQuery !== null) {
                e.preventDefault();
                setMentionQuery(null);
                return;
              }
              if (e.key !== 'Enter') return;
              const action = resolveComposerEnterAction({
                isBottom,
                canSubmit,
                metaKey: e.metaKey,
                ctrlKey: e.ctrlKey,
                altKey: e.altKey,
                shiftKey: e.shiftKey,
                // IME 合成期：nativeEvent.isComposing / keyCode 229 / onCompositionStart 缓存三信号。
                composing: e.nativeEvent.isComposing || e.keyCode === 229 || isComposingRef.current,
              });
              if (action === 'submit') {
                e.preventDefault();
                void handleSubmit();
              }
            }}
            placeholder={showAnimatedHint ? '' : placeholder}
            className={`sg-composer-textarea relative z-10 w-full resize-none overflow-y-auto bg-transparent leading-relaxed placeholder:text-ink-muted focus:outline-none ${
              isBottom ? 'py-0.5 sm:py-1 text-strong sm:text-title' : 'text-strong'
            } ${showMentionLayer ? 'sg-mention-textarea' : 'text-ink'}`}
          />
          </div>

          {/* Subtle glowing typing wave beam along the bottom edge of the text area */}
          <div className="sg-typing-beam" aria-hidden="true" />
        </div>

        {/* 引用按钮条（P0-10）：真实 `<button>`，Tab 可达、Enter 删除；
            镜像层保持 aria-hidden 纯文本度量不动（§4.5）。 */}
        {mentionRefs.length > 0 && (
          <MentionReferenceBar
            segments={mentionRefs}
            onRemove={removeMentionBlock}
            className={`px-4 sm:px-5 pb-1 ${isBottom ? 'pt-0' : 'pt-0'}`}
          />
        )}

        {errorMsg && (
          <p className="px-4 sm:px-5 pb-2 text-meta text-red-600 dark:text-red-400" role="alert">
            {errorMsg}
          </p>
        )}

        {/* Clean single-row modality & submit toolbar (fitted cleanly for 390px mobile) */}
        <div
          className={`sg-reveal-toolbar flex min-w-0 items-center justify-between gap-1 px-1.5 sm:px-3.5 ${
            isBottom ? 'pb-1 sm:pb-1.5 pt-0' : 'pb-1.5 sm:pb-3 pt-0.5 sm:pt-1'
          }`}
          onMouseDown={(e) => {
            // Keep textarea focus intact across toolbar clicks so the idle overlay never intercepts mouseup
            if (e.target !== e.currentTarget || focused) {
              e.preventDefault();
            }
          }}
        >
          <div className="sg-reveal-toolbar-row flex flex-1 min-w-0 items-center gap-0.5 overflow-x-auto no-scrollbar sm:flex-none sm:gap-1 sm:overflow-visible">
            {scopeControl && (
              <div className="flex items-center shrink-0">{scopeControl}</div>
            )}
            {/* 手机端：拍摄 / 音频 / 文件收进一个 44×44「+」菜单，工具栏保持单行不挤压输入框。 */}
            <div ref={addMenuRef} className="relative shrink-0 md:hidden">
              {recording && recordMode === 'attach' ? (
                <button
                  type="button"
                  onClick={stopRecording}
                  aria-label="停止录音"
                  title="点击停止并添加录音"
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-red-600 px-2.5 py-2 text-meta font-medium text-white hover:bg-red-700 transition-colors whitespace-nowrap tabular-nums"
                >
                  <MiniWaveform />
                  <span>{formatTimer(recordSeconds)}</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    data-mobile-add
                    aria-label="添加附件"
                    title="添加附件"
                    aria-haspopup="menu"
                    aria-expanded={addMenuOpen}
                    aria-controls={addMenuId}
                    disabled={transcribing}
                    onClick={() => setAddMenuOpen((open) => !open)}
                    className="sg-composer-icon-btn inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-ink-secondary hover:bg-surface-muted hover:text-ink disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
                  >
                    <Plus className="h-5 w-5" aria-hidden="true" />
                  </button>
                  {addMenuOpen && (
                    <div
                      id={addMenuId}
                      data-mobile-add-menu
                      role="menu"
                      aria-label="添加附件"
                      className="absolute bottom-full left-0 z-50 mb-2 w-44 rounded-lg border border-line bg-surface p-1"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        data-mobile-add-item="camera"
                        disabled={recording || transcribing}
                        onClick={() => {
                          setAddMenuOpen(false);
                          setCameraModal({ open: true, mode: 'photo' });
                        }}
                        className="flex min-h-11 w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-body font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
                      >
                        <Camera className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>拍摄</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        data-mobile-add-item="audio"
                        disabled={recording || transcribing}
                        onClick={() => {
                          setAddMenuOpen(false);
                          void startRecording('attach');
                        }}
                        className="flex min-h-11 w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-body font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
                      >
                        <AudioLines className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>音频</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        data-mobile-add-item="file"
                        onClick={() => {
                          setAddMenuOpen(false);
                          fileInputRef.current?.click();
                        }}
                        className="flex min-h-11 w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-body font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors"
                      >
                        <Paperclip className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>文件</span>
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
            {/* 1. 拍摄: 仅用于实时拍照与拍视频 */}
            <button
              type="button"
              disabled={recording || transcribing}
              onClick={() => setCameraModal({ open: true, mode: 'photo' })}
              title="拍照或拍视频"
              className="hidden md:inline-flex min-h-11 sm:min-h-7 items-center gap-1 rounded-md px-1.5 py-1 text-meta font-medium text-ink-muted hover:bg-surface-muted hover:text-ink disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
            >
              <Camera className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>拍摄</span>
            </button>

            {/* 2. 音频: 点击直接实时录音 */}
            {recording && recordMode === 'attach' ? (
              <button
                type="button"
                onClick={stopRecording}
                aria-label="停止录音"
                title="点击停止并添加录音"
                className="hidden md:inline-flex min-h-11 sm:min-h-7 items-center gap-1 rounded-md bg-red-600 px-2 py-1 text-meta font-medium text-white hover:bg-red-700 transition-colors whitespace-nowrap shrink-0 tabular-nums"
              >
                <MiniWaveform />
                <span>{formatTimer(recordSeconds)}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={recording || transcribing}
                onClick={() => void startRecording('attach')}
                title="点击开始录音"
                className="hidden md:inline-flex min-h-11 sm:min-h-7 items-center gap-1 rounded-md px-1.5 py-1 text-meta font-medium text-ink-muted hover:bg-surface-muted hover:text-ink disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
              >
                <AudioLines className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>音频</span>
              </button>
            )}

            {/* 3. 文件: 所有本地图片、视频、录音及办公文档统一由此上传 */}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setButtonDropTarget('file');
              }}
              onDragLeave={() => setButtonDropTarget((cur) => (cur === 'file' ? null : cur))}
              onDrop={(e) => void handleDropPayload(e, 'file')}
              title="上传图片、视频、录音、办公文档"
              className={`hidden md:inline-flex min-h-11 sm:min-h-7 items-center gap-1 rounded-md px-1.5 py-1 text-meta font-medium transition-colors whitespace-nowrap shrink-0 ${
                buttonDropTarget === 'file'
                  ? 'bg-accent-soft text-accent'
                  : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
              }`}
            >
              <Paperclip className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>文件</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {submitting && (
              <span
                role="status"
                className="text-meta text-ink-muted whitespace-nowrap select-none pr-0.5"
              >
                {autoTriage ? '正在整理…' : '正在保存…'}
              </span>
            )}

            {recording && recordMode === 'transcribe' ? (
              <button
                type="button"
                onClick={stopRecording}
                aria-label="停止并转文字"
                title="停止并转文字"
                className="inline-flex h-11 sm:h-9 items-center gap-1.5 rounded-xl bg-red-600 px-2.5 text-meta font-medium text-white hover:bg-red-700 transition-colors shrink-0 tabular-nums"
              >
                <Square className="w-2.5 h-2.5 fill-current" aria-hidden="true" />
                <MiniWaveform />
              </button>
            ) : (
              <button
                type="button"
                disabled={submitting || recording || transcribing}
                onClick={() => void startRecording('transcribe')}
                aria-label={transcribing ? '正在转文字' : '语音转文字'}
                title={transcribing ? '正在转文字…' : '语音转文字'}
                className="sg-composer-icon-btn inline-flex h-11 w-11 sm:h-9 sm:w-9 items-center justify-center rounded-xl text-ink-secondary hover:bg-surface-muted hover:text-ink disabled:opacity-45 disabled:cursor-not-allowed transition-colors shrink-0"
              >
                {transcribing ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Mic className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            )}

            <button
              type="button"
              disabled={!canSubmit}
              onClick={() => void handleSubmit()}
              aria-label={submitting ? '正在保存' : '发送'}
              aria-busy={submitting}
              className="sg-composer-icon-btn inline-flex h-11 w-11 sm:h-9 sm:w-9 items-center justify-center rounded-xl bg-accent text-white dark:text-slate-950 hover:bg-accent-hover disabled:opacity-35 disabled:cursor-not-allowed transition-colors shrink-0"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <ArrowUp className="w-4 h-4 stroke-[2.25]" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
        </div>
      </div>

      <CameraCaptureModal
        open={cameraModal.open}
        initialMode={cameraModal.mode}
        onClose={() => {
          textareaRef.current?.focus();
          setCameraModal((prev) => ({ ...prev, open: false }));
        }}
        onCapture={(record, kind) => {
          setErrorMsg(null);
          setAttachments((prev) => [...prev, record]);
          pulseMedia(kind);
          textareaRef.current?.focus();
        }}
      />
      </div>
      {previewBlob && (
        <DocPreviewModal blob={previewBlob} onClose={() => setPreviewBlob(null)} />
      )}
    </div>
  );
}
