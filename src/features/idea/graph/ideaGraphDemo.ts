/**
 * 灵感图谱演示数据 v2（真实用户视角的灵感网络，见 scripts/seed-idea-graph.ts）。
 *
 * 固定 ID 前缀 `idea_demo_` 是演示数据保留区：seed 脚本只写 / 只删这个前缀
 * （以及 v1 遗留的 `idea_case_` 前缀），绝不触碰用户已有对象。
 *
 * 结构（28 条 / 41 条关联 / 5 个自然主题簇）：
 * - 产品与体验 6 条：零摩擦入口 → 本地优先 → 场景提醒 / 批量整理 / 问答检索 / 专属入口；
 * - AI 与工作流 7 条：先分类再确认 → 会议待办 / 别名表 / 端侧小模型 / 指令模板 / 上下文 / 追问；
 * - 阅读与写作 5 条：一句话批注 → 批注成稿 / 讲清一件事 / 一张卡片 / 收藏前先问；
 * - 生活与健康 5 条：起床时间 → 体检记录 / 散步复盘 / 到期清单 / 周末空白；
 * - 商业与创投 5 条：报价模板 → 订阅流失 / 垂直天花板 / 流失访谈 / 现金流。
 * 关联混用 derived_from（演进链）/ related_to（互相印证）/ references（引用）/
 * merged_into（合并归档），并含产品↔AI、产品↔阅读、产品↔生活、AI↔商业、
 * AI↔阅读、生活↔商业等跨簇桥接。
 */
import {
  SPEC_URNS,
  type IdeaMaturity,
  type ObjectRelation,
  type ShiguangObject,
} from '@shiguang/core';

export const IDEA_GRAPH_DEMO_PREFIX = 'idea_demo_';
/** v1 演示数据前缀：`--clean` 一并清理，避免新旧演示数据混在图里。 */
export const IDEA_GRAPH_DEMO_LEGACY_PREFIXES = ['idea_case_'] as const;

const DEMO_CREATED_AT = '2026-12-29T02:00:00.000Z';
const DEMO_UPDATED_AT = '2026-12-29T02:30:00.000Z';
const DEMO_RELATED_AT = '2026-12-29T02:40:00.000Z';

function demoHlc(sequence: number): string {
  return `0000000003000-${String(sequence).padStart(5, '0')}-ideaDemo`;
}

interface DemoIdeaInput {
  key: string;
  title: string;
  content: string;
  status: IdeaMaturity;
  theme: string;
  maturityScore: number;
  triggerContext: string;
  tags: readonly string[];
  nextQuestion?: string;
  pinnedAt?: string;
}

