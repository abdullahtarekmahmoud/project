import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const DEFAULT_IGNORES = new Set([
  '.git', 'node_modules', 'dist', 'build', 'coverage', '.next', '.angular',
  '.venv', 'venv', '__pycache__', 'release', 'out'
]);
const MAX_FILES = 5000;
const MAX_FILE_BYTES = 1024 * 1024;
const SECRET_PATTERNS = [
  { id: 'generic-private-key', severity: 'critical', title: 'Private key material', re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { id: 'github-token', severity: 'high', title: 'Possible GitHub access token', re: /\bgh[pousr]_[A-Za-z0-9]{30,}\b/ },
  { id: 'aws-access-key', severity: 'high', title: 'Possible AWS access key ID', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { id: 'generic-api-secret', severity: 'medium', title: 'Possible hard-coded API secret', re: /(?:api[_-]?key|client[_-]?secret|access[_-]?token)\s*[:=]\s*['"][A-Za-z0-9_\-/+=]{20,}['"]/i }
];

function inside(parent, candidate) {
  const relative = path.relative(parent, candidate);
  return relative === '' || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative));
}

export function resolveWorkspacePath(root, requested = '.') {
  if (typeof root !== 'string' || !root.trim()) throw new Error('A local project folder is required.');
  const absoluteRoot = path.resolve(root);
  const candidate = path.resolve(absoluteRoot, String(requested || '.'));
  if (!inside(absoluteRoot, candidate)) throw new Error('The requested path escapes the selected project folder.');
  return { root: absoluteRoot, target: candidate, relative: path.relative(absoluteRoot, candidate).split(path.sep).join('/') || '.' };
}

async function walk(root, relative = '', files = [], limits = {}) {
  const maxFiles = limits.maxFiles || MAX_FILES;
  const dir = path.join(root, relative);
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (files.length >= maxFiles) break;
    if (entry.name.startsWith('.') && entry.name !== '.github') {
      if (DEFAULT_IGNORES.has(entry.name)) continue;
    }
    if (DEFAULT_IGNORES.has(entry.name)) continue;
    const rel = path.posix.join(relative.split(path.sep).join('/'), entry.name);
    const full = path.join(root, rel);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) await walk(root, rel, files, limits);
    else if (entry.isFile()) {
      const stat = await fs.stat(full);
      files.push({ path: rel, size: stat.size, ext: path.extname(entry.name).toLowerCase() });
    }
  }
  return files;
}

export async function inspectLocalProject(root, requestedPath = '.') {
  const resolved = resolveWorkspacePath(root, requestedPath);
  const stat = await fs.stat(resolved.target);
  if (!stat.isDirectory()) throw new Error('The selected path is not a directory.');
  const files = await walk(resolved.target);
  const extensions = {};
  let totalBytes = 0;
  for (const file of files) {
    extensions[file.ext || '[no extension]'] = (extensions[file.ext || '[no extension]'] || 0) + 1;
    totalBytes += file.size;
  }
  return {
    root: resolved.root,
    path: resolved.relative,
    files: files.slice(0, 1000),
    totalFiles: files.length,
    truncated: files.length >= MAX_FILES,
    totalBytes,
    extensions: Object.entries(extensions).sort((a, b) => b[1] - a[1]).slice(0, 30).map(([extension, count]) => ({ extension, count }))
  };
}

export async function analyzeLocalRepository(root) {
  const listing = await inspectLocalProject(root, '.');
  const files = listing.files;
  const paths = files.map((f) => f.path);
  const has = (name) => paths.includes(name);
  const frameworks = [];
  if (has('angular.json')) frameworks.push('Angular');
  if (has('next.config.js') || has('next.config.mjs') || has('next.config.ts')) frameworks.push('Next.js');
  if (has('vite.config.ts') || has('vite.config.js')) frameworks.push('Vite');
  if (has('nuxt.config.ts') || has('nuxt.config.js')) frameworks.push('Nuxt');
  if (has('manage.py')) frameworks.push('Django');
  if (has('pyproject.toml') || has('requirements.txt')) frameworks.push('Python');
  if (has('Cargo.toml')) frameworks.push('Rust');
  if (has('go.mod')) frameworks.push('Go');
  if (has('pom.xml') || has('build.gradle')) frameworks.push('Java');
  if (has('package.json')) frameworks.push('Node.js');
  const manifests = ['package.json', 'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'requirements.txt', 'pyproject.toml', 'Cargo.toml', 'go.mod'];
  const manifestFiles = paths.filter((p) => manifests.includes(p) || p.endsWith('/package.json'));
  const directories = [...new Set(paths.map((p) => p.split('/')[0]).filter(Boolean))].slice(0, 100);
  return {
    generatedAt: new Date().toISOString(),
    summary: { files: listing.totalFiles, bytes: listing.totalBytes, directories: directories.length, manifests: manifestFiles.length },
    frameworks: [...new Set(frameworks)],
    manifests: manifestFiles.slice(0, 100),
    topLevelDirectories: directories,
    extensionBreakdown: listing.extensions,
    indexFingerprint: crypto.createHash('sha256').update(paths.sort().join('\n')).digest('hex')
  };
}

export async function scanLocalSecurity(root) {
  const listing = await inspectLocalProject(root, '.');
  const findings = [];
  for (const item of listing.files) {
    if (item.size > MAX_FILE_BYTES) continue;
    const full = path.join(root, item.path);
    let content;
    try { content = await fs.readFile(full, 'utf8'); } catch { continue; }
    if (item.path.endsWith('package.json')) {
      try {
        const pkg = JSON.parse(content);
        const deps = { ...pkg.dependencies, ...pkg.devDependencies };
        for (const [name, version] of Object.entries(deps)) {
          if (typeof version === 'string' && (/^\*$/).test(version.trim())) {
            findings.push({ id: 'unbounded-dependency', severity: 'medium', title: 'Unbounded dependency version', file: item.path, evidence: name, confidence: 'high', remediation: 'Pin or constrain the dependency version and review lockfile updates.' });
          }
        }
      } catch {
        findings.push({ id: 'invalid-package-json', severity: 'low', title: 'Invalid package manifest', file: item.path, evidence: 'package.json could not be parsed', confidence: 'high' });
      }
    }
    for (const pattern of SECRET_PATTERNS) {
      pattern.re.lastIndex = 0;
      const match = pattern.re.exec(content);
      if (match) {
        const line = content.slice(0, match.index).split('\n').length;
        findings.push({
          id: pattern.id, severity: pattern.severity, title: pattern.title, file: item.path,
          line, evidence: '[REDACTED — potential secret value not stored]',
          confidence: pattern.id === 'generic-api-secret' ? 'medium' : 'high',
          remediation: 'Move the value to a secret manager or environment variable and rotate it if it was committed.'
        });
      }
    }
  }
  return {
    generatedAt: new Date().toISOString(),
    scannedFiles: listing.totalFiles,
    findings,
    counts: findings.reduce((acc, finding) => { acc[finding.severity] = (acc[finding.severity] || 0) + 1; return acc; }, {}),
    note: 'Static heuristics only. Findings require human verification; dependency advisories require an online advisory database.'
  };
}
