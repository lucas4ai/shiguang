/**
 * Item 147 验收基线 · 冻结契约（contract.mjs）
 *
 * 本文件是「先冻结的验收规范」的单一事实来源：对象目录 / 默认视图集 / 字段清单 /
 * 对齐矩阵 / 排版登记表 / 必须提供的 DOM 钩子。验收脚本只读本文件，不读 src/。
 * 实现 worker 修完后必须让 `scripts/verify-v3-*.mjs` 全绿；如需扩展能力，先改规范文档
 * 与本文件（由 owner/规范维护者确认），不得反向放任脚本变红。
 */

export const SPEC_URNS = {
  todo: 'urn:shiguang:object:todo:1',
  note: 'urn:shiguang:object:note:1',
  media: 'urn:shiguang:object:media:1',
  idea: 'urn:shiguang:object:idea:1',
  task: 'urn:shiguang:object:task:1',
  clip: 'urn:shiguang:object:clip:1',
  bill: 'urn:shiguang:object:bill:1',
  event: 'urn:shiguang:object:event:1',
  contact: 'urn:shiguang:object:contact:1',
};

export const CUSTOM_SPEC_URN = 'urn:shiguang:object:custom:booklist:1';
export const CUSTOM_LABEL = '书单';

/**
 * 默认视图集合（审计 §1.4 / design.md §24.3 目标口径）：
 *  - 待办/任务/灵感/账单/日程/联系人/剪藏/自定义 = ['table']
 *  - 笔记 = ['list','gallery']，默认激活 list
 *  - 视觉 = ['gallery']，默认激活 gallery
 *  - 灵感 graph 为额外视图例外（≤1 个，不计入默认集，但不允许出现 board/feed/timeline）
 */
export const OBJECTS = [
  {
    key: 'todo',
    label: '待办',
    urn: SPEC_URNS.todo,
    viewId: 'todo',
    defaultViews: ['table'],
    defaultActive: 'table',
    customizable: true,
    groupFields: ['status', 'priority'],
  },
  {
    key: 'task',
    label: '任务',
    urn: SPEC_URNS.task,
    viewId: 'task',
    defaultViews: ['table'],
    defaultActive: 'table',
    groupFields: ['status'],
  },
  {
    key: 'idea',
    label: '灵感',
    urn: SPEC_URNS.idea,
    viewId: 'idea',
    defaultViews: ['table'],
    defaultActive: 'table',
    groupFields: ['status'],
  },
  {
    key: 'note',
    label: '笔记',
    urn: SPEC_URNS.note,
    viewId: 'note',
    defaultViews: ['list', 'gallery'],
    defaultActive: 'list',
    groupFields: ['status', 'category'],
  },
  {
    key: 'media',
    label: '视觉',
    urn: SPEC_URNS.media,
    viewId: 'media',
    defaultViews: ['gallery'],
    defaultActive: 'gallery',
    groupFields: ['review', 'media_kind'],
  },
  {
    key: 'bill',
    label: '账单',
    urn: SPEC_URNS.bill,
    viewId: 'bill',
    defaultViews: ['table'],
    defaultActive: 'table',
    groupFields: ['status', 'billing_cycle'],
  },
  {
    key: 'event',
    label: '日程',
    urn: SPEC_URNS.event,
    viewId: 'event',
    defaultViews: ['table'],
    defaultActive: 'table',
    groupFields: ['status', 'priority', 'time_bucket'],
  },
  {
    key: 'contact',
    label: '联系人',
    urn: SPEC_URNS.contact,
    viewId: 'contact',
    defaultViews: ['table'],
    defaultActive: 'table',
    groupFields: ['status', 'category'],
  },
  {
    key: 'clip',
    label: '剪藏',
    urn: SPEC_URNS.clip,
    viewId: 'clip',
    defaultViews: ['table'],
    defaultActive: 'table',
    groupFields: ['review', 'archive'],
  },
  {
    key: 'custom',
    label: CUSTOM_LABEL,
    urn: CUSTOM_SPEC_URN,
    viewId: `custom:${CUSTOM_SPEC_URN}`,
    defaultViews: ['table'],
    defaultActive: 'table',
    groupFields: ['genre'],
    custom: true,
  },
];

