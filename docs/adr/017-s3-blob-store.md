# ADR-017：Blob 二进制存储分层（本地 blobs.json 为默认，S3/MinIO 可选）

- 状态：已采纳（阶段 1 实现）
- 日期：2026-12-25
- 相关：`docs/adr/008-server-side-persistence.md`、`docs/api-contract.md` §5、`docs/adr/016-document-parsing.md`
- 代码：`packages/core/src/blob-store.ts`、`server/repo/engine.ts`（`ServerRepository` blob 路径）、`server/repo/routes.ts`（`/blobs/:id/raw`）、`server.ts` / `server/ai/app.ts`（注入）、`scripts/blob-migrate.mjs`

## 1. 背景

ADR-008 的落盘方案把二进制以 base64 `data_url` 内嵌在 `blobs.json` 一行里。优点是单文件、零依赖、可整目录拷走；代价是 JSON 体积随媒体增长失控（一段 30 分钟录音 base64 后 ~60MB，`listBlobs` 一次全量返回、导出包同样膨胀），且无法利用 NAS 上已部署的 MinIO（S3 兼容）做容量分层。

约束：零新 npm 依赖；默认行为不变（local 仍是字节级兼容的现状）；API 契约（`/api/repo/blobs*`）不变；前端始终用 `blob_id` 引用，对象存储 URL 绝不出后端。

## 2. 分层：二进制（BlobStore）与元数据（blobs 集合）分离

```
前端 ── blob_id ──→ /api/repo/blobs(/:id)          BlobRecord 元数据 + data_url（形状不变）
                        │
                  ServerRepository
                        │  二进制读写
                        ▼
                  BlobStore（packages/core/src/blob-store.ts）
                  ├── LocalBlobStore   默认；二进制仍是 blobs.json 行内 base64（现状不变）
                  └── S3BlobStore      可选；PUT/GET/DELETE/HEAD object（path-style + SigV4）
```

- **`BlobStore`（新，二进制层）**：`put/get/delete/exists(blob_id)` 四操作 + `describe()` 自述（不含密钥）。它不知道 `BlobRecord` 的业务字段。
- **`BlobRecordStore`（改名自原 `BlobStore`，元数据层）**：`getBlob/listBlobs/putBlob/purgeBlob`，即 `blobs` 集合的 CRUD 契约（`packages/core/src/repository.ts`）。改名是为了消除两个同名接口的导出冲突，语义也更准——原接口管的从来只是元数据行。
- `ServerRepository` 构造函数新增可选 `blobStore` 参数（默认 `LocalBlobStore` 绑定同一 `PersistentStore`，行为与改造前逐字节一致）。

### 写路径（`putBlob`）

1. 解码入参 `data_url` → 二进制交给 `BlobStore.put`；
2. 元数据行写 `blobs` 集合：local 模式下 `LocalBlobStore` 写的就是同一行（含 base64，等价旧行为）；s3 模式下行内 `local_state` 置 `remote_only`、删去 `data_url`（避免大 base64 回灌 JSON）。

### 读路径（s3 模式，两级回退）

- `getBlob`（元数据 + 按需回填）：行内无 base64 时从 BlobStore 拉取并回填 `data_url`，调用方（文档解析 `/api/doc/parse`、JSON 路由、导出包）看到的形状与 local 模式完全一致；失败时降级为仅元数据 + 告警日志，不抛错。
- `listBlobs`：s3 模式下分批（8 并发）回填，保持 `/api/repo/blobs` 响应与 local 模式同形——前端媒体渲染零改动。
- `getBlobBytesWithFallback`（原始字节，供 `/blobs/:id/raw`）：先读落盘行内 base64（零网络），否则拉对象存储；BlobStore 抛错时记日志返回 null（路由转 404），绝不让预览/解析整体失败。
- `purgeBlob`：**两边都删**（对象存储 + 本地 base64），元数据行保留 `local_state: 'purged'` 墓碑；对象存储删除失败只告警（墓碑已立，重试 purge 即可）。

## 3. SigV4 手写 vs `@aws-sdk/client-s3`

| 维度 | 手写 SigV4（采用） | @aws-sdk/client-s3 |
| --- | --- | --- |
| 依赖体积 | 0（`packages/core` 内 ~200 行） | +数 MB、几十个传递依赖，违背零新依赖铁律 |
| 操作面 | 只需要 PUT/GET/DELETE/HEAD（+ListObjectsV2 可选） | 全量 S3 API |
| 浏览器打包 | 纯 WebCrypto，`packages/core` 可被浏览器安全 import | Node 专用 polyfill 链，打包痛苦 |
| 维护成本 | 签名算法稳定（AWS 已冻结），单测用 AWS 官方向量钉死 | 零成本但依赖重 |

实现要点：path-style 寻址（`{endpoint}/{bucket}/{key}`，MinIO 必须）；`x-amz-content-sha256` 参与签名；canonical query 逐键 RFC3986 编码排序；签名原语走 `SigV4CryptoProvider`（默认 WebCrypto——Node 20+/浏览器统一，core 顶层不引 `node:crypto` 以免炸掉 vite build）。签名正确性由 AWS 官方 GET-object 测试向量锁定（`f0e8bdb87c96…bdb41`，见 `blob-store.test.ts`）。

