/**
 * 灵感图谱示例数据 seed 脚本（幂等，只走现有 /api/repo HTTP 数据面）。
 *
 * 作用：生成一组有真实语义关联的灵感（8 条：火花→孵化中→可立项演进链、
 * 互相印证 related_to、引用 references、合并 merged_into），让灵感图谱视图
 * 能看到连线、主题聚类与不同 status 颜色。
 *
 * 安全边界：
 * - 只写 / 只删固定前缀 `idea_case_` 的对象与关系，绝不触碰用户已有数据；
 * - 对象使用固定 ID + 固定 version_hlc / 时间戳，重复执行收敛到同一状态；
 * - `--clean` 只按前缀清理示例数据（走 DELETE /api/repo/objects/:id，
 *   服务端会连带清理关系与检索索引）。
 *
 * 用法：
 *   # 本地 dev（先备份 ~/.shiguang/data）
 *   npx tsx scripts/seed-idea-graph.ts --base-url http://127.0.0.1:3000
 *   # 线上（token 走环境变量，避免出现在 argv）
 *   SHIGUANG_AUTH_TOKEN=... npx tsx scripts/seed-idea-graph.ts \
 *     --base-url https://shiguang.liferecords.top
 *   # 一键清理示例数据
 *   SHIGUANG_AUTH_TOKEN=... npx tsx scripts/seed-idea-graph.ts \
 *     --base-url https://shiguang.liferecords.top --clean
 *   # 只预览不写入
 *   npx tsx scripts/seed-idea-graph.ts --dry-run
 */
import process from 'node:process';
import type { ObjectRelation, ShiguangObject } from '../packages/core/src/index';
import {
  IDEA_GRAPH_CASE_OBJECTS,
  IDEA_GRAPH_CASE_PREFIX,
  IDEA_GRAPH_CASE_RELATIONS,
} from '../src/features/idea/graph/ideaGraphCases';

interface CliOptions {
  baseUrl: string;
  token: string;
  clean: boolean;
  dryRun: boolean;
  help: boolean;
}

function parseArgs(argv: readonly string[]): CliOptions {
  const options: CliOptions = {
    baseUrl: 'http://127.0.0.1:3000',
    token: process.env.SHIGUANG_AUTH_TOKEN ?? '',
    clean: false,
    dryRun: false,
    help: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--base-url') {
      const next = argv[index + 1];
      if (!next) throw new Error('--base-url 缺少参数值');
      options.baseUrl = next;
      index += 1;
    } else if (arg === '--token') {
      const next = argv[index + 1];
      if (!next) throw new Error('--token 缺少参数值');
      options.token = next;
      index += 1;
    } else if (arg === '--clean') {
      options.clean = true;
    } else if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else {
      throw new Error(`未知参数：${arg}（--help 查看用法）`);
    }
  }
  return options;
}

function printHelp(): void {
  console.log(`灵感图谱示例数据 seed（幂等，只操作 ${IDEA_GRAPH_CASE_PREFIX}* 前缀）

参数：
  --base-url <url>  服务地址，默认 http://127.0.0.1:3000
  --token <token>   认证 token（默认读环境变量 SHIGUANG_AUTH_TOKEN；推荐用环境变量）
  --clean           只清理 ${IDEA_GRAPH_CASE_PREFIX}* 示例对象与关系
  --dry-run         只打印将执行的操作，不实际写入 / 删除
  -h, --help        显示本帮助

示例数据：
  ${IDEA_GRAPH_CASE_OBJECTS.length} 条灵感 / ${IDEA_GRAPH_CASE_RELATIONS.length} 条关联（4 主题 / 4 成熟度 / 4 种关系）

注意：执行前请先备份数据目录（本地 ~/.shiguang/data，线上 /opt/shiguang/data）。`);
}

interface ApiClient {
  baseUrl: string;
  token: string;
}

async function api<T>(
  client: ApiClient,
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  body?: unknown
): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (client.token) headers.Authorization = `Bearer ${client.token}`;
  const response = await fetch(`${client.baseUrl.replace(/\/$/, '')}/api/repo${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${method} ${path} -> HTTP ${response.status}: ${text.slice(0, 300)}`);
  }
  if (!text.trim()) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    return text as unknown as T;
  }
}

function isCaseId(id: string): boolean {
  return id.startsWith(IDEA_GRAPH_CASE_PREFIX);
}

function relationKey(rel: Pick<ObjectRelation, 'src_id' | 'dst_id' | 'kind'>): string {
  return `${rel.src_id}::${rel.dst_id}::${rel.kind}`;
}

async function listAll(client: ApiClient): Promise<{
  objects: ShiguangObject[];
  relations: ObjectRelation[];
}> {
  const [objects, relations] = await Promise.all([
    api<ShiguangObject[]>(client, 'GET', '/objects'),
    api<ObjectRelation[]>(client, 'GET', '/relations'),
  ]);
  return { objects: objects ?? [], relations: relations ?? [] };
}

