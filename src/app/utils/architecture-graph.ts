import { AuditCommit, LighthouseCategory } from '../models/audit.model';
import { imperativeHeadline } from './audit-helpers';

export type ArchLayerId =
  | 'shell'
  | 'routing-auth'
  | 'layout-shared'
  | 'pages-features'
  | 'styles-config';

export interface ArchLayerMeta {
  id: ArchLayerId;
  order: number;
  title: string;
  subtitle: string;
  fileCount?: number;
  commitCount?: number;
}

export const ARCH_LAYERS: ArchLayerMeta[] = [
  { id: 'shell', order: 0, title: 'Entry & Shell', subtitle: 'Document & root shell' },
  { id: 'routing-auth', order: 1, title: 'Routing & Auth', subtitle: 'Routes & session core' },
  { id: 'layout-shared', order: 2, title: 'Layout & Shared', subtitle: 'Navigation & utilities' },
  { id: 'pages-features', order: 3, title: 'Pages & Features', subtitle: 'Views & interactive cards' },
  { id: 'styles-config', order: 4, title: 'Styles & Config', subtitle: 'Themes & environment' }
];

export interface ArchNode {
  id: string;
  shortName: string;
  dirPath: string;
  roleLabel: string;
  layer: ArchLayerId;
  commits: AuditCommit[];
  categories: Exclude<LighthouseCategory, 'all'>[];
  ruleIds: string[];
  primaryFix: string;
  highestImpact: 'High' | 'Medium' | 'Low' | null;
  connectionCount: number;
  additions: number;
  deletions: number;
  matchesFilter: boolean;
  colIndex: number;
  rowIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export type ArchEdgeKind = 'architecture-flow' | 'component-pair' | 'shared-commit';

export interface ArchEdge {
  id: string;
  source: string;
  target: string;
  kind: ArchEdgeKind;
  label: string;
  description: string;
  matchesFilter: boolean;
}

export interface ArchitectureGraph {
  nodes: ArchNode[];
  edges: ArchEdge[];
  layers: ArchLayerMeta[];
  width: number;
  height: number;
}

export const ARCH_GRID_METRICS = {
  nodeWidth: 224,
  nodeHeight: 122,
  colGap: 56,
  rowGap: 24,
  padX: 24,
  padY: 88
} as const;

export function classifyFileLayer(filePath: string): ArchLayerId {
  const lower = filePath.toLowerCase();
  if (
    lower.endsWith('index.html') ||
    lower.includes('app.component.') ||
    lower.endsWith('main.ts') ||
    lower.endsWith('app.config.ts')
  ) {
    if (lower.endsWith('.scss') || lower.endsWith('.css')) {
      return 'styles-config';
    }
    return 'shell';
  }
  if (
    lower.includes('routes') ||
    lower.includes('routing') ||
    lower.includes('/auth/') ||
    lower.includes('/core/')
  ) {
    return 'routing-auth';
  }
  if (lower.includes('/environment') || lower.endsWith('.scss') || lower.endsWith('.css')) {
    return 'styles-config';
  }
  if (lower.includes('/layout/') || lower.includes('/shared/')) {
    return 'layout-shared';
  }
  if (lower.includes('/pages/') || lower.includes('/features/') || lower.includes('/components/')) {
    return 'pages-features';
  }
  if (lower.includes('server') || lower.includes('service')) {
    return 'routing-auth';
  }
  return 'pages-features';
}

export function inferFileRole(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('index.html')) return 'Document entry';
  if (lower.includes('app.component.html')) return 'Root shell template';
  if (lower.includes('app.component.scss')) return 'Global shell styles';
  if (lower.includes('routes')) return 'Route table';
  if (lower.includes('auth-redirect')) return 'Redirect validator';
  if (lower.includes('session.service')) return 'Auth session state';
  if (lower.includes('environment')) return 'Runtime config';
  if (lower.includes('header.component.html')) return 'Topbar template';
  if (lower.includes('header.component.scss')) return 'Topbar styles';
  if (lower.includes('viewport-scroll')) return 'DOM scroll utility';
  if (lower.includes('option-card')) return 'Shared UI card';
  if (lower.includes('landing-page')) return 'Landing page view';
  if (lower.includes('preview-card.component.ts')) return 'Preview controller';
  if (lower.includes('preview-card.component.html')) return 'Preview template';
  if (lower.endsWith('.service.ts')) return 'Angular service';
  if (lower.endsWith('.component.ts')) return 'Component logic';
  if (lower.endsWith('.component.html')) return 'Component view';
  if (lower.endsWith('.scss') || lower.endsWith('.css')) return 'Stylesheet';
  if (lower.endsWith('.ts') || lower.endsWith('.js')) return 'TypeScript module';
  return 'Source file';
}

function splitFilePath(filePath: string): { shortName: string; dirPath: string } {
  const parts = filePath.split('/').filter(Boolean);
  if (parts.length === 0) return { shortName: filePath, dirPath: '' };
  const shortName = parts[parts.length - 1];
  const dirPath = parts.slice(0, -1).join('/');
  return { shortName, dirPath };
}

function getFileStem(filePath: string): string {
  return filePath.replace(/\.(component|service|util|routes)?\.(ts|html|scss|css|js)$/i, '');
}

function pickHighestImpact(commits: AuditCommit[]): 'High' | 'Medium' | 'Low' | null {
  if (commits.some((c) => c.impact === 'High')) return 'High';
  if (commits.some((c) => c.impact === 'Medium')) return 'Medium';
  if (commits.some((c) => c.impact === 'Low')) return 'Low';
  return null;
}

const KNOWN_ARCHITECTURAL_RULES: {
  sourcePattern: RegExp;
  targetPattern: RegExp;
  label: string;
  description: string;
}[] = [
  {
    sourcePattern: /src\/index\.html$/i,
    targetPattern: /app\.component\.html$/i,
    label: 'Mounts <app-root>',
    description: 'Document entry shell loads metadata, CSP hints, and mounts the root <app-root> template.'
  },
  {
    sourcePattern: /app\.component\.html$/i,
    targetPattern: /app\.routes\.ts$/i,
    label: 'Router outlet',
    description: 'Root shell hosts <router-outlet> and delegates page navigation and titles to app.routes.ts.'
  },
  {
    sourcePattern: /app\.component\.html$/i,
    targetPattern: /header\.component\.html$/i,
    label: 'Shell header',
    description: 'Root layout renders the persistent navigation bar and skip-link landmark target.'
  },
  {
    sourcePattern: /app\.routes\.ts$/i,
    targetPattern: /landing-page\.component\.html$/i,
    label: 'Route view',
    description: 'Primary route renders the landing page view and updates route-level document titles.'
  },
  {
    sourcePattern: /app\.routes\.ts$/i,
    targetPattern: /auth-redirect\.util\.ts$/i,
    label: 'Safe redirect',
    description: 'Navigation guards validate post-login redirect targets to prevent open redirects.'
  },
  {
    sourcePattern: /auth-redirect\.util\.ts$/i,
    targetPattern: /session\.service\.ts$/i,
    label: 'Session guard',
    description: 'Redirect helper checks authenticated session state managed by SessionService.'
  },
  {
    sourcePattern: /environment\.ts$/i,
    targetPattern: /session\.service\.ts$/i,
    label: 'API base URL',
    description: 'Environment config supplies the HTTPS API endpoint used for session requests.'
  },
  {
    sourcePattern: /landing-page\.component\.html$/i,
    targetPattern: /viewport-scroll\.ts$/i,
    label: 'Scroll listeners',
    description: 'Landing view binds passive scroll tracking via the shared viewport-scroll utility.'
  },
  {
    sourcePattern: /header\.component\.html$/i,
    targetPattern: /preview-card\.component\.ts$/i,
    label: 'Feature nav',
    description: 'Header navigation routes users to interactive preview card experiences.'
  }
];

export function buildArchitectureGraph(
  commits: AuditCommit[],
  activeCategory: LighthouseCategory = 'all',
  searchQuery = '',
  impactFilter: 'all' | 'High' | 'Medium' = 'all'
): ArchitectureGraph {
  const q = searchQuery.trim().toLowerCase();
  const fileMap = new Map<
    string,
    {
      commits: AuditCommit[];
      categories: Set<Exclude<LighthouseCategory, 'all'>>;
      ruleIds: Set<string>;
      additions: number;
      deletions: number;
    }
  >();

  for (const commit of commits) {
    for (const file of commit.files || []) {
      let entry = fileMap.get(file);
      if (!entry) {
        entry = {
          commits: [],
          categories: new Set(),
          ruleIds: new Set(),
          additions: 0,
          deletions: 0
        };
        fileMap.set(file, entry);
      }
      entry.commits.push(commit);
      entry.categories.add(commit.category);
      if (commit.ruleId) {
        entry.ruleIds.add(commit.ruleId);
      }
      entry.additions += commit.additions || 0;
      entry.deletions += commit.deletions || 0;
    }
  }

  const {
    nodeWidth: NODE_WIDTH,
    nodeHeight: NODE_HEIGHT,
    colGap: COL_GAP,
    rowGap: ROW_GAP,
    padX: PAD_X,
    padY: PAD_Y
  } = ARCH_GRID_METRICS;

  const grouped = new Map<ArchLayerId, string[]>();
  for (const layer of ARCH_LAYERS) {
    grouped.set(layer.id, []);
  }
  for (const filePath of fileMap.keys()) {
    const layer = classifyFileLayer(filePath);
    grouped.get(layer)!.push(filePath);
  }

  const activeLayers = ARCH_LAYERS.filter((l) => (grouped.get(l.id)?.length ?? 0) > 0);
  const nodes: ArchNode[] = [];
  const nodeById = new Map<string, ArchNode>();
  const layerCommitCounts = new Map<ArchLayerId, number>();

  let maxRows = 1;
  activeLayers.forEach((layerMeta, colIdx) => {
    const filePaths = (grouped.get(layerMeta.id) || []).sort();
    maxRows = Math.max(maxRows, filePaths.length);
    const layerCommitIds = new Set<string>();

    filePaths.forEach((filePath, rowIdx) => {
      const data = fileMap.get(filePath)!;
      for (const c of data.commits) layerCommitIds.add(c.id);
      const { shortName, dirPath } = splitFilePath(filePath);
      const matchesCategory =
        activeCategory === 'all' || data.categories.has(activeCategory);
      const matchesImpact =
        impactFilter === 'all' || data.commits.some((c) => c.impact === impactFilter);
      const matchesQuery =
        !q ||
        filePath.toLowerCase().includes(q) ||
        data.commits.some(
          (c) =>
            c.title.toLowerCase().includes(q) ||
            (c.ruleId || '').toLowerCase().includes(q)
        );
      const matchesFilter = matchesCategory && matchesImpact && matchesQuery;
      const primaryCommit =
        (activeCategory !== 'all'
          ? data.commits.find((c) => c.category === activeCategory)
          : undefined) ??
        data.commits.find((c) => c.impact === 'High') ??
        data.commits[0];
      const node: ArchNode = {
        id: filePath,
        shortName,
        dirPath,
        roleLabel: inferFileRole(filePath),
        layer: layerMeta.id,
        commits: data.commits,
        categories: Array.from(data.categories),
        ruleIds: Array.from(data.ruleIds),
        primaryFix: imperativeHeadline(primaryCommit?.title || shortName),
        highestImpact: pickHighestImpact(data.commits),
        connectionCount: 0,
        additions: data.additions,
        deletions: data.deletions,
        matchesFilter,
        colIndex: colIdx,
        rowIndex: rowIdx,
        x: PAD_X + colIdx * (NODE_WIDTH + COL_GAP),
        y: PAD_Y + rowIdx * (NODE_HEIGHT + ROW_GAP),
        width: NODE_WIDTH,
        height: NODE_HEIGHT
      };
      nodes.push(node);
      nodeById.set(filePath, node);
    });

    layerCommitCounts.set(layerMeta.id, layerCommitIds.size);
  });

  const edgeMap = new Map<string, ArchEdge>();

  const addEdge = (
    source: string,
    target: string,
    kind: ArchEdgeKind,
    label: string,
    description: string
  ) => {
    if (source === target) return;
    if (!nodeById.has(source) || !nodeById.has(target)) return;
    const pairKey = [source, target].sort().join('::');
    const existing = edgeMap.get(pairKey);
    const srcMatch = nodeById.get(source)!.matchesFilter;
    const tgtMatch = nodeById.get(target)!.matchesFilter;
    const matchesFilter = srcMatch && tgtMatch;
    if (existing) {
      if (existing.kind === 'shared-commit' && kind !== 'shared-commit') {
        edgeMap.set(pairKey, {
          id: `edge-${pairKey}`,
          source,
          target,
          kind,
          label,
          description,
          matchesFilter
        });
      }
      return;
    }
    edgeMap.set(pairKey, {
      id: `edge-${pairKey}`,
      source,
      target,
      kind,
      label,
      description,
      matchesFilter
    });
  };

  // 1. Known architectural flow edges
  for (const rule of KNOWN_ARCHITECTURAL_RULES) {
    const sources = nodes.filter((n) => rule.sourcePattern.test(n.id));
    const targets = nodes.filter((n) => rule.targetPattern.test(n.id));
    for (const s of sources) {
      for (const t of targets) {
        addEdge(s.id, t.id, 'architecture-flow', rule.label, rule.description);
      }
    }
  }

  // 2. Component / module pairs (.ts <-> .html <-> .scss)
  const byStem = new Map<string, ArchNode[]>();
  for (const node of nodes) {
    const stem = getFileStem(node.id);
    if (!byStem.has(stem)) byStem.set(stem, []);
    byStem.get(stem)!.push(node);
  }
  for (const group of byStem.values()) {
    if (group.length < 2) continue;
    for (let i = 0; i < group.length - 1; i++) {
      addEdge(
        group[i].id,
        group[i + 1].id,
        'component-pair',
        'Module pair',
        `Co-located template, logic, or stylesheet files for the same component.`
      );
    }
  }

  // 3. Co-modified commit edges
  for (const commit of commits) {
    const files = commit.files || [];
    for (let i = 0; i < files.length; i++) {
      for (let j = i + 1; j < files.length; j++) {
        addEdge(
          files[i],
          files[j],
          'shared-commit',
          `Commit ${commit.sha}`,
          `Updated together in commit ${commit.sha}: ${imperativeHeadline(commit.title)}.`
        );
      }
    }
  }

  // 4. Ensure every node in non-first column has at least one incoming architectural link if isolated
  const connected = new Set<string>();
  for (const e of edgeMap.values()) {
    connected.add(e.source);
    connected.add(e.target);
  }
  for (const node of nodes) {
    if (!connected.has(node.id) && activeLayers.length > 1) {
      const prevCol = Math.max(0, node.colIndex - 1);
      const neighbor = nodes.find((n) => n.colIndex === prevCol && n.id !== node.id);
      if (neighbor) {
        addEdge(
          neighbor.id,
          node.id,
          'architecture-flow',
          'Layer link',
          `Connects across adjacent architectural layers.`
        );
      }
    }
  }

  // Compute connection count per node
  const edges = Array.from(edgeMap.values());
  for (const edge of edges) {
    const src = nodeById.get(edge.source);
    const tgt = nodeById.get(edge.target);
    if (src) src.connectionCount += 1;
    if (tgt) tgt.connectionCount += 1;
  }

  const totalCols = Math.max(1, activeLayers.length);
  const width = Math.max(760, PAD_X * 2 + totalCols * NODE_WIDTH + (totalCols - 1) * COL_GAP);
  const height = Math.max(420, PAD_Y + maxRows * NODE_HEIGHT + (maxRows - 1) * ROW_GAP + 40);

  return {
    nodes,
    edges,
    layers: activeLayers.map((meta, idx) => ({
      ...meta,
      order: idx,
      fileCount: (grouped.get(meta.id) || []).length,
      commitCount: layerCommitCounts.get(meta.id) || 0
    })),
    width,
    height
  };
}

