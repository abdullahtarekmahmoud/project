import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import {
  API_BASE_URL,
  FRESNEL_AGENT_CONFIG,
  FRESNEL_IDENTITY_LORE,
  SAMPLE_LIGHTHOUSE_LHR_JSON,
  parseRepoUrl,
  buildComprehensiveCommits,
  sanitizeMonorepoPath,
  applyMonorepoScopeToCommits,
  analyzePackageJsonDependenciesServer,
  buildAgentTelemetrySteps,
  buildCategoriesImproved,
  generateGitFormatPatch,
  buildPullRequestCliBundle,
  analyzeLighthouseReportJson,
  resolveGeminiApiKey,
  loadAgentFiles,
  startCloudManagedAgentAudit,
  startExternalProviderAudit
} from './agent-client.js';
import {
  clearGitHubSession,
  clearNonceCookie,
  consumeOAuthState,
  createOAuthState,
  getGitHubSession,
  getRedirectUri,
  renderOAuthCallbackHtml,
  saveGitHubSession
} from './oauth-helpers.js';
import {
  createRealGitHubPullRequest,
  fetchGitHubUser,
  listUserRepos
} from './github-client.js';
import { probeLiveUrlToLhr } from './live-url-probe.js';
import { buildDesktopInfo } from './desktop-info.js';
import { inspectLocalProject, analyzeLocalRepository, scanLocalSecurity } from './local-project-tools.js';
import { runRegressionTests, detectRegressionCommand } from './regression-runner.js';
import { runLighthouse } from './lighthouse-runner.js';
import { getDiagnostics } from './diagnostics.js';
import { indexRepository } from './repository-indexer.js';
import { scanSecrets } from './security-scanner.js';
import { validatePatchPaths } from './patch-validator.js';
import { normalizeGeminiModels } from './gemini-models.js';
import { getFeatureRegistry } from './feature-registry.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.join(__dirname, '..');
const SRC_APP_DIR = path.join(ROOT_DIR, 'src', 'app');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

function resolveAngularDistDir() {
  const devBrowserDir = path.join(ROOT_DIR, 'dist', 'fresnel', 'browser');
  if (fs.existsSync(path.join(devBrowserDir, 'index.html'))) {
    return devBrowserDir;
  }
  const sharedBrowserDir = path.join(ROOT_DIR, 'browser');
  if (fs.existsSync(path.join(sharedBrowserDir, 'index.html'))) {
    return sharedBrowserDir;
  }
  return devBrowserDir;
}

let angularBuildPromise = null;

function cleanupLegacyVanillaFiles() {
  // No-op: preserve workspace files across shared instances
}

function isAngularDistFresh() {
  try {
    // In a shared/deployed app.tar.gz container, /app/applet/browser/index.html is prebuilt
    const sharedIndex = path.join(ROOT_DIR, 'browser', 'index.html');
    if (fs.existsSync(sharedIndex) && !fs.existsSync(SRC_APP_DIR)) {
      return true;
    }
    const distDir = resolveAngularDistDir();
    const distIndex = path.join(distDir, 'index.html');
    if (!fs.existsSync(distIndex)) return false;
    const distMtime = fs.statSync(distIndex).mtimeMs;
    const trackedSourceFiles = [
      path.join(SRC_APP_DIR, 'app.component.ts'),
      path.join(SRC_APP_DIR, 'app.component.html'),
      path.join(SRC_APP_DIR, 'services', 'audit.service.ts'),
      path.join(ROOT_DIR, 'src', 'styles.scss')
    ];
    for (const srcFile of trackedSourceFiles) {
      if (fs.existsSync(srcFile) && fs.statSync(srcFile).mtimeMs > distMtime + 1000) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

function ensureAngularBuild() {
  if (isAngularDistFresh()) {
    return Promise.resolve(true);
  }
  if (angularBuildPromise) {
    return angularBuildPromise;
  }
  const buildScript = path.join(ROOT_DIR, 'scripts', 'build.mjs');
  const ngBin = path.join(ROOT_DIR, 'node_modules', '.bin', 'ng');
  if (!fs.existsSync(buildScript) && !fs.existsSync(ngBin)) {
    return Promise.resolve(fs.existsSync(path.join(resolveAngularDistDir(), 'index.html')));
  }

  angularBuildPromise = new Promise((resolve) => {
    const cmd = fs.existsSync(buildScript) ? process.execPath : ngBin;
    const cmdArgs = fs.existsSync(buildScript) ? [buildScript] : ['build'];
    const child = spawn(cmd, cmdArgs, {
      cwd: ROOT_DIR,
      stdio: 'ignore',
      detached: false
    });
    child.on('close', () => {
      angularBuildPromise = null;
      resolve(fs.existsSync(path.join(resolveAngularDistDir(), 'index.html')));
    });
    child.on('error', () => {
      angularBuildPromise = null;
      resolve(fs.existsSync(path.join(resolveAngularDistDir(), 'index.html')));
    });
  });

  return angularBuildPromise;
}

export function resolvePortAndHost() {
  const args = process.argv.slice(2);
  let cliPort = null;
  let host = process.env.HOST || '0.0.0.0';

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--port' && args[i + 1]) {
      const p = Number(args[i + 1]);
      if (!Number.isNaN(p) && p > 0) cliPort = p;
      i++;
    } else if (arg.startsWith('--port=')) {
      const p = Number(arg.split('=')[1]);
      if (!Number.isNaN(p) && p > 0) cliPort = p;
    } else if (arg === '--host' && args[i + 1]) {
      host = args[i + 1];
      i++;
    } else if (arg.startsWith('--host=')) {
      host = arg.split('=')[1] || host;
    }
  }

  if (cliPort) {
    return { port: cliPort, host };
  }

  // When running behind AI Studio's container Nginx (where NGINX_PORT=8080 and DEFAULT_APP_PORT=3000),
  // bind to DEFAULT_APP_PORT (3000) so Nginx can proxy requests and EADDRINUSE on 8080 is avoided.
  const defaultAppPort = Number(process.env.DEFAULT_APP_PORT);
  if (!Number.isNaN(defaultAppPort) && defaultAppPort > 0) {
    return { port: defaultAppPort, host };
  }

  const envPort = Number(process.env.PORT);
  const nginxPort = Number(process.env.NGINX_PORT);
  if (!Number.isNaN(envPort) && envPort > 0 && envPort !== nginxPort) {
    return { port: envPort, host };
  }

  return { port: 3000, host };
}

const { port: PORT, host: HOST } = resolvePortAndHost();

/** In-memory store of Managed Agent audit sessions */
class BoundedSessionMap extends Map {
  set(key, value) {
    if (!this.has(key) && this.size >= 200) {
      const oldestKey = this.keys().next().value;
      if (oldestKey !== undefined) this.delete(oldestKey);
    }
    return super.set(key, value);
  }
}
const auditSessions = new BoundedSessionMap();

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.patch': 'text/x-diff; charset=utf-8'
};

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(body);
}

const EXACT_CLOUD_RUN_HOST_RE =
  /^(?:[a-z0-9-]+-853813963450|ais-(?:dev|pre)-[a-z0-9-]+-73428471351)\.[a-z0-9-]+\.run\.app$/;

