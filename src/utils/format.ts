import { getSpec, SPEC_URNS, type ExportBundle, type ShiguangObject } from '@shiguang/core';

export const SPEC_LABELS: Record<string, string> = {
  [SPEC_URNS.TODO]: '待办',
  [SPEC_URNS.NOTE]: '笔记',
  [SPEC_URNS.MEDIA]: '视觉',
  [SPEC_URNS.IDEA]: '灵感',
  [SPEC_URNS.TASK]: '任务',
  [SPEC_URNS.CLIP]: '剪藏',
};

export function getSpecLabel(specUrn: string): string {
  return SPEC_LABELS[specUrn] ?? getSpec(specUrn)?.title ?? '扩展对象';
}

export const TODO_STATUS_LABELS: Record<string, string> = {
  open: '待处理',
  in_progress: '进行中',
  done: '已完成',
  cancelled: '已取消',
};

export const PRIORITY_LABELS: Record<string, string> = {
  low: '低',
  normal: '常规',
  high: '高',
  urgent: '紧急',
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

export function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  if (sameDay) return `今天 ${hh}:${mm}`;
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${m}-${d} ${hh}:${mm}`;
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
  if (typeof p.body_md === 'string' && p.body_md) {
    lines.push(p.body_md, '');
  } else if (typeof p.body === 'string' && p.body) {
    lines.push(p.body, '');
  } else if (typeof p.snapshot_md === 'string' && p.snapshot_md) {
    lines.push(p.snapshot_md, '');
  } else if (typeof p.notes === 'string' && p.notes) {
    lines.push(p.notes, '');
  } else if (typeof p.caption === 'string' && p.caption) {
    lines.push(p.caption, '');
  } else if (typeof p.goal === 'string' && p.goal) {
    lines.push(`目标：${p.goal}`, '');
  }

  if (typeof p.ocr_text === 'string' && p.ocr_text) {
    lines.push('## 识别文本（OCR）', '', p.ocr_text, '');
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

  if (Array.isArray(p.highlights) && p.highlights.length > 0) {
    lines.push('## 高亮摘录', '');
    for (const h of p.highlights) {
      lines.push(`- ${String(h)}`);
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
