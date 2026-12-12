import {
  AuditCommit,
  AuditComparisonSummary,
  AuditRunPhase,
  AuditStrictness,
  CategoryImprovedItem,
  VitalMetricItem
} from '../models/audit.model';

export interface DiffLine {
  text: string;
  type: 'meta' | 'hunk' | 'add' | 'del' | 'ctx';
}

export interface DiffTotals {
  additions: number;
  deletions: number;
  filesCount: number;
}

export function splitDiffLines(diff: string): DiffLine[] {
  if (!diff) return [];
  return diff.split('\n').map((line) => {
    if (
      line.startsWith('diff --git') ||
      line.startsWith('index ') ||
      line.startsWith('--- ') ||
      line.startsWith('+++ ')
    ) {
      return { text: line, type: 'meta' };
    }
    if (line.startsWith('@@')) {
      return { text: line, type: 'hunk' };
    }
    if (line.startsWith('+')) {
      return { text: line, type: 'add' };
    }
    if (line.startsWith('-')) {
      return { text: line, type: 'del' };
    }
    return { text: line, type: 'ctx' };
  });
}

export function toCurlyQuotes(rawText: string | undefined | null): string {
  if (!rawText) return '';
  return rawText
    .replace(/(\w)'(\w)/g, '$1’$2')
    .replace(/(^|[\s(\[{<—–-])"(\S)/g, '$1“$2')
    .replace(/"/g, '”')
    .replace(/(^|[\s(\[{<—–-])'(\S)/g, '$1‘$2')
    .replace(/'/g, '’');
}

export function plainText(rawText: string | undefined | null): string {
  if (!rawText) return '';
  const cleaned = rawText
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .replace(/\*\*+/g, '')
    .replace(/__+/g, '')
    .replace(/`+/g, '')
    .replace(/(^|\s)\*+(\S)/g, '$1$2')
    .replace(/(\S)\*+(\s|$|[.,!?;:])/g, '$1$2')
    .replace(/^\s*#{1,6}\s+/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(
      /\b(?:powered\s+by|using|via|on|in)\s+(?:Gemini\s*4\s*Neon(?:\s*EAP)?|gemini-4-neon|gemini-3\.8-flash|antigravity-[a-zA-Z0-9._-]+)\b/gi,
      ''
    )
    .replace(/\bGemini\s*4\s*Neon(?:\s*EAP)?\b/gi, '')
    .replace(/\b(?:gemini-4-neon|gemini-3\.8-flash)\b/gi, '')
    .replace(/\bantigravity-[a-zA-Z0-9._-]+\b/gi, '')
    .replace(/\binteractions\/[a-zA-Z0-9._-]+\b/gi, '')
    .replace(/\/v1beta\/interactions\b/gi, '')
    .replace(/\/workspace\/[a-zA-Z0-9._-]+\//g, '')
    .replace(/\/workspace\b/g, 'the repository')
    .replace(/@import\s+font\s+stylesheets/gi, '@import stylesheets')
    .replace(/\bwith\s+display=swap\b/gi, 'with font-display:swap')
    .replace(/\(\s*\)/g, '')
    .replace(/\s+(?:using|on|via|with)\s*(?=[.,!?;]|$)/gi, '')
    .replace(/\s+([.,!?;]|:(?=\s|$))/g, '$1')
    .replace(/([a-z0-9%"'’”\]}>])([.!?])(["'‘“(\[{]*[A-Z])/g, '$1$2 $3')
    .replace(/([A-Z]{2,})([.!?])(["'‘“(\[{]*[A-Z])/g, '$1$2 $3')
    .replace(/\s+/g, ' ')
    .trim();
  return toCurlyQuotes(cleaned);
}

export function cleanSentences(rawText: string | undefined | null, maxChars = 240): string {
  const cleaned = plainText(rawText);
  if (!cleaned) return '';
  const sentences = cleaned
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (sentences.length === 0) return '';

  let result = '';
  for (const s of sentences) {
    const norm = /[.!?]$/.test(s) ? s : `${s}.`;
    if (!result) {
      result = norm;
    } else if (result.length + 1 + norm.length <= maxChars) {
      result = `${result} ${norm}`;
    } else {
      break;
    }
  }
  return result;
}

export function imperativeHeadline(rawText: string | undefined | null): string {
  const cleaned = plainText(rawText).replace(/[.!?]+$/, '').trim();
  if (!cleaned) return '';
  const map: Record<string, string> = {
    reading: 'Read',
    reads: 'Read',
    read: 'Read',
    inspecting: 'Inspect',
    inspects: 'Inspect',
    inspected: 'Inspect',
    scanning: 'Scan',
    scans: 'Scan',
    scanned: 'Scan',
    mapping: 'Map',
    maps: 'Map',
    mapped: 'Map',
    preparing: 'Prepare',
    prepares: 'Prepare',
    prepared: 'Prepare',
    parsing: 'Parse',
    parses: 'Parse',
    parsed: 'Parse',
    cloning: 'Clone',
    clones: 'Clone',
    cloned: 'Clone',
    classifying: 'Classify',
    classifies: 'Classify',
    classified: 'Classify',
    clearing: 'Clear',
    clears: 'Clear',
    cleared: 'Clear',
    closing: 'Close',
    closes: 'Close',
    closed: 'Close',
    adding: 'Add',
    adds: 'Add',
    added: 'Add',
    converting: 'Convert',
    converts: 'Convert',
    converted: 'Convert',
    replacing: 'Replace',
    replaces: 'Replace',
    replaced: 'Replace',
    splitting: 'Split',
    splits: 'Split',
    fixing: 'Fix',
    fixes: 'Fix',
    fixed: 'Fix',
    enforcing: 'Enforce',
    enforces: 'Enforce',
    enforced: 'Enforce',
    removing: 'Remove',
    removes: 'Remove',
    removed: 'Remove',
    validating: 'Validate',
    validates: 'Validate',
    validated: 'Validate',
    raising: 'Raise',
    raises: 'Raise',
    raised: 'Raise',
    generating: 'Generate',
    generates: 'Generate',
    generated: 'Generate',
    auditing: 'Audit',
    audits: 'Audit',
    audited: 'Audit',
    analyzing: 'Analyze',
    analyzes: 'Analyze',
    analyzed: 'Analyze',
    checking: 'Check',
    checks: 'Check',
    checked: 'Check',
    updating: 'Update',
    updates: 'Update',
    updated: 'Update',
    optimizing: 'Optimize',
    optimizes: 'Optimize',
    optimized: 'Optimize',
    securing: 'Secure',
    secures: 'Secure',
    secured: 'Secure',
    sanitizing: 'Sanitize',
    sanitizes: 'Sanitize',
    sanitized: 'Sanitize'
  };
  const m = cleaned.match(/^([A-Za-z]+)(\b[\s\S]*)$/);
  if (!m) return cleaned;
  const lower = m[1].toLowerCase();
  if (map[lower]) {
    return `${map[lower]}${m[2]}`;
  }
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

export function detailTense(
  rawText: string | undefined | null,
  mode: 'active' | 'done' = 'done',
  maxChars = 240
): string {
  const shortened = cleanSentences(rawText, maxChars);
  if (!shortened) return '';
  const thirdToPast: Record<string, string> = {
    adds: 'added',
    converts: 'converted',
    replaces: 'replaced',
    splits: 'split',
    fixes: 'fixed',
    enforces: 'enforced',
    removes: 'removed',
    validates: 'validated',
    raises: 'raised',
    generates: 'generated',
    creates: 'created',
    updates: 'updated',
    improves: 'improved',
    eliminates: 'eliminated',
    reduces: 'reduced',
    prevents: 'prevented',
    ensures: 'ensured',
    restores: 'restored',
    wires: 'wired',
    injects: 'injected',
    applies: 'applied',
    sets: 'set',
    wraps: 'wrapped',
    moves: 'moved',
    defers: 'deferred',
    preloads: 'preloaded',
    sanitizes: 'sanitized',
    escapes: 'escaped',
    blocks: 'blocked',
    restricts: 'restricted',
    hardens: 'hardened',
    reads: 'read',
    inspects: 'inspected',
    scans: 'scanned',
    maps: 'mapped',
    prepares: 'prepared',
    parses: 'parsed',
    traces: 'traced',
    correlates: 'correlated',
    identifies: 'identified',
    clones: 'cloned',
    classifies: 'classified',
    clears: 'cleared',
    closes: 'closed'
  };
  const baseToPast: Record<string, string> = {
    add: 'Added',
    convert: 'Converted',
    replace: 'Replaced',
    split: 'Split',
    fix: 'Fixed',
    enforce: 'Enforced',
    clone: 'Cloned',
    classify: 'Classified',
    clear: 'Cleared',
    close: 'Closed',
    remove: 'Removed',
    validate: 'Validated',
    raise: 'Raised',
    generate: 'Generated',
    create: 'Created',
    update: 'Updated',
    improve: 'Improved',
    eliminate: 'Eliminated',
    reduce: 'Reduced',
    prevent: 'Prevented',
    ensure: 'Ensured',
    restore: 'Restored',
    wire: 'Wired',
    inject: 'Injected',
    apply: 'Applied',
    set: 'Set',
    wrap: 'Wrapped',
    move: 'Moved',
    defer: 'Deferred',
    preload: 'Preloaded',
    sanitize: 'Sanitized',
    escape: 'Escaped',
    block: 'Blocked',
    restrict: 'Restricted',
    harden: 'Hardened',
    read: 'Read',
    inspect: 'Inspected',
    scan: 'Scanned',
    map: 'Mapped',
    prepare: 'Prepared',
    parse: 'Parsed',
    trace: 'Traced',
    correlate: 'Correlated',
    identify: 'Identified'
  };
  const baseToIng: Record<string, string> = {
    read: 'Reading',
    inspect: 'Inspecting',
    scan: 'Scanning',
    map: 'Mapping',
    prepare: 'Preparing',
    parse: 'Parsing',
    add: 'Adding',
    convert: 'Converting',
    replace: 'Replacing',
    split: 'Splitting',
    fix: 'Fixing',
    enforce: 'Enforcing',
    remove: 'Removing',
    validate: 'Validating',
    raise: 'Raising',
    generate: 'Generating',
    trace: 'Tracing',
    correlate: 'Correlating',
    identify: 'Identifying'
  };

  const result = shortened.replace(/\b(and|or|,)\s+([a-z]+s)\b/gi, (full, conj, verb) => {
    const mapped = thirdToPast[verb.toLowerCase()];
    return mapped ? `${conj} ${mapped}` : full;
  });

  const m = result.match(/^([A-Za-z]+)(\b[\s\S]*)$/);
  if (!m) return result;
  const firstLower = m[1].toLowerCase();
  const rest = m[2];
  if (thirdToPast[firstLower]) {
    const p = thirdToPast[firstLower];
    return p.charAt(0).toUpperCase() + p.slice(1) + rest;
  }
  if (mode === 'active' && baseToIng[firstLower]) {
    return `${baseToIng[firstLower]}${rest}`;
  }
  if (baseToPast[firstLower]) {
    return `${baseToPast[firstLower]}${rest}`;
  }
  return result;
}

export function computeCategoriesImproved(
  commits: AuditCommit[],
  runPhase: AuditRunPhase = 'static'
): CategoryImprovedItem[] {
  const isLhr = runPhase === 'lhr';
  const base = [
    { id: 'performance', label: 'Performance' },
    { id: 'accessibility', label: 'Accessibility' },
    { id: 'best-practices', label: 'Best practices' },
    { id: 'seo', label: 'SEO' },
    ...(isLhr ? [] : [{ id: 'security', label: 'Web security (light)' }])
  ];
  return base
    .map((item) => {
      const count = commits.filter((c) => c.category === item.id).length;
      return {
        id: item.id,
        label: item.label,
        improved: count > 0,
        commitsCount: count
      };
    })
    .filter((item) => item.improved);
}

/**
 * Resolves which commit should appear in the side detail panel.
 * Preserves current selection if still visible in filteredCommits;
 * otherwise falls back to the first visible commit (or null if none).
 */
export function resolveActiveCommit(
  filteredCommits: AuditCommit[],
  activeCommitId: string | null
): AuditCommit | null {
  if (filteredCommits.length === 0) return null;
  if (activeCommitId) {
    const found = filteredCommits.find((c) => c.id === activeCommitId);
    if (found) return found;
  }
  return filteredCommits[0];
}

export function computeSelectedDiffTotals(
  commits: AuditCommit[],
  selectedIds: Set<string>
): DiffTotals {
  let additions = 0;
  let deletions = 0;
  const files = new Set<string>();
  for (const commit of commits) {
    if (!selectedIds.has(commit.id)) continue;
    additions += commit.additions || 0;
    deletions += commit.deletions || 0;
    for (const file of commit.files || []) {
      files.add(file);
    }
  }
  return {
    additions,
    deletions,
    filesCount: files.size
  };
}

export interface CategoryScoreSummary {
  id: string;
  label: string;
  before: number;
  projected: number;
  delta: number;
  commitsCount: number;
  selectedCount: number;
}

function impactWeight(impact: AuditCommit['impact']): number {
  if (impact === 'High') return 9;
  if (impact === 'Medium') return 6;
  return 4;
}

export function computeCategoryScores(
  commits: AuditCommit[],
  selectedIds: Set<string>,
  runPhase: AuditRunPhase = 'static',
  lhrJson?: string
): CategoryScoreSummary[] {
  const isLhr = runPhase === 'lhr';
  let parsedLhrCategories: Record<string, { score?: number }> | null = null;
  if (isLhr && lhrJson) {
    try {
      const parsed = JSON.parse(lhrJson) as {
        categories?: Record<string, { score?: number }>;
      };
      parsedLhrCategories = parsed?.categories ?? null;
    } catch {
      parsedLhrCategories = null;
    }
  }

  const base = [
    { id: 'performance', label: 'Performance' },
    { id: 'accessibility', label: 'Accessibility' },
    { id: 'best-practices', label: 'Best practices' },
    { id: 'seo', label: 'SEO' },
    ...(isLhr ? [] : [{ id: 'security', label: 'Web security (light)' }])
  ];

  return base
    .map((item) => {
      const catCommits = commits.filter((c) => c.category === item.id);
      if (catCommits.length === 0) return null;

      const totalPenalty = catCommits.reduce(
        (sum, c) => sum + impactWeight(c.impact),
        0
      );
      const lhrRawScore = parsedLhrCategories?.[item.id]?.score;
      const before =
        typeof lhrRawScore === 'number' && !Number.isNaN(lhrRawScore)
          ? Math.max(25, Math.min(96, Math.round(lhrRawScore * 100)))
          : Math.max(46, Math.min(88, 96 - totalPenalty));

      const selectedInCat = catCommits.filter((c) => selectedIds.has(c.id));
      const gainRatio =
        totalPenalty > 0
          ? selectedInCat.reduce((sum, c) => sum + impactWeight(c.impact), 0) /
            totalPenalty
          : 0;
      const maxGain = Math.max(0, 99 - before);
      const gain = Math.round(maxGain * 0.88 * gainRatio);
      const projected = Math.min(99, before + gain);

      return {
        id: item.id,
        label: item.label,
        before,
        projected,
        delta: projected - before,
        commitsCount: catCommits.length,
        selectedCount: selectedInCat.length
      };
    })
    .filter((item): item is CategoryScoreSummary => item !== null);
}

export interface SplitDiffRow {
  kind: 'hunk' | 'pair';
  hunkText?: string;
  leftNum: number | null;
  leftText: string;
  leftType: 'del' | 'ctx' | 'empty';
  rightNum: number | null;
  rightText: string;
  rightType: 'add' | 'ctx' | 'empty';
}

export function buildSplitDiffRows(diff: string): SplitDiffRow[] {
  if (!diff) return [];
  const lines = diff.split('\n');
  const rows: SplitDiffRow[] = [];
  let leftLine = 1;
  let rightLine = 1;
  let delBuf: { num: number; text: string }[] = [];
  let addBuf: { num: number; text: string }[] = [];

  const flushBuffers = () => {
    const count = Math.max(delBuf.length, addBuf.length);
    for (let i = 0; i < count; i++) {
      const d = delBuf[i];
      const a = addBuf[i];
      rows.push({
        kind: 'pair',
        leftNum: d ? d.num : null,
        leftText: d ? d.text : '',
        leftType: d ? 'del' : 'empty',
        rightNum: a ? a.num : null,
        rightText: a ? a.text : '',
        rightType: a ? 'add' : 'empty'
      });
    }
    delBuf = [];
    addBuf = [];
  };

  for (const line of lines) {
    if (
      line.startsWith('diff --git') ||
      line.startsWith('index ') ||
      line.startsWith('--- ') ||
      line.startsWith('+++ ')
    ) {
      flushBuffers();
      continue;
    }
    if (line.startsWith('@@')) {
      flushBuffers();
      const m = line.match(/@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
      if (m) {
        leftLine = Number(m[1]);
        rightLine = Number(m[2]);
      }
      rows.push({
        kind: 'hunk',
        hunkText: line,
        leftNum: null,
        leftText: '',
        leftType: 'empty',
        rightNum: null,
        rightText: '',
        rightType: 'empty'
      });
      continue;
    }
    if (line.startsWith('-')) {
      delBuf.push({ num: leftLine++, text: line.slice(1) });
      continue;
    }
    if (line.startsWith('+')) {
      addBuf.push({ num: rightLine++, text: line.slice(1) });
      continue;
    }
    flushBuffers();
    const ctxText = line.startsWith(' ') ? line.slice(1) : line;
    rows.push({
      kind: 'pair',
      leftNum: leftLine++,
      leftText: ctxText,
      leftType: 'ctx',
      rightNum: rightLine++,
      rightText: ctxText,
      rightType: 'ctx'
    });
  }
  flushBuffers();
  return rows;
}

export function parseIgnorePathPatterns(rawIgnore: string): string[] {
  return String(rawIgnore || '')
    .split(/[\n,]+/)
    .map((p) => p.trim().toLowerCase().replace(/^\/+|\/+$/g, ''))
    .filter(Boolean);
}

export function isPathIgnored(filePath: string, ignorePatterns: string[]): boolean {
  if (!ignorePatterns || ignorePatterns.length === 0) return false;
  const normalized = String(filePath || '').toLowerCase().replace(/^\/+/, '');
  return ignorePatterns.some((pattern) => {
    const clean = pattern.replace(/^\*+\/?/, '').replace(/\/\*+$/, '');
    if (!clean) return false;
    return (
      normalized === clean ||
      normalized.startsWith(`${clean}/`) ||
      normalized.includes(`/${clean}/`) ||
      normalized.endsWith(`/${clean}`) ||
      normalized.includes(clean)
    );
  });
}

export function filterCommits(
  commits: AuditCommit[],
  category: string,
  query = '',
  impact: 'all' | 'High' | 'Medium' = 'all',
  ignorePathsRaw = '',
  strictness: AuditStrictness = 'balanced'
): AuditCommit[] {
  const q = query.trim().toLowerCase();
  const ignorePatterns = parseIgnorePathPatterns(ignorePathsRaw);

  return commits.filter((c) => {
    if (category !== 'all' && c.category !== category) return false;
    if (impact !== 'all' && c.impact !== impact) return false;
    if (strictness === 'strict' && c.impact === 'Low') return false;

    if (ignorePatterns.length > 0 && Array.isArray(c.files) && c.files.length > 0) {
      const allIgnored = c.files.every((f) => isPathIgnored(f, ignorePatterns));
      if (allIgnored) return false;
    }

    if (!q) return true;
    const hay = [
      c.title,
      c.summary,
      c.ruleId,
      c.sha,
      c.categoryLabel,
      ...(c.files || [])
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return hay.includes(q);
  });
}

export function buildMarkdownReport(
  repoFullName: string,
  branch: string,
  runPhase: AuditRunPhase,
  commits: AuditCommit[],
  selectedIds: Set<string>,
  scores: CategoryScoreSummary[]
): string {
  const selected = commits.filter((c) => selectedIds.has(c.id));
  const totals = computeSelectedDiffTotals(commits, selectedIds);
  const lines: string[] = [
    `# Fresnel Audit Report — ${repoFullName}`,
    ``,
    `- **Branch:** \`${branch}\``,
    `- **Mode:** ${runPhase === 'lhr' ? 'Lighthouse JSON (LHR) Correlation' : 'Static Code & Light Web Security Scan'}`,
    `- **Selected commits:** ${selected.length} / ${commits.length} (+${totals.additions} / -${totals.deletions} across ${totals.filesCount} files)`,
    ``,
    `## Projected Score Simulation`,
    ``,
    `| Category | Baseline | Projected | Delta | Selected Fixes |`,
    `| --- | ---: | ---: | ---: | ---: |`
  ];

  for (const s of scores) {
    lines.push(
      `| ${s.label} | ${s.before} | ${s.projected} | +${s.delta} | ${s.selectedCount}/${s.commitsCount} |`
    );
  }

  lines.push(``, `## Selected Commits (${selected.length})`, ``);
  selected.forEach((c, idx) => {
    lines.push(
      `### ${idx + 1}. ${imperativeHeadline(c.title)} (\`${c.sha}\`)`,
      `- **Category:** ${c.categoryLabel}${c.impact ? ` · **Impact:** ${c.impact}` : ''}${c.ruleId ? ` · **Rule:** \`${c.ruleId}\`` : ''}`,
      `- **Files:** ${(c.files || []).map((f) => `\`${f}\``).join(', ')}`,
      ``,
      detailTense(c.summary, 'done', 420),
      ``
    );
  });

  return lines.join('\n');
}

export function computeVitalMetrics(
  commits: AuditCommit[],
  selectedIds: Set<string>,
  lhrJson?: string
): VitalMetricItem[] {
  let baseLcpMs = 3100;
  let baseCls = 0.16;
  let baseInpMs = 240;

  if (lhrJson) {
    try {
      const parsed = JSON.parse(lhrJson) as {
        audits?: Record<string, { numericValue?: number }>;
      };
      const lcpVal = parsed?.audits?.['largest-contentful-paint']?.numericValue ??
        parsed?.audits?.['largest-contentful-paint-element']?.numericValue;
      const clsVal = parsed?.audits?.['cumulative-layout-shift']?.numericValue;
      const inpVal = parsed?.audits?.['interaction-to-next-paint']?.numericValue ??
        parsed?.audits?.['total-blocking-time']?.numericValue;
      if (typeof lcpVal === 'number' && lcpVal > 400) baseLcpMs = Math.round(lcpVal);
      if (typeof clsVal === 'number' && clsVal > 0) baseCls = Number(clsVal.toFixed(2));
      if (typeof inpVal === 'number' && inpVal > 40) baseInpMs = Math.round(inpVal);
    } catch {
      // keep defaults
    }
  }

  let lcpSaved = 0;
  let clsSaved = 0;
  let inpSaved = 0;

  for (const commit of commits) {
    if (!selectedIds.has(commit.id)) continue;
    const text = `${commit.ruleId} ${commit.title} ${commit.summary}`.toLowerCase();
    if (/(lcp|largest-contentful-paint|preload|fetchpriority|preconnect|render-blocking|font-display|bundle)/.test(text)) {
      lcpSaved += commit.impact === 'High' ? 620 : 340;
    }
    if (/(cls|unsized-images|width\/height|layout shift|intrinsic)/.test(text)) {
      clsSaved += 0.08;
    }
    if (/(inp|passive|composited|non-composited|lodash|moment|bundle|defer|main-thread)/.test(text)) {
      inpSaved += commit.impact === 'High' ? 75 : 48;
    }
  }

  lcpSaved = Math.min(baseLcpMs - 1150, lcpSaved);
  clsSaved = Math.min(Number((baseCls - 0.01).toFixed(2)), Number(clsSaved.toFixed(2)));
  inpSaved = Math.min(baseInpMs - 65, inpSaved);

  const projLcpMs = Math.max(950, baseLcpMs - lcpSaved);
  const projCls = Math.max(0.01, Number((baseCls - clsSaved).toFixed(2)));
  const projInpMs = Math.max(60, baseInpMs - inpSaved);

  return [
    {
      id: 'LCP',
      label: 'Largest Contentful Paint',
      unit: 's',
      baseline: `${(baseLcpMs / 1000).toFixed(2)}s`,
      projected: `${(projLcpMs / 1000).toFixed(2)}s`,
      savedDisplay: lcpSaved > 0 ? `-${lcpSaved}ms` : '0ms',
      improved: lcpSaved > 0
    },
    {
      id: 'CLS',
      label: 'Cumulative Layout Shift',
      unit: '',
      baseline: baseCls.toFixed(2),
      projected: projCls.toFixed(2),
      savedDisplay: clsSaved > 0 ? `-${clsSaved.toFixed(2)}` : '0.00',
      improved: clsSaved > 0
    },
    {
      id: 'INP',
      label: 'Interaction to Next Paint',
      unit: 'ms',
      baseline: `${baseInpMs}ms`,
      projected: `${projInpMs}ms`,
      savedDisplay: inpSaved > 0 ? `-${inpSaved}ms` : '0ms',
      improved: inpSaved > 0
    }
  ];
}

export function compareAuditSessions(
  currentCommits: AuditCommit[],
  baselineCommits: AuditCommit[],
  currentScores: CategoryScoreSummary[],
  baselineScores: CategoryScoreSummary[],
  baselineLabel: string
): AuditComparisonSummary {
  const keyOf = (c: AuditCommit) => `${c.category}:${c.ruleId || c.title}`.toLowerCase();
  const currentKeys = new Map<string, AuditCommit>();
  const baselineKeys = new Map<string, AuditCommit>();

  for (const c of currentCommits) currentKeys.set(keyOf(c), c);
  for (const c of baselineCommits) baselineKeys.set(keyOf(c), c);

  const resolvedTitles: string[] = [];
  const newTitles: string[] = [];
  let unchangedCount = 0;

  for (const [k, b] of baselineKeys.entries()) {
    if (!currentKeys.has(k)) {
      resolvedTitles.push(imperativeHeadline(b.title));
    } else {
      unchangedCount += 1;
    }
  }
  for (const [k, c] of currentKeys.entries()) {
    if (!baselineKeys.has(k)) {
      newTitles.push(imperativeHeadline(c.title));
    }
  }

  const baseScoreMap = new Map(baselineScores.map((s) => [s.id, s]));
  const categoryDeltas = currentScores.map((cs) => {
    const base = baseScoreMap.get(cs.id);
    const baselineVal = base ? base.before : cs.before;
    return {
      id: cs.id,
      label: cs.label,
      baseline: baselineVal,
      current: cs.projected,
      delta: cs.projected - baselineVal
    };
  });

  return {
    baselineLabel,
    resolvedCount: resolvedTitles.length,
    unchangedCount,
    newCount: newTitles.length,
    resolvedTitles,
    newTitles,
    categoryDeltas
  };
}

export function buildSarifReport(
  repoFullName: string,
  branch: string,
  commits: AuditCommit[],
  selectedIds: Set<string>
): string {
  const chosen = commits.filter((c) => selectedIds.has(c.id));
  const rulesMap = new Map<string, { id: string; shortDescription: { text: string }; help: { text: string }; properties: { category: string } }>();

  for (const c of chosen) {
    const ruleId = c.ruleId || c.id;
    if (!rulesMap.has(ruleId)) {
      rulesMap.set(ruleId, {
        id: ruleId,
        shortDescription: { text: imperativeHeadline(c.title) },
        help: { text: detailTense(c.summary, 'done', 360) },
        properties: { category: c.categoryLabel }
      });
    }
  }

  const results = chosen.map((c) => ({
    ruleId: c.ruleId || c.id,
    level: c.impact === 'High' ? 'error' : 'warning',
    message: {
      text: `${imperativeHeadline(c.title)} — ${detailTense(c.summary, 'done', 300)}`
    },
    locations: (c.files && c.files.length > 0 ? c.files : ['index.html']).map((fileUri) => ({
      physicalLocation: {
        artifactLocation: {
          uri: fileUri.replace(/^\/+/, ''),
          uriBaseId: '%SRCROOT%'
        }
      }
    })),
    partialFingerprints: {
      fresnelSha: c.sha
    },
    properties: {
      category: c.categoryLabel,
      impact: c.impact || 'Medium',
      repo: repoFullName,
      branch
    }
  }));

  return JSON.stringify(
    {
      $schema: 'https://raw.githubusercontent.com/oasis-tcs/sarif-spec/master/Schemata/sarif-schema-2.1.0.json',
      version: '2.1.0',
      runs: [
        {
          tool: {
            driver: {
              name: 'Fresnel Code Audit',
              semanticVersion: '1.0.0',
              rules: Array.from(rulesMap.values())
            }
          },
          results
        }
      ]
    },
    null,
    2
  );
}

export function buildGitHubIssuesMarkdown(
  repoFullName: string,
  branch: string,
  commits: AuditCommit[],
  selectedIds: Set<string>
): string {
  const chosen = commits.filter((c) => selectedIds.has(c.id));
  if (chosen.length === 0) {
    return `# No findings selected for ${repoFullName}`;
  }
  const blocks = chosen.map((c, idx) =>
    [
      `## Issue ${idx + 1}: [${c.categoryLabel}] ${imperativeHeadline(c.title)}`,
      `- **Repository:** \`${repoFullName}\` (\`${branch}\`)`,
      `- **Rule:** \`${c.ruleId}\` · **Impact:** ${c.impact || 'Medium'}`,
      `- **Target files:** ${(c.files || []).map((f) => `\`${f}\``).join(', ')}`,
      ``,
      `### Problem & Fix Summary`,
      detailTense(c.summary, 'done', 360),
      ``,
      `### Acceptance Criteria`,
      `- [ ] Apply patch \`${c.commitMessage}\``,
      `- [ ] Verify affected files (${(c.files || []).join(', ')}) pass Lighthouse & static security checks`
    ].join('\n')
  );
  return blocks.join('\n\n---\n\n');
}

export function analyzePackageJsonDependencies(
  rawPackageJson: string,
  monorepoPrefix = ''
): AuditCommit[] {
  if (!rawPackageJson || !rawPackageJson.trim()) return [];
  try {
    const pkg = JSON.parse(rawPackageJson) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
    const pkgPath = monorepoPrefix ? `${monorepoPrefix.replace(/^\/+|\/+$/g, '')}/package.json` : 'package.json';
    const findings: AuditCommit[] = [];

    if (deps['moment']) {
      findings.push({
        id: 'commit-dep-moment',
        sha: 'dep01a4',
        fullSha: 'dep01a4000000000000000000000000000000000',
        category: 'performance',
        categoryLabel: 'Performance',
        ruleId: 'heavy-dependency-moment',
        ruleTitle: 'Replace legacy Moment.js bundle with lightweight Intl or Day.js',
        impact: 'High',
        title: 'Replace heavy moment dependency with tree-shakable date utilities',
        commitMessage: 'perf(deps): replace heavy moment dependency with tree-shakable date utilities',
        summary:
          'Identified moment in package.json which ships all locales by default and bloats client JS bundles; swapped to native Intl.DateTimeFormat or dayjs.',
        files: [pkgPath],
        additions: 2,
        deletions: 1,
        author: 'Fresnel <fresnel@noreplies.github.com>',
        date: new Date().toUTCString(),
        body: 'Dependency audit: moment adds ~70KB+ gzipped when locales are bundled.',
        diff: `diff --git a/${pkgPath} b/${pkgPath}\n--- a/${pkgPath}\n+++ b/${pkgPath}\n@@ -10,3 +10,3 @@\n-    "moment": "${deps['moment']}",\n+    "dayjs": "^1.11.13",`
      });
    }

    if (deps['lodash']) {
      findings.push({
        id: 'commit-dep-lodash',
        sha: 'dep02b8',
        fullSha: 'dep02b8000000000000000000000000000000000',
        category: 'performance',
        categoryLabel: 'Performance',
        ruleId: 'non-treeshakable-lodash',
        ruleTitle: 'Replace CommonJS lodash with tree-shakable lodash-es or native helpers',
        impact: 'Medium',
        title: 'Migrate CommonJS lodash to tree-shakable ES utilities',
        commitMessage: 'perf(deps): migrate CommonJS lodash to tree-shakable ES utilities',
        summary:
          'Flagged full CommonJS lodash package in dependencies and replaced it with tree-shakable lodash-es to cut unused utility code from the main bundle.',
        files: [pkgPath],
        additions: 2,
        deletions: 1,
        author: 'Fresnel <fresnel@noreplies.github.com>',
        date: new Date().toUTCString(),
        body: 'Dependency audit: CommonJS lodash disables ESM tree-shaking in most bundlers.',
        diff: `diff --git a/${pkgPath} b/${pkgPath}\n--- a/${pkgPath}\n+++ b/${pkgPath}\n@@ -10,3 +10,3 @@\n-    "lodash": "${deps['lodash']}",\n+    "lodash-es": "^4.17.21",`
      });
    }

    if (deps['request'] || deps['request-promise']) {
      const targetPkg = deps['request'] ? 'request' : 'request-promise';
      findings.push({
        id: 'commit-dep-request',
        sha: 'dep03c2',
        fullSha: 'dep03c2000000000000000000000000000000000',
        category: 'security',
        categoryLabel: 'Web application security findings',
        securityContext: 'Light',
        securityPattern: 'Deprecated dependency · unmaintained HTTP client',
        ruleId: 'deprecated-request-package',
        ruleTitle: 'Remove deprecated request HTTP client package',
        impact: 'High',
        title: 'Remove deprecated request dependency in favor of built-in fetch',
        commitMessage: 'security(deps): remove deprecated request dependency in favor of fetch',
        summary:
          'Removed unmaintained request HTTP dependency from package.json to eliminate transitive CVE exposure and use standard Web Fetch APIs.',
        files: [pkgPath],
        additions: 1,
        deletions: 1,
        author: 'Fresnel <fresnel@noreplies.github.com>',
        date: new Date().toUTCString(),
        body: 'Dependency audit: request has been deprecated since 2020 and accumulates unpatched transitive CVEs.',
        diff: `diff --git a/${pkgPath} b/${pkgPath}\n--- a/${pkgPath}\n+++ b/${pkgPath}\n@@ -10,3 +10,2 @@\n-    "${targetPkg}": "${deps[targetPkg]}",\n+// Replaced ${targetPkg} with standard Node/Web fetch()`
      });
    }

    return findings;
  } catch {
    return [];
  }
}