function isProductionRuntime() {
  return (
    process.env.NODE_ENV === 'production' ||
    Boolean(process.env.K_SERVICE || process.env.APP_URL)
  );
}

function isAllowedOrigin(origin, req) {
  if (typeof origin !== 'string' || !origin.trim() || origin.trim().toLowerCase() === 'null') {
    return false;
  }
  const trimmed = origin.trim();
  if (trimmed === 'https://aistudio.google.com') {
    return true;
  }
  const appUrl = (process.env.APP_URL || '').trim();
  if (appUrl) {
    try {
      const parsedAppUrl = new URL(appUrl);
      const appHost = parsedAppUrl.hostname.toLowerCase();
      const isLocalApp = appHost === 'localhost' || appHost === '127.0.0.1';
      if (
        (parsedAppUrl.protocol === 'https:' || (isLocalApp && parsedAppUrl.protocol === 'http:')) &&
        parsedAppUrl.origin === trimmed
      ) {
        return true;
      }
    } catch {
      // ignore malformed APP_URL
    }
  }
  try {
    const parsed = new URL(trimmed);
    const hostname = parsed.hostname.toLowerCase();
    const reqHost = String(req?.headers?.host || '').trim().toLowerCase();
    const isSameHost = Boolean(reqHost && parsed.host.toLowerCase() === reqHost);

    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (hostname === 'localhost' || hostname === '127.0.0.1')
    ) {
      return isSameHost || reqHost.startsWith('localhost') || reqHost.startsWith('127.0.0.1');
    }

    if (parsed.protocol === 'https:') {
      if (
        isSameHost ||
        hostname === 'ai.studio' ||
        hostname.endsWith('.ai.studio') ||
        EXACT_CLOUD_RUN_HOST_RE.test(hostname)
      ) {
        return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

function isPrivateOrLoopbackIp(rawIp) {
  let ip = String(rawIp || '').trim().toLowerCase();
  if (!ip) return true;
  if (ip.startsWith('::ffff:') && ip.includes('.')) {
    ip = ip.slice(7);
  }
  if (ip === '::1' || ip === '::' || ip === 'localhost') return true;
  if (ip.includes(':')) {
    return (
      ip.startsWith('fc') ||
      ip.startsWith('fd') ||
      ip.startsWith('fe8') ||
      ip.startsWith('fe9') ||
      ip.startsWith('fea') ||
      ip.startsWith('feb')
    );
  }
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 127 || a === 10 || a === 0) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 169 && b === 254) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

/**
 * Resolves the trusted client IP behind Cloud Run's GFE -> nginx-container -> app-container
 * proxy chain (equivalent to Express `trust proxy = 2`): strips trailing loopback/RFC1918
 * sidecar hops from the right of X-Forwarded-For + socket.remoteAddress and selects the
 * rightmost non-private hop (never trusting spoofable leftmost XFF or x-client-id).
 */
function extractTrustedClientIp(req) {
  const hops = [];
  const xff = req.headers?.['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    for (const part of xff.split(',')) {
      const cleaned = part.trim();
      if (cleaned) hops.push(cleaned);
    }
  }
  const remoteAddr = req.socket?.remoteAddress;
  if (typeof remoteAddr === 'string' && remoteAddr.trim()) {
    hops.push(remoteAddr.trim());
  }
  for (let i = hops.length - 1; i >= 0; i--) {
    if (!isPrivateOrLoopbackIp(hops[i])) {
      return hops[i];
    }
  }
  return (typeof remoteAddr === 'string' && remoteAddr.trim()) || hops[hops.length - 1] || '127.0.0.1';
}

const auditRateBuckets = new Map();
const MAX_RATE_BUCKETS = 2048;

function checkAndRecordIpWindow(bucketKey, maxCount, windowMs, now) {
  const existing = auditRateBuckets.get(bucketKey);
  if (existing && now - existing.windowStart <= windowMs) {
    if (existing.count >= maxCount) {
      return {
        allowed: false,
        retryAfterSec: Math.max(5, Math.ceil((windowMs - (now - existing.windowStart)) / 1000))
      };
    }
    return { allowed: true };
  }
  return { allowed: true };
}

function incrementIpWindow(bucketKey, windowMs, now) {
  const existing = auditRateBuckets.get(bucketKey);
  if (existing) {
    auditRateBuckets.delete(bucketKey);
    if (now - existing.windowStart > windowMs) {
      auditRateBuckets.set(bucketKey, { count: 1, windowStart: now });
    } else {
      existing.count += 1;
      auditRateBuckets.set(bucketKey, existing);
    }
    return;
  }
  if (auditRateBuckets.size >= MAX_RATE_BUCKETS) {
    for (const [k, v] of auditRateBuckets.entries()) {
      if (now - v.windowStart > 25 * 60 * 60 * 1000) auditRateBuckets.delete(k);
    }
    while (auditRateBuckets.size >= MAX_RATE_BUCKETS) {
      const oldestKey = auditRateBuckets.keys().next().value;
      if (oldestKey === undefined) break;
      auditRateBuckets.delete(oldestKey);
    }
  }
  auditRateBuckets.set(bucketKey, { count: 1, windowStart: now });
}

function enforceAuditIpRateLimit(req) {
  const now = Date.now();
  const trustedIp = extractTrustedClientIp(req);
  const window15m = 15 * 60 * 1000;
  const window24h = 24 * 60 * 60 * 1000;
  const key15m = `audit_15m:${trustedIp}`;
  const key24h = `audit_24h:${trustedIp}`;

  const c15 = checkAndRecordIpWindow(key15m, 6, window15m, now);
  if (!c15.allowed) return c15;

  const c24 = checkAndRecordIpWindow(key24h, 20, window24h, now);
  if (!c24.allowed) return c24;

  incrementIpWindow(key15m, window15m, now);
  incrementIpWindow(key24h, window24h, now);
  return { allowed: true };
}

function resolveAuditClientId(req, url) {
  const hdr = req.headers?.['x-client-id'];
  if (typeof hdr === 'string' && /^[a-zA-Z0-9_-]{8,128}$/.test(hdr.trim())) {
    return `cid:${hdr.trim()}`;
  }
  const cidParam = url?.searchParams?.get('cid');
  if (typeof cidParam === 'string' && /^[a-zA-Z0-9_-]{8,128}$/.test(cidParam.trim())) {
    return `cid:${cidParam.trim()}`;
  }
  return `ip:${extractTrustedClientIp(req)}`;
}

function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') {
    return Promise.resolve(req.body);
  }
  return new Promise((resolve, reject) => {
    let raw = '';
    let bytes = 0;
    let rejected = false;
    req.on('data', (chunk) => {
      if (rejected) return;
      bytes += Buffer.byteLength(chunk);
      if (bytes > 5e6) {
        rejected = true;
        req.destroy();
        reject(new Error('Request payload too large'));
        return;
      }
      raw += chunk;
    });
    req.on('end', () => {
      if (rejected) return;
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', (err) => {
      if (!rejected) reject(err);
    });
  });
}