/** 辅助对象：无状态/枚举字段的自定义对象（验证 board 类型置灰 + 说明）。 */
export const PLAIN_CUSTOM_SPEC_URN = 'urn:shiguang:object:custom:plainlist:1';
export const PLAIN_OBJECT = {
  key: 'plaincustom',
  label: '纯文本清单',
  urn: PLAIN_CUSTOM_SPEC_URN,
  viewId: `custom:${PLAIN_CUSTOM_SPEC_URN}`,
  defaultViews: ['table'],
  defaultActive: 'table',
  groupFields: [],
  custom: true,
  noBoard: true,
};

/** 视图类型（可创建目录，design.md §24.3）。 */
export const VIEW_TYPES = ['table', 'board', 'gallery', 'list', 'feed', 'timeline'];

/**
 * 字段清单（审计 §2.2 对照表 + `git show 1fa6bba` 旧实现 + 目标恢复清单）。
 *
 * outlets 语义：
 *   'config'  字段配置面板（`[data-field-config-row]`）与表格列（全字段展开后 `th[data-column-key]`）
 *   'filter'  筛选面板字段下拉（`[data-filter-field]` 的 option value，含派生 optgroup）
 *   'any'     以上任一出口可达即算通过（系统/长文/派生字段允许只进筛选）
 *   'search'  搜索命中（见 `search` 断言段，由脚本直接测）
 * defaultVisible: 默认视图中必须可见（owner 点名字段不得被 defaultHidden 隐藏）
 */