async function seed(client: ApiClient, dryRun: boolean): Promise<void> {
  const existing = await listAll(client);
  const existingCaseIds = existing.objects.filter((obj) => isCaseId(obj.object_id));
  const ownerObjects = existing.objects.length - existingCaseIds.length;
  console.log(
    `[seed] 当前对象 ${existing.objects.length} 条（其中示例 ${existingCaseIds.length} 条 / 用户数据 ${ownerObjects} 条），关系 ${existing.relations.length} 条`
  );

  const existingIds = new Set(existing.objects.map((obj) => obj.object_id));
  const existingRelations = new Set(existing.relations.map(relationKey));
  const missingObjectIds = IDEA_GRAPH_CASE_OBJECTS.filter(
    (obj) => !existingIds.has(obj.object_id)
  ).map((obj) => obj.object_id);
  const missingRelationKeys = IDEA_GRAPH_CASE_RELATIONS.filter(
    (rel) => !existingRelations.has(relationKey(rel))
  ).map(relationKey);

  console.log(
    `[seed] 将 upsert ${IDEA_GRAPH_CASE_OBJECTS.length} 条示例对象（缺少 ${missingObjectIds.length} 条）、${IDEA_GRAPH_CASE_RELATIONS.length} 条示例关系（缺少 ${missingRelationKeys.length} 条）`
  );
  if (dryRun) {
    console.log('[seed] --dry-run：不实际写入');
    return;
  }

  for (const obj of IDEA_GRAPH_CASE_OBJECTS) {
    // 固定整对象 upsert：ID 前缀是示例保留区，重复执行幂等收敛。
    if (!isCaseId(obj.object_id)) throw new Error(`拒绝写入非示例前缀对象：${obj.object_id}`);
    await api(client, 'POST', '/objects', obj);
  }
  for (const rel of IDEA_GRAPH_CASE_RELATIONS) {
    if (!isCaseId(rel.src_id) || !isCaseId(rel.dst_id)) {
      throw new Error(`拒绝写入非示例前缀关系：${relationKey(rel)}`);
    }
    await api(client, 'POST', '/relations', rel);
  }

  const after = await listAll(client);
  const caseObjects = after.objects.filter((obj) => isCaseId(obj.object_id));
  const caseIds = new Set(IDEA_GRAPH_CASE_OBJECTS.map((obj) => obj.object_id));
  const caseRelations = after.relations.filter(
    (rel) => caseIds.has(rel.src_id) && caseIds.has(rel.dst_id)
  );
  const missingObjects = IDEA_GRAPH_CASE_OBJECTS.filter(
    (obj) => !caseObjects.some((item) => item.object_id === obj.object_id)
  );
  const missingRelations = IDEA_GRAPH_CASE_RELATIONS.filter(
    (rel) => !caseRelations.some((item) => relationKey(item) === relationKey(rel))
  );
  console.log(
    `[seed] 校验：示例对象 ${caseObjects.length}/${IDEA_GRAPH_CASE_OBJECTS.length}，示例关系 ${caseRelations.length}/${IDEA_GRAPH_CASE_RELATIONS.length}`
  );
  if (missingObjects.length > 0 || missingRelations.length > 0) {
    throw new Error(
      `seed 校验失败：缺少对象 ${missingObjects.map((o) => o.object_id).join(',') || '-'}；缺少关系 ${missingRelations.map(relationKey).join('; ') || '-'}`
    );
  }
  console.log(`[seed] ✅ 完成：只写入了 ${IDEA_GRAPH_CASE_PREFIX}* 示例数据，用户已有对象未改动。`);
  console.log('[seed] 示例灵感：');
  for (const obj of IDEA_GRAPH_CASE_OBJECTS) {
    console.log(
      `  - ${obj.object_id} [${String(obj.payload.status)}/${String(obj.payload.theme)}] ${String(obj.payload.title)}`
    );
  }
}

async function clean(client: ApiClient, dryRun: boolean): Promise<void> {
  const { objects, relations } = await listAll(client);
  const caseObjects = objects.filter((obj) => isCaseId(obj.object_id));
  const caseRelations = relations.filter(
    (rel) => isCaseId(rel.src_id) || isCaseId(rel.dst_id)
  );
  console.log(
    `[clean] 将清理示例对象 ${caseObjects.length} 条、示例关系 ${caseRelations.length} 条（其它数据不动）`
  );
  if (dryRun) {
    for (const rel of caseRelations) console.log(`  would delete relation ${relationKey(rel)}`);
    for (const obj of caseObjects) console.log(`  would delete object ${obj.object_id}`);
    console.log('[clean] --dry-run：不实际删除');
    return;
  }
  for (const rel of caseRelations) {
    await api(
      client,
      'DELETE',
      `/relations?src_id=${encodeURIComponent(rel.src_id)}&dst_id=${encodeURIComponent(rel.dst_id)}&kind=${encodeURIComponent(rel.kind)}`
    );
  }
  for (const obj of caseObjects) {
    if (!isCaseId(obj.object_id)) throw new Error(`拒绝删除非示例前缀对象：${obj.object_id}`);
    await api(client, 'DELETE', `/objects/${encodeURIComponent(obj.object_id)}`);
  }
  const after = await listAll(client);
  const leftoverObjects = after.objects.filter((obj) => isCaseId(obj.object_id));
  const leftoverRelations = after.relations.filter(
    (rel) => isCaseId(rel.src_id) || isCaseId(rel.dst_id)
  );
  console.log(
    `[clean] 校验：剩余示例对象 ${leftoverObjects.length} 条、剩余示例关系 ${leftoverRelations.length} 条；对象总数 ${after.objects.length}`
  );
  if (leftoverObjects.length > 0 || leftoverRelations.length > 0) {
    throw new Error('clean 校验失败：仍有示例数据残留');
  }
  console.log('[clean] ✅ 完成：示例数据已清理，用户已有数据未改动。');
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return;
  }
  const client: ApiClient = { baseUrl: options.baseUrl, token: options.token };
  console.log(
    `[idea-graph-case] target=${client.baseUrl} token=${client.token ? 'provided' : 'none'} mode=${options.clean ? 'clean' : 'seed'}${options.dryRun ? ' (dry-run)' : ''}`
  );
  if (options.clean) await clean(client, options.dryRun);
  else await seed(client, options.dryRun);
}

main().catch((err) => {
  console.error(`[idea-graph-case] 失败：${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});