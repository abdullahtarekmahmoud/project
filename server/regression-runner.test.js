import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { detectRegressionCommand, compareRegressionRuns } from './regression-runner.js';

test('detects npm test script without executing arbitrary project commands', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'fresnel-regression-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({ scripts: { test: 'vitest run' } }));
  const plan = await detectRegressionCommand(root);
  assert.equal(plan.label, 'npm run test');
  assert.deepEqual(plan.args, ['run', 'test']);
  assert.equal(plan.command.includes(' '), false);
});

test('reports regression, recovery and persistent failure correctly', () => {
  const baseline = { passed: true, durationMs: 100, command: 'npm test' };
  assert.equal(compareRegressionRuns(baseline, { passed: false, durationMs: 120, command: 'npm test' }).status, 'regression');
  assert.equal(compareRegressionRuns({ ...baseline, passed: false }, baseline).status, 'recovered');
  assert.equal(compareRegressionRuns({ ...baseline, passed: false }, { ...baseline, passed: false }).status, 'still-failing');
});

test('requires both test snapshots for comparison', () => {
  assert.throws(() => compareRegressionRuns(null, { passed: true }), /Both baseline/);
});