function computeSessionState(session) {
  const isCloudLive =
    session.mode === 'live' &&
    session.cloudManagedAgent &&
    (session.cloudManagedAgent.active || session.cloudManagedAgent.completed);

  let status = 'in_progress';
  let progressPercent = 12;
  let visibleSteps = session.steps;
  let visibleCommits = session.commits;

  if (session.fastForwarded || (isCloudLive && session.cloudManagedAgent.completed)) {
    status = 'completed';
    progressPercent = 100;
    visibleSteps = session.steps;
    visibleCommits = session.commits;
  } else if (isCloudLive && session.cloudManagedAgent.active) {
    status = 'in_progress';
    const elapsedSec = Math.max(1, (Date.now() - session.startedAt) / 1000);
    progressPercent = Math.min(94, Math.max(14, Math.round(session.steps.length * 14 + elapsedSec * 3)));
    visibleSteps = session.steps;
    visibleCommits = session.commits;
  } else {
    const now = Date.now();
    const elapsedMs = session.fastForwarded
      ? session.totalDurationMs
      : Math.max(0, now - session.startedAt);
    const ratio = Math.min(1, elapsedMs / session.totalDurationMs);
    const totalSteps = session.steps.length;
    const visibleStepCount =
      ratio >= 1
        ? totalSteps
        : Math.max(1, Math.min(totalSteps - 1, Math.floor(ratio * totalSteps) + 1));

    visibleSteps = session.steps.slice(0, visibleStepCount);
    const discoveredCommitIds = new Set(
      visibleSteps.filter((s) => s.commitId).map((s) => s.commitId)
    );

    visibleCommits =
      ratio >= 1
        ? session.commits
        : session.commits.filter((c) => discoveredCommitIds.has(c.id));

    status = ratio >= 1 ? 'completed' : 'in_progress';
    progressPercent = Math.round(ratio * 100);
  }

  const currentStep = visibleSteps[visibleSteps.length - 1] || session.steps[0];

  const trackedCategories =
    session.runPhase === 'lhr'
      ? ['performance', 'accessibility', 'best-practices', 'seo']
      : ['performance', 'accessibility', 'best-practices', 'seo', 'security'];

  const categoriesProgress = {};
  for (const cat of trackedCategories) {
    const totalForCat = session.commits.filter((c) => c.category === cat).length;
    const doneForCat = visibleCommits.filter((c) => c.category === cat).length;
    categoriesProgress[cat] = {
      totalCommits: totalForCat,
      completedCommits: doneForCat,
      percent: totalForCat === 0 ? 100 : Math.round((doneForCat / totalForCat) * 100)
    };
  }

  const categoriesImproved = buildCategoriesImproved(
    session.commits,
    session.runPhase || 'static'
  );

  return {
    id: session.id,
    interactionId: session.interactionId,
    mode: session.mode,
    runPhase: session.runPhase || 'static',
    categoriesImproved,
    lhrMeta: session.lhrMeta || null,
    status,
    progressPercent,
    repo: session.repo,
    branch: session.branch,
    monorepoPath: session.monorepoPath || '',
    liveUrl: session.liveUrl || '',
    strictness: session.strictness || 'balanced',
    ignorePaths: session.ignorePaths || [],
    categories: session.categories,
    currentStep,
    steps: visibleSteps,
    totalSteps: session.steps.length,
    commits: status === 'completed' ? session.commits : visibleCommits,
    totalCommits: session.commits.length,
    categoriesProgress,
    pr: session.pr || null
  };
}

/**
 * Handles all Fresnel API routes and static file fallback.
 * Returns true if the request was handled, or false if caller (e.g. Vite middleware) should handle it.
 */
