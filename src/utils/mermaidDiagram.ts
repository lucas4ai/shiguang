/**
 * MermaidBlock 的纯逻辑内核：主题变量、渲染串行队列、唯一渲染 id。
 *
 * 这里不 import mermaid、不触碰 DOM，方便在 Node 里直接单测
 * （`src/utils/mermaidDiagram.test.ts`）。真正的 mermaid 调用留在组件里。
 */
import type { MermaidConfig } from 'mermaid';

export type MermaidDiagramTheme = 'light' | 'dark';

/** 应用暗色主题挂在 `document.documentElement` 上的类名（见 App.tsx）。 */
export const MERMAID_DARK_CLASS = 'dark';

/** 当前页面是否处于暗色主题（由 root 的 `dark` 类决定）。 */
export function resolveMermaidTheme(isDarkClassPresent: boolean): MermaidDiagramTheme {
  return isDarkClassPresent ? 'dark' : 'light';
}

const LIGHT_THEME_VARIABLES: Record<string, string> = {
  primaryColor: '#eaf0ee',
  primaryBorderColor: '#2d6a62',
  primaryTextColor: '#1f2933',
  textColor: '#1f2933',
  lineColor: '#2d6a62',
  secondaryColor: '#f2f6f5',
  tertiaryColor: '#e6eeec',
  mainBkg: '#eaf0ee',
  nodeBorder: '#2d6a62',
  clusterBkg: '#f6f8f7',
  clusterBorder: '#b9cbc7',
  edgeLabelBackground: '#ffffff',
  titleColor: '#1f2933',
  background: '#ffffff',
};

const DARK_THEME_VARIABLES: Record<string, string> = {
  primaryColor: '#1c2a28',
  primaryBorderColor: '#6fb8ac',
  primaryTextColor: '#e8eef0',
  textColor: '#e8eef0',
  lineColor: '#7cc4b8',
  secondaryColor: '#16211f',
  tertiaryColor: '#121b1a',
  mainBkg: '#1c2a28',
  nodeBorder: '#6fb8ac',
  clusterBkg: '#131c1e',
  clusterBorder: '#2f4a4a',
  edgeLabelBackground: '#0f1518',
  titleColor: '#e8eef0',
  background: '#0f1518',
};

/** 给定主题生成 mermaid.initialize 的完整配置（浅色 / 暗色各一套可读配色）。 */
export function buildMermaidConfig(theme: MermaidDiagramTheme): MermaidConfig {
  const dark = theme === 'dark';
  return {
    startOnLoad: false,
    securityLevel: 'strict',
    theme: 'base',
    darkMode: dark,
    htmlLabels: true,
    fontFamily: 'inherit',
    themeVariables: {
      ...(dark ? DARK_THEME_VARIABLES : LIGHT_THEME_VARIABLES),
      darkMode: dark ? 'true' : 'false',
      fontFamily: 'inherit',
      fontSize: '14px',
    },
    flowchart: {
      // 不把 svg 压到 100% 宽：窄屏（iPhone 390px）压缩后标签只有 ~6px 高看不清，
      // 保留自然尺寸并在卡片内横向滚动。
      useMaxWidth: false,
      padding: 12,
    },
  };
}

export interface MermaidRenderResult {
  svg: string;
}

export type MermaidRenderIdFactory = () => string;

/** mermaid 10/11 的 render 走全局状态（config、body 上的临时节点），并发会互相踩。 */
export type SerialQueue = <T>(task: () => Promise<T>) => Promise<T>;

/**
 * 把任务排成严格串行的队列：前一个结束后才开始下一个；前一个抛错不阻塞后一个。
 */
export function createSerialQueue(): SerialQueue {
  let tail: Promise<void> = Promise.resolve();
  return function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = tail.then(task, task);
    tail = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  };
}

let renderIdCounter = 0;

/**
 * mermaid.render 需要一个文档内唯一的 id（它会用这个 id 造临时 DOM 并取回结果）。
 * 固定前缀 + 自增序号 + 随机后缀，避免同屏多个 MermaidBlock / 重渲染撞 id。
 */
export function createRenderIdFactory(prefix = 'mmd'): MermaidRenderIdFactory {
  const nonce = Math.random().toString(36).slice(2, 8);
  return () => {
    renderIdCounter += 1;
    return `${prefix}_${nonce}_${renderIdCounter}`;
  };
}

/** 把渲染异常拍成一行可展示的错误文案，保留 mermaid 原话便于排查。 */
export function formatMermaidError(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'string' && err.trim()) return err.trim();
  return '流程图渲染失败';
}
