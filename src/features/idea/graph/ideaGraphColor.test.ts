import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import {
  ARCHIVED_COLOR,
  IDEA_STATUS_COLORS,
  isArchived,
  isReady,
  maturityScoreOf,
  nodeColor,
  nodeEmphasis,
  statusColor,
  stableHash,
  themeColor,
  themeHue,
} from './ideaGraphColor';

function makeIdea(payload: Record<string, unknown>): ShiguangObject {
  const created = '2026-01-01T00:00:00.000Z';
  return {
    object_id: 'idea_color',
    spec_urn: SPEC_URNS.IDEA,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: created,
    updated_at: created,
  };
}

test('status colors use a shallow-to-deep ladder with existing design tokens', () => {
  assert.equal(statusColor('spark'), 'var(--sg-status-warning)');
  assert.equal(statusColor('growing'), 'var(--sg-status-info)');
  assert.equal(statusColor('ready'), 'var(--sg-status-success)');
  assert.equal(statusColor('archived'), 'var(--sg-status-muted)');
  assert.equal(IDEA_STATUS_COLORS.archived, ARCHIVED_COLOR);
  assert.equal(isArchived('archived'), true);
  assert.equal(isReady('ready'), true);
});

test('theme color hashes the same theme to the same hue and separates themes', () => {
  assert.equal(themeColor(' 产品 '), themeColor('产品'));
  assert.equal(themeHue(' 产品 '), themeHue('产品'));
  assert.notEqual(themeHue('产品'), themeHue('城市'));
  assert.match(themeColor('产品'), /^hsl\(\d+ 62% 52%\)$/);
});

test('nodeColor switches by mode and archives stay gray in both modes', () => {
  const status = nodeColor('spark', 'status');
  assert.equal(status.fill, 'var(--sg-status-warning)');
  const theme = nodeColor('spark', 'theme', '产品');
  assert.equal(theme.fill, themeColor('产品'));
  const fallback = nodeColor('spark', 'theme', '   ');
  assert.equal(fallback.fill, 'var(--sg-status-warning)');
  const archivedTheme = nodeColor('archived', 'theme', '产品');
  assert.equal(archivedTheme.fill, ARCHIVED_COLOR);
  assert.equal(archivedTheme.stroke, 'var(--sg-ink-muted)');
});

test('maturityScoreOf clamps to 0-100 and defaults to 0', () => {
  assert.equal(maturityScoreOf(makeIdea({})), 0);
  assert.equal(maturityScoreOf(makeIdea({ maturity_score: 85 })), 85);
  assert.equal(maturityScoreOf(makeIdea({ maturity_score: 140 })), 100);
  assert.equal(maturityScoreOf(makeIdea({ maturity_score: -10 })), 0);
  assert.equal(maturityScoreOf(makeIdea({ maturity_score: 'high' })), 0);
});

test('nodeEmphasis flags pinned, enlarged ready nodes and score tiers', () => {
  const plain = nodeEmphasis(makeIdea({ status: 'spark' }), 'spark');
  assert.deepEqual(plain, {
    pinned: false,
    enlarged: false,
    sizeTier: 0,
    strokeWidth: 1.25,
    radius: 10,
  });

  const ready = nodeEmphasis(makeIdea({ maturity_score: 60 }), 'ready');
  assert.equal(ready.enlarged, true);
  assert.equal(ready.sizeTier, 1);
  assert.equal(ready.radius, 15);
  assert.equal(ready.strokeWidth, 2);

  const pinned = nodeEmphasis(
    makeIdea({ pinned_at: '2026-01-01T00:00:00.000Z', maturity_score: 90 }),
    'ready'
  );
  assert.equal(pinned.pinned, true);
  assert.equal(pinned.sizeTier, 2);
  assert.equal(pinned.radius, 17);
  assert.equal(pinned.strokeWidth, 2.5);

  const emptyPin = nodeEmphasis(makeIdea({ pinned_at: '   ' }), 'spark');
  assert.equal(emptyPin.pinned, false);
});

test('stableHash is deterministic and unsigned', () => {
  assert.equal(stableHash('产品'), stableHash('产品'));
  assert.equal(stableHash('产品') >= 0, true);
  assert.notEqual(stableHash('产品'), stableHash('城市'));
});