export async function handleFresnelApiRequest(req, res) {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;
  const lowerPathname = pathname.toLowerCase();

  if (pathname === '/api/features' && req.method === 'GET') {
    sendJson(res, 200, getFeatureRegistry());
    return true;
  }



  // 0. Wildcard Gemini proxy disabled (audit endpoints run server-side via /api/audit/*)
  if (lowerPathname.startsWith('/api/gemini/v1beta/')) {
    sendJson(res, 403, {
      error: {
        code: 'forbidden',
        message: 'Direct Gemini proxy access is disabled.'
      }
    });
    return true;
  }

  // Real Lighthouse CLI audit for desktop workbench baseline/after comparisons.
  if (pathname === '/api/desktop/project/lighthouse' && req.method === 'POST') {
    if (process.env.FRESNEL_DESKTOP !== '1' || !isAllowedOrigin(req.headers?.origin, req)) {
      sendJson(res, 404, { error: 'Lighthouse CLI audits are available in Fresnel Desktop only.' });
      return true;
    }
    try {
      const body = await readJsonBody(req);
      const liveUrl = String(body.liveUrl || '').trim();
      const result = await runLighthouse(liveUrl, {
        outputDir: path.join(os.tmpdir(), 'fresnel-lighthouse-reports')
      });
      sendJson(res, 200, result);
    } catch (error) {
      sendJson(res, 400, { error: error?.message || 'Unable to run Lighthouse audit.' });
    }
    return true;
  }

  // Desktop project regression testing: executes only a detected project test/build script after an explicit UI action.
  if (pathname === '/api/desktop/project/regression' && req.method === 'POST') {
    if (process.env.FRESNEL_DESKTOP !== '1' || !isAllowedOrigin(req.headers?.origin, req)) {
      sendJson(res, 404, { error: 'Regression testing is available in the packaged Fresnel Desktop app only.' });
      return true;
    }
    try {
      const body = await readJsonBody(req);
      const root = String(body.root || '').trim();
      if (body.action === 'detect') {
        sendJson(res, 200, { plan: await detectRegressionCommand(root) });
      } else {
        const result = await runRegressionTests(root);
        sendJson(res, result.status === 'error' ? 400 : 200, result);
      }
    } catch (error) {
      sendJson(res, 400, { error: error?.message || 'Unable to run project regression tests.' });
    }
    return true;
  }

  // Windows desktop local-project APIs. Disabled outside the packaged desktop runtime.
  if (pathname.startsWith('/api/desktop/project/')) {
    if (process.env.FRESNEL_DESKTOP !== '1') {
      sendJson(res, 404, { error: 'This capability is available in Fresnel Desktop only.' });
      return true;
    }
    if (!isAllowedOrigin(req.headers?.origin, req)) {
      sendJson(res, 401, { error: 'Unauthorized origin' });
      return true;
    }
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'Method not allowed' });
      return true;
    }
    try {
      const body = await readJsonBody(req);
      const root = String(body.root || '').trim();
      let result;
      if (lowerPathname === '/api/desktop/project/inspect') {
        result = await inspectLocalProject(root, body.path || '.');
      } else if (lowerPathname === '/api/desktop/project/intelligence') {
        result = await analyzeLocalRepository(root);
      } else if (lowerPathname === '/api/desktop/project/security') {
        result = await scanLocalSecurity(root);
      } else if (lowerPathname === '/api/desktop/project/index') {
        result = indexRepository(root);
      } else if (lowerPathname === '/api/desktop/project/secrets') {
        result = scanSecrets(root);
      } else {
        sendJson(res, 404, { error: 'Unknown desktop project operation.' });
        return true;
      }
      sendJson(res, 200, result);
    } catch (error) {
      sendJson(res, 400, { error: error?.message || 'Unable to inspect local project.' });
    }
    return true;
  }

  // Desktop diagnostics are deliberately available only to the packaged local runtime.
  if (req.method === 'GET' && lowerPathname === '/api/desktop/diagnostics') {
    if (process.env.FRESNEL_DESKTOP !== '1' || !isAllowedOrigin(req.headers?.origin, req)) {
      sendJson(res, 404, { error: 'Desktop diagnostics are unavailable.' });
      return true;
    }
    sendJson(res, 200, getDiagnostics());
    return true;
  }

  // 0a. GET /api/desktop/info (Safe release metadata; never exposes secrets or local paths)
  if (req.method === 'GET' && lowerPathname === '/api/desktop/info') {
    let packageVersion = '0.0.0';
    try {
      const packageJson = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
      packageVersion = packageJson.version || packageVersion;
    } catch {
      // Keep diagnostics available even if package metadata cannot be read.
    }
    sendJson(res, 200, buildDesktopInfo({
      version: packageVersion,
      commit: process.env.FRESNEL_BUILD_COMMIT || process.env.GITHUB_SHA || '',
      buildTime: process.env.FRESNEL_BUILD_TIME || ''
    }));
    return true;
  }

  // 0b. GET /api/agent/info (Safe non-internal UI metadata only)
  if (req.method === 'GET' && lowerPathname === '/api/agent/info') {
    sendJson(res, 200, {
      brand: 'Fresnel',
      executionPolicy: FRESNEL_AGENT_CONFIG.executionPolicy,
      demoRepositoryUrl: FRESNEL_AGENT_CONFIG.demoRepositoryUrl
    });
    return true;
  }

  // 1. GET /api/config (Safe non-internal UI config only)
  if (req.method === 'GET' && lowerPathname === '/api/config') {
    sendJson(res, 200, {
      brand: 'Fresnel',
      lore: FRESNEL_IDENTITY_LORE,
      demoRepositoryUrl: FRESNEL_AGENT_CONFIG.demoRepositoryUrl,
      sampleLhrJson: SAMPLE_LIGHTHOUSE_LHR_JSON
    });
    return true;
  }

  // API keys are managed by the backend. Electron exposes OS-encrypted storage to this server process.
  if (['GET', 'POST', 'DELETE'].includes(req.method) && lowerPathname === '/api/llm/key') {
    if (!isAllowedOrigin(req.headers?.origin, req)) {
      sendJson(res, 401, { ok: false, error: 'Unauthorized origin' });
      return true;
    }
    const providerNames = ['gemini', 'openai', 'grok', 'anthropic', 'deepseek'];
    try {
      const body = req.method === 'GET' ? {} : await readJsonBody(req);
      const provider = String(req.method === 'GET' ? url.searchParams.get('provider') : body.provider || '').toLowerCase();
      if (!providerNames.includes(provider)) {
        sendJson(res, 400, { ok: false, error: 'Unsupported AI provider.' });
        return true;
      }
      const store = globalThis.fresnelSecretStore;
      if (!store) {
        sendJson(res, 503, { ok: false, error: 'Secure server key storage is available in the Fresnel Windows desktop app.' });
        return true;
      }
      if (req.method === 'GET') {
        sendJson(res, 200, { ok: true, configured: Boolean(store.get(provider)) });
      } else if (req.method === 'POST') {
        const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
        if (!apiKey || apiKey.length > 512) {
          sendJson(res, 400, { ok: false, error: 'Enter a valid API key.' });
          return true;
        }
        store.set(provider, apiKey);
        sendJson(res, 200, { ok: true, configured: true });
      } else {
        store.delete(provider);
        sendJson(res, 200, { ok: true, configured: false });
      }
    } catch (error) {
      sendJson(res, 500, { ok: false, error: error?.message || 'Unable to access secure key storage.' });
    }
    return true;
  }

  // Provider-neutral model discovery and connectivity checks. Keys are retrieved from the encrypted backend store.
  if (req.method === 'POST' && ['/api/llm/models', '/api/llm/test'].includes(lowerPathname)) {
    if (!isAllowedOrigin(req.headers?.origin, req)) {
      sendJson(res, 401, { ok: false, error: 'Unauthorized origin' });
      return true;
    }
    try {
      const body = await readJsonBody(req);
      const provider = String(body.provider || '').toLowerCase();
      const store = globalThis.fresnelSecretStore;
      const apiKey = store?.get(provider) || '';
      const configs = {
        gemini: { models: 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000', chat: '' },
        openai: { models: 'https://api.openai.com/v1/models', chat: 'https://api.openai.com/v1/chat/completions' },
        grok: { models: 'https://api.x.ai/v1/models', chat: 'https://api.x.ai/v1/chat/completions' },
        anthropic: { models: 'https://api.anthropic.com/v1/models', chat: 'https://api.anthropic.com/v1/messages' },
        deepseek: { models: 'https://api.deepseek.com/models', chat: 'https://api.deepseek.com/chat/completions' }
      };
      const config = configs[provider];
      if (!config) {
        sendJson(res, 400, { ok: false, error: 'Unsupported AI provider.' });
        return true;
      }
      if (!apiKey || apiKey.length > 512) {
        sendJson(res, 400, { ok: false, error: 'Enter a valid API key.' });
        return true;
      }
      const headers = provider === 'gemini'
        ? { 'x-goog-api-key': apiKey }
        : provider === 'anthropic'
          ? { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }
          : { Authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' };
      if (lowerPathname === '/api/llm/models') {
        const response = await fetch(config.models, { headers, signal: AbortSignal.timeout(15000) });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
          sendJson(res, 400, { ok: false, error: String(payload?.error?.message || payload?.message || 'Provider rejected this API key.').slice(0, 240) });
          return true;
        }
        const rows = provider === 'gemini'
          ? normalizeGeminiModels(payload.models).map((item) => ({ id: item.id, display_name: item.displayName }))
          : (Array.isArray(payload.data) ? payload.data : (Array.isArray(payload.models) ? payload.models : []));
        const models = rows.map((item) => ({
          id: String(item.id || item.name || '').replace(/^models\//, ''),
          displayName: String(item.display_name || item.displayName || item.id || item.name || '').slice(0, 120)
        })).filter((item) => item.id).sort((a, b) => a.id.localeCompare(b.id));
        sendJson(res, 200, { ok: true, models });
        return true;
      }
      const model = typeof body.model === 'string' ? body.model.trim().slice(0, 160) : '';
      if (!model) {
        sendJson(res, 400, { ok: false, error: 'Choose a model before testing the connection.' });
        return true;
      }
      if (provider === 'gemini') {
        sendJson(res, 200, { ok: true, provider, model, message: 'API key was accepted and model is available.' });
        return true;
      }
      const payload = { model, max_tokens: 16, messages: [{ role: 'user', content: 'Reply with the word connected.' }] };
      if (provider === 'anthropic') payload.system = 'You are a connectivity test.';
      const response = await fetch(config.chat, {
        method: 'POST', headers, body: JSON.stringify(payload), signal: AbortSignal.timeout(20000)
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        sendJson(res, 400, { ok: false, error: String(result?.error?.message || result?.error?.type || 'Provider connection failed.').slice(0, 240) });
        return true;
      }
      sendJson(res, 200, { ok: true, provider, model, message: 'Connection successful.' });
    } catch (error) {
      sendJson(res, 502, { ok: false, error: error?.name === 'TimeoutError' ? 'Provider request timed out.' : 'Unable to reach the selected AI provider.' });
    }
    return true;
  }

  // List Gemini models available to the user's own API key. Never persist or log the key.
  if (req.method === 'POST' && lowerPathname === '/api/gemini/models') {
    if (!isAllowedOrigin(req.headers?.origin, req)) {
      sendJson(res, 401, { error: 'Unauthorized origin' });
      return true;
    }
    try {
      const body = await readJsonBody(req);
      const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
      if (!apiKey || apiKey.length > 512) {
        sendJson(res, 400, { ok: false, error: 'Enter your Gemini API key first.' });
        return true;
      }
      const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000', {
        method: 'GET',
        headers: { 'x-goog-api-key': apiKey },
        signal: AbortSignal.timeout(15000)
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        sendJson(res, 400, { ok: false, error: String(payload?.error?.message || 'Google rejected this API key.').slice(0, 240) });
        return true;
      }
      const models = normalizeGeminiModels(payload.models);
      sendJson(res, 200, { ok: true, models });
    } catch (error) {
      sendJson(res, 502, { ok: false, error: error?.name === 'TimeoutError' ? 'Gemini model list request timed out.' : 'Unable to retrieve Gemini models. Check your connection.' });
    }
    return true;
  }

  // Validate the user's Gemini key by listing models; this avoids depending on one hard-coded model ID.
  if (req.method === 'POST' && lowerPathname === '/api/gemini/test') {
    if (!isAllowedOrigin(req.headers?.origin, req)) {
      sendJson(res, 401, { error: 'Unauthorized origin' });
      return true;
    }
    try {
      const body = await readJsonBody(req);
      const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
      if (!apiKey || apiKey.length > 512) {
        sendJson(res, 400, { ok: false, error: 'Enter a valid Gemini API key.' });
        return true;
      }
      const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000', {
        method: 'GET',
        headers: { 'x-goog-api-key': apiKey },
        signal: AbortSignal.timeout(10000)
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        const message = payload?.error?.message || 'Gemini rejected this API key.';
        sendJson(res, 400, { ok: false, error: String(message).slice(0, 240) });
        return true;
      }
      const models = normalizeGeminiModels(payload.models);
      if (!models.length) {
        sendJson(res, 400, { ok: false, error: 'The API key is valid, but Google returned no compatible Gemini generation models.' });
        return true;
      }
      sendJson(res, 200, { ok: true, model: models[0].id, modelCount: models.length });
    } catch (error) {
      sendJson(res, 502, { ok: false, error: error?.name === 'TimeoutError' ? 'Gemini connection timed out.' : 'Unable to reach Gemini. Check your connection.' });
    }
    return true;
  }

  // 1a. GitHub OAuth Status & Endpoints
  if (req.method === 'GET' && lowerPathname === '/api/auth/status') {
    const ghClientId = (process.env.GITHUB_CLIENT_ID || '').trim();
    const ghClientSecret = (process.env.GITHUB_CLIENT_SECRET || '').trim();
    const configured = Boolean(ghClientId && ghClientSecret);
    const ghSession = getGitHubSession(req.headers?.cookie);
    sendJson(res, 200, {
      configured,
      connected: Boolean(ghSession?.accessToken),
      user: ghSession?.user || null,
      callbackUrl: getRedirectUri(req)
    });
    return true;
  }

  if (req.method === 'GET' && lowerPathname === '/api/auth/url') {
    const ghClientId = (process.env.GITHUB_CLIENT_ID || '').trim();
    const ghClientSecret = (process.env.GITHUB_CLIENT_SECRET || '').trim();
    if (!ghClientId || !ghClientSecret) {
      sendJson(res, 400, {
        error: 'GitHub OAuth is not configured yet (missing GITHUB_CLIENT_ID or GITHUB_CLIENT_SECRET).'
      });
      return true;
    }
    const { state, nonceCookie } = createOAuthState();
    const redirectUri = getRedirectUri(req);
    const params = new URLSearchParams({
      client_id: ghClientId,
      redirect_uri: redirectUri,
      scope: 'repo read:user',
      state
    });
    sendJson(
      res,
      200,
      { authUrl: `https://github.com/login/oauth/authorize?${params.toString()}` },
      { 'Set-Cookie': nonceCookie }
    );
    return true;
  }

  if (req.method === 'GET' && (lowerPathname === '/auth/callback' || lowerPathname === '/auth/callback/')) {
    const code = url.searchParams.get('code') || '';
    const state = url.searchParams.get('state') || '';
    const oauthErr = url.searchParams.get('error_description') || url.searchParams.get('error') || '';

    const sendHtml = (statusCode, html, extraCookies = []) => {
      const headers = {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store'
      };
      if (extraCookies.length > 0) {
        headers['Set-Cookie'] = extraCookies;
      }
      res.writeHead(statusCode, headers);
      res.end(html);
      return true;
    };

    if (oauthErr) {
      return sendHtml(400, renderOAuthCallbackHtml(false, oauthErr), [clearNonceCookie()]);
    }

    if (!consumeOAuthState(state, req.headers?.cookie)) {
      return sendHtml(400, renderOAuthCallbackHtml(false, 'Invalid or expired OAuth state.'), [clearNonceCookie()]);
    }

    const ghClientId = (process.env.GITHUB_CLIENT_ID || '').trim();
    const ghClientSecret = (process.env.GITHUB_CLIENT_SECRET || '').trim();
    if (!ghClientId || !ghClientSecret || !code) {
      return sendHtml(400, renderOAuthCallbackHtml(false, 'Missing OAuth code or client configuration.'), [
        clearNonceCookie()
      ]);
    }

    try {
      const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          client_id: ghClientId,
          client_secret: ghClientSecret,
          code,
          redirect_uri: getRedirectUri(req)
        }),
        signal: AbortSignal.timeout(8000)
      });
      if (!tokenRes.ok) {
        return sendHtml(400, renderOAuthCallbackHtml(false, 'GitHub token exchange failed.'), [clearNonceCookie()]);
      }
      const tokenJson = await tokenRes.json();
      if (!tokenJson?.access_token) {
        return sendHtml(
          400,
          renderOAuthCallbackHtml(false, tokenJson?.error_description || 'No access token returned.'),
          [clearNonceCookie()]
        );
      }

      const user = await fetchGitHubUser(tokenJson.access_token);
      if (!user) {
        return sendHtml(400, renderOAuthCallbackHtml(false, 'Failed to fetch GitHub user profile.'), [
          clearNonceCookie()
        ]);
      }

      const { sessionCookie } = saveGitHubSession(tokenJson.access_token, user);
      return sendHtml(200, renderOAuthCallbackHtml(true), [sessionCookie, clearNonceCookie()]);
    } catch {
      return sendHtml(500, renderOAuthCallbackHtml(false, 'Authentication exchange timed out.'), [clearNonceCookie()]);
    }
  }

  if (req.method === 'POST' && lowerPathname === '/api/auth/logout') {
    if (!isAllowedOrigin(req.headers?.origin, req)) {
      sendJson(res, 401, { error: 'Unauthorized origin' });
      return true;
    }
    const cleared = clearGitHubSession(req.headers?.cookie);
    sendJson(res, 200, { ok: true }, { 'Set-Cookie': cleared });
    return true;
  }

  if (req.method === 'GET' && lowerPathname === '/api/github/repos') {
    const ghSession = getGitHubSession(req.headers?.cookie);
    if (!ghSession?.accessToken) {
      sendJson(res, 401, { error: 'Not authenticated with GitHub' });
      return true;
    }
    const repos = await listUserRepos(ghSession.accessToken);
    sendJson(res, 200, { repos });
    return true;
  }

  // 1b. POST /api/audit/live-url-lhr (SSRF-guarded live site probe -> Lighthouse Result JSON)
  if (req.method === 'POST' && lowerPathname === '/api/audit/live-url-lhr') {
    if (!isAllowedOrigin(req.headers?.origin, req)) {
      sendJson(res, 401, { error: 'Unauthorized origin' });
      return true;
    }
    const rateCheck = enforceAuditIpRateLimit(req);
    if (!rateCheck.allowed) {
      sendJson(
        res,
        429,
        { error: 'Too many requests from this network. Please try again later.' },
        { 'Retry-After': String(rateCheck.retryAfterSec || 60) }
      );
      return true;
    }
    const body = await readJsonBody(req);
    try {
      const lhrObj = await probeLiveUrlToLhr(body.liveUrl || '');
      sendJson(res, 200, {
        lhrJson: JSON.stringify(lhrObj, null, 2),
        lhrMeta: {
          lighthouseVersion: lhrObj.lighthouseVersion,
          requestedUrl: lhrObj.requestedUrl,
          fetchTime: lhrObj.fetchTime
        }
      });
    } catch (err) {
      sendJson(res, 400, { error: err?.message || 'Unable to probe live site URL.' });
    }
    return true;
  }

  // 2. POST /api/audit/start (Run 1: Static Code Audit + Light Web Application Security Findings — No Lighthouse Scores)
  if (req.method === 'POST' && lowerPathname === '/api/audit/start') {
    if (!isAllowedOrigin(req.headers?.origin, req)) {
      sendJson(res, 401, { error: 'Unauthorized origin' });
      return true;
    }
    const rateCheck = enforceAuditIpRateLimit(req);
    if (!rateCheck.allowed) {
      sendJson(
        res,
        429,
        { error: 'Too many audit requests from this network. Please try again later.' },
        { 'Retry-After': String(rateCheck.retryAfterSec || 60) }
      );
      return true;
    }
    const clientId = resolveAuditClientId(req, url);
    const body = await readJsonBody(req);
    const mode = body.mode === 'demo' ? 'demo' : 'live';
    const repoMeta = parseRepoUrl(
      body.repoUrl || FRESNEL_AGENT_CONFIG.demoRepositoryUrl,
      mode
    );
    const rawBranch = String(body.branch || 'main').trim();
    const branch = /^[A-Za-z0-9._/-]{1,120}$/.test(rawBranch) ? rawBranch : 'main';
    const monorepoPath = sanitizeMonorepoPath(body.monorepoPath || '');
    const liveUrl = String(body.liveUrl || '').trim().slice(0, 1024);
    const strictness = body.strictness === 'strict' ? 'strict' : 'balanced';
    const ignorePaths = Array.isArray(body.ignorePaths)
      ? body.ignorePaths.map((p) => String(p).trim()).filter(Boolean).slice(0, 20)
      : [];
    const packageJsonText =
      typeof body.packageJsonText === 'string' ? body.packageJsonText.slice(0, 100000) : '';

    const categories =
      Array.isArray(body.categories) && body.categories.length > 0
        ? body.categories
        : ['performance', 'accessibility', 'best-practices', 'seo', 'security'];

    const sessionId = `fresnel-${crypto.randomBytes(16).toString('hex')}`;
    const interactionId = `interactions/${crypto.randomBytes(8).toString('hex')}`;

    const baseCommits = mode === 'demo' ? buildComprehensiveCommits(repoMeta, categories) : [];
    const scopedCommits = applyMonorepoScopeToCommits(baseCommits, monorepoPath);
    const depCommits = analyzePackageJsonDependenciesServer(packageJsonText, monorepoPath);
    const commits = [...scopedCommits, ...depCommits];
    const steps = mode === 'demo' ? buildAgentTelemetrySteps(repoMeta, commits) : [];

    const session = {
      id: sessionId,
      clientId,
      interactionId,
      environmentId: null,
      previousInteractionId: null,
      mode,
      runPhase: 'static',
      lhrMeta: null,
      repo: repoMeta,
      branch,
      monorepoPath,
      liveUrl,
      strictness,
      ignorePaths,
      packageJsonText,
      apiKey: typeof body.apiKey === 'string' ? body.apiKey.trim().slice(0, 512) : '',
      provider: ['gemini','openai','anthropic','deepseek','groq'].includes(String(body.provider || 'gemini').toLowerCase()) ? String(body.provider || 'gemini').toLowerCase() : 'gemini',
      model: typeof body.model === 'string' ? body.model.trim().slice(0, 160) : '',
      categories,
      commits,
      steps,
      startedAt: Date.now(),
      totalDurationMs: Number(body.durationMs) || 6800,
      fastForwarded: false,
      pr: null
    };

    auditSessions.set(sessionId, session);

    // When mode === 'live', trigger the Managed Agent audit
    if (mode === 'live') {
      if (session.provider === 'gemini') void startCloudManagedAgentAudit(session, { apiKey: session.apiKey, model: session.model });
      else void startExternalProviderAudit(session, { provider: session.provider, apiKey: session.apiKey, model: session.model, githubToken: getGitHubSession(req.headers?.cookie)?.accessToken });
    }

    sendJson(res, 201, computeSessionState(session));
    return true;
  }

  // 3. POST /api/audit/:id/lhr-start (Run 2: Lighthouse Report JSON Deep Analysis — excludes Web Application security findings)
  const lhrStartMatch = pathname.match(/^\/api\/audit\/([^/]+)\/lhr-start$/i);
  if (req.method === 'POST' && lhrStartMatch) {
    if (!isAllowedOrigin(req.headers?.origin, req)) {
      sendJson(res, 401, { error: 'Unauthorized origin' });
      return true;
    }
    const rateCheck = enforceAuditIpRateLimit(req);
    if (!rateCheck.allowed) {
      sendJson(
        res,
        429,
        { error: 'Too many audit requests from this network. Please try again later.' },
        { 'Retry-After': String(rateCheck.retryAfterSec || 60) }
      );
      return true;
    }
    const clientId = resolveAuditClientId(req, url);
    const rawBaseSession = auditSessions.get(lhrStartMatch[1]);
    if (rawBaseSession && rawBaseSession.clientId && rawBaseSession.clientId !== clientId) {
      sendJson(res, 404, { error: 'Audit session not found' });
      return true;
    }
    const baseSession = rawBaseSession;
    const body = await readJsonBody(req);
    const mode = baseSession ? baseSession.mode : body.mode === 'live' ? 'live' : 'demo';
    const repoMeta = baseSession
      ? baseSession.repo
      : parseRepoUrl(body.repoUrl || FRESNEL_AGENT_CONFIG.demoRepositoryUrl, mode);

    const lhrResult = analyzeLighthouseReportJson(repoMeta, body.lhrJson);
    const lhrSessionId = `fresnel-lhr-${crypto.randomBytes(16).toString('hex')}`;
    const interactionId = `interactions/${crypto.randomBytes(8).toString('hex')}`;

    const lhrSession = {
      id: lhrSessionId,
      clientId,
      interactionId,
      environmentId: baseSession?.environmentId || null,
      previousInteractionId: baseSession?.interactionId || null,
      mode,
      runPhase: 'lhr',
      lhrMeta: {
        lighthouseVersion: lhrResult.lhrVersion,
        requestedUrl: lhrResult.requestedUrl,
        fetchTime: lhrResult.fetchTime
      },
      repo: repoMeta,
      branch: baseSession ? baseSession.branch : 'main',
      provider: baseSession?.provider || 'gemini',
      apiKey: baseSession?.apiKey || '',
      model: baseSession?.model || '',
      monorepoPath: baseSession?.monorepoPath || '',
      strictness: baseSession?.strictness || 'balanced',
      ignorePaths: baseSession?.ignorePaths || [],
      categories: ['performance', 'accessibility', 'best-practices', 'seo'],
      commits: mode === 'demo' ? lhrResult.commits : [],
      steps: mode === 'demo' ? lhrResult.steps : [],
      startedAt: Date.now(),
      totalDurationMs: Number(body.durationMs) || 6400,
      fastForwarded: false,
      pr: null
    };

    auditSessions.set(lhrSessionId, lhrSession);

    if (mode === 'live') {
      const lhrApiKey = (typeof body.apiKey === 'string' && body.apiKey.trim()) || baseSession?.apiKey || '';
      const lhrModel = typeof body.model === 'string' ? body.model.trim() : (baseSession?.model || '');
      if (lhrSession.provider === 'gemini') void startCloudManagedAgentAudit(lhrSession, {
        apiKey: lhrApiKey,
        model: lhrModel,
        lhrSummary: {
          lighthouseVersion: lhrResult.lhrVersion,
          categoriesImproved: lhrResult.categoriesImproved
        }
      });
      else void startExternalProviderAudit(lhrSession, { provider: lhrSession.provider, apiKey: lhrApiKey, model: lhrModel, githubToken: getGitHubSession(req.headers?.cookie)?.accessToken, lhrSummary: { lighthouseVersion: lhrResult.lhrVersion, categoriesImproved: lhrResult.categoriesImproved } });
    }

    sendJson(res, 201, computeSessionState(lhrSession));
    return true;
  }

  // 4. GET /api/audit/:id/status
  const statusMatch = pathname.match(/^\/api\/audit\/([^/]+)\/status$/i);
  if (req.method === 'GET' && statusMatch) {
    const clientId = resolveAuditClientId(req, url);
    const session = auditSessions.get(statusMatch[1]);
    if (!session || (session.clientId && session.clientId !== clientId)) {
      sendJson(res, 404, { error: 'Audit session not found' });
      return true;
    }
    sendJson(res, 200, computeSessionState(session));
    return true;
  }

  // 5. POST /api/audit/:id/fast-forward
  const ffMatch = pathname.match(/^\/api\/audit\/([^/]+)\/fast-forward$/i);
  if (req.method === 'POST' && ffMatch) {
    const clientId = resolveAuditClientId(req, url);
    const session = auditSessions.get(ffMatch[1]);
    if (!session || (session.clientId && session.clientId !== clientId)) {
      sendJson(res, 404, { error: 'Audit session not found' });
      return true;
    }
    session.fastForwarded = true;
    if (session.abortController) {
      try {
        session.abortController.abort();
      } catch {
        // ignore abort errors
      }
    }
    if (session.cloudManagedAgent) {
      session.cloudManagedAgent.active = false;
      session.cloudManagedAgent.completed = true;
    }
    if (session.steps.length < 4 && session.runPhase !== 'lhr') {
      session.steps = buildAgentTelemetrySteps(session.repo, session.commits);
    }
    sendJson(res, 200, computeSessionState(session));
    return true;
  }

  // 6. GET /api/audit/:id/patch.diff (Direct Attachment Download)
  const patchGetMatch = pathname.match(/^\/api\/audit\/([^/]+)\/patch\.diff$/i);
  if (req.method === 'GET' && patchGetMatch) {
    const clientId = resolveAuditClientId(req, url);
    const session = auditSessions.get(patchGetMatch[1]);
    if (!session || (session.clientId && session.clientId !== clientId)) {
      res.writeHead(404);
      res.end('Audit session not found');
      return true;
    }
    const commitsParam = url.searchParams.get('commits');
    const selectedCommitIds = commitsParam
      ? commitsParam.split(',').filter(Boolean)
      : session.commits.map((c) => c.id);
    const patchContent = generateGitFormatPatch(session, selectedCommitIds);
    const patchPaths = [...patchContent.matchAll(/^diff --git a\/(.+) b\/(.+)$/gm)].flatMap(match => [match[1], match[2]]);
    const patchValidation = validatePatchPaths(patchPaths);
    if (!patchValidation.valid) {
      sendJson(res, 400, { error: 'Generated patch failed path validation.' });
      return true;
    }
    const suffix = session.runPhase === 'lhr' ? 'lhr-fixes' : 'code-audit';
    const filename = `fresnel-${session.repo.repo}-${suffix}.patch`;

    res.writeHead(200, {
      'Content-Type': 'text/x-diff; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'private, no-store'
    });
    res.end(patchContent);
    return true;
  }

  // 7. POST /api/audit/:id/patch
  const patchMatch = pathname.match(/^\/api\/audit\/([^/]+)\/patch$/i);
  if (req.method === 'POST' && patchMatch) {
    const clientId = resolveAuditClientId(req, url);
    const session = auditSessions.get(patchMatch[1]);
    if (!session || (session.clientId && session.clientId !== clientId)) {
      sendJson(res, 404, { error: 'Audit session not found' });
      return true;
    }
    const body = await readJsonBody(req);
    const selectedCommitIds = body.selectedCommitIds || session.commits.map((c) => c.id);
    const patchContent = generateGitFormatPatch(session, selectedCommitIds);
    const patchPaths = [...patchContent.matchAll(/^diff --git a\/(.+) b\/(.+)$/gm)].flatMap(match => [match[1], match[2]]);
    const patchValidation = validatePatchPaths(patchPaths);
    if (!patchValidation.valid) {
      sendJson(res, 400, { error: 'Generated patch failed path validation.' });
      return true;
    }
    const suffix = session.runPhase === 'lhr' ? 'lhr-fixes' : 'code-audit';
    const filename = `fresnel-${session.repo.repo}-${suffix}.patch`;
    const rawCidHdr = typeof req.headers?.['x-client-id'] === 'string' ? req.headers['x-client-id'].trim() : '';
    const cidQuery = /^[a-zA-Z0-9_-]{8,128}$/.test(rawCidHdr) ? `&cid=${encodeURIComponent(rawCidHdr)}` : '';

    sendJson(res, 200, {
      filename,
      selectedCount: selectedCommitIds.length,
      patchContent,
      downloadUrl: `/api/audit/${session.id}/patch.diff?commits=${encodeURIComponent(selectedCommitIds.join(','))}${cidQuery}`,
      instructions: {
        cloneCmd: `git clone ${session.repo.url}.git && cd ${session.repo.repo}`,
        branchCmd: `git checkout -b fresnel/${suffix} origin/${session.branch}`,
        applyAmCmd: `git am --3way < ~/Downloads/${filename}`,
        applyDiffCmd: `git apply --3way ~/Downloads/${filename}`,
        verifyCmd: `git log --oneline -n ${selectedCommitIds.length}`,
        pushCmd: `git push -u origin fresnel/${suffix}`
      }
    });
    return true;
  }

  // 8. POST /api/audit/:id/pr (Zero-Env-Var 1-Click Terminal Command: git am + gh pr create)
  const prMatch = pathname.match(/^\/api\/audit\/([^/]+)\/pr$/i);
  if (req.method === 'POST' && prMatch) {
    const clientId = resolveAuditClientId(req, url);
    const session = auditSessions.get(prMatch[1]);
    if (!session || (session.clientId && session.clientId !== clientId)) {
      sendJson(res, 404, { error: 'Audit session not found' });
      return true;
    }
    const body = await readJsonBody(req);
    const prData = buildPullRequestCliBundle(session, body.selectedCommitIds, {
      headBranch: body.headBranch,
      prTitle: body.prTitle
    });

    session.pr = prData;
    sendJson(res, 201, prData);
    return true;
  }

  // 9. POST /api/audit/:id/create-github-pr (Direct GitHub Pull Request via OAuth session token)
  const ghPrMatch = pathname.match(/^\/api\/audit\/([^/]+)\/create-github-pr$/i);
  if (req.method === 'POST' && ghPrMatch) {
    if (!isAllowedOrigin(req.headers?.origin, req)) {
      sendJson(res, 401, { error: 'Unauthorized origin' });
      return true;
    }
    const clientId = resolveAuditClientId(req, url);
    const session = auditSessions.get(ghPrMatch[1]);
    if (!session || (session.clientId && session.clientId !== clientId)) {
      sendJson(res, 404, { error: 'Audit session not found' });
      return true;
    }
    const ghSession = getGitHubSession(req.headers?.cookie);
    if (!ghSession?.accessToken) {
      sendJson(res, 401, { error: 'Connect your GitHub account first to open a pull request directly.' });
      return true;
    }

    const body = await readJsonBody(req);
    const bundle = buildPullRequestCliBundle(session, body.selectedCommitIds, {
      headBranch: body.headBranch,
      prTitle: body.prTitle
    });

    try {
      const realPr = await createRealGitHubPullRequest({
        token: ghSession.accessToken,
        owner: session.repo.owner,
        repo: session.repo.repo,
        baseBranch: bundle.baseBranch,
        headBranch: bundle.headBranch,
        title: bundle.title,
        body: bundle.body,
        commits: bundle.selectedCommits
      });

      const mergedResult = {
        ...bundle,
        number: realPr.number,
        url: realPr.htmlUrl,
        directPrUrl: realPr.htmlUrl,
        createdViaGitHubApi: true
      };
      session.pr = mergedResult;
      sendJson(res, 201, mergedResult);
    } catch (err) {
      sendJson(res, 400, {
        error: err?.message || 'Unable to create GitHub PR directly.'
      });
    }
    return true;
  }

  return false;
}

