import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createAmbientSceneState,
  spawnRipple,
  stepAmbientScene,
} from './ambientWaterScene';

test('createAmbientSceneState initializes bounded motes, ripples, and skiff', () => {
  const scene = createAmbientSceneState();
  assert.ok(scene.motes.length >= 10);
  assert.ok(scene.ripples.length >= 1);
  assert.ok(scene.skiff.x > 0.5 && scene.skiff.x < 1);
});

test('stepAmbientScene advances skiff, spawns/fades ripples, and wraps motes cleanly', () => {
  const scene = createAmbientSceneState();
  const initialSkiffX = scene.skiff.x;

  for (let i = 0; i < 60; i += 1) {
    stepAmbientScene(scene, 0.04);
  }

  assert.notEqual(scene.skiff.x, initialSkiffX);
  assert.ok(scene.elapsed > 2);
  for (const mote of scene.motes) {
    assert.ok(mote.x >= 0 && mote.x <= 1);
    assert.ok(mote.y >= 0 && mote.y <= 1);
  }
});

test('spawnRipple caps simultaneous ripples and clamps coordinates', () => {
  const scene = createAmbientSceneState();
  for (let i = 0; i < 20; i += 1) {
    spawnRipple(scene, 1.4, -0.2, 'amber');
  }
  assert.ok(scene.ripples.length <= 12);
  assert.ok(scene.ripples[0].x <= 0.95);
  assert.ok(scene.ripples[0].y >= 0.12);
});