const DEMO_INPUTS: readonly DemoIdeaInput[] = [
  // ---- 产品与体验 ---------------------------------------------------------
  {
    key: '01',
    title: '把「记一下」做成真正的零摩擦入口',
    content:
      '打开应用到落下第一条内容，最好控制在一个动作以内：不用先选类型，也不用先想归类。语音、拍照、粘贴链接都先统一进收件箱，等有空时再批量整理。',
    status: 'ready',
    theme: '产品与体验',
    maturityScore: 88,
    triggerContext: '晚上回家想起白天路上冒出的三件事，打开应用却先被要求选类型',
    tags: ['产品', '输入体验', '收件箱'],
    nextQuestion: '收件箱里攒到多少条时应该提醒做一次批量整理？',
    pinnedAt: '2026-12-29T02:20:00.000Z',
  },
  {
    key: '02',
    title: '离线也能用的本地优先记录',
    content:
      '地铁里信号断断续续时，最需要记东西。所有输入应该先落本机，再在恢复网络后静默同步；冲突时按字段合并，而不是整条覆盖。',
    status: 'growing',
    theme: '产品与体验',
    maturityScore: 62,
    triggerContext: '早高峰地铁里记了一条会议想法，出站才发现一直转圈没发出去',
    tags: ['产品', '本地优先', '离线'],
    nextQuestion: '语音和图片要不要延迟上传，优先保证文字先同步？',
  },
  {
    key: '03',
    title: '给每条内容加一个「回来的理由」',
    content:
      '很多记录不是当时有用，而是一周后某件事发生时需要翻出来。保存时可以顺手写一个触发场景，比如「下次和老王聊合作时提醒我这条」。',
    status: 'spark',
    theme: '产品与体验',
    maturityScore: 20,
    triggerContext: '翻到两周前随手记的一条报价思路，才发现正好能用上',
    tags: ['产品', '回忆', '场景'],
    nextQuestion: '触发场景用自由文本，还是从联系人和日程里选？',
  },
  {
    key: '04',
    title: '批量整理应该像分拣快递一样快',
    content:
      '收件箱清理不该是逐条打开发呆。左右滑动就能分到待办、笔记、日程，重复的直接合并，没用的丢进回收站，一分钟处理二十条才算合格。',
    status: 'spark',
    theme: '产品与体验',
    maturityScore: 34,
    triggerContext: '出差前攒了四十多条语音和照片，整理起来比记录还累',
    tags: ['产品', '整理', '交互'],
  },
  {
    key: '05',
    title: '搜索框应该能直接回答问题',
    content:
      '想找的往往不是某条记录，而是「上次和房东谈的押金是多少」这种结论。搜索除了列结果，还应该用一句话汇总命中的几条记录，并附上出处。',
    status: 'spark',
    theme: '产品与体验',
    maturityScore: 24,
    triggerContext: '交房租前想确认押金条款，翻了十几条记录才拼出答案',
    tags: ['产品', '检索', 'AI'],
    nextQuestion: '汇总答案引用原件时，要不要直接跳到原文位置？',
  },
  {
    key: '06',
    title: '给重要的人和事留一个专属入口',
    content:
      '联系人、纪念日、常买的订阅都是重复出现的高频对象。首页应该留一块固定区域，把快到期的账单、快到的生日和答应过的事排在一起。',
    status: 'archived',
    theme: '产品与体验',
    maturityScore: 18,
    triggerContext: '同一天收到续费提醒和生日提醒，却分别在两个页面里',
    tags: ['产品', '提醒', '首页'],
  },

  // ---- AI 与工作流 --------------------------------------------------------
  {
    key: '07',
    title: '让 AI 先分类，再让我确认',
    content:
      '分类交给模型做初判最省事，但结果不能直接落库不让人看见。把模型判断和理由显示在一行里，一键接受或改判，用几次之后规则就稳定了。',
    status: 'growing',
    theme: 'AI 与工作流',
    maturityScore: 66,
    triggerContext: '第一次用自动分流时，把一条购物清单分进了账单',
    tags: ['AI', '分类', '协作'],
    nextQuestion: '被改判的结果要不要沉淀成偏好规则？',
  },
  {
    key: '08',
    title: '工作流里的 AI 应该少说话多交活',
    content:
      '会议结束十分钟内能拿到三样东西就够：决议、待办、责任人。不要长篇总结，也不要在每条待办后面加解释，格式稳定比文采重要。',
    status: 'growing',
    theme: 'AI 与工作流',
    maturityScore: 54,
    triggerContext: '评审会后整理纪要，人工摘待办花了四十分钟',
    tags: ['AI', '会议', '效率'],
    nextQuestion: '待办的责任人从参会名单里猜，还是留空让人补？',
  },
  {
    key: '09',
    title: '给模型准备一份「公司黑话」字典',
    content:
      '同一个项目在不同群里叫三个名字，模型经常把它们当成三件事。整理一份别名表和常用缩写，分类和检索的准确率应该能立刻上一个台阶。',
    status: 'spark',
    theme: 'AI 与工作流',
    maturityScore: 26,
    triggerContext: '搜项目代号搜不到，才发现记录里写的是另一个简称',
    tags: ['AI', '检索', '术语'],
    nextQuestion: '别名表让用户手填，还是从历史记录里自动发现？',
  },
  {
    key: '10',
    title: '本地小模型足够处理一半的分流',
    content:
      '判断是待办还是备注这种粗分类，不需要联网大模型。端侧跑一个几亿参数的小模型先处理掉明显的情况，把复杂长文本再交给云端，速度和隐私都更稳。',
    status: 'spark',
    theme: 'AI 与工作流',
    maturityScore: 32,
    triggerContext: '统计了一下，百分之六十的记录都是三十字以内的短句',
    tags: ['AI', '端侧', '成本'],
    nextQuestion: '端侧和云端分流结果不一致时，以哪边为准？',
  },
  {
    key: '11',
    title: '把重复劳动交给固定的指令模板',
    content:
      '每周写周报、每月整理报销、每季度复盘，这些任务的结构几乎不变。把它们存成模板，只要把当周记录拖进去，就能生成固定格式的初稿。',
    status: 'spark',
    theme: 'AI 与工作流',
    maturityScore: 41,
    triggerContext: '连续三周周五下午都在重复整理同一份周报',
    tags: ['AI', '工作流', '模板'],
    nextQuestion: '模板里哪些段落必须保留人工修改痕迹？',
  },
  {
    key: '12',
    title: '上下文比提示词更值钱',
    content:
      '同一个模型，给它三句话的背景和给它三个月的记录，产出完全不是一个水平。与其反复调提示词，不如把项目、联系人、历史决策整理成一份可更新的上下文。',
    status: 'ready',
    theme: 'AI 与工作流',
    maturityScore: 82,
    triggerContext: '换了个新对话窗口，模型立刻忘了这个项目的验收标准',
    tags: ['AI', '上下文', '工作流'],
    nextQuestion: '上下文快照多久更新一次，增量还是全量重建？',
    pinnedAt: '2026-12-29T02:25:00.000Z',
  },
  {
    key: '13',
    title: '让 AI 学会在不确定时停下来',
    content:
      '把「明天下午三点见」分到日程时，如果没说是哪一天，系统应该追问一句，而不是默默定到今天。宁可多问一句，也别把错误结果塞进日历。',
    status: 'spark',
    theme: 'AI 与工作流',
    maturityScore: 18,
    triggerContext: '一条没说日期的语音被记成了当天的日程，差点白跑一趟',
    tags: ['AI', '可靠性', '日程'],
    nextQuestion: '追问阈值怎么定：跟时间词有关就追问，还是看置信度？',
  },

  // ---- 阅读与写作 ---------------------------------------------------------
  {
    key: '14',
    title: '划线的下一步应该是写一句话',
    content:
      '读完就忘不是因为没划线，而是没用自己的话重述。每次划线后强制写一句「这对我有什么用」，哪怕只写十个字，记忆留存也完全不同。',
    status: 'growing',
    theme: '阅读与写作',
    maturityScore: 57,
    triggerContext: '翻到上个月读完的书，划线密密麻麻，却想不起为什么划',
    tags: ['阅读', '笔记', '写作'],
    nextQuestion: '一句话批注按书聚合，还是按主题聚合？',
  },
  {
    key: '15',
    title: '把零散批注攒成一篇初稿',
    content:
      '同一个主题下的十句话批注，其实已经有一篇文章的骨架。按主题把批注拖到一起，排个顺序，补上过渡句，初稿就有了，剩下的才是打磨。',
    status: 'growing',
    theme: '阅读与写作',
    maturityScore: 61,
    triggerContext: '准备写公众号时发现素材散在四本书的笔记里',
    tags: ['写作', '阅读', '初稿'],
    nextQuestion: '初稿阶段要不要保留每条批注的出处链接？',
  },
  {
    key: '16',
    title: '写作从「讲清楚一件事」开始',
    content:
      '别一开始就想着体系化输出。先挑一件最近反复想起的小事，用三百字讲清楚前因后果，读者能复述出来，这篇就算合格。',
    status: 'spark',
    theme: '阅读与写作',
    maturityScore: 28,
    triggerContext: '写作课老师让每个人交一篇三百字短文，卡了一周写不出来',
    tags: ['写作', '练习', '表达'],
    nextQuestion: '选题从最近三个月的记录里挑，还是从待办里挑？',
  },
  {
    key: '17',
    title: '读完一本书只输出一张卡片',
    content:
      '与其整理二十条读书笔记，不如只留一张：这本书改变了我哪个想法，以及接下来要试的一件小事。三个月后回看，一张卡片比二十条摘抄有用。',
    status: 'spark',
    theme: '阅读与写作',
    maturityScore: 22,
    triggerContext: '读完《深度工作》只记得「要专注」三个字',
    tags: ['阅读', '复盘', '行动'],
    nextQuestion: '一张卡片要不要绑定一个可执行的行动？',
  },
  {
    key: '18',
    title: '收藏文章前先问「我会读吗」',
    content:
      '收藏夹里的文章打开率不到一成。改进办法不是换工具，而是收藏时写下什么时候会读它：今晚、周末，还是下个月写相关内容时。',
    status: 'archived',
    theme: '阅读与写作',
    maturityScore: 15,
    triggerContext: '清收藏夹时发现两百多篇从未打开的链接',
    tags: ['阅读', '收藏', '习惯'],
  },

  // ---- 生活与健康 ---------------------------------------------------------
  {
    key: '19',
    title: '睡眠质量先看起床时间',
    content:
      '记录入睡时间很难坚持，但起床闹钟是天然的记录点。连续两周记录起床时间，再对照当天的精神状态，比任何手环数据都好坚持。',
    status: 'growing',
    theme: '生活与健康',
    maturityScore: 52,
    triggerContext: '手环戴了三个月，睡眠分没看懂，最后只看步数',
    tags: ['健康', '睡眠', '习惯'],
    nextQuestion: '周末和工作日的起床时间要不要分开统计？',
  },
  {
    key: '20',
    title: '把体检报告拍下来存成可搜索的记录',
    content:
      '每年体检报告都在邮箱里过一遍就忘。把关键指标拍照存下来，按年份排在一起，比对比医生说得更有印象，也方便复诊时直接给医生看。',
    status: 'spark',
    theme: '生活与健康',
    maturityScore: 25,
    triggerContext: '复查时医生问去年指标多少，翻手机找了十分钟',
    tags: ['健康', '体检', '记录'],
    nextQuestion: '化验单识别错数字时怎么标记确认？',
  },
  {
    key: '21',
    title: '晚饭后散步十五分钟是最便宜的复盘',
    content:
      '不走神刷手机，也不想工作，就把当天觉得别扭的一件小事在脑子里过一遍。很多想不通的问题，是在小区花坛边上想明白的。',
    status: 'spark',
    theme: '生活与健康',
    maturityScore: 21,
    triggerContext: '连续加班两周，晚上散步时反而想通了排期问题',
    tags: ['生活', '复盘', '健康'],
    nextQuestion: '散步时想到的事怎么记下来，又不打断走路节奏？',
  },
  {
    key: '22',
    title: '给家里每个物品一个到期提醒',
    content:
      '净水器滤芯、电动车年检、护照有效期，这些事情一年只发生一次，记不住才正常。建个到期清单提前一个月提醒，比贴在冰箱上可靠。',
    status: 'growing',
    theme: '生活与健康',
    maturityScore: 47,
    triggerContext: '换季清洗空调才想起来去年忘了洗',
    tags: ['生活', '提醒', '清单'],
    nextQuestion: '更换周期按购买时间算，还是按上次更换时间算？',
  },
  {
    key: '23',
    title: '周末安排一段没有安排的空白',
    content:
      '把周末排满和上班没区别。刻意留出两小时不安排任何事，不预设做什么，往往这段时间会冒出最想做的事。',
    status: 'spark',
    theme: '生活与健康',
    maturityScore: 30,
    triggerContext: '连着三个周末赶场，周一反而比周五还累',
    tags: ['生活', '节奏', '时间'],
  },

  // ---- 商业与创投 ---------------------------------------------------------
  {
    key: '24',
    title: '小生意最缺的是可复用的报价模板',
    content:
      '给客户报价每次都要从头拼服务项和价格，改两行就能发出去的模板其实价值很高。把常见套餐、增项和付款节奏存成模板，成交速度至少快一半。',
    status: 'growing',
    theme: '商业与创投',
    maturityScore: 63,
    triggerContext: '同一个客户类型第三次从零写报价单',
    tags: ['商业', '模板', '销售'],
    nextQuestion: '报价模板要不要按客户类型自动带出折扣上限？',
  },
  {
    key: '25',
    title: '订阅生意的流失都藏在续费前两周',
    content:
      '用户不是某天突然决定退订，而是在续费提醒出现时才开始想「我还用不用得上」。续费前两周的使用数据和客服记录，比问卷更能预测流失。',
    status: 'spark',
    theme: '商业与创投',
    maturityScore: 28,
    triggerContext: '看了一份续费数据，取消高峰集中在扣费前三天',
    tags: ['商业', '订阅', '留存'],
    nextQuestion: '续费前要不要主动推送一次使用回顾？',
  },
  {
    key: '26',
    title: '垂直工具的天花板取决于客单价而非用户数',
    content:
      '面向个人用户的工具可以做到很大的日活，但付费率常年个位数。同样一万人，面向小团队的客单价可能是个人版十倍，选赛道前先算清楚这笔账。',
    status: 'growing',
    theme: '商业与创投',
    maturityScore: 49,
    triggerContext: '对比两份行业报告，个人效率工具与团队工具的 ARPU 差距悬殊',
    tags: ['商业', '定价', '增长'],
    nextQuestion: '个人版和团队版共用一个产品，什么阶段拆分定价？',
  },
  {
    key: '27',
    title: '早期项目最有用的反馈来自不买单的人',
    content:
      '愿意付费的老用户会容忍很多缺陷，因为他们已经用起来了。真正能暴露问题的是试用三天就离开的人，他们不欠情面，理由也最直接。',
    status: 'spark',
    theme: '商业与创投',
    maturityScore: 19,
    triggerContext: '整理试用流失访谈，理由集中指向同一个上手步骤',
    tags: ['商业', '反馈', '增长'],
  },
  {
    key: '28',
    title: '现金流比增长率更早决定团队生死',
    content:
      '小团队最容易犯的错是按融资后的规模招人，却按融资前的收入花钱。把每月固定支出和回款周期写在同一张表上，能提前三个月看到危险。',
    status: 'ready',
    theme: '商业与创投',
    maturityScore: 79,
    triggerContext: '朋友的公司签了大单却差点发不出工资，因为回款周期九十天',
    tags: ['商业', '现金流', '经营'],
    nextQuestion: '现金储备提醒的阈值设成能撑几个月？',
  },
];

