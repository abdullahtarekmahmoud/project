import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { resolveWorkspacePath, inspectLocalProject, analyzeLocalRepository, scanLocalSecurity } from './local-project-tools.js';

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'fresnel-workspace-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return root;
}

test('workspace path resolver blocks traversal outside selected root', () => {
  const root = path.resolve(os.tmpdir(), 'fresnel-safe-root');
  assert.throws(() => resolveWorkspacePath(root, '../outside'), /escapes/);
});

test('local project explorer lists files and skips dependency folders', async (t) => {
  const root = await fixture(t);
  await fs.mkdir(path.join(root, 'src'), { recursive: true });
  await fs.mkdir(path.join(root, 'node_modules', 'ignored'), { recursive: true });
  await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({ name: 'sample', dependencies: { angular: '^19.0.0' } }));
  await fs.writeFile(path.join(root, 'src', 'main.ts'), 'export const ok = true;');
  await fs.writeFile(path.join(root, 'node_modules', 'ignored', 'index.js'), 'ignored');
  const result = await inspectLocalProject(root);
  assert.equal(result.totalFiles, 2);
  assert.ok(result.files.some((file) => file.path === 'src/main.ts'));
});

test('repository intelligence detects framework and produces stable path fingerprint', async (t) => {
  const root = await fixture(t);
  await fs.writeFile(path.join(root, 'package.json'), '{"name":"sample"}');
  await fs.writeFile(path.join(root, 'angular.json'), '{}');
  const first = await analyzeLocalRepository(root);
  const second = await analyzeLocalRepository(root);
  assert.ok(first.frameworks.includes('Angular'));
  assert.equal(first.indexFingerprint, second.indexFingerprint);
});

test('security scanner redacts possible secrets from evidence', async (t) => {
  const root = await fixture(t);
  await fs.writeFile(path.join(root, 'app.js'), "const token = 'ghp_abcdefghijklmnopqrstuvwxyz1234567890';");
  const result = await scanLocalSecurity(root);
  assert.equal(result.findings.length, 1);
  assert.equal(result.findings[0].evidence, '[REDACTED — potential secret value not stored]');
  assert.ok(!JSON.stringify(result).includes('ghp_'));
});
