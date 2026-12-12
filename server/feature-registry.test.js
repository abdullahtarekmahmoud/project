import test from 'node:test';
import assert from 'node:assert/strict';
import { getFeatureRegistry } from './feature-registry.js';

test('Fresnel V2 registry exposes exactly 40 uniquely identified capabilities', () => {
  const registry = getFeatureRegistry();
  assert.equal(registry.release, 'Fresnel V2');
  assert.equal(registry.total, 40);
  assert.equal(registry.features.length, 40);
  assert.equal(new Set(registry.features.map((item) => item.id)).size, 40);
  assert.deepEqual(
    registry.features.map((item) => item.number),
    Array.from({ length: 40 }, (_, index) => index + 1)
  );
  assert.ok(registry.features.every((item) =>
    ['available', 'partial', 'planned'].includes(item.status)
  ));
  assert.equal(
    Object.values(registry.counts).reduce((sum, count) => sum + count, 0),
    40
  );
});