export const FIELD_CONTRACT = {
  todo: {
    fields: [
      { key: 'title', kind: 'text', outlets: ['config'], defaultVisible: true },
      { key: 'status', kind: 'status', outlets: ['config'], defaultVisible: true },
      { key: 'priority', kind: 'priority', outlets: ['config'], defaultVisible: true },
      { key: 'due_at', kind: 'datetime', outlets: ['config'], defaultVisible: true },
      { key: 'subtasks', kind: 'subtasks', outlets: ['config'], defaultVisible: true },
      { key: 'recurrence', kind: 'text', outlets: ['config'], defaultVisible: true },
      { key: 'tags', kind: 'tags', outlets: ['config'], defaultVisible: true },
      { key: 'notes', kind: 'longtext', outlets: ['config', 'filter'], defaultVisible: false },
      { key: 'updated_at', kind: 'datetime', outlets: ['config', 'filter'], defaultVisible: false },
      // 审计 §2.2「spec 字段未进新 schema/filter」待办 6 项：至少筛选可达
      { key: 'started_at', kind: 'datetime', outlets: ['any'] },
      { key: 'completed_at', kind: 'datetime', outlets: ['any'] },
      { key: 'cancelled_at', kind: 'datetime', outlets: ['any'] },
      { key: 'reminder_at', kind: 'datetime', outlets: ['any'] },
      { key: 'recurrence_rule', kind: 'text', outlets: ['any'] },
      { key: 'location', kind: 'text', outlets: ['any'] },
    ],
    derivedFilters: [{ key: 'overdue', expectOptions: ['overdue', 'upcoming', 'none'] }],
  },
  task: {
    fields: [
      { key: 'title', kind: 'text', outlets: ['config'], defaultVisible: true },
      { key: 'status', kind: 'status', outlets: ['config'], defaultVisible: true },
      { key: 'permission_scope', kind: 'enum', outlets: ['config'], defaultVisible: true },
      { key: 'artifacts', kind: 'number', outlets: ['config'], defaultVisible: true },
      { key: 'logs', kind: 'number', outlets: ['config'], defaultVisible: true },
      { key: 'content', kind: 'longtext', outlets: ['config'], defaultVisible: true },
      { key: 'updated_at', kind: 'datetime', outlets: ['config'], defaultVisible: true },
      { key: 'created_at', kind: 'datetime', outlets: ['config', 'filter'], defaultVisible: false },
      { key: 'summary', kind: 'longtext', outlets: ['config', 'filter'], defaultVisible: false },
      { key: 'tags', kind: 'tags', outlets: ['config', 'filter'], defaultVisible: false },
      // 审计 §2.2 任务 7 项系统字段：至少筛选可达
      { key: 'completed_at', kind: 'datetime', outlets: ['any'] },
      { key: 'reminder_at', kind: 'datetime', outlets: ['any'] },
      { key: 'requested_by', kind: 'text', outlets: ['any'] },
      { key: 'estimate_minutes', kind: 'number', outlets: ['any'] },
      { key: 'runtime', kind: 'text', outlets: ['any'] },
      { key: 'approval_reasons', kind: 'tags', outlets: ['any'] },
      { key: 'error_message', kind: 'text', outlets: ['any'] },
    ],
    derivedFilters: [],
  },
  idea: {
    fields: [
      { key: 'title', kind: 'text', outlets: ['config'], defaultVisible: true },
      { key: 'status', kind: 'status', outlets: ['config'], defaultVisible: true },
      { key: 'content', kind: 'longtext', outlets: ['config'], defaultVisible: true },
      { key: 'trigger_context', kind: 'text', outlets: ['config'], defaultVisible: true },
      { key: 'tags', kind: 'tags', outlets: ['config'], defaultVisible: true },
      { key: 'updated_at', kind: 'datetime', outlets: ['config'], defaultVisible: true },
      { key: 'created_at', kind: 'datetime', outlets: ['config', 'filter'], defaultVisible: false },
      { key: 'pinned_at', kind: 'bool', outlets: ['config', 'filter'], defaultVisible: false },
      { key: 'next_question', kind: 'longtext', outlets: ['config', 'filter'], defaultVisible: false },
    ],
    derivedFilters: [],
  },
  note: {
    fields: [
      { key: 'title', kind: 'text', outlets: ['config'], defaultVisible: true },
      { key: 'status', kind: 'status', outlets: ['config'], defaultVisible: true },
      { key: 'category', kind: 'text', outlets: ['config'], defaultVisible: true },
      { key: 'summary', kind: 'longtext', outlets: ['config'], defaultVisible: true },
      { key: 'tags', kind: 'tags', outlets: ['config'], defaultVisible: true },
      { key: 'word_count', kind: 'number', outlets: ['config'], defaultVisible: true },
      { key: 'updated_at', kind: 'datetime', outlets: ['config'], defaultVisible: true },
      { key: 'created_at', kind: 'datetime', outlets: ['config', 'filter'], defaultVisible: false },
      { key: 'pinned_at', kind: 'bool', outlets: ['config', 'filter'], defaultVisible: false },
      { key: 'aliases', kind: 'tags', outlets: ['config', 'filter'], defaultVisible: false },
      // 审计 §2.2 笔记 9 项 spec 字段：至少筛选可达
      { key: 'content', kind: 'longtext', outlets: ['any'] },
      { key: 'key_points', kind: 'tags', outlets: ['any'] },
      { key: 'media_refs', kind: 'refs', outlets: ['any'] },
      { key: 'cover_ref', kind: 'text', outlets: ['any'] },
      { key: 'render_mode', kind: 'enum', outlets: ['any'] },
      { key: 'reviewed_at', kind: 'datetime', outlets: ['any'] },
      { key: 'reminder_at', kind: 'datetime', outlets: ['any'] },
      { key: 'reading_minutes', kind: 'number', outlets: ['any'] },
      { key: 'last_edited_at', kind: 'datetime', outlets: ['any'] },
    ],
    derivedFilters: [],
  },
  media: {
    fields: [
      { key: 'title', kind: 'text', outlets: ['config'], defaultVisible: true },
      { key: 'media_kind', kind: 'enum', outlets: ['config'], defaultVisible: true },
      { key: 'review', kind: 'status', outlets: ['config'], defaultVisible: true },
      { key: 'caption', kind: 'longtext', outlets: ['config'], defaultVisible: true },
      { key: 'captured_at', kind: 'datetime', outlets: ['config'], defaultVisible: true },
      { key: 'tags', kind: 'tags', outlets: ['config'], defaultVisible: true },
      { key: 'ocr_text', kind: 'longtext', outlets: ['config', 'filter'], defaultVisible: false },
      { key: 'location', kind: 'text', outlets: ['config', 'filter'], defaultVisible: false },
      { key: 'duration_s', kind: 'text', outlets: ['config', 'filter'], defaultVisible: false },
      { key: 'updated_at', kind: 'datetime', outlets: ['config', 'filter'], defaultVisible: false },
    ],
    derivedFilters: [{ key: 'has_ocr', expectOptions: null }],
  },
  bill: {
    fields: [
      { key: 'title', kind: 'text', outlets: ['config'], defaultVisible: true },
      { key: 'status', kind: 'status', outlets: ['config'], defaultVisible: true },
      { key: 'amount', kind: 'money', outlets: ['config'], defaultVisible: true },
      { key: 'billing_cycle', kind: 'enum', outlets: ['config'], defaultVisible: true },
      { key: 'category', kind: 'text', outlets: ['config'], defaultVisible: true },
      { key: 'account', kind: 'text', outlets: ['config'], defaultVisible: true },
      { key: 'due_at', kind: 'date', outlets: ['config'], defaultVisible: true },
      { key: 'tags', kind: 'tags', outlets: ['config'], defaultVisible: true },
      { key: 'auto_renew', kind: 'bool', outlets: ['config', 'filter'], defaultVisible: false },
      { key: 'reminder_at', kind: 'datetime', outlets: ['config', 'filter'], defaultVisible: false },
      { key: 'notes', kind: 'longtext', outlets: ['config', 'filter'], defaultVisible: false },
      { key: 'updated_at', kind: 'datetime', outlets: ['config', 'filter'], defaultVisible: false },
      { key: 'currency', kind: 'enum', outlets: ['any'] },
    ],
    derivedFilters: [],
  },
  event: {
    fields: [
      { key: 'title', kind: 'text', outlets: ['config'], defaultVisible: true },
      { key: 'status', kind: 'status', outlets: ['config'], defaultVisible: true },
      { key: 'time', kind: 'time', outlets: ['config'], defaultVisible: true },
      { key: 'recurrence', kind: 'text', outlets: ['config'], defaultVisible: true },
      { key: 'location', kind: 'text', outlets: ['config'], defaultVisible: true },
      { key: 'attendees', kind: 'refs', outlets: ['config'], defaultVisible: true },
      { key: 'tags', kind: 'tags', outlets: ['config'], defaultVisible: true },
      { key: 'priority', kind: 'priority', outlets: ['config'], defaultVisible: true },
      { key: 'start_at', kind: 'datetime', outlets: ['config'], defaultVisible: true },
      { key: 'all_day', kind: 'bool', outlets: ['config', 'filter'], defaultVisible: false },
      { key: 'reminder_at', kind: 'datetime', outlets: ['config', 'filter'], defaultVisible: false },
      { key: 'content', kind: 'longtext', outlets: ['config', 'filter'], defaultVisible: false },
      { key: 'updated_at', kind: 'datetime', outlets: ['config', 'filter'], defaultVisible: false },
      // 审计 §2.2 日程 6 项 + 派生
      { key: 'end_at', kind: 'datetime', outlets: ['any'] },
      { key: 'key_points', kind: 'tags', outlets: ['any'] },
      { key: 'media_refs', kind: 'refs', outlets: ['any'] },
      { key: 'captured_at', kind: 'datetime', outlets: ['any'] },
      { key: 'reviewed_at', kind: 'datetime', outlets: ['any'] },
      { key: 'recurrence_rule', kind: 'text', outlets: ['any'] },
    ],
    derivedFilters: [{ key: 'time_bucket', expectOptions: ['today', 'upcoming', 'past'] }],
  },
  contact: {
    fields: [
      { key: 'title', kind: 'text', outlets: ['config'], defaultVisible: true },
      { key: 'status', kind: 'status', outlets: ['config'], defaultVisible: true },
      { key: 'category', kind: 'text', outlets: ['config'], defaultVisible: true },
      { key: 'phone', kind: 'text', outlets: ['config'], defaultVisible: true },
      { key: 'email', kind: 'text', outlets: ['config'], defaultVisible: true },
      { key: 'organization', kind: 'text', outlets: ['config'], defaultVisible: true },
      { key: 'location', kind: 'text', outlets: ['config'], defaultVisible: true },
      { key: 'birthday', kind: 'date', outlets: ['config'], defaultVisible: true },
      { key: 'tags', kind: 'tags', outlets: ['config'], defaultVisible: true },
      { key: 'summary', kind: 'longtext', outlets: ['config', 'filter'], defaultVisible: false },
      { key: 'reminder_at', kind: 'datetime', outlets: ['config', 'filter'], defaultVisible: false },
      { key: 'updated_at', kind: 'datetime', outlets: ['config', 'filter'], defaultVisible: false },
      // 审计 §2.2 联系人丢失字段
      { key: 'avatar_ref', kind: 'text', outlets: ['any'] },
      { key: 'is_self', kind: 'bool', outlets: ['any'] },
      { key: 'nicknames', kind: 'tags', outlets: ['any'] },
      { key: 'anniversaries', kind: 'tags', outlets: ['any'] },
      { key: 'content', kind: 'longtext', outlets: ['any'] },
    ],
    derivedFilters: [{ key: 'upcoming_celebration', expectOptions: null }],
  },
  clip: {
    fields: [
      { key: 'title', kind: 'text', outlets: ['config'], defaultVisible: true },
      { key: 'review', kind: 'status', outlets: ['config'], defaultVisible: true },
      { key: 'site_name', kind: 'text', outlets: ['config'], defaultVisible: true },
      { key: 'excerpt', kind: 'longtext', outlets: ['config'], defaultVisible: true },
      { key: 'archive', kind: 'enum', outlets: ['config', 'filter'], defaultVisible: true },
      { key: 'tags', kind: 'tags', outlets: ['config'], defaultVisible: true },
      { key: 'captured_at', kind: 'datetime', outlets: ['config'], defaultVisible: true },
      { key: 'source_url', kind: 'url', outlets: ['config'], defaultVisible: true },
      { key: 'progress', kind: 'progress', outlets: ['config', 'filter'], defaultVisible: true },
      { key: 'content', kind: 'longtext', outlets: ['config', 'filter'], defaultVisible: false },
      { key: 'updated_at', kind: 'datetime', outlets: ['config', 'filter'], defaultVisible: false },
      { key: 'key_points', kind: 'tags', outlets: ['any'] },
      { key: 'reviewed_at', kind: 'datetime', outlets: ['any'] },
    ],
    derivedFilters: [{ key: 'has_excerpt', expectOptions: null }],
  },
  custom: {
    fields: [
      { key: 'title', kind: 'text', outlets: ['config'], defaultVisible: true },
      { key: 'author', kind: 'text', outlets: ['config'], defaultVisible: true },
      { key: 'rating', kind: 'number', outlets: ['config'], defaultVisible: true },
      { key: 'price', kind: 'money', outlets: ['config'], defaultVisible: true },
      { key: 'read', kind: 'bool', outlets: ['config'], defaultVisible: true },
      { key: 'genre', kind: 'enum', outlets: ['config'], defaultVisible: true },
      { key: 'published_at', kind: 'date', outlets: ['config'], defaultVisible: true },
      { key: 'tags', kind: 'tags', outlets: ['config'], defaultVisible: true },
      { key: 'numbers', kind: 'tags', outlets: ['config'], defaultVisible: true },
      { key: 'notes', kind: 'longtext', outlets: ['config'], defaultVisible: true },
      { key: 'updated_at', kind: 'datetime', outlets: ['config', 'filter'], defaultVisible: false },
    ],
    derivedFilters: [{ key: 'has_tags', expectOptions: null }],
    /** 非 string array 字段必须保留为可读列（审计 §2.2 自定义）。 */
    nonStringArrayField: 'numbers',
  },
};

