/**
 * 把产品的确定性命令执行链（runScopeActionHandlers / parseLocalObjectCommand）
 * 接到「真实验证服务端」上的 ScopeActionContext：
 * 每个原语都走 /api/repo/* HTTP，写入落到 SHIGUANG_DATA_DIR，
 * 因此命令 → 索引 → 留痕的链路与浏览器一致（不 mock、不走内存仓储）。
 */
import {
  filterTriageItemsByScope,
  mergeObjectPayloads,
  resolveAllowedSpecUrns,
  type ScopeActionContext,
  type ScopeComposerScope,
} from '../../../../src/components/shared/scopeActions';
import '../../../../src/features/bill/scopeHandler';
import '../../../../src/features/todo/scopeHandler';
import '../../../../src/features/clip/scopeHandler';
import '../../../../src/features/media/scopeHandler';
import '../../../../src/features/task/scopeHandler';
import '../../../../src/components/shared/objectCommands';
import { registerIdeaScopeHandlers } from '../../../../src/features/idea/scopeHandler';
import { registerNoteScopeHandlers } from '../../../../src/features/note/scopeHandler';
import {
  buildObject,
  getObject,
  jpost,
  jput,
  newId,
  saveRaw as saveRawHttp,
  softDelete as softDeleteHttp,
  triage as triageHttp,
  type ShiguangObject,
} from './harness';

registerIdeaScopeHandlers();
registerNoteScopeHandlers();

export type HttpScopeActionContext = ScopeActionContext & { notices: string[] };

function setPath(target: Record<string, unknown>, path: string, value: unknown) {
  const parts = path.split('.');
  let cur: any = target;
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (typeof cur[parts[i]] !== 'object' || cur[parts[i]] === null) cur[parts[i]] = {};
    cur = cur[parts[i]];
  }
  cur[parts[parts.length - 1]] = value;
}

async function appendOp(
  object_id: string,
  spec_urn: string,
  path: string,
  value: unknown,
  reason: string,
  opType = 'set',
) {
  await jpost('/api/repo/ops', {
    op_id: newId('op'),
    object_id,
    spec_urn,
    hlc: `${Date.now()}-00001-verify`,
    device_id: 'verify',
    app_id: 'shiguang-web',
    actor_kind: 'human',
    op_type: opType,
    path,
    value_json: JSON.stringify(value ?? null),
    reason,
    created_at: new Date().toISOString(),
  });
}

export interface HttpCtxOptions {
  scope: ScopeComposerScope;
  text: string;
  target?: ShiguangObject | null;
  allObjects?: ShiguangObject[];
}

export function makeHttpCtx(opts: HttpCtxOptions): HttpScopeActionContext {
  const notices: string[] = [];
  const target = opts.target ?? null;
  const scope = opts.scope;

  const refresh = async (obj: ShiguangObject): Promise<ShiguangObject> =>
    (await getObject(obj.object_id)) ?? obj;

  const writeObject = async (obj: ShiguangObject, reason: string, path = '*', value: unknown = null) => {
    const r = await jput(`/api/repo/objects/${obj.object_id}`, obj);
    if (r.status >= 400) throw new Error(`PUT /objects/${obj.object_id} → ${r.status} ${r.text.slice(0, 200)}`);
    await appendOp(obj.object_id, obj.spec_urn, path, value, reason);
  };

  const ctx: HttpScopeActionContext = {
    scope,
    text: opts.text,
    extras: {} as any,
    objects: opts.allObjects ?? (target ? [target] : []),
    target,
    allObjects: opts.allObjects,
    aiSettings: { prompt_version: 'v1.0', mode: 'server_default' } as any,
    notices,

    patchObject: async (obj, path, value) => {
      const fresh = await refresh(obj);
      const next: ShiguangObject = JSON.parse(JSON.stringify(fresh));
      if (path.startsWith('payload.')) setPath(next.payload, path.slice(8), value);
      else if (path === 'tags') next.tags = value as string[];
      else setPath(next as any, path, value);
      next.updated_at = new Date().toISOString();
      await writeObject(next, 'human', path, value);
    },

    patchObjectFields: async (obj, fields) => {
      const fresh = await refresh(obj);
      const next: ShiguangObject = JSON.parse(JSON.stringify(fresh));
      for (const [k, v] of Object.entries(fields)) setPath(next.payload, k, v);
      next.updated_at = new Date().toISOString();
      await writeObject(next, 'human', 'payload.*', fields);
    },

    createObject: async (specUrn, payload, tags = [], rawEntryIds = []) => {
      const obj = buildObject(specUrn, payload, { tags, ...(rawEntryIds[0] ? { rawId: rawEntryIds[0] } : {}) });
      const r = await jpost('/api/repo/objects', obj);
      if (r.status >= 400) throw new Error(`createObject → ${r.status} ${r.text.slice(0, 200)}`);
      await appendOp(obj.object_id, specUrn, '*', payload, 'human', 'create');
      return obj;
    },

    softDeleteObject: async (obj, reason) => {
      const fresh = await refresh(obj);
      await softDeleteHttp(fresh, reason);
      await appendOp(fresh.object_id, fresh.spec_urn, 'deleted_at', new Date().toISOString(), reason ?? 'delete', 'delete_soft');
    },

    mergeObjects: async (source, tgt) => {
      const s = await refresh(source);
      const t = await refresh(tgt);
      const merged = mergeObjectPayloads(t, s);
      const next: ShiguangObject = {
        ...t,
        payload: merged.payload,
        tags: merged.tags,
        updated_at: new Date().toISOString(),
      };
      await writeObject(next, 'system:merge', 'payload.*', merged.changedFields);
      const now = new Date().toISOString();
      await jput(`/api/repo/objects/${s.object_id}`, {
        ...s,
        deleted_at: now,
        delete_reason: `merged_into:${t.object_id}`,
        updated_at: now,
      });
      await appendOp(s.object_id, s.spec_urn, 'deleted_at', now, `merged_into:${t.object_id}`, 'delete_soft');
      await jpost('/api/repo/relations', {
        src_id: s.object_id,
        dst_id: t.object_id,
        kind: 'merged_into',
        actor_kind: 'system',
        created_at: now,
      });
      return { conflicts: merged.conflicts };
    },

    triage: async (text: string) => {
      const t = await triageHttp(text, { scope, target });
      if (t.status !== 200 || t.json?.error) {
        throw new Error(`triage → ${t.status} ${String(t.json?.error ?? '').slice(0, 160)}`);
      }
      const allowed = resolveAllowedSpecUrns(scope, []);
      const items: any[] = t.json.items ?? [];
      const filtered = filterTriageItemsByScope(items, allowed);
      const kept = filtered.filter((i) => {
        if (scope.kind !== 'object' || !target) return true;
        // 对象作用域：同 spec 无 object_id 的 item 合并到当前对象（与 App 一致）
        return i.spec_urn === target.spec_urn && !i.object_id ? false : true;
      });
      return kept.map((i) => ({ spec_urn: i.spec_urn, tags: i.tags ?? [], payload: i.payload ?? {} }));
    },

    saveRaw: async (text: string, modality: any = 'text') => {
      const raw_id = await saveRawHttp(text, modality);
      return { raw_id, content_text: text, modality, created_at: new Date().toISOString() } as any;
    },

    notify: (message: string) => { notices.push(message); },
  };
  return ctx;
}
