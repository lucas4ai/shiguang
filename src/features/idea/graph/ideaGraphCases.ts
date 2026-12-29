/**
 * 灵感图谱演示/验收数据 case（幂等 seed 源，见 scripts/seed-idea-graph.ts）。
 *
 * 固定 ID 前缀 `idea_case_` 用于一键清理：seed 脚本只写 / 只删这个前缀的
 * 对象与关系，绝不触碰用户已有数据。
 *
 * 语义结构（8 条灵感 / 8 条关联 / 4 个主题 / 4 个成熟度阶段）：
 * - 灵感中枢：火花(01) → 孵化中(02) → 可立项(03，置顶)，三次 derived_from 演进链；
 * - 本地优先：孵化中(04) → 火花(05)，04 与 01 为 related_to，05 references 04；
 * - 输入体验：可立项(06) → 孵化中(07)，06 references 03，07 related_to 02；
 * - 工具：已归档(08，早期白板草案) merged_into 03。
 */
import {
  SPEC_URNS,
  type IdeaMaturity,
  type ObjectRelation,
  type ShiguangObject,
} from '@shiguang/core';

export const IDEA_GRAPH_CASE_PREFIX = 'idea_case_';
export const IDEA_GRAPH_CASE_TAG = '图谱示例';

const CASES_CREATED_AT = '2026-12-28T08:00:00.000Z';
const CASES_UPDATED_AT = '2026-12-28T09:00:00.000Z';
const CASES_RELATED_AT = '2026-12-28T09:10:00.000Z';

function caseHlc(sequence: number): string {
  return `0000000002000-${String(sequence).padStart(5, '0')}-ideaCase`;
}

interface IdeaCaseInput {
  key: string;
  title: string;
  content: string;
  status: IdeaMaturity;
  theme: string;
  maturityScore: number;
  triggerContext: string;
  nextQuestion: string;
  pinnedAt?: string;
}

const CASE_INPUTS: readonly IdeaCaseInput[] = [
  {
    key: '01',
    title: '灵感不该只是孤立的卡片',
    content:
      '记录下来的念头如果彼此不串联，过几天就只是一堆碎片；真正的价值在念头之间的衍生、引用与互相印证。',
    status: 'spark',
    theme: '灵感中枢',
    maturityScore: 18,
    triggerContext: '翻看一周前的灵感列表时发现每条都孤零零躺着',
    nextQuestion: '怎样在不增加记录负担的前提下自动发现灵感之间的关联？',
  },
  {
    key: '02',
    title: '用关系网络串起零散灵感',
    content:
      '以灵感为节点、关联为边，把散落的火花、孵化中的方向和可立项的独立篇放进同一张网，按主题聚类、按成长阶段着色。',
    status: 'growing',
    theme: '灵感中枢',
    maturityScore: 55,
    triggerContext: '对照 Obsidian Graph View 的双链体验',
    nextQuestion: '节点超过一百个时，应该按主题折叠还是按状态折叠？',
  },
  {
    key: '03',
    title: '灵感知识图谱视图',
    content:
      '灵感页的第三个视图：状态色阶 + 主题色相两层着色，置顶光晕与成熟度放大，悬停高亮相邻节点与边，点击直接进入灵感详情。',
    status: 'ready',
    theme: '灵感中枢',
    maturityScore: 86,
    triggerContext: '把 01 与 02 的讨论落到灵感页的视图切换上',
    nextQuestion: '图谱的边语义是否需要在界面上区分衍生 / 引用 / 合并 / 相关？',
    pinnedAt: '2026-12-28T09:00:00.000Z',
  },
  {
    key: '04',
    title: '本地优先的个人知识库',
    content:
      '数据默认落在自己的机器与服务端目录，离线可读、可迁移、可备份；AI 只是理解与分流的代理，密钥不出后端。',
    status: 'growing',
    theme: '本地优先',
    maturityScore: 64,
    triggerContext: '讨论个人数据归属与云端同步边界',
    nextQuestion: '跨设备同步的最小可用形态是什么？',
  },
  {
    key: '05',
    title: '导出与备份应该一键完成',
    content:
      '个人数据必须随时能打包带走；备份文件要能直接恢复成一整套对象与关联，而不是散落成一堆内部格式。',
    status: 'spark',
    theme: '本地优先',
    maturityScore: 22,
    triggerContext: '升级前手动复制数据目录时的担忧',
    nextQuestion: '备份包是否应包含附件原件与检索索引？',
  },
  {
    key: '06',
    title: '三秒记下，再慢慢整理',
    content:
      '记录入口要足够短：一句话、一张图、一段语音，先无摩擦地落下，再由 AI 分流到待办、笔记、灵感或日程，整理发生在记录之后。',
    status: 'ready',
    theme: '输入体验',
    maturityScore: 78,
    triggerContext: '对比打开 App 到真正说出想法的步骤数',
    nextQuestion: '语音与图片混合输入时，分流结果如何避免打断用户？',
  },
  {
    key: '07',
    title: '语音转写后的自动归类',
    content:
      '语音随手记转成文字后，根据内容自动判断该进灵感、待办还是日程，并补上标题与摘要，让口述也能沉淀成可检索的对象。',
    status: 'growing',
    theme: '输入体验',
    maturityScore: 48,
    triggerContext: '通勤路上用语音记下几个想法后',
    nextQuestion: '口述转写里的口头语应该保留还是自动清理？',
  },
  {
    key: '08',
    title: '旧版灵感白板草案',
    content:
      '早期用白板卡片平铺灵感的想法，已被「灵感知识图谱视图」吸收合并，保留作为演进记录。',
    status: 'archived',
    theme: '工具',
    maturityScore: 30,
    triggerContext: '整理灵感视图历史方案时归档',
    nextQuestion: '归档方案还需要保留交互原型吗？',
  },
];

