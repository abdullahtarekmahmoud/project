import test from 'node:test';
import assert from 'node:assert/strict';
import {
  splitDiffLines,
  imperativeHeadline,
  detailTense,
  plainText,
  computeCategoriesImproved,
  resolveActiveCommit,
  computeSelectedDiffTotals,
  computeCategoryScores,
  buildSplitDiffRows,
  filterCommits,
  buildMarkdownReport,
  computeVitalMetrics,
  compareAuditSessions,
  buildSarifReport,
  buildGitHubIssuesMarkdown,
  analyzePackageJsonDependencies
} from './audit-helpers';
import { AuditCommit } from '../models/audit.model';

function makeCommit(overrides: Partial<AuditCommit> = {}): AuditCommit {
  return {
    id: 'commit-1',
    sha: 'a1b2c3d',
    fullSha: 'a1b2c3d000000000000000000000000000000000',
    category: 'performance',
    categoryLabel: 'Performance',
    ruleId: 'lcp',
    title: 'Preload hero image',
    commitMessage: 'perf: preload hero image',
    summary: 'Added preload hint for hero image.',
    files: ['src/index.html'],
    additions: 5,
    deletions: 1,
    author: 'Fresnel',
    date: '2026-10-06',
    body: 'Body text',
    diff: 'diff --git a/src/index.html b/src/index.html\n@@ -1,2 +1,3 @@\n+<link rel="preload">\n-<span>old</span>\n <body>',
    ...overrides
  };
}

test('splitDiffLines classifies diff markers accurately', () => {
  const lines = splitDiffLines(
    'diff --git a/a.ts b/a.ts\nindex 1..2\n--- a/a.ts\n+++ b/a.ts\n@@ -1,2 +1,2 @@\n+const x = 1;\n-const x = 0;\n return x;'
  );
  assert.deepEqual(
    lines.map((l) => l.type),
    ['meta', 'meta', 'meta', 'meta', 'hunk', 'add', 'del', 'ctx']
  );
});

test('plainText preserves space before CSS pseudo-class after on', () => {
  assert.equal(
    plainText('Added a link that reveals on :focus-visible and jumps to #main.'),
    'Added a link that reveals on :focus-visible and jumps to #main.'
  );
});

test('imperativeHeadline normalizes gerunds and strips trailing punctuation', () => {
  assert.equal(imperativeHeadline('Inspecting templates and stylesheets.'), 'Inspect templates and stylesheets');
  assert.equal(imperativeHeadline('Added skip link!'), 'Add skip link');
});

test('detailTense converts verbs cleanly for active and done modes', () => {
  assert.equal(detailTense('Add skip link to header', 'done'), 'Added skip link to header.');
  assert.equal(detailTense('Scan repository source files', 'active'), 'Scanning repository source files.');
});

test('computeCategoriesImproved excludes security during lhr run', () => {
  const commits = [
    makeCommit({ id: '1', category: 'performance' }),
    makeCommit({ id: '2', category: 'security' })
  ];
  const staticCats = computeCategoriesImproved(commits, 'static');
  assert.equal(staticCats.length, 2);
  const lhrCats = computeCategoriesImproved(commits, 'lhr');
  assert.equal(lhrCats.length, 1);
  assert.equal(lhrCats[0].id, 'performance');
});

test('resolveActiveCommit keeps valid selection and falls back when filtered out', () => {
  const c1 = makeCommit({ id: 'c1', category: 'performance' });
  const c2 = makeCommit({ id: 'c2', category: 'accessibility' });
  assert.equal(resolveActiveCommit([c1, c2], 'c2')?.id, 'c2');
  assert.equal(resolveActiveCommit([c1], 'c2')?.id, 'c1');
  assert.equal(resolveActiveCommit([], 'c2'), null);
});

test('computeSelectedDiffTotals aggregates selected additions, deletions, and unique files', () => {
  const c1 = makeCommit({ id: 'c1', files: ['a.ts', 'b.ts'], additions: 10, deletions: 2 });
  const c2 = makeCommit({ id: 'c2', files: ['b.ts', 'c.ts'], additions: 4, deletions: 3 });
  const totals = computeSelectedDiffTotals([c1, c2], new Set(['c1', 'c2']));
  assert.deepEqual(totals, { additions: 14, deletions: 5, filesCount: 3 });
});

test('computeCategoryScores projects live score gains from selected commits and LHR baseline', () => {
  const c1 = makeCommit({ id: 'c1', category: 'performance', impact: 'High' });
  const c2 = makeCommit({ id: 'c2', category: 'performance', impact: 'Medium' });
  const lhr = JSON.stringify({ categories: { performance: { score: 0.68 } } });
  const full = computeCategoryScores([c1, c2], new Set(['c1', 'c2']), 'lhr', lhr);
  assert.equal(full[0].before, 68);
  assert.equal(full[0].projected > 68, true);
  assert.equal(full[0].delta, full[0].projected - 68);

  const none = computeCategoryScores([c1, c2], new Set(), 'lhr', lhr);
  assert.equal(none[0].projected, 68);
  assert.equal(none[0].delta, 0);
});