/** 对齐矩阵（task / design.md §4.3 + 冻结口径）。 */
export const ALIGN_BY_KIND = {
  text: 'left',
  longtext: 'left',
  enum: 'left',
  priority: 'left',
  status: 'left',
  tags: 'left',
  refs: 'left',
  url: 'left',
  number: 'right',
  money: 'right',
  percent: 'right',
  progress: 'right',
  date: 'right',
  datetime: 'right',
  time: 'right',
  subtasks: 'right',
  bool: 'center',
  actions: 'center',
  selection: 'center',
};

/** 排版登记表（task / design.md §21）。允许值用 ±0.6px 容差比较。 */
export const TYPOGRAPHY_RULES = {
  fontSizes: [11, 12, 14, 16, 18, 20],
  fontWeights: [400, 500, 600],
  brandWeightWhitelistText: '拾光',
  // 允许行高（px），按字号；含审计 §5.3 明确登记的日历 / Markdown / tag mark 例外
  allowedLineHeights: {
    11: [14, 11],
    12: [17, 16.8, 16.2, 13.2, 18, 19.2],
    14: [24, 23.8, 21, 21.7],
    16: [24, 22.4, 23.2, 21.6],
    18: [24, 21.6],
    20: [28],
  },
  // 允许 letterSpacing（大写微标签 0.02em = 0.24px @12 / 0.22px @11）
  maxUppercaseLetterSpacingEm: 0.021,
};