function buildDemoObject(input: DemoIdeaInput, index: number): ShiguangObject {
  return {
    object_id: `${IDEA_GRAPH_DEMO_PREFIX}${input.key}`,
    spec_urn: SPEC_URNS.IDEA,
    schema_version: '1.1.0',
    raw_entry_ids: [],
    tags: [...input.tags],
    privacy: { local_only: false, allow_vector: true },
    payload: {
      title: input.title,
      content: input.content,
      trigger_context: input.triggerContext,
      status: input.status,
      ...(input.nextQuestion ? { next_question: input.nextQuestion } : {}),
      theme: input.theme,
      maturity_score: input.maturityScore,
      pinned_at: input.pinnedAt ?? null,
    },
    field_locks: {},
    version_hlc: demoHlc(index),
    created_at: DEMO_CREATED_AT,
    updated_at: DEMO_UPDATED_AT,
  };
}

function demoRelation(
  srcKey: string,
  dstKey: string,
  kind: ObjectRelation['kind']
): ObjectRelation {
  return {
    src_id: `${IDEA_GRAPH_DEMO_PREFIX}${srcKey}`,
    dst_id: `${IDEA_GRAPH_DEMO_PREFIX}${dstKey}`,
    kind,
    actor_kind: 'human',
    created_at: DEMO_RELATED_AT,
  };
}