function buildCaseObject(input: IdeaCaseInput, index: number): ShiguangObject {
  return {
    object_id: `${IDEA_GRAPH_CASE_PREFIX}${input.key}`,
    spec_urn: SPEC_URNS.IDEA,
    schema_version: '1.1.0',
    raw_entry_ids: [],
    tags: [IDEA_GRAPH_CASE_TAG, input.theme],
    privacy: { local_only: false, allow_vector: true },
    payload: {
      title: input.title,
      content: input.content,
      trigger_context: input.triggerContext,
      status: input.status,
      next_question: input.nextQuestion,
      theme: input.theme,
      maturity_score: input.maturityScore,
      pinned_at: input.pinnedAt ?? null,
    },
    field_locks: {},
    version_hlc: caseHlc(index),
    created_at: CASES_CREATED_AT,
    updated_at: CASES_UPDATED_AT,
  };
}

function caseRelation(
  srcKey: string,
  dstKey: string,
  kind: ObjectRelation['kind']
): ObjectRelation {
  return {
    src_id: `${IDEA_GRAPH_CASE_PREFIX}${srcKey}`,
    dst_id: `${IDEA_GRAPH_CASE_PREFIX}${dstKey}`,
    kind,
    actor_kind: 'human',
    created_at: CASES_RELATED_AT,
  };
}

/**
 * 关系存储方向遵循 shiguang 既有约定：
 * - derived_from：src = 子对象（衍生出的），dst = 父对象（来源）；
 * - merged_into：src = 被合并对象，dst = 目标对象；
 * - references / related_to：src → dst。
 */
export const IDEA_GRAPH_CASE_RELATIONS: readonly ObjectRelation[] = [
  caseRelation('02', '01', 'derived_from'),
  caseRelation('03', '02', 'derived_from'),
  caseRelation('07', '06', 'derived_from'),
  caseRelation('04', '01', 'related_to'),
  caseRelation('05', '04', 'references'),
  caseRelation('03', '06', 'references'),
  caseRelation('07', '02', 'related_to'),
  caseRelation('08', '03', 'merged_into'),
];

export const IDEA_GRAPH_CASE_OBJECTS: readonly ShiguangObject[] = CASE_INPUTS.map(
  (input, index) => buildCaseObject(input, index + 1)
);

export interface IdeaGraphCaseSeed {
  objects: readonly ShiguangObject[];
  relations: readonly ObjectRelation[];
}

/** 供 seed 脚本与单测共用的完整 case 数据。 */
export const IDEA_GRAPH_CASE_SEED: IdeaGraphCaseSeed = {
  objects: IDEA_GRAPH_CASE_OBJECTS,
  relations: IDEA_GRAPH_CASE_RELATIONS,
};