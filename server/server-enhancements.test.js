import test from 'node:test';
import assert from 'node:assert/strict';
import {
  consumeOAuthState,
  createOAuthState,
  getGitHubSession,
  getRedirectUri,
  renderOAuthCallbackHtml,
  saveGitHubSession
} from './oauth-helpers.js';
import {
  buildLhrFromHtmlProbe,
  isPrivateOrLoopbackHostOrIp,
  validatePublicHttpUrl
} from './live-url-probe.js';
import {
  analyzePackageJsonDependenciesServer,
  applyMonorepoScopeToCommits,
  parseRepoUrl
} from './agent-client.js';

test('OAuth CSRF state & nonce cookie validation is single-use and timing-safe', () => {
  const { state, nonceCookie } = createOAuthState();
  const cookieHeader = nonceCookie.split(';')[0];
  assert.equal(consumeOAuthState(state, cookieHeader), true);
  // Second attempt with same state must fail (replay protection)
  assert.equal(consumeOAuthState(state, cookieHeader), false);

  const { state: s2 } = createOAuthState();
  assert.equal(consumeOAuthState(s2, 'fresnel_oauth_nonce=wrong'), false);
});

test('OAuth session stores accessToken server-side and generates callback HTML without leaking tokens', () => {
  const { sessionCookie } = saveGitHubSession('gho_secret_token_123', { login: 'octocat' });
  const cookieHeader = sessionCookie.split(';')[0];
  const session = getGitHubSession(cookieHeader);
  assert.equal(session.user.login, 'octocat');
  const html = renderOAuthCallbackHtml(true);
  assert.match(html, /OAUTH_AUTH_SUCCESS/);
  assert.equal(html.includes('gho_secret_token_123'), false);
});

test('getRedirectUri respects APP_URL without trailing slash', () => {
  const prev = process.env.APP_URL;
  process.env.APP_URL = 'https://example-app.run.app/';
  assert.equal(getRedirectUri({ headers: {} }), 'https://example-app.run.app/auth/callback');
  process.env.APP_URL = prev;
});

test('live-url-probe blocks private, loopback, and metadata IPs (SSRF guard)', async () => {
  assert.equal(isPrivateOrLoopbackHostOrIp('127.0.0.1'), true);
  assert.equal(isPrivateOrLoopbackHostOrIp('169.254.169.254'), true);
  assert.equal(isPrivateOrLoopbackHostOrIp('10.0.0.5'), true);
  assert.equal(isPrivateOrLoopbackHostOrIp('192.168.1.1'), true);
  assert.equal(isPrivateOrLoopbackHostOrIp('localhost'), true);
  await assert.rejects(() => validatePublicHttpUrl('http://127.0.0.1:8080/admin'));
  await assert.rejects(() => validatePublicHttpUrl('http://169.254.169.254/latest/meta-data/'));
  await assert.rejects(() => validatePublicHttpUrl('file:///etc/passwd'));

  const demoValid = await validatePublicHttpUrl('https://lumina-web.app/');
  assert.equal(demoValid.isDemoTarget, true);
});

test('buildLhrFromHtmlProbe produces valid Lighthouse 12 structure from HTML', () => {
  const lhr = buildLhrFromHtmlProbe({
    url: 'https://example.org/',
    html: '<html><head><title>Test</title></head><body><img src="/a.jpg"><script src="/app.js"></script></body></html>',
    headers: {},
    loadTimeMs: 900
  });
  assert.equal(lhr.lighthouseVersion, '12.2.0');
  assert.equal(typeof lhr.categories.performance.score, 'number');
  assert.equal(lhr.audits['meta-description'].score, 0);
});

test('applyMonorepoScopeToCommits and analyzePackageJsonDependenciesServer scope files cleanly', () => {
  const repoMeta = parseRepoUrl('https://github.com/owner/mono', 'demo');
  const sampleCommit = {
    id: 'c1',
    files: ['src/index.html'],
    diff: 'diff --git a/src/index.html b/src/index.html\n--- a/src/index.html\n+++ b/src/index.html'
  };
  const scoped = applyMonorepoScopeToCommits([sampleCommit], 'apps/web');
  assert.equal(scoped[0].files[0], 'apps/web/src/index.html');
  assert.match(scoped[0].diff, /apps\/web\/src\/index\.html/);

  const deps = analyzePackageJsonDependenciesServer(
    JSON.stringify({ dependencies: { moment: '2.30.0', request: '2.88.2' } }),
    'apps/web'
  );
  assert.equal(deps.length, 2);
  assert.equal(deps[0].files[0], 'apps/web/package.json');
  assert.equal(repoMeta.isDemo, true);
});


import { buildDesktopInfo } from './desktop-info.js';

test('desktop release metadata is safe, bounded, and validates build identifiers', () => {
  const info = buildDesktopInfo({
    version: '1.2.3',
    commit: 'abcdef1234567890',
    buildTime: '2026-12-12T08:00:00.000Z',
    platform: 'win32',
    architecture: 'x64',
    nodeVersion: '22.0.0'
  });
  assert.equal(info.product, 'Fresnel');
  assert.equal(info.version, '1.2.3');
  assert.equal(info.channel, 'desktop');
  assert.equal(info.build.commit, 'abcdef1234567890');
  assert.equal(info.build.timestamp, '2026-12-12T08:00:00.000Z');
  assert.equal(info.platform, 'win32');
  assert.equal(info.architecture, 'x64');

  const unsafe = buildDesktopInfo({
    commit: 'not-a-commit',
    buildTime: 'not-a-date'
  });
  assert.equal(unsafe.build.commit, null);
  assert.equal(unsafe.build.timestamp, null);
  assert.equal(JSON.stringify(unsafe).includes('C:\\\\Users'), false);
});

import { normalizeGeminiModels, isValidGeminiModelId } from './gemini-models.js';

test('Gemini model discovery normalizes only callable Gemini generation models', () => {
  const models = normalizeGeminiModels([
    { name: 'models/gemini-3.8-flash', displayName: 'Gemini 3.8 Flash', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/text-embedding-004', displayName: 'Embedding', supportedGenerationMethods: ['embedContent'] },
    { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-unsupported', supportedGenerationMethods: ['countTokens'] }
  ]);
  assert.deepEqual(models.map((model) => model.id), ['gemini-3.5-flash-lite', 'gemini-3.8-flash']);
  assert.equal(models[0].displayName, 'gemini-3.5-flash-lite');
  assert.equal(isValidGeminiModelId('gemini-3.8-flash'), true);
  assert.equal(isValidGeminiModelId('models/gemini-3.8-flash'), false);
  assert.equal(isValidGeminiModelId('text-embedding-004'), false);
});
