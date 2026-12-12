import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildArchitectureGraph,
  buildArchitectureSvgExport,
  classifyFileLayer,
  getConnectedFileIds
} from './architecture-graph';
import { AuditCommit } from '../models/audit.model';

function commitWithFiles(
  id: string,
  category: AuditCommit['category'],
  files: string[]
): AuditCommit {
  return {
    id,
    sha: id.slice(0, 7),
    fullSha: id,
    category,
    categoryLabel: category,
    ruleId: 'rule-1',
    title: `Fix ${id}`,
    commitMessage: `fix: ${id}`,
    summary: 'Updated code.',
    files,
    additions: 5,
    deletions: 2,
    author: 'Fresnel',
    date: '2026-10-06',
    body: 'Body',
    diff: '+line'
  };
}

test('classifyFileLayer maps files to expected architectural tiers', () => {
  assert.equal(classifyFileLayer('src/index.html'), 'shell');
  assert.equal(classifyFileLayer('src/app/app.routes.ts'), 'routing-auth');
  assert.equal(classifyFileLayer('src/app/core/auth/session.service.ts'), 'routing-auth');
  assert.equal(classifyFileLayer('src/app/layout/header/header.component.html'), 'layout-shared');
  assert.equal(classifyFileLayer('src/app/features/preview/preview-card.component.ts'), 'pages-features');
  assert.equal(classifyFileLayer('src/environments/environment.ts'), 'styles-config');
});

test('buildArchitectureGraph builds non-overlapping nodes and component/flow/commit edges', () => {
  const commits: AuditCommit[] = [
    commitWithFiles('c1', 'seo', ['src/index.html']),
    commitWithFiles('c2', 'accessibility', ['src/app/app.component.html', 'src/app/app.component.scss']),
    commitWithFiles('c3', 'accessibility', ['src/app/app.routes.ts']),
    commitWithFiles('c4', 'security', ['src/environments/environment.ts', 'src/app/core/auth/session.service.ts'])
  ];

  const graph = buildArchitectureGraph(commits, 'all');
  assert.equal(graph.nodes.length, 6);

  // Verify no two nodes share identical coordinates
  const coords = new Set(graph.nodes.map((n) => `${n.x},${n.y}`));
  assert.equal(coords.size, graph.nodes.length);

  // Verify edges include index.html -> app.component.html and co-changed environment -> session.service
  const hasMountEdge = graph.edges.some(
    (e) => e.source === 'src/index.html' && e.target === 'src/app/app.component.html'
  );
  const hasSharedEnvEdge = graph.edges.some(
    (e) =>
      (e.source === 'src/environments/environment.ts' &&
        e.target === 'src/app/core/auth/session.service.ts') ||
      (e.target === 'src/environments/environment.ts' &&
        e.source === 'src/app/core/auth/session.service.ts')
  );
  assert.equal(hasMountEdge, true);
  assert.equal(hasSharedEnvEdge, true);
});

test('buildArchitectureGraph highlights only matching category nodes when filtered', () => {
  const commits: AuditCommit[] = [
    commitWithFiles('c1', 'seo', ['src/index.html']),
    commitWithFiles('c2', 'security', ['src/app/core/auth/session.service.ts'])
  ];
  const graph = buildArchitectureGraph(commits, 'security');
  const indexNode = graph.nodes.find((n) => n.id === 'src/index.html');
  const secNode = graph.nodes.find((n) => n.id === 'src/app/core/auth/session.service.ts');
  assert.equal(indexNode?.matchesFilter, false);
  assert.equal(secNode?.matchesFilter, true);

  const searchFiltered = buildArchitectureGraph(commits, 'all', 'session');
  assert.equal(searchFiltered.nodes.find((n) => n.id === 'src/index.html')?.matchesFilter, false);
  assert.equal(searchFiltered.nodes.find((n) => n.id === 'src/app/core/auth/session.service.ts')?.matchesFilter, true);
});

test('getConnectedFileIds returns selected file and its direct neighbors and exports valid SVG', () => {
  const commits: AuditCommit[] = [
    commitWithFiles('c1', 'accessibility', ['src/app/app.component.html', 'src/app/app.routes.ts'])
  ];
  const graph = buildArchitectureGraph(commits, 'all');
  const connected = getConnectedFileIds('src/app/app.component.html', graph.edges);
  assert.equal(connected.has('src/app/app.component.html'), true);
  assert.equal(connected.has('src/app/app.routes.ts'), true);

  const routesNode = graph.nodes.find((n) => n.id === 'src/app/app.routes.ts');
  assert.equal(routesNode?.roleLabel, 'Route table');
  assert.deepEqual(routesNode?.ruleIds, ['rule-1']);
  assert.equal((routesNode?.connectionCount ?? 0) >= 1, true);
  assert.ok(graph.edges[0]?.description.length > 10);
  assert.ok((graph.layers[0]?.fileCount ?? 0) >= 1);

  const svg = buildArchitectureSvgExport(graph, 'owner/repo', 'light');
  assert.match(svg, /^<svg /);
  assert.match(svg, /app\.routes\.ts/);
});