export async function handleFresnelRequest(req, res) {
  try {
    const handled = await handleFresnelApiRequest(req, res);
    if (handled) return;

    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;

    await ensureAngularBuild();

    const staticRoot = resolveAngularDistDir();
    let decodedPathname;
    try {
      decodedPathname = decodeURIComponent(pathname);
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad Request');
      return;
    }
    const safePath = decodedPathname === '/' ? '/index.html' : decodedPathname;
    const filePath = path.resolve(staticRoot, `.${safePath}`);

    if (filePath !== staticRoot && !filePath.startsWith(staticRoot + path.sep)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      const headers = { 'Content-Type': contentType };
      if (ext === '.svg') {
        headers['X-Content-Type-Options'] = 'nosniff';
        headers['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; sandbox";
      }
      res.writeHead(200, headers);
      fs.createReadStream(filePath).pipe(res);
      return;
    }

    // Fallback to public/logo.svg if requested directly before asset copy
    if (safePath === '/logo.svg') {
      const publicLogo = path.join(PUBLIC_DIR, 'logo.svg');
      if (fs.existsSync(publicLogo) && fs.statSync(publicLogo).isFile()) {
        res.writeHead(200, {
          'Content-Type': 'image/svg+xml',
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; sandbox"
        });
        fs.createReadStream(publicLogo).pipe(res);
        return;
      }
    }

    // Do NOT return index.html (text/html) for missing static assets (.css, .js, .mjs, .svg, etc.)
    const requestedExt = path.extname(safePath).toLowerCase();
    if (requestedExt && requestedExt !== '.html') {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    // Fallback to Angular index.html for extensionless SPA routes
    const indexFallback = path.join(staticRoot, 'index.html');
    if (fs.existsSync(indexFallback)) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      fs.createReadStream(indexFallback).pipe(res);
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  } catch (err) {
    sendJson(res, 500, { error: err.message || 'Internal Server Error' });
  }
}

export function startFresnelServer(port = PORT, host = HOST) {
  cleanupLegacyVanillaFiles();
  void ensureAngularBuild();
  const server = http.createServer(handleFresnelRequest);
  server.listen(port, host, () => {
    console.log(`[Fresnel] Managed Agent Server listening at http://${host}:${port}`);
  });

  // Also bind to process.env.PORT (e.g. 8080) if running in a direct Cloud Run container without Nginx
  const envPort = Number(process.env.PORT);
  if (!Number.isNaN(envPort) && envPort > 0 && envPort !== port) {
    const directServer = http.createServer(handleFresnelRequest);
    directServer.on('error', () => {
      // Ignore EADDRINUSE when Nginx already owns port 8080 and proxies to 3000
    });
    directServer.listen(envPort, host);
  }

  return server;
}

// Start automatically when executed directly
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  startFresnelServer(PORT, HOST);
}
