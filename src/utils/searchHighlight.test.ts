import test from 'node:test';
import assert from 'node:assert/strict';
import { splitHighlightSegments } from './searchHighlight';

test('splitHighlightSegments returns single unmatched segment for empty query', () => {
  assert.deepEqual(splitHighlightSegments('拾光个人中枢', '   '), [
    { text: '拾光个人中枢', match: false },
  ]);
});

test('splitHighlightSegments highlights multiple case-insensitive terms and escapes regex chars', () => {
  const segs = splitHighlightSegments('Review React+TS notes today', 'react+ts TODAY');
  assert.deepEqual(segs, [
    { text: 'Review ', match: false },
    { text: 'React+TS', match: true },
    { text: ' notes ', match: false },
    { text: 'today', match: true },
  ]);
});
