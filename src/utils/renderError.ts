/**
 * 顶层渲染异常兜底文案（纯函数，便于单测；组件见
 * `src/components/shared/AppErrorBoundary.tsx`）。
 *
 * 背景：线上 r18 iPhone Safari 反馈「整屏 / 大块黑屏」：`main.tsx` 此前没有
 * ErrorBoundary，任一组件在渲染期 throw 都会让 React 卸载整棵树；暗色主题下
 * `html/body` 的 canvas 是 #000000，于是用户看到的就是一块纯黑屏（无法自恢复）。
 * 兜底页必须自带 canvas/ink 语义色 + 重新加载入口，保证亮暗两套主题都可见。
 */
export interface RenderErrorDescription {
  /** 固定标题（不含技术细节，避免吓到用户）。 */
  title: string;
  /** 一行可读错误摘要（供用户截图反馈）。 */
  detail: string;
  /** 解决建议。 */
  hint: string;
}

const MAX_DETAIL_CHARS = 240;

export function describeRenderError(error: unknown): RenderErrorDescription {
  let raw = '';
  if (error instanceof Error) {
    raw = error.message || error.name;
  } else if (typeof error === 'string') {
    raw = error;
  } else if (error && typeof error === 'object' && 'message' in error) {
    const maybe = (error as { message?: unknown }).message;
    if (typeof maybe === 'string') raw = maybe;
  }
  const clean = raw.replace(/\s+/g, ' ').trim();
  const detail =
    clean.length > MAX_DETAIL_CHARS ? `${clean.slice(0, MAX_DETAIL_CHARS - 1)}…` : clean;
  return {
    title: '页面渲染出了点问题',
    detail: detail || '未知错误（无错误信息）',
    hint: '数据保存在本机 / 服务端，重新加载不会丢；仍无法恢复时请截图这一屏反馈。',
  };
}
