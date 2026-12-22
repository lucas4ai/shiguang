export type DropKind = 'image' | 'video' | 'audio' | 'file' | 'mixed' | 'link';

export const MAX_ATTACHMENTS_PER_CAPTURE = 8;
export const MAX_SINGLE_FILE_BYTES = 25 * 1024 * 1024; // 25 MB local storage guard

export const SUPPORTED_FILE_EXTENSIONS = new Set([
  // Images
  'png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'bmp', 'avif', 'heic', 'heif', 'ico',
  // Videos
  'mp4', 'webm', 'mov', 'mkv', 'm4v', 'avi', 'ogv', '3gp', 'flv', 'wmv', 'mpeg', 'mpg',
  // Audio & voice recordings
  'mp3', 'wav', 'm4a', 'ogg', 'aac', 'flac', 'opus', 'wma', 'amr', 'caf', 'weba', 'aiff',
  // Office documents & data
  'pdf', 'txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'xml', 'yaml', 'yml', 'toml', 'log',
  'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'rtf', 'odt', 'ods', 'odp',
  'wps', 'et', 'dps', 'pages', 'numbers', 'key',
  // Code & markup
  'html', 'htm', 'css', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'go', 'rs', 'java', 'kt', 'swift', 'c', 'cpp', 'h', 'sql', 'graphql',
  // Archives & e-books
  'zip', 'tar', 'gz', '7z', 'epub',
]);

export const BLOCKED_EXTENSIONS = new Set([
  'exe', 'msi', 'dmg', 'pkg', 'app', 'dll', 'so', 'dylib', 'bat', 'cmd', 'com', 'scr', 'vbs', 'ps1',
]);

export const SUPPORTED_FILE_ACCEPT = [
  'image/*',
  'video/*',
  'audio/*',
  ...Array.from(SUPPORTED_FILE_EXTENSIONS).map((ext) => `.${ext}`),
].join(',');

export const DROP_KIND_META: Record<
  DropKind,
  { label: string; hint: string; stateAttr: string }
> = {
  image: {
    label: '松开添加图片',
    hint: 'PNG · JPG · WebP · GIF · SVG · HEIC',
    stateAttr: 'dragging-image',
  },
  video: {
    label: '松开添加视频',
    hint: 'MP4 · WebM · MOV · MKV',
    stateAttr: 'dragging-video',
  },
  audio: {
    label: '松开添加音频或录音',
    hint: 'MP3 · WAV · M4A · OGG · FLAC · AMR',
    stateAttr: 'dragging-audio',
  },
  file: {
    label: '松开添加文件',
    hint: '图片 · 视频 · 录音 · Word/Excel/PPT/PDF/WPS',
    stateAttr: 'dragging-file',
  },
  mixed: {
    label: '松开添加多模态内容',
    hint: '图片 · 视频 · 录音 · 办公文档',
    stateAttr: 'dragging-mixed',
  },
  link: {
    label: '松开插入链接或文字',
    hint: '自动填入当前输入区',
    stateAttr: 'dragging-link',
  },
};

export function getExtension(filename: string): string {
  const clean = filename.trim().toLowerCase();
  const idx = clean.lastIndexOf('.');
  if (idx <= 0 || idx === clean.length - 1) return '';
  return clean.slice(idx + 1);
}

export function classifyFileModality(file: { name: string; type?: string }): 'image' | 'video' | 'audio' | 'file' {
  const mime = (file.type || '').toLowerCase();
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';

  const ext = getExtension(file.name);
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'bmp', 'avif', 'heic', 'heif', 'ico'].includes(ext)) {
    return 'image';
  }
  if (['mp4', 'webm', 'mov', 'mkv', 'm4v', 'avi', 'ogv', '3gp', 'flv', 'wmv', 'mpeg', 'mpg'].includes(ext)) {
    return 'video';
  }
  if (['mp3', 'wav', 'm4a', 'ogg', 'aac', 'flac', 'opus', 'wma', 'amr', 'caf', 'weba', 'aiff'].includes(ext)) {
    return 'audio';
  }
  return 'file';
}

export interface FileValidationResult {
  accepted: File[];
  rejectedUnsupported: string[];
  rejectedTooLarge: string[];
  truncatedCount: number;
}

/**
 * Validates dropped/picked files against supported formats, size cap, and remaining attachment slots.
 */
