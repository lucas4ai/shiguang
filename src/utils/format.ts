import { getSpec, SPEC_URNS, type ExportBundle, type ShiguangObject } from '@shiguang/core';

export const SPEC_LABELS: Record<string, string> = {
  [SPEC_URNS.TODO]: '待办',
  [SPEC_URNS.NOTE]: '笔记',
  [SPEC_URNS.MEDIA]: '视觉',
  [SPEC_URNS.IDEA]: '灵感',
  [SPEC_URNS.TASK]: '任务',
  [SPEC_URNS.CLIP]: '剪藏',
  [SPEC_URNS.BILL]: '账单',
  [SPEC_URNS.EVENT]: '日程',
  [SPEC_URNS.CONTACT]: '联系人',
};

export function getSpecLabel(specUrn: string): string {
  return SPEC_LABELS[specUrn] ?? getSpec(specUrn)?.title ?? '扩展对象';
}

export const TODO_STATUS_LABELS: Record<string, string> = {
  open: '未开始',
  in_progress: '进行中',
  done: '已完成',
  cancelled: '已取消',
};

export const NOTE_STATUS_LABELS: Record<string, string> = {
  draft: '草稿',
  writing: '撰写中',
  done: '已定稿',
  archived: '已归档',
};

/** Item 88：三档优先级（高 / 中 / 低），默认中档；旧值由 normalizeTodoPriority 映射。 */
export const PRIORITY_LABELS: Record<string, string> = {
  high: '高',
  medium: '中',
  low: '低',
};

export const MATURITY_LABELS: Record<string, string> = {
  spark: '火花',
  growing: '孵化中',
  ready: '可立项',
  archived: '已归档',
};

export const TASK_STATE_LABELS: Record<string, string> = {
  queued: '排队中',
  awaiting_approval: '待授权',
  running: '执行中',
  completed: '已完成',
  failed: '失败',
};

export const MEDIA_KIND_LABELS: Record<string, string> = {
  whiteboard: '白板',
  receipt: '票据',
  photo: '照片',
  audio: '音频',
  video: '视频',
  document: '文档',
};

export const MODALITY_LABELS: Record<string, string> = {
  text: '文本',
  voice: '语音',
  image: '图片',
  video: '视频',
  file: '文件',
  url: '链接',
  mixed: '混合',
};

export const RUN_STATUS_LABELS: Record<string, string> = {
  pending: '等待中',
  running: '运行中',
  succeeded: '已完成',
  failed: '失败',
};

export const PERMISSION_LABELS: Record<string, string> = {
  local_read: '本地读取',
  local_write: '本地写入',
  network: '网络请求',
  exec: '受控执行',
};

export const BILL_STATUS_LABELS: Record<string, string> = {
  unpaid: '未支付',
  paid: '已支付',
  overdue: '已逾期',
  cancelled: '已取消',
};

export const BILLING_CYCLE_LABELS: Record<string, string> = {
  one_time: '一次性',
  monthly: '每月',
  quarterly: '每季度',
  yearly: '每年',
};

export const EVENT_STATUS_LABELS: Record<string, string> = {
  scheduled: '已安排',
  in_progress: '进行中',
  done: '已完成',
  cancelled: '已取消',
};

export const CONTACT_STATUS_LABELS: Record<string, string> = {
  active: '活跃',
  archived: '已归档',
};

/**
 * 短日期格式化的唯一实现（Intl.DateTimeFormat，P2-7）：
 * 各处（检索筛选面 / 列表时间标签）都走 `Intl`，不再手写 padStart 拼接，
 * 保证 `MM-DD` 只有一份口径。格式器在模块级只建一次。
 */
const MONTH_DAY_FORMATTER = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit',
  day: '2-digit',
});

const HOUR_MINUTE_FORMATTER = new Intl.DateTimeFormat('zh-CN', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/** `MM-DD`（月/日两位、用 `-` 连接，稳定不随 locale 变成 `03/05`）。 */
export function formatMonthDay(date: Date): string {
  const parts = MONTH_DAY_FORMATTER.formatToParts(date);
  const month = parts.find((part) => part.type === 'month')?.value ?? '';
  const day = parts.find((part) => part.type === 'day')?.value ?? '';
  return `${month}-${day}`;
}

/** `HH:mm`（24 小时制，零填充）。 */
export function formatHourMinute(date: Date): string {
  return HOUR_MINUTE_FORMATTER.format(date);
}

export function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  const clock = formatHourMinute(date);
  if (sameDay) return `今天 ${clock}`;
  return `${formatMonthDay(date)} ${clock}`;
}

/**
 * Formats a Date as ISO 8601 using the browser's current local timezone offset
 * (e.g. "2026-12-23T20:00:00+08:00") rather than converting to UTC ("Z").
 */
export function formatLocalIsoString(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const offsetMinutes = -date.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMinutes);
  const offset = `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}${offset}`;
}

export interface DueMeta {
  text: string;
  overdue: boolean;
  soon: boolean;
}

