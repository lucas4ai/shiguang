/**
 * Hybrid Logical Clock (HLC) for causal ordering and conflict convergence.
 * Format: "<13-digit ms>-<5-digit logical counter>-<nodeId>"
 * Lexicographically sortable so SQLite/IndexedDB indexes order causally.
 */
export interface HLCTimestamp {
  physical: number;
  logical: number;
  nodeId: string;
}

function padPhysical(ms: number): string {
  return String(Math.max(0, Math.floor(ms))).padStart(13, '0');
}

function padLogical(counter: number): string {
  return String(Math.max(0, Math.min(99999, Math.floor(counter)))).padStart(5, '0');
}

export function formatHLC(ts: HLCTimestamp): string {
  return `${padPhysical(ts.physical)}-${padLogical(ts.logical)}-${ts.nodeId}`;
}

export function parseHLC(raw: string): HLCTimestamp {
  const firstDash = raw.indexOf('-');
  const secondDash = raw.indexOf('-', firstDash + 1);
  if (firstDash === -1 || secondDash === -1) {
    return { physical: 0, logical: 0, nodeId: raw || 'unknown' };
  }
  const physical = Number.parseInt(raw.slice(0, firstDash), 10);
  const logical = Number.parseInt(raw.slice(firstDash + 1, secondDash), 10);
  const nodeId = raw.slice(secondDash + 1);
  return {
    physical: Number.isFinite(physical) ? physical : 0,
    logical: Number.isFinite(logical) ? logical : 0,
    nodeId,
  };
}

export function compareHLC(a: string, b: string): number {
  const pa = parseHLC(a);
  const pb = parseHLC(b);
  if (pa.physical !== pb.physical) return pa.physical - pb.physical;
  if (pa.logical !== pb.logical) return pa.logical - pb.logical;
  return pa.nodeId.localeCompare(pb.nodeId);
}

export function tickHLC(lastHLC: string | null, nodeId: string, nowMs = Date.now()): string {
  if (!lastHLC) {
    return formatHLC({ physical: nowMs, logical: 0, nodeId });
  }
  const prev = parseHLC(lastHLC);
  if (nowMs > prev.physical) {
    return formatHLC({ physical: nowMs, logical: 0, nodeId });
  }
  return formatHLC({
    physical: prev.physical,
    logical: prev.logical + 1,
    nodeId,
  });
}

export function receiveHLC(
  localHLC: string | null,
  remoteHLC: string,
  nodeId: string,
  nowMs = Date.now()
): string {
  const remote = parseHLC(remoteHLC);
  const local = localHLC ? parseHLC(localHLC) : { physical: 0, logical: 0, nodeId };
  const maxPhys = Math.max(local.physical, remote.physical, nowMs);

  let logical = 0;
  if (maxPhys === local.physical && maxPhys === remote.physical) {
    logical = Math.max(local.logical, remote.logical) + 1;
  } else if (maxPhys === local.physical) {
    logical = local.logical + 1;
  } else if (maxPhys === remote.physical) {
    logical = remote.logical + 1;
  }

  return formatHLC({ physical: maxPhys, logical, nodeId });
}
