import { useEffect, useState } from 'react';

/**
 * 手机断点（<768px）监听：与 ScopeComposer / TodoCalendar 的
 * `matchMedia('(max-width: 767px)')` 口径一致，集中成 hook 供布局降级
 * （手机单工具条页头 / 过滤收敛进弹层）使用。
 *
 * 首帧读一次 `matches`（SSR 环境返回 false），再订阅 change 事件同步，
 * 保证桌面 ↔ 手机窗口拖拽时布局实时切换、不重挂载。
 */
export function useMobileViewport(): boolean {
  const [mobile, setMobile] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(max-width: 767px)').matches;
  });
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const sync = () => setMobile(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  return mobile;
}