/**
 * 冻结的 DOM 契约（实现 worker 需提供的钩子；已存在的沿用现有属性）。
 * 这些属性是验收脚本与实现之间的接口：缺失即视为未实现（fail，不崩溃）。
 */
export const DOM_CONTRACT = {
  // 已存在（Item 134–143）
  root: '[data-dataview]',
  pane: '.sg-view-pane:not([hidden])',
  tabs: '[data-dataview-tabs]',
  tab: '[data-dataview-tab]',
  tabAdd: '[data-dataview-tab-add]',
  tabMenu: '[data-dataview-tab-menu]',
  tabAction: (action) => `[data-tab-action="${action}"]`,
  createPanel: '[data-dataview-create-panel]',
  createName: '[data-create-view-name]',
  createType: (type) => `[data-create-view-type="${type}"]`,
  createSubmit: '[data-create-view-submit]',
  toolbar: '[data-dataview-toolbar]',
  search: '[data-dataview-search]',
  groupSelect: '[data-dataview-group]',
  groupWrap: '[data-dataview-group-wrap]',
  toolbarBtn: (name) => `[data-dataview-toolbar-btn="${name}"]`,
  panel: (name) => `[data-dataview-panel="${name}"]`,
  fieldConfig: '[data-dataview-field-config]',
  fieldRow: (key) => `[data-field-config-row="${key}"]`,
  fieldVisible: (key) => `[data-field-visible="${key}"]`,
  filterPanel: '[data-dataview-filter-panel]',
  filterAdd: '[data-filter-add]',
  filterField: '[data-filter-field="0"]',
  tableGrid: '[data-dataview-table-grid]',
  tableCards: '[data-dataview-table-cards]',
  header: '[data-dataview-header]',
  th: (key) => `th[data-column-key="${key}"]`,
  td: (key) => `td[data-cell-key="${key}"]`,
  row: '[data-dataview-row]',
  groupRow: (value) => `[data-dataview-group-row="${value}"]`,
  // 统一分组头（table/list/gallery 均需提供；table 可同时保留 data-dataview-group-row）
  groupHeader: '[data-dataview-group-header]',
  groupHeaderByValue: (value) => `[data-dataview-group-header="${value}"]`,
  groupToggle: '[data-group-toggle]',
  list: '[data-dataview-list]',
  gallery: '[data-dataview-gallery]',
  board: '[data-dataview-board]',
  feed: '[data-dataview-feed]',
  timeline: '[data-dataview-timeline]',
  // 目标形态（审计 §4 / §24 修复后需新增；缺失 = fail）
  rowDragAttr: 'data-drag-row', // 必须落在 <tr> 上（不是只落在 th）
  groupToggleTarget: '[data-group-toggle]', // 分组行折叠按钮，带 aria-expanded
  selectionHeaderCell: '[data-selection-col]',
  selectAll: '[data-select-all]',
  rowSelect: (id) => `[data-row-select="${id}"]`,
  selectionCount: '[data-selection-count]',
  selectionClear: '[data-selection-clear]',
  newRow: '[data-dataview-new-row]',
  columnMenu: '[data-column-menu]',
  columnAction: (action) => `[data-column-action="${action}"]`,
  contextMenu: '[data-dataview-context-menu]',
  contextAction: (action) => `[data-context-action="${action}"]`,
  cellEditor: '[data-cell-editor]',
  formModal: '[role="dialog"]',
  titleBadge: (kind) => `[data-title-badge="${kind}"]`, // pin / archived / self / avatar
  titleCheck: '[data-title-check]', // 待办标题前完成勾选
  fieldAffix: (kind) => `[data-field-affix="${kind}"]`, // celebration / due-tone 等
  monthGroup: '[data-gallery-month-group]',
  horizontalFade: '[data-dataview-hscroll-hint]',
};
