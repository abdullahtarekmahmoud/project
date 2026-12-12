import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveWorkspacePath } from './local-project-tools.js';

const MAX_OUTPUT = 48_000;
const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000;

async function exists(file) {
  try { await fs.access(file); return true; } catch { return false; }
}

export async function detectRegressionCommand(root) {
  const { root: safeRoot } = resolveWorkspacePath(root, '.');
  const packagePath = path.join(safeRoot, 'package.json');
  if (await exists(packagePath)) {
    let pkg;
    try { pkg = JSON.parse(await fs.readFile(packagePath, 'utf8')); } catch { throw new Error('package.json is invalid JSON.'); }
    const scripts = pkg.scripts || {};
    const candidates = ['test', 'test:ci', 'test:all'];
    const selected = candidates.find((name) => typeof scripts[name] === 'string' && scripts[name].trim());
    if (selected) return { ecosystem: 'node', command: process.platform === 'win32' ? 'npm.cmd' : 'npm', args: ['run', selected], label: 'npm run ' + selected };
    if (typeof scripts.build === 'string' && scripts.build.trim()) return { ecosystem: 'node', command: process.platform === 'win32' ? 'npm.cmd' : 'npm', args: ['run', 'build'], label: 'npm run build', kind: 'build-only' };
  }
  if (await exists(path.join(safeRoot, 'pytest.ini')) || await exists(path.join(safeRoot, 'pyproject.toml')) || await exists(path.join(safeRoot, 'tests'))) {
    if (await exists(path.join(safeRoot, 'pyproject.toml')) || await exists(path.join(safeRoot, 'pytest.ini'))) return { ecosystem: 'python', command: 'pytest', args: ['-q'], label: 'pytest -q' };
  }
  if (await exists(path.join(safeRoot, 'go.mod'))) return { ecosystem: 'go', command: 'go', args: ['test', './...'], label: 'go test ./...' };
  if (await exists(path.join(safeRoot, 'Cargo.toml'))) return { ecosystem: 'rust', command: 'cargo', args: ['test'], label: 'cargo test' };
  if ((await fs.readdir(safeRoot)).some((name) => name.endsWith('.sln') || name.endsWith('.csproj'))) return { ecosystem: 'dotnet', command: 'dotnet', args: ['test'], label: 'dotnet test' };
  throw new Error('No supported test command was detected. Add a package.json test script, pytest configuration, go.mod, Cargo.toml, or .NET solution.');
}

export async function runRegressionTests(root, { timeoutMs = DEFAULT_TIMEOUT_MS, runner = spawn } = {}) {
  const { root: safeRoot } = resolveWorkspacePath(root, '.');
  const plan = await detectRegressionCommand(safeRoot);
  const startedAt = new Date().toISOString();
  const started = Date.now();
  return await new Promise((resolve) => {
    let output = '';
    let settled = false;
    const child = runner(plan.command, plan.args, {
      cwd: safeRoot,
      shell: process.platform === 'win32',
      windowsHide: true,
      env: { ...process.env, CI: 'true', FORCE_COLOR: '0' },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    const append = (chunk) => { output = (output + String(chunk)).slice(-MAX_OUTPUT); };
    child.stdout?.on('data', append);
    child.stderr?.on('data', append);
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        ...result,
        ecosystem: plan.ecosystem,
        command: plan.label,
        startedAt,
        durationMs: Date.now() - started,
        output
      });
    };
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      finish({ status: 'timeout', exitCode: null, passed: false, error: 'Test command exceeded the 10-minute safety limit.' });
    }, timeoutMs);
    child.once('error', (error) => finish({ status: 'error', exitCode: null, passed: false, error: error.code === 'ENOENT' ? 'Test runner is not installed or not available on PATH.' : error.message }));
    child.once('close', (code, signal) => finish({
      status: code === 0 ? 'passed' : 'failed',
      exitCode: Number.isInteger(code) ? code : null,
      signal: signal || null,
      passed: code === 0
    }));
  });
}

export function compareRegressionRuns(baseline, current) {
  if (!baseline || !current || typeof baseline.passed !== 'boolean' || typeof current.passed !== 'boolean') {
    throw new Error('Both baseline and current test results are required.');
  }
  return {
    baselinePassed: baseline.passed,
    currentPassed: current.passed,
    status: current.passed ? (baseline.passed ? 'passed' : 'recovered') : (baseline.passed ? 'regression' : 'still-failing'),
    durationDeltaMs: (current.durationMs || 0) - (baseline.durationMs || 0),
    commandChanged: baseline.command !== current.command
  };
}
