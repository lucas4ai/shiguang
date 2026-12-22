export function pickSupportedVideoMime(
  isTypeSupported?: (mime: string) => boolean
): string | undefined {
  if (typeof isTypeSupported !== 'function') return undefined;
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4',
  ];
  return candidates.find((mime) => {
    try {
      return isTypeSupported(mime);
    } catch {
      return false;
    }
  });
}

export function pickAudioExtension(mimeType?: string): string {
  const mime = (mimeType || '').toLowerCase();
  if (mime.includes('mp4') || mime.includes('aac') || mime.includes('m4a')) return 'm4a';
  if (mime.includes('ogg')) return 'ogg';
  if (mime.includes('wav')) return 'wav';
  if (mime.includes('mpeg') || mime.includes('mp3')) return 'mp3';
  return 'webm';
}

export function formatCaptureFilename(
  kind: 'photo' | 'video' | 'audio',
  ext: string,
  now: Date = new Date()
): string {
  const prefix = kind === 'photo' ? '拍照' : kind === 'video' ? '录像' : '录音';
  const yyyy = String(now.getFullYear());
  const mo = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mi = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  const cleanExt = ext.replace(/^\./, '');
  return `${prefix}_${yyyy}${mo}${dd}_${hh}${mi}${ss}.${cleanExt}`;
}

export function buildCameraErrorMessage(err: unknown): string {
  if (err && typeof err === 'object' && 'name' in err) {
    const name = String((err as { name?: unknown }).name || '');
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return '未获得摄像头权限，请在浏览器中允许访问后重试；本地图片或视频请通过“文件”上传。';
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return '未检测到可用摄像头设备，请连接后重试；本地图片或视频请通过“文件”上传。';
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return '摄像头正被其他应用占用，请关闭后重试。';
    }
    if (name === 'OverconstrainedError') {
      return '当前设备不支持所选摄像头方向，请切换摄像头或重试。';
    }
  }
  return '无法启动摄像头，请检查权限设置后重试；本地图片或视频请通过“文件”上传。';
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('读取媒体失败'));
    reader.readAsDataURL(blob);
  });
}