test('buildSplitDiffRows pairs deletions and additions with accurate line numbers', () => {
  const diff = [
    'diff --git a/app.ts b/app.ts',
    '--- a/app.ts',
    '+++ b/app.ts',
    '@@ -10,3 +10,3 @@',
    ' const a = 1;',
    '-const b = 2;',
    '+const b = 3;',
    '+const c = 4;'
  ].join('\n');
  const rows = buildSplitDiffRows(diff);
  assert.equal(rows[0].kind, 'hunk');
  assert.equal(rows[1].leftNum, 10);
  assert.equal(rows[1].rightNum, 10);
  assert.equal(rows[2].leftType, 'del');
  assert.equal(rows[2].rightType, 'add');
  assert.equal(rows[3].leftType, 'empty');
  assert.equal(rows[3].rightText, 'const c = 4;');
});

test('filterCommits filters by category, search query, impact, and ignore paths', () => {
  const c1 = makeCommit({ id: 'c1', category: 'performance', impact: 'High', files: ['src/index.html'] });
  const c2 = makeCommit({ id: 'c2', category: 'seo', impact: 'Medium', title: 'Add canonical URL', files: ['src/legacy/app.routes.ts'] });
  assert.equal(filterCommits([c1, c2], 'all', 'routes', 'all').length, 1);
  assert.equal(filterCommits([c1, c2], 'all', '', 'High').length, 1);
  assert.equal(filterCommits([c1, c2], 'seo', 'canonical', 'Medium').length, 1);
  assert.equal(filterCommits([c1, c2], 'all', '', 'all', 'src/legacy').length, 1);
});

test('buildMarkdownReport outputs valid markdown table and selected commits', () => {
  const c1 = makeCommit({ id: 'c1', category: 'performance', impact: 'High' });
  const scores = computeCategoryScores([c1], new Set(['c1']), 'static');
  const md = buildMarkdownReport('owner/repo', 'main', 'static', [c1], new Set(['c1']), scores);
  assert.match(md, /# Fresnel Audit Report — owner\/repo/);
  assert.match(md, /\| Performance \|/);
  assert.match(md, /Preload hero image/);
});

test('computeVitalMetrics estimates LCP, CLS, and INP improvements dynamically', () => {
  const c1 = makeCommit({ id: 'c1', ruleId: 'largest-contentful-paint', impact: 'High', title: 'Add width/height to prevent CLS' });
  const c2 = makeCommit({ id: 'c2', ruleId: 'uses-passive-event-listeners', impact: 'Medium', title: 'Mark wheel passive' });
  const vitals = computeVitalMetrics([c1, c2], new Set(['c1', 'c2']));
  assert.equal(vitals.length, 3);
  assert.equal(vitals[0].id, 'LCP');
  assert.equal(vitals[0].improved, true);
  assert.equal(vitals[1].improved, true);
  assert.equal(vitals[2].improved, true);
});

test('compareAuditSessions tracks resolved, unchanged, and new findings', () => {
  const c1 = makeCommit({ id: 'c1', ruleId: 'r1', title: 'Fix r1' });
  const c2 = makeCommit({ id: 'c2', ruleId: 'r2', title: 'Fix r2' });
  const c3 = makeCommit({ id: 'c3', ruleId: 'r3', title: 'Fix r3' });
  const curScores = computeCategoryScores([c2, c3], new Set(['c2', 'c3']), 'static');
  const baseScores = computeCategoryScores([c1, c2], new Set(['c1', 'c2']), 'static');
  const cmp = compareAuditSessions([c2, c3], [c1, c2], curScores, baseScores, 'Baseline');
  assert.equal(cmp.resolvedCount, 1);
  assert.equal(cmp.unchangedCount, 1);
  assert.equal(cmp.newCount, 1);
});

test('buildSarifReport and buildGitHubIssuesMarkdown produce valid structured exports', () => {
  const c1 = makeCommit({ id: 'c1', category: 'accessibility', impact: 'High', ruleId: 'bypass', title: 'Add skip link' });
  const sarif = JSON.parse(buildSarifReport('owner/repo', 'main', [c1], new Set(['c1'])));
  assert.equal(sarif.version, '2.1.0');
  assert.equal(sarif.runs[0].results.length, 1);
  assert.equal(sarif.runs[0].results[0].ruleId, 'bypass');

  const issues = buildGitHubIssuesMarkdown('owner/repo', 'main', [c1], new Set(['c1']));
  assert.match(issues, /Issue 1:/);
  assert.match(issues, /Add skip link/);
});

test('analyzePackageJsonDependencies flags moment, lodash, and request', () => {
  const pkg = JSON.stringify({
    dependencies: {
      moment: '^2.30.1',
      lodash: '^4.17.21',
      request: '^2.88.2'
    }
  });
  const findings = analyzePackageJsonDependencies(pkg, 'apps/web');
  assert.equal(findings.length, 3);
  assert.equal(findings[0].files[0], 'apps/web/package.json');
});