export function getConnectedFileIds(
  fileId: string | null,
  edges: ArchEdge[]
): Set<string> {
  const result = new Set<string>();
  if (!fileId) return result;
  result.add(fileId);
  for (const edge of edges) {
    if (edge.source === fileId) result.add(edge.target);
    if (edge.target === fileId) result.add(edge.source);
  }
  return result;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildArchitectureSvgExport(
  graph: ArchitectureGraph,
  repoName: string,
  theme: 'light' | 'dark' = 'light'
): string {
  const isDark = theme === 'dark';
  const bg = isDark ? '#0b1120' : '#f8f9fb';
  const cardBg = isDark ? '#131c2e' : '#ffffff';
  const border = isDark ? '#2d3c52' : '#cbd5e1';
  const textMain = isDark ? '#f1f5f9' : '#0f172a';
  const textMuted = isDark ? '#8b9bb4' : '#5b6779';
  const accent = isDark ? '#60a5fa' : '#1d4ed8';
  const pairColor = isDark ? '#4ade80' : '#15803d';

  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  const colStep = ARCH_GRID_METRICS.nodeWidth + ARCH_GRID_METRICS.colGap;
  const headerOffset = 46;
  const totalHeight = graph.height + headerOffset;

  const layersSvg = graph.layers
    .map((l) => {
      const x = ARCH_GRID_METRICS.padX + l.order * colStep;
      return `<text x="${x}" y="${headerOffset + 26}" font-family="sans-serif" font-size="13" font-weight="700" fill="${textMain}">${escapeXml(l.title)} (${l.fileCount ?? 0}f · ${l.commitCount ?? 0}c)</text>
      <text x="${x}" y="${headerOffset + 42}" font-family="sans-serif" font-size="11" fill="${textMuted}">${escapeXml(l.subtitle)}</text>`;
    })
    .join('\n');

  const edgesSvg = graph.edges
    .map((e) => {
      const s = nodeMap.get(e.source);
      const t = nodeMap.get(e.target);
      if (!s || !t) return '';
      const sy = s.y + headerOffset + s.height / 2;
      const ty = t.y + headerOffset + t.height / 2;
      const forward = s.x <= t.x;
      const sx = s.colIndex === t.colIndex ? s.x + s.width : forward ? s.x + s.width : s.x;
      const tx = s.colIndex === t.colIndex ? t.x + t.width : forward ? t.x : t.x + t.width;
      const stroke =
        e.kind === 'architecture-flow'
          ? accent
          : e.kind === 'component-pair'
            ? pairColor
            : textMuted;
      const dash =
        e.kind === 'component-pair'
          ? ' stroke-dasharray="5 4"'
          : e.kind === 'shared-commit'
            ? ' stroke-dasharray="2 4"'
            : '';
      const path =
        s.colIndex === t.colIndex
          ? `M ${sx} ${sy} C ${sx + 34} ${sy}, ${tx + 34} ${ty}, ${tx} ${ty}`
          : `M ${sx} ${sy} C ${(sx + tx) / 2} ${sy}, ${(sx + tx) / 2} ${ty}, ${tx} ${ty}`;
      return `<path d="${path}" fill="none" stroke="${stroke}" stroke-width="1.6"${dash} opacity="0.72" />`;
    })
    .join('\n');

  const nodesSvg = graph.nodes
    .map((n) => {
      const y = n.y + headerOffset;
      return `<g>
        <rect x="${n.x}" y="${y}" width="${n.width}" height="${n.height}" rx="12" fill="${cardBg}" stroke="${border}" stroke-width="1.2" />
        <text x="${n.x + 12}" y="${y + 22}" font-family="sans-serif" font-size="10.5" font-weight="700" fill="${accent}">${escapeXml(n.roleLabel)}</text>
        <text x="${n.x + n.width - 12}" y="${y + 22}" text-anchor="end" font-family="monospace" font-size="10.5" font-weight="700" fill="${accent}">${n.commits.length}c</text>
        <text x="${n.x + 12}" y="${y + 44}" font-family="monospace" font-size="12.5" font-weight="700" fill="${textMain}">${escapeXml(n.shortName)}</text>
        <text x="${n.x + 12}" y="${y + 61}" font-family="monospace" font-size="10" fill="${textMuted}">${escapeXml(n.dirPath || 'root')}</text>
        <text x="${n.x + 12}" y="${y + 84}" font-family="sans-serif" font-size="10.5" fill="${textMain}">${escapeXml(n.primaryFix.slice(0, 34))}</text>
        <text x="${n.x + 12}" y="${y + 107}" font-family="monospace" font-size="10" fill="${textMuted}">${n.connectionCount} links · +${n.additions} -${n.deletions}</text>
      </g>`;
    })
    .join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${graph.width}" height="${totalHeight}" viewBox="0 0 ${graph.width} ${totalHeight}">
  <rect width="100%" height="100%" fill="${bg}" />
  <text x="${ARCH_GRID_METRICS.padX}" y="30" font-family="sans-serif" font-size="16" font-weight="700" fill="${textMain}">Fresnel System Architecture — ${escapeXml(repoName)}</text>
  ${layersSvg}
  ${edgesSvg}
  ${nodesSvg}
</svg>`;
}
