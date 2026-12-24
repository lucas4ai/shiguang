import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SEARCH_FIELD_WEIGHT_OVERRIDES,
  SEARCH_FIELD_WEIGHTS,
  SEARCH_PHRASE_BONUS,
  SPEC_URNS,
  collectSchemaSearchablePaths,
  getSearchFieldLabel,
  getSearchFieldWeight,
  listSpecs,
} from './index';

test('search-config 同源: every weight override is declared by its schema search_index', () => {
  const allSpecs = new Set(listSpecs().map((s) => s.spec_urn));
  assert.deepEqual(Object.keys(SEARCH_FIELD_WEIGHT_OVERRIDES).sort(), Array.from(allSpecs).sort());

  for (const [specUrn, overrides] of Object.entries(SEARCH_FIELD_WEIGHT_OVERRIDES)) {
    const declared = collectSchemaSearchablePaths(specUrn);
    // envelope `tags` and structural `title` (title_field) are always valid
    declared.add('tags');
    declared.add('title');
    for (const path of Object.keys(overrides)) {
      assert.ok(declared.has(path), `${specUrn}: weight override '${path}' is not declared in schema search_index`);
    }
  }
});

test('schema search_index covers all decision fields (media location/extracted_meta, task logs)', () => {
  assert.ok(collectSchemaSearchablePaths(SPEC_URNS.MEDIA).has('location'));
  assert.ok(collectSchemaSearchablePaths(SPEC_URNS.MEDIA).has('extracted_meta'));
  assert.ok(collectSchemaSearchablePaths(SPEC_URNS.TASK).has('logs'));
  assert.ok(collectSchemaSearchablePaths(SPEC_URNS.NOTE).has('aliases'));
  assert.ok(collectSchemaSearchablePaths(SPEC_URNS.TODO).has('subtasks[].text'));
  assert.ok(collectSchemaSearchablePaths(SPEC_URNS.CLIP).has('site_name'));
});

test('getSearchFieldWeight: per-object overrides win, bucket defaults fill the gaps', () => {
  assert.equal(getSearchFieldWeight(SPEC_URNS.NOTE, 'aliases'), 2.5);
  assert.equal(getSearchFieldWeight(SPEC_URNS.NOTE, 'body_md'), 1);
  assert.equal(getSearchFieldWeight(SPEC_URNS.NOTE, 'history'), 0.5);
  assert.equal(getSearchFieldWeight(SPEC_URNS.TODO, 'subtasks[].text'), 1.2);
  assert.equal(getSearchFieldWeight(SPEC_URNS.TASK, 'logs'), 0.8);
  assert.equal(getSearchFieldWeight(SPEC_URNS.CLIP, 'snapshot_md'), 0.8);
  // facet not overridden falls back to bucket default, unknown field to body-level 1
  assert.equal(getSearchFieldWeight(SPEC_URNS.TODO, 'status'), SEARCH_FIELD_WEIGHTS.facets);
  assert.equal(getSearchFieldWeight('urn:shiguang:object:custom:1', 'anything'), 1);
  assert.equal(SEARCH_PHRASE_BONUS, 3);
});

test('getSearchFieldLabel: human labels with path fallback', () => {
  assert.equal(getSearchFieldLabel('title'), '标题');
  assert.equal(getSearchFieldLabel('aliases'), '别名');
  assert.equal(getSearchFieldLabel('subtasks[].text'), '子任务');
  assert.equal(getSearchFieldLabel('history'), '历史输入');
  assert.equal(getSearchFieldLabel('future_field'), 'future_field');
});