/**
 * Formats a todo due timestamp as relative copy (今天 / 明天 / 已逾期 N 天)
 * while flagging overdue and imminently-due items for highlighting.
 */
export function formatDueMeta(iso: string, now: Date = new Date()): DueMeta | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  const hhmm = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const diffMs = date.getTime() - now.getTime();
  if (diffMs < 0) {
    const abs = -diffMs;
    let text: string;
    if (abs < 3600 * 1000) text = `已逾期 ${Math.max(1, Math.round(abs / 60000))} 分钟`;
    else if (abs < 24 * 3600 * 1000) text = `已逾期 ${Math.round(abs / (3600 * 1000))} 小时`;
    else text = `已逾期 ${Math.max(1, Math.floor(abs / (24 * 3600 * 1000)))} 天`;
    return { text, overdue: true, soon: false };
  }
  const dayMs = 24 * 3600 * 1000;
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDue = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const dayDiff = Math.round((startOfDue - startOfToday) / dayMs);
  if (dayDiff === 0) {
    return { text: `今天 ${hhmm}`, overdue: false, soon: diffMs <= 3 * 3600 * 1000 };
  }
  if (dayDiff === 1) return { text: `明天 ${hhmm}`, overdue: false, soon: false };
  if (dayDiff === 2) return { text: `后天 ${hhmm}`, overdue: false, soon: false };
  if (dayDiff > 1 && dayDiff <= 7) return { text: `${dayDiff} 天后`, overdue: false, soon: false };
  const m = pad(date.getMonth() + 1);
  const d = pad(date.getDate());
  const dateLabel =
    date.getFullYear() === now.getFullYear() ? `${m}-${d} ${hhmm}` : `${date.getFullYear()}-${m}-${d}`;
  return { text: dateLabel, overdue: false, soon: false };
}

export function formatFullTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${Math.max(0, bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function getObjectTitle(obj: ShiguangObject): string {
  const t = obj.payload?.title;
  if (typeof t === 'string' && t.trim()) return t.trim();
  const name = obj.payload?.name;
  if (typeof name === 'string' && name.trim()) return name.trim();
  return obj.spec_urn;
}

export function objectToMarkdown(obj: ShiguangObject): string {
  const lines: string[] = [
    '---',
    `object_id: ${obj.object_id}`,
    `spec_urn: ${obj.spec_urn}`,
    `schema_version: ${obj.schema_version}`,
    `version_hlc: ${obj.version_hlc}`,
    `tags: [${obj.tags.join(', ')}]`,
    `updated_at: ${obj.updated_at}`,
    '---',
    '',
    `# ${getObjectTitle(obj)}`,
    '',
  ];

  const p = obj.payload;
  if (typeof p.summary === 'string' && p.summary) {
    lines.push(`> ${p.summary}`, '');
  }
  if (typeof p.content === 'string' && p.content) {
    lines.push(obj.spec_urn === SPEC_URNS.TASK ? `目标：${p.content}` : p.content, '');
  } else if (typeof p.notes === 'string' && p.notes) {
    lines.push(p.notes, '');
  } else if (typeof p.caption === 'string' && p.caption) {
    lines.push(p.caption, '');
  }

  if (typeof p.ocr_text === 'string' && p.ocr_text) {
    lines.push('## 识别文本（OCR）', '', p.ocr_text, '');
  }

  if (Array.isArray(p.key_points) && p.key_points.length > 0) {
    const heading = obj.spec_urn === SPEC_URNS.CLIP ? '高亮摘录' : '关键要点';
    lines.push(`## ${heading}`, '', ...p.key_points.map((point) => `- ${String(point)}`), '');
  }

  if (Array.isArray(p.subtasks) && p.subtasks.length > 0) {
    lines.push('## 子任务', '');
    for (const s of p.subtasks) {
      if (s && typeof s === 'object') {
        const item = s as { text?: string; done?: boolean };
        lines.push(`- [${item.done ? 'x' : ' '}] ${item.text ?? ''}`);
      }
    }
    lines.push('');
  }

  if (typeof p.source_url === 'string' && p.source_url) {
    lines.push(`来源链接：${p.source_url}`, '');
  }

  return lines.join('\n');
}

export function bundleToMarkdownArchive(bundle: ExportBundle): string {
  const header = [
    '# 拾光 Shiguang 数据导出归档',
    '',
    `- 导出时间：${bundle.exported_at}`,
    `- 设备标识：${bundle.device_id}`,
    `- 对象数量：${bundle.objects.length}`,
    `- 原始输入：${bundle.raw_entries.length}`,
    `- 同步操作日志：${bundle.sync_ops.length}`,
    '',
    '---',
    '',
  ].join('\n');

  const body = bundle.objects
    .filter((o) => !o.deleted_at)
    .map((obj) => objectToMarkdown(obj))
    .join('\n\n---\n\n');

  return header + body;
}

export function triggerFileDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