**运维坑（已踩）**：MinIO 的 SigV4 region 以**服务器配置**为准，不匹配时报 `AuthorizationHeaderMalformed`，错误 body 的 `<Region>` 字段给出期望值。本机 NAS MinIO 实际为 `cn-beijing`（文档曾按惯例写成 us-east-1）。`SHIGUANG_S3_REGION` 必须与 MinIO `MINIO_REGION`（或 site region）一致。

## 4. 默认 local + S3 可选；错误处理与重试

- `createBlobStoreFromEnv` 按 `SHIGUANG_BLOB_STORE=local|s3` 选实现；**非法值与 s3 必需 env 缺失都启动即报错**（错误列出缺失键、绝不回显密钥），绝不静默降级。
- key 映射 `blobKeyOf(blob_id, prefix)`：`blob:sha256:<hex>` → `{prefix}{hex}.bin`（prefix 默认 `blobs/`）；非 sha256 形状的历史 id 落 `{prefix}legacy/{safe}.bin`，`safe` 白名单化杜绝路径穿越。
- S3 请求：网络错误 / 5xx / 429 重试 1 次（退避 250ms×attempt），4xx 立即失败；GET/HEAD/DELETE 的 404/403 归一为「不存在」（null / false），不是错误。单请求超时 30s。

## 5. 安全

- 凭证只活在服务端 env（`SHIGUANG_S3_*`）；启动日志只打 `blob_store: s3 (endpoint=…, bucket=…, prefix=…)`，无密钥。
- 前端无对象存储 URL：二进制经服务端代理（`/blobs/:id` JSON 回填或 `/blobs/:id/raw` 流式），`X-Blob-Source` header 标明来源（`local|blob_store`）便于运维观测。
- Origin 白名单沿用 ADR-005（`/api/repo/*` 同源）；F-07 最小认证落地后 `/api/repo/blobs/*` 同样要求 `Authorization: Bearer`，仅 `GET /api/repo/blobs/:id/raw` 额外接受 `?token=` 供浏览器直接下载/预览导航。

## 6. 迁移：`scripts/blob-migrate.mjs`（`pnpm blob:migrate`）

- 默认 **dry-run**：只打印计划（条数 / 字节数 / 前 20 条 key）。
- `--apply`：只读本地 blobs.json → PUT S3 → GET 回读 sha256 校验（与 blob_id 内嵌 hex 比对）；已迁移的自动跳过 → **断点续跑**。
- `--apply --delete-local`：全部成功后二次确认（TTY 输 `YES`，非 TTY 需 `--yes`）才删本地 base64、`local_state → remote_only`；写回前自动备份 `blobs.json.bak-<时间戳>`。
- 运行前必须停掉服务端（PersistentStore 内存权威会覆盖脚本改动）。已在真机 MinIO 上全流程验证（dry-run / apply / 续跑跳过 / delete-local + 备份）。

## 7. 回滚

- 未跑 `--delete-local`：本地 blobs.json 是完整双份，`SHIGUANG_BLOB_STORE` 改回 `local` 重启即回滚，零数据损失。
- 已 `--delete-local`：从备份 `blobs.json.bak-*` 恢复（或反向跑一次「S3 → 本地」迁移，脚本天然支持：S3 仍在，把行内 data_url 重新填回即可）。
- 双写期（迁移中）：读路径两级回退保证任何一行「只有一边有数据」都可读。

## 8. 测试与验证

- 单测 `packages/core/src/blob-store.test.ts`（25 例）：AWS 官方 SigV4 向量、canonical request 形状、key 映射与路径穿越、base64/data_url 往返、env 校验、LocalBlobStore 旧数据兼容、S3 请求构造（fetch stub）+ 重试语义 + 本地 fake S3 全路径。
- 真机集成 `server/repo/blob-store.integration.test.ts`（3 例，endpoint 不可达时显式 skip）：真实 MinIO put/exists/get/delete + sha256 校验；`ServerRepository` + 真实 Express `/api/repo/blobs(/:id)(/raw)(/purge)` 往返；`describeBlobStore` 不泄密。
- 回归：`engine.test.ts` / `routes.test.ts` 全绿；`putBlob` 保持调用方传入的 `size_bytes` 优先（API 契约不变）。

## 9. 运维：本机解析工具的命令串配置（ADR-016 联动）

`SHIGUANG_MARKITDOWN_CMD` / `SHIGUANG_SOFFICE_CMD` 支持**带参数的命令串**：`server/doc/parse.ts` 的 `splitCommandString` 按空白拆分（单/双引号保留含空格路径），拆成 argv 交给 `execFile`（绝不经过 shell，无注入面）；环境变量里的命令优先于 PATH / 固定路径探测。含 `.exe` 的绝对路径与 `python` 一类裸命令都识别；纯 Python 解释器（`...python.exe`）未带参数时自动补 `-m markitdown`。

本机实测（Windows，`C:/Python310`）：

```
SHIGUANG_MARKITDOWN_CMD="C:/Python310/python.exe -m markitdown"
# → detectDocParsers() = { markitdown: true, markitdown_cmd: 'env:C:/Python310/python.exe -m markitdown' }
# 未设置 env 时 PATH 中的 `python -m markitdown` 同样可命中（探测 `--help` 退出码 0）
```

注意：探测与调用都在 `localToolEnv()`（剔除代理变量、`NO_PROXY=*`）下执行，因此 MarkItDown / soffice **不会**因本机代理配置而尝试联网。
