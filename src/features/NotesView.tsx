/**
 * 兼容导出（Item 135）：笔记页实现已迁至 `src/features/note/NotesView.tsx`
 * （`noteSchema` + `<ObjectPage/>`）；`App.tsx` 的 import 路径保持不变。
 */
export { NotesView, type NotesViewProps } from './note/NotesView';