/**
 * 关系存储方向遵循 shiguang 既有约定：
 * - derived_from：src = 子对象（衍生出的），dst = 父对象（来源）；
 * - merged_into：src = 被合并对象，dst = 目标对象；
 * - references / related_to：src → dst。
 */
export const IDEA_GRAPH_DEMO_RELATIONS: readonly ObjectRelation[] = [
  // 产品与体验（内部）
  demoRelation('02', '01', 'derived_from'),
  demoRelation('03', '02', 'derived_from'),
  demoRelation('04', '01', 'derived_from'),
  demoRelation('05', '01', 'derived_from'),
  demoRelation('04', '02', 'related_to'),
  demoRelation('05', '03', 'references'),
  demoRelation('06', '01', 'merged_into'),
  demoRelation('04', '05', 'related_to'),
  // AI 与工作流（内部）
  demoRelation('08', '07', 'derived_from'),
  demoRelation('09', '07', 'derived_from'),
  demoRelation('10', '07', 'related_to'),
  demoRelation('11', '08', 'related_to'),
  demoRelation('12', '11', 'derived_from'),
  demoRelation('13', '07', 'references'),
  demoRelation('09', '10', 'related_to'),
  demoRelation('13', '08', 'references'),
  // 阅读与写作（内部）
  demoRelation('15', '14', 'derived_from'),
  demoRelation('16', '14', 'derived_from'),
  demoRelation('17', '14', 'related_to'),
  demoRelation('16', '17', 'references'),
  demoRelation('18', '17', 'merged_into'),
  demoRelation('15', '16', 'related_to'),
  // 生活与健康（内部）
  demoRelation('20', '19', 'derived_from'),
  demoRelation('21', '19', 'related_to'),
  demoRelation('22', '21', 'related_to'),
  demoRelation('23', '21', 'references'),
  demoRelation('22', '23', 'related_to'),
  // 商业与创投（内部）
  demoRelation('25', '24', 'related_to'),
  demoRelation('26', '25', 'derived_from'),
  demoRelation('26', '27', 'related_to'),
  demoRelation('27', '28', 'references'),
  demoRelation('25', '28', 'references'),
  // 跨簇桥接
  demoRelation('01', '12', 'related_to'),
  demoRelation('05', '17', 'related_to'),
  demoRelation('22', '28', 'related_to'),
  demoRelation('21', '27', 'related_to'),
  demoRelation('10', '26', 'related_to'),
  demoRelation('16', '21', 'related_to'),
  demoRelation('03', '22', 'references'),
  demoRelation('11', '24', 'related_to'),
  demoRelation('12', '15', 'references'),
];

export const IDEA_GRAPH_DEMO_OBJECTS: readonly ShiguangObject[] = DEMO_INPUTS.map(
  (input, index) => buildDemoObject(input, index + 1)
);

export interface IdeaGraphDemoSeed {
  objects: readonly ShiguangObject[];
  relations: readonly ObjectRelation[];
}

/** 供 seed 脚本与单测共用的完整演示数据 v2。 */
export const IDEA_GRAPH_DEMO_SEED: IdeaGraphDemoSeed = {
  objects: IDEA_GRAPH_DEMO_OBJECTS,
  relations: IDEA_GRAPH_DEMO_RELATIONS,
};

/** 演示数据保留前缀判定（含 v1 遗留前缀，供 --clean 与安全校验共用）。 */
export function isIdeaGraphDemoId(id: string): boolean {
  return (
    id.startsWith(IDEA_GRAPH_DEMO_PREFIX) ||
    IDEA_GRAPH_DEMO_LEGACY_PREFIXES.some((prefix) => id.startsWith(prefix))
  );
}