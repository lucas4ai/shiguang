/**
 * Files above this original-byte threshold bypass base64 JSON on the HTTP
 * path: CaptureComposer records a metadata-only BlobRecord (no `data_url`)
 * and registers the File here so HttpRepository.putBlob can POST the raw
 * bytes to `/api/repo/blobs/raw`.
 */
export const RAW_ATTACHMENT_THRESHOLD_BYTES = 4 * 1024 * 1024;

const pendingBlobFiles = new Map<string, File | Blob>();

export function getPendingBlobFile(blobId: string): File | Blob | null {
  return pendingBlobFiles.get(blobId) ?? null;
}

export function clearPendingBlobFile(blobId: string): void {
  pendingBlobFiles.delete(blobId);
}

type ImportMetaEnvLike = { VITE_USE_HTTP_REPO?: string };

function httpRepoEnabled(): boolean {
  const env = (import.meta as unknown as { env?: ImportMetaEnvLike }).env;
  const flag = String(env?.VITE_USE_HTTP_REPO ?? '')
    .trim()
    .toLowerCase();
  return !(flag === '0' || flag === 'false' || flag === 'indexeddb');
}

export async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
    const bytes = new Uint8Array(hashBuffer);
    return Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Deterministic fallback hash only if WebCrypto subtle is unavailable
  const bytes = new Uint8Array(buffer);
  let h1 = 0xdeadbeef ^ bytes.length;
  let h2 = 0x41c6ce57 ^ bytes.length;
  for (let i = 0; i < bytes.length; i++) {
    h1 = Math.imul(h1 ^ bytes[i], 2654435761);
    h2 = Math.imul(h2 ^ bytes[i], 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export async function fileToBlobRecord(file: File): Promise<{
  blob_id: string;
  mime_type: string;
  size_bytes: number;
  filename: string;
  data_url?: string;
  local_state: 'present';
  created_at: string;
}> {
  const buf = await file.arrayBuffer();
  const digest = await sha256Hex(buf);
  const blobId = `blob:sha256:${digest}`;
  // >4MB on the HTTP path: no base64 data_url in memory/JSON; register the
  // File so HttpRepository.putBlob posts raw bytes. IndexedDB fallback still
  // needs data_url for <4MB files (and keeps full local compatibility).
  if (file.size > RAW_ATTACHMENT_THRESHOLD_BYTES && httpRepoEnabled()) {
    pendingBlobFiles.set(blobId, file);
    return {
      blob_id: blobId,
      mime_type: file.type || 'application/octet-stream',
      size_bytes: file.size,
      filename: file.name,
      local_state: 'present',
      created_at: new Date().toISOString(),
    };
  }
  const data_url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('文件读取失败'));
    reader.readAsDataURL(file);
  });

  return {
    blob_id: blobId,
    mime_type: file.type || 'application/octet-stream',
    size_bytes: file.size,
    filename: file.name,
    data_url,
    local_state: 'present',
    created_at: new Date().toISOString(),
  };
}

export function randomId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}
