/**
 * DataView 单元格 inline 编辑器（design.md §24.6.1 #5 · Item 157）。
 *
 * 可写判定唯一出口 `isCellEditable`（复用 `boardDragWritable`：`def.writable !== false`
 * 且 `schema.writableFields` 含该字段 + 写入口存在）：
 * - status / enum / priority → `<select>`（options 中文标签）；date / datetime / time → 原生 input；
 *   number / money / percent / progress → `input[type=number]`；bool → checkbox；
 *   text / longtext / url / refs → `input[type=text]`；tags / subtasks 等保持只读（双击忽略）。
 * - 提交走调用方 `onCommit(value)` → `onMutate` / `schema.writeField`；Esc 取消（不写）；
 *   Enter 提交；失焦按控件提交（Esc 已取消时不再触发）。
 * - 编辑器沿用单元格档位（`.sg-dataview-cell-editor { font: inherit }`），不改字号。
 */
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react';
import type { ShiguangObject } from '@shiguang/core';
import type { ObjectViewSchema, ViewFieldDef } from './types';
import { boardDragWritable, normalizedFieldKeyValue } from './dataViewModel';

/** 支持 inline 编辑的字段 kind（tags 本轮按只读处理，见验收报告）。 */
const EDITABLE_KINDS: ReadonlySet<string> = new Set([
  'status',
  'enum',
  'priority',
  'text',
  'longtext',
  'url',
  'refs',
  'number',
  'money',
  'percent',
  'progress',
  'date',
  'datetime',
  'time',
  'bool',
]);

/** 可写字段判定（不可写字段双击/Enter 不进编辑）。 */
export function isCellEditable<T extends ShiguangObject>(
  schema: ObjectViewSchema<T>,
  def: Pick<ViewFieldDef<T>, 'key' | 'kind' | 'writable'>,
  canMutate = true
): boolean {
  if (!canMutate) return false;
  if (!EDITABLE_KINDS.has(def.kind)) return false;
  return boardDragWritable(schema, def.key, true);
}

function rawFieldValue(obj: unknown, key: string): unknown {
  const holder = (obj ?? {}) as Record<string, unknown>;
  const payload = holder['payload'];
  if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
    const record = payload as Record<string, unknown>;
    if (key in record) return record[key];
  }
  if (key in holder) return holder[key];
  return undefined;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** 编辑器初始值（raw → 控件可用字符串；枚举走 display 归一化）。 */
export function cellEditorValueOf<T extends ShiguangObject>(
  schema: ObjectViewSchema<T>,
  def: ViewFieldDef<T>,
  obj: T
): string {
  if (def.kind === 'bool') {
    return rawFieldValue(obj, def.key) === true ? 'true' : 'false';
  }
  if (def.options && def.options.length > 0) {
    return normalizedFieldKeyValue(schema, def, obj);
  }
  const raw = rawFieldValue(obj, def.key);
  if (raw === null || raw === undefined) return '';
  if (def.kind === 'date') return String(raw).slice(0, 10);
  if (def.kind === 'datetime') {
    const date = new Date(String(raw));
    if (Number.isNaN(date.getTime())) return '';
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(
      date.getHours()
    )}:${pad2(date.getMinutes())}`;
  }
  if (def.kind === 'time') {
    const date = new Date(String(raw));
    if (Number.isNaN(date.getTime())) return String(raw).slice(0, 5);
    return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  }
  if (typeof raw === 'boolean') return raw ? 'true' : 'false';
  if (Array.isArray(raw)) return raw.map((item) => String(item)).join(', ');
  return String(raw);
}

/** 提交值（bool 规范化为 'true'/'false'；datetime-local → ISO 8601）。 */
export function cellEditorCommitValue(def: Pick<ViewFieldDef, 'kind'>, value: string): string {
  if (def.kind === 'bool') return value === 'true' ? 'true' : 'false';
  if (def.kind === 'datetime' && value && !/Z$|[+-]\d\d:\d\d$/.test(value)) {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) return date.toISOString();
  }
  return value;
}

const NUMERIC_INPUT_KINDS: ReadonlySet<string> = new Set([
  'number',
  'money',
  'percent',
  'progress',
]);

export interface DataViewCellEditorProps<T extends ShiguangObject> {
  schema: ObjectViewSchema<T>;
  def: ViewFieldDef<T>;
  obj: T;
  onCommit: (value: string) => void;
  onCancel: () => void;
}

export function DataViewCellEditor<T extends ShiguangObject>({
  schema,
  def,
  obj,
  onCommit,
  onCancel,
}: DataViewCellEditorProps<T>) {
  const initialRef = useRef<string | null>(null);
  if (initialRef.current === null) initialRef.current = cellEditorValueOf(schema, def, obj);
  const [value, setValue] = useState(initialRef.current);
  const doneRef = useRef(false);
  const controlRef = useRef<HTMLInputElement | HTMLSelectElement | null>(null);

  useEffect(() => {
    const el = controlRef.current;
    if (!el) return;
    el.focus();
    if (el instanceof HTMLInputElement && el.type !== 'checkbox') el.select();
  }, []);

  const finish = (commit: boolean) => {
    if (doneRef.current) return;
    doneRef.current = true;
    if (commit) onCommit(cellEditorCommitValue(def, value));
    else onCancel();
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      finish(true);
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      finish(false);
    }
  };

  const sharedProps = {
    'data-cell-editor': 'true',
    'aria-label': def.label,
    className: 'sg-dataview-cell-editor min-w-0 max-w-full',
    style: { font: 'inherit', lineHeight: 'inherit', color: 'inherit' } as const,
    onKeyDown: handleKeyDown,
    onClick: (event: ReactMouseEvent) => event.stopPropagation(),
    onDoubleClick: (event: ReactMouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
    },
    onBlur: () => finish(true),
  };

  if (
    (def.kind === 'status' || def.kind === 'enum' || def.kind === 'priority') &&
    def.options &&
    def.options.length > 0
  ) {
    return (
      <select
        {...sharedProps}
        ref={(el) => {
          controlRef.current = el;
        }}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        className={`${sharedProps.className} cursor-pointer border border-accent/60 bg-surface px-1 py-0`}
      >
        {def.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    );
  }

  if (def.kind === 'bool') {
    return (
      <input
        {...sharedProps}
        ref={(el) => {
          controlRef.current = el;
        }}
        type="checkbox"
        checked={value === 'true'}
        onChange={(event) => setValue(event.target.checked ? 'true' : 'false')}
        className={`${sharedProps.className} cursor-pointer`}
      />
    );
  }

  const inputType =
    def.kind === 'date'
      ? 'date'
      : def.kind === 'datetime'
        ? 'datetime-local'
        : def.kind === 'time'
          ? 'time'
          : NUMERIC_INPUT_KINDS.has(def.kind)
            ? 'number'
            : 'text';

  return (
    <input
      {...sharedProps}
      ref={(el) => {
        controlRef.current = el;
      }}
      type={inputType}
      value={value}
      onChange={(event) => setValue(event.target.value)}
      className={`${sharedProps.className} w-full border border-accent/60 bg-surface px-1 py-0`}
    />
  );
}