export function validateIncomingFiles(
  files: File[],
  existingCount: number,
  options?: {
    maxTotal?: number;
    maxBytes?: number;
    expectedKind?: 'image' | 'video' | 'audio' | 'file';
  }
): FileValidationResult {
  const maxTotal = options?.maxTotal ?? MAX_ATTACHMENTS_PER_CAPTURE;
  const maxBytes = options?.maxBytes ?? MAX_SINGLE_FILE_BYTES;
  const accepted: File[] = [];
  const rejectedUnsupported: string[] = [];
  const rejectedTooLarge: string[] = [];
  let truncatedCount = 0;

  for (const file of files) {
    const ext = getExtension(file.name);
    const mime = (file.type || '').toLowerCase();
    const isBlocked = ext !== '' && BLOCKED_EXTENSIONS.has(ext);
    const isKnownMime =
      mime.startsWith('image/') ||
      mime.startsWith('video/') ||
      mime.startsWith('audio/') ||
      mime.startsWith('text/') ||
      mime === 'application/pdf' ||
      mime === 'application/json' ||
      mime === 'application/xml' ||
      mime === 'application/zip' ||
      mime === 'application/x-zip-compressed' ||
      mime.includes('officedocument') ||
      mime.includes('msword') ||
      mime.includes('ms-excel') ||
      mime.includes('ms-powerpoint') ||
      mime === 'application/rtf';
    const isSupportedExt = ext !== '' && SUPPORTED_FILE_EXTENSIONS.has(ext);

    if (isBlocked || (!isKnownMime && !isSupportedExt)) {
      rejectedUnsupported.push(file.name || '未知文件');
      continue;
    }

    if (options?.expectedKind && options.expectedKind !== 'file') {
      const actualKind = classifyFileModality(file);
      if (actualKind !== options.expectedKind) {
        rejectedUnsupported.push(file.name || '格式不匹配');
        continue;
      }
    }

    if (file.size > maxBytes) {
      rejectedTooLarge.push(file.name || '大文件');
      continue;
    }

    if (existingCount + accepted.length >= maxTotal) {
      truncatedCount += 1;
      continue;
    }

    accepted.push(file);
  }

  return { accepted, rejectedUnsupported, rejectedTooLarge, truncatedCount };
}

/**
 * Infers the best visual preview kind while a drag gesture is hovering over the composer.
 * Browsers mask filenames during dragover, so we inspect DataTransferItem MIME types and DataTransfer.types.
 */
export function detectDragPreview(
  items: ArrayLike<{ kind: string; type: string }> | null | undefined,
  types: ArrayLike<string> | null | undefined
): DropKind | null {
  const kindSet = new Set<'image' | 'video' | 'audio' | 'file'>();
  let sawFile = false;

  if (items && items.length > 0) {
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (item.kind === 'file') {
        sawFile = true;
        const mime = (item.type || '').toLowerCase();
        if (mime.startsWith('image/')) kindSet.add('image');
        else if (mime.startsWith('video/')) kindSet.add('video');
        else if (mime.startsWith('audio/')) kindSet.add('audio');
        else kindSet.add('file');
      }
    }
  }

  if (sawFile) {
    if (kindSet.size > 1) return 'mixed';
    const only = Array.from(kindSet)[0];
    return only || 'file';
  }

  if (types) {
    const typeList = Array.from(types).map((t) => t.toLowerCase());
    if (typeList.includes('files')) return 'file';
    if (typeList.includes('text/uri-list') || typeList.includes('text/plain')) return 'link';
  }

  return null;
}

export function buildValidationMessage(res: FileValidationResult): string | null {
  const parts: string[] = [];
  if (res.rejectedUnsupported.length > 0) {
    parts.push(`暂不支持格式：${res.rejectedUnsupported.slice(0, 2).join('、')}`);
  }
  if (res.rejectedTooLarge.length > 0) {
    parts.push(`超过 25MB 上限：${res.rejectedTooLarge.slice(0, 2).join('、')}`);
  }
  if (res.truncatedCount > 0) {
    parts.push(`单次最多添加 ${MAX_ATTACHMENTS_PER_CAPTURE} 个附件，已忽略 ${res.truncatedCount} 个`);
  }
  return parts.length > 0 ? parts.join('；') : null;
}
