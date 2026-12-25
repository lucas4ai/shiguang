/**
 * 服务端剪藏抓取的 URL 安全校验（SSRF 防护）。
 *
 * 与前端 `safeExternalUrl`（`src/features/clip/clipUtils.ts`）同一规则：
 * 只放行 http/https 绝对 URL；在此之上额外拒绝回环 / 私网 / 链路本地 /
 * 云元数据端点，防止本机服务被当作 SSRF 跳板访问内网。
 *
 * 纯函数：fetch / DNS 解析都发生在调用方（`capture.ts`）。
 */

export interface UrlGuardResult {
  ok: boolean;
  /** 归一化后的绝对 URL（ok=false 时空串）。 */
  url: string;
  /** 拒绝原因（给 API 错误 details 与测试断言用）。 */
  reason?: string;
}

/** IPv4 回环 / 私网 / 链路本地 / 未指定地址。 */
function isPrivateIPv4(host: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (a === 127 || a === 10 || a === 0) return true; // loopback / private-A / this-network
  if (a === 192 && b === 168) return true; // private-C
  if (a === 172 && b >= 16 && b <= 31) return true; // private-B
  if (a === 169 && b === 254) return true; // link-local（含云元数据 169.254.169.254）
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64/10
  return false;
}

/**
 * 校验一个抓取 URL。规则（与 `safeExternalUrl` 对齐 + SSRF 红线）：
 * - 仅 http / https（拒绝 javascript: / data: / file: / ftp: 等）；
 * - 必须是可解析的绝对 URL，带主机名；
 * - 拒绝 localhost / *.localhost / 回环 / 私网 / 链路本地 / 云元数据端点。
 *
 * 注意：域名形式的私网地址（如 `local` 单标签域名、DNS rebinding）依赖
 * 运行时 fetch 侧的连接守卫（`capture.ts` 在重定向后逐跳复验）。
 */
export function guardFetchUrl(rawUrl: string): UrlGuardResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) return { ok: false, url: '', reason: 'empty_url' };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, url: '', reason: 'malformed_url' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, url: '', reason: 'protocol_not_allowed' };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return { ok: false, url: '', reason: 'missing_host' };
  if (host === 'localhost' || host.endsWith('.localhost')) {
    return { ok: false, url: '', reason: 'loopback_host' };
  }
  if (host === '::1' || host === '0.0.0.0' || host === '::' || host === '[::]') {
    return { ok: false, url: '', reason: 'loopback_host' };
  }
  if (isPrivateIPv4(host)) return { ok: false, url: '', reason: 'private_address' };
  if (host === 'metadata.google.internal' || host === '169.254.169.254') {
    return { ok: false, url: '', reason: 'cloud_metadata' };
  }
  return { ok: true, url: parsed.toString() };
}
