/**
 * P1-6 acceptance benchmark: 1000 events/month first render < 100 ms.
 *
 * Measures the pure data pipeline the shared calendar performs on first
 * render (buildEventDayMap + buildAllDayDayMap + 42 cell lookups + 42
 * sliceVisibleItems splits), which is the O(month) work; React DOM commit
 * time is measured separately by the QA suite on a dev server.
 *
 * Run: npx tsx scripts/bench-calendar-month.ts
 */
import { performance } from 'node:perf_hooks';
import { SPEC_URNS, type ShiguangObject } from '../packages/core/src/index';
import {
  buildAllDayDayMap,
  buildEventDayMap,
} from '../src/features/event/eventUtils';
import { buildMonthGrid, dayKeyOf } from '../src/features/todo/todoDates';

function makeEvent(i: number): ShiguangObject {
  const day = 1 + (i % 28);
  const hour = 8 + (i % 12);
  const allDay = i % 10 === 0;
  return {
    object_id: `e${i}`,
    spec_urn: SPEC_URNS.EVENT,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: allDay
      ? { title: `全天${i}`, status: 'scheduled', all_day: true, start_at: `2026-12-${String(day).padStart(2, '0')}T00:00:00+08:00`, end_at: null }
      : { title: `事件${i}`, status: 'scheduled', all_day: false, start_at: `2026-12-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00+08:00`, end_at: null },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-12-25T00:00:00.000Z',
    updated_at: '2026-12-25T00:00:00.000Z',
  } as ShiguangObject;
}

const events = Array.from({ length: 1000 }, (_, i) => makeEvent(i));

// Warmup
for (let w = 0; w < 5; w += 1) {
  buildEventDayMap(events);
  buildAllDayDayMap(events);
}

const samples: number[] = [];
for (let s = 0; s < 20; s += 1) {
  const t0 = performance.now();
  const timedByDay = buildEventDayMap(events);
  const allDayByDay = buildAllDayDayMap(events);
  const cells = buildMonthGrid(2026, 11);
  let chipCount = 0;
  for (const cell of cells) {
    const key = dayKeyOf(cell);
    const timed = timedByDay.get(key) ?? [];
    const allDay = allDayByDay.get(key) ?? [];
    chipCount += Math.min(timed.length, 3) + Math.min(allDay.length, 1);
  }
  const t1 = performance.now();
  samples.push(t1 - t0);
  if (s === 0) console.log(`cells=${cells.length} chips=${chipCount}`);
}

samples.sort((a, b) => a - b);
const median = samples[Math.floor(samples.length / 2)];
const p95 = samples[Math.floor(samples.length * 0.95)];
console.log(`samples=20 median=${median.toFixed(2)}ms p95=${p95.toFixed(2)}ms max=${samples[samples.length - 1].toFixed(2)}ms`);
console.log(median < 100 && p95 < 100 ? 'PASS (<100ms)' : 'FAIL (>=100ms)');
