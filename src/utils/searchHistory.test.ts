import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSearchHistory, recordSearchTerm } from './searchHistory';

test('search history: dedupes, prepends, caps and survives reload', () => {
  const map = new Map<string, string>();
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        map.set(k, v);
      },
    },
  };
  try {
    assert.deepEqual(loadSearchHistory(), []);
    recordSearchTerm('白板');
    recordSearchTerm('同步协议');
    recordSearchTerm('白板');
    assert.deepEqual(loadSearchHistory(), ['白板', '同步协议']);
    for (let i = 0; i < 25; i += 1) recordSearchTerm(`词${i}`);
    assert.equal(loadSearchHistory().length, 20);
    recordSearchTerm('   ');
    assert.equal(loadSearchHistory().length, 20);
  } finally {
    delete (globalThis as { window?: unknown }).window;
  }
});
