/** Small URL helpers shared by the AI adapters. */

export function normalizeBaseUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/\/+$/, '');
}

export function isAllowedProxyUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    // Block cloud metadata endpoints explicitly.
    if (host === '169.254.169.254' || host === 'metadata.google.internal') return false;
    return true;
  } catch {
    return false;
  }
}

/** True for loopback / private-network endpoints that usually need no API key. */
export function isLocalEndpoint(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    if (host === 'localhost' || host.endsWith('.localhost')) return true;
    if (host === '::1' || host === '[::1]' || host === '0.0.0.0') return true;
    const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
    if (!ipv4) return false;
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 127 || a === 10) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    return false;
  } catch {
    return false;
  }
}

/** Compare two endpoints ignoring trailing slashes and case in origin/path. */
export function isSameEndpoint(a: string, b: string): boolean {
  const left = normalizeBaseUrl(a);
  const right = normalizeBaseUrl(b);
  if (!left || !right) return false;
  try {
    const ua = new URL(left);
    const ub = new URL(right);
    return (
      ua.protocol === ub.protocol &&
      ua.host.toLowerCase() === ub.host.toLowerCase() &&
      normalizeBaseUrl(ua.pathname) === normalizeBaseUrl(ub.pathname)
    );
  } catch {
    return left.toLowerCase() === right.toLowerCase();
  }
}

export function truncate(text: string, max = 320): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}
