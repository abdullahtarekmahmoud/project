import {
  DestroyRef,
  Injectable,
  computed,
  effect,
  inject,
  linkedSignal,
  signal
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import {
  AuditCommit,
  AuditComparisonSummary,
  AuditMode,
  AuditRunPhase,
  AuditSession,
  AuditStrictness,
  FlowStep,
  FresnelLore,
  GitHubAuthStatus,
  GitHubRepoSummary,
  LighthouseCategory,
  PatchBundle,
  PullRequestResult,
  VitalMetricItem
} from '../models/audit.model';
import {
  CategoryScoreSummary,
  DiffTotals,
  buildGitHubIssuesMarkdown,
  buildMarkdownReport,
  buildSarifReport,
  compareAuditSessions,
  computeCategoryScores,
  computeSelectedDiffTotals,
  computeVitalMetrics,
  filterCommits,
  parseIgnorePathPatterns,
  resolveActiveCommit
} from '../utils/audit-helpers';
import {
  ARCH_LAYERS,
  ArchNode,
  ArchitectureGraph,
  buildArchitectureGraph,
  buildArchitectureSvgExport
} from '../utils/architecture-graph';

export interface AuditHistoryEntry {
  id: string;
  repoFullName: string;
  branch: string;
  runPhase: AuditRunPhase;
  createdAt: string;
  commitsCount: number;
  avgBefore: number;
  avgProjected: number;
  session: AuditSession;
}

const HISTORY_STORAGE_KEY = 'fresnel-audit-history';

export const DEFAULT_SAMPLE_LHR_JSON = JSON.stringify(
  {
    lighthouseVersion: '12.2.0',
    fetchTime: '2026-10-06T13:35:00.000Z',
    requestedUrl: 'https://lumina-web.app/',
    finalDisplayedUrl: 'https://lumina-web.app/',
    categories: {
      performance: {
        id: 'performance',
        title: 'Performance',
        score: 0.68,
        auditRefs: [
          { id: 'largest-contentful-paint-element', weight: 25, group: 'diagnostics' },
          { id: 'render-blocking-resources', weight: 15, group: 'load-opportunities' },
          { id: 'unsized-images', weight: 10, group: 'diagnostics' }
        ]
      },
      accessibility: {
        id: 'accessibility',
        title: 'Accessibility',
        score: 0.74,
        auditRefs: [
          { id: 'color-contrast', weight: 7, group: 'a11y-color-contrast' },
          { id: 'button-name', weight: 10, group: 'a11y-names-labels' }
        ]
      },
      'best-practices': {
        id: 'best-practices',
        title: 'Best Practices',
        score: 0.83,
        auditRefs: [{ id: 'csp-xss', weight: 5, group: 'trust-safety' }]
      },
      seo: {
        id: 'seo',
        title: 'SEO',
        score: 0.82,
        auditRefs: [{ id: 'structured-data', weight: 5, group: 'seo-content' }]
      }
    },
    audits: {
      'largest-contentful-paint-element': {
        id: 'largest-contentful-paint-element',
        title: 'Largest Contentful Paint element',
        score: 0.28,
        scoreDisplayMode: 'metricSavings',
        numericValue: 3420,
        displayValue: '3,420 ms',
        metricSavings: { LCP: 1180 },
        details: {
          type: 'table',
          items: [
            {
              node: {
                selector: 'section.hero-stage > picture > img.hero-banner-media',
                snippet: '<img class="hero-banner-media" src="/assets/hero-lens.jpg">'
              }
            }
          ]
        }
      },
      'render-blocking-resources': {
        id: 'render-blocking-resources',
        title: 'Eliminate render-blocking resources',
        score: 0.42,
        scoreDisplayMode: 'metricSavings',
        displayValue: 'Potential savings of 640 ms',
        metricSavings: { FCP: 640, LCP: 480 }
      },
      'unsized-images': {
        id: 'unsized-images',
        title: 'Image elements do not have explicit width and height',
        score: 0.0,
        scoreDisplayMode: 'binary',
        displayValue: '3 elements found',
        metricSavings: { CLS: 0.14 }
      },
      'color-contrast': {
        id: 'color-contrast',
        title: 'Background and foreground colors do not have a sufficient contrast ratio',
        score: 0.0,
        scoreDisplayMode: 'binary',
        displayValue: '2 elements fail WCAG AA (3.1:1 vs 4.5:1)'
      }
    }
  },
  null,
  2
);

@Injectable({
  providedIn: 'root'
})
export class AuditService {
  private readonly http = inject(HttpClient);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private readonly clientId: string = this.initClientId();

  private initClientId(): string {
    try {
      if (typeof sessionStorage !== 'undefined') {
        const existing = sessionStorage.getItem('fresnel-client-id');
        if (existing && /^[a-zA-Z0-9_-]{8,128}$/.test(existing)) {
          return existing;
        }
      }
      const generated =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem('fresnel-client-id', generated);
      }
      return generated;
    } catch {
      return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
    }
  }

  private apiOptions(): { headers: Record<string, string> } {
    return { headers: { 'x-client-id': this.clientId } };
  }

  async getProviderApiKey(provider: string): Promise<string> {
    try {
      if (typeof window !== 'undefined' && window.fresnelSecureStore?.getProviderKey) return await window.fresnelSecureStore.getProviderKey(provider);
      return typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(`fresnel-${provider}-api-key`) || '' : '';
    } catch { return ''; }
  }

  async getGeminiApiKey(): Promise<string> {
    try {
      if (typeof window !== 'undefined' && window.fresnelSecureStore) {
        return await window.fresnelSecureStore.getGeminiKey();
      }
      if (typeof sessionStorage !== 'undefined') {
        return sessionStorage.getItem('fresnel-gemini-api-key') || '';
      }
    } catch {
      return '';
    }
    return '';
  }

  readonly step = signal<FlowStep>(1);
  readonly isTransitioning = signal<boolean>(false);
  readonly theme = signal<'light' | 'dark'>('light');
  readonly mode = signal<AuditMode>('live');

  readonly lore = signal<FresnelLore>({
    name: 'Fresnel',
    pronunciation: '/freɪˈnɛl/',
    origin:
      'Named after French physicist Augustin-Jean Fresnel (1788–1827), inventor of the stepped concentric lighthouse lens.',
    quote:
      '“Instead of a single heavy dome of glass, concentric stepped prism rings capture scattered light from every angle and refract it into one extraordinary, miles-long beam.”',
    explanation:
      'Just as the Fresnel lens concentrates a lighthouse’s beam to guide ships through fog, Fresnel takes the broad inspection beam of Lighthouse and focuses it onto raw source code—refining scattered issues across performance, accessibility, best practices, SEO, and light web application security findings into sharp, self-contained git commits.'
  });

  readonly session = signal<AuditSession | null>(null);
  readonly selectedCommitIds = signal<Set<string>>(new Set());
  readonly activeCommitId = signal<string | null>(null);
  readonly mobileInspectorOpen = signal<boolean>(false);

  private readonly sessionScopeKey = computed(
    () => `${this.session()?.id ?? 'init'}:${this.session()?.runPhase ?? 'static'}`
  );

  /** Automatically resets to 'all' whenever a new session or runPhase begins, while remaining writable */
  readonly categoryFilter = linkedSignal<string, LighthouseCategory>({
    source: this.sessionScopeKey,
    computation: () => 'all'
  });

  readonly searchQuery = linkedSignal<string, string>({
    source: this.sessionScopeKey,
    computation: () => ''
  });

  readonly impactFilter = linkedSignal<string, 'all' | 'High' | 'Medium'>({
    source: this.sessionScopeKey,
    computation: () => 'all'
  });

  /** Report workspace left pane mode: findings list or interactive system architecture map */
  readonly reportViewMode = linkedSignal<string, 'list' | 'map'>({
    source: this.sessionScopeKey,
    computation: () => 'list'
  });

  readonly diffViewMode = signal<'unified' | 'split'>('unified');
  readonly selectedFileId = signal<string | null>(null);
  readonly auditHistory = signal<AuditHistoryEntry[]>(this.loadHistoryFromStorage());

  /** Audit Configuration Options (Branch, Monorepo, Live URL, Preset, Ignore paths, Package.json) */
  readonly branchInput = signal<string>('main');
  readonly monorepoPathInput = signal<string>('');
  readonly liveUrlInput = signal<string>('');
  readonly strictness = signal<AuditStrictness>('balanced');
  readonly ignorePathsInput = signal<string>('');
  readonly packageJsonInput = signal<string>('');

  /** GitHub OAuth & Direct PR state */
  readonly authStatus = signal<GitHubAuthStatus>({
    configured: false,
    connected: false,
    user: null
  });
  readonly authLoading = signal<boolean>(false);
  readonly authError = signal<string | null>(null);
  readonly githubRepos = signal<GitHubRepoSummary[]>([]);
  readonly directPrError = signal<string | null>(null);

  /** Live URL LHR Auto-Probe state */
  readonly isProbingLiveUrl = signal<boolean>(false);
  readonly liveUrlError = signal<string | null>(null);

  /** Before vs After Comparison state */
  readonly comparisonBaselineId = signal<string | null>(null);

  readonly patchBundle = signal<PatchBundle | null>(null);
  readonly isPatchDrawerOpen = signal<boolean>(false);
  readonly prResult = signal<PullRequestResult | null>(null);
  readonly isCreatingPr = signal<boolean>(false);

  /** Automatically defaults to 'inline' whenever a new PR bundle is generated, while remaining writable */
  readonly prCliMode = linkedSignal<PullRequestResult | null, 'inline' | 'short'>({
    source: this.prResult,
    computation: () => 'inline'
  });

  readonly lhrJsonInput = signal<string>('');
  readonly lhrFileName = signal<string>('');

  readonly allCommits = computed<AuditCommit[]>(() => this.session()?.commits ?? []);

  readonly hasActiveFilter = computed<boolean>(
    () =>
      this.categoryFilter() !== 'all' ||
      this.impactFilter() !== 'all' ||
      this.searchQuery().trim() !== '' ||
      this.ignorePathsInput().trim() !== ''
  );

  readonly filteredCommits = computed<AuditCommit[]>(() =>
    filterCommits(
      this.allCommits(),
      this.categoryFilter(),
      this.searchQuery(),
      this.impactFilter(),
      this.ignorePathsInput(),
      this.strictness()
    )
  );

  readonly activeCommit = computed<AuditCommit | null>(() =>
    resolveActiveCommit(this.filteredCommits(), this.activeCommitId())
  );

  readonly activeCommitIndex = computed<number>(() => {
    const active = this.activeCommit();
    if (!active) return -1;
    return this.filteredCommits().findIndex((c) => c.id === active.id);
  });

  readonly selectedCount = computed<number>(() => this.selectedCommitIds().size);
  readonly totalCommitsCount = computed<number>(() => this.allCommits().length);

  readonly selectedDiffTotals = computed<DiffTotals>(() =>
    computeSelectedDiffTotals(this.allCommits(), this.selectedCommitIds())
  );

  readonly categoryScores = computed<CategoryScoreSummary[]>(() =>
    computeCategoryScores(
      this.allCommits(),
      this.selectedCommitIds(),
      this.session()?.runPhase ?? 'static',
      this.lhrJsonInput()
    )
  );

  readonly vitalMetrics = computed<VitalMetricItem[]>(() =>
    computeVitalMetrics(
      this.allCommits(),
      this.selectedCommitIds(),
      this.lhrJsonInput()
    )
  );

  readonly comparisonSummary = computed<AuditComparisonSummary | null>(() => {
    const baselineId = this.comparisonBaselineId();
    const currentSession = this.session();
    if (!baselineId || !currentSession) return null;
    const entry = this.auditHistory().find((h) => h.id === baselineId);
    if (!entry) return null;
    const baseCommits = entry.session?.commits ?? [];
    const baseScores = computeCategoryScores(
      baseCommits,
      new Set(baseCommits.map((c) => c.id)),
      entry.runPhase,
      ''
    );
    return compareAuditSessions(
      this.allCommits(),
      baseCommits,
      this.categoryScores(),
      baseScores,
      `${entry.repoFullName} (${entry.runPhase === 'lhr' ? 'LHR' : 'Static'})`
    );
  });

  readonly comparableHistory = computed<AuditHistoryEntry[]>(() => {
    const current = this.session();
    const list = this.auditHistory();
    if (!current) return list;
    const currentKey = `${current.repo?.fullName || 'repository'}:${current.runPhase ?? 'static'}`;
    return list.filter((entry) => entry.id !== currentKey);
  });

  readonly categoryCounts = computed<Record<LighthouseCategory, number>>(() => {
    const commits = this.allCommits();
    return {
      all: commits.length,
      performance: commits.filter((c) => c.category === 'performance').length,
      accessibility: commits.filter((c) => c.category === 'accessibility').length,
      'best-practices': commits.filter((c) => c.category === 'best-practices').length,
      seo: commits.filter((c) => c.category === 'seo').length,
      security: commits.filter((c) => c.category === 'security').length
    };
  });

  readonly architectureGraph = computed<ArchitectureGraph>(() =>
    buildArchitectureGraph(
      this.allCommits(),
      this.categoryFilter(),
      this.searchQuery(),
      this.impactFilter()
    )
  );

  readonly selectedFileNode = computed<ArchNode | null>(() => {
    const nodes = this.architectureGraph().nodes;
    if (nodes.length === 0) return null;
    const explicitId = this.selectedFileId();
    const hasFilter = this.hasActiveFilter();
    if (explicitId) {
      const explicit = nodes.find((n) => n.id === explicitId);
      if (explicit && (!hasFilter || explicit.matchesFilter)) {
        return explicit;
      }
    }
    const active = this.activeCommit();
    if (active) {
      const matchingActive = nodes.find((n) =>
        n.commits.some((c) => c.id === active.id)
      );
      if (matchingActive) return matchingActive;
    }
    return nodes.find((n) => n.matchesFilter) ?? nodes[0];
  });

  readonly selectedFileLayerTitle = computed<string>(() => {
    const node = this.selectedFileNode();
    if (!node) return '';
    return ARCH_LAYERS.find((l) => l.id === node.layer)?.title ?? '';
  });

  readonly selectedFileConnections = computed<
    {
      id: string;
      shortName: string;
      relation: string;
      direction: 'outgoing' | 'incoming';
      description: string;
    }[]
  >(() => {
    const node = this.selectedFileNode();
    if (!node) return [];
    const graph = this.architectureGraph();
    const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
    const connections: {
      id: string;
      shortName: string;
      relation: string;
      direction: 'outgoing' | 'incoming';
      description: string;
    }[] = [];
    for (const edge of graph.edges) {
      if (edge.source === node.id) {
        const target = nodeMap.get(edge.target);
        if (target) {
          connections.push({
            id: target.id,
            shortName: target.shortName,
            relation: edge.label,
            direction: 'outgoing',
            description: edge.description
          });
        }
      } else if (edge.target === node.id) {
        const source = nodeMap.get(edge.source);
        if (source) {
          connections.push({
            id: source.id,
            shortName: source.shortName,
            relation: edge.label,
            direction: 'incoming',
            description: edge.description
          });
        }
      }
    }
    return connections;
  });

  constructor() {
    const savedTheme =
      typeof localStorage !== 'undefined'
        ? (localStorage.getItem('fresnel-theme') as 'light' | 'dark' | null)
        : null;
    if (savedTheme === 'dark' || savedTheme === 'light') {
      this.theme.set(savedTheme);
    }

    effect(() => {
      const activeTheme = this.theme();
      this.document?.documentElement?.setAttribute('data-theme', activeTheme);
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('fresnel-theme', activeTheme);
      }
    });

    if (typeof window !== 'undefined') {
      void this.refreshAuthStatus();
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1') {
        queueMicrotask(async () => {
          await this.startAudit('https://github.com/fresnel-sandbox/lumina-web-app', 'demo');
          await this.skipToReport();
        });
      }
    }

    this.destroyRef.onDestroy(() => this.stopPolling());
  }

  setTheme(nextTheme: 'light' | 'dark'): void {
    this.theme.set(nextTheme);
  }

  toggleTheme(): void {
    this.theme.update((current) => (current === 'light' ? 'dark' : 'light'));
  }

  transitionToStep(nextStep: FlowStep): void {
    if (this.step() === nextStep) return;
    this.isTransitioning.set(true);
    setTimeout(() => {
      this.step.set(nextStep);
      this.isTransitioning.set(false);
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }, 240);
  }

  async startAudit(repoUrl: string, mode: AuditMode = 'live'): Promise<void> {
    this.stopPolling();
    this.mode.set(mode);
    this.isPatchDrawerOpen.set(false);
    this.directPrError.set(null);

    const ignoreList = parseIgnorePathPatterns(this.ignorePathsInput());
    const provider = typeof localStorage !== 'undefined' ? localStorage.getItem('fresnel-active-llm-provider') || 'gemini' : 'gemini';
    const apiKey = provider === 'gemini' ? await this.getGeminiApiKey() : await this.getProviderApiKey(provider);
    const response = await firstValueFrom(
      this.http.post<AuditSession>(
        '/api/audit/start',
        {
          repoUrl: mode === 'demo' ? 'https://github.com/fresnel-sandbox/lumina-web-app' : repoUrl,
          mode,
          branch: this.branchInput().trim() || 'main',
          monorepoPath: this.monorepoPathInput().trim(),
          liveUrl: this.liveUrlInput().trim(),
          strictness: this.strictness(),
          ignorePaths: ignoreList,
          packageJsonText: this.packageJsonInput().trim(),
          apiKey,
          provider,
          model: typeof localStorage !== 'undefined' ? (localStorage.getItem(provider === 'gemini' ? 'fresnel-gemini-coding-model' : `fresnel-${provider}-model`) || '') : '',
          categories: ['performance', 'accessibility', 'best-practices', 'seo', 'security']
        },
        this.apiOptions()
      )
    );

    this.session.set(response);
    this.transitionToStep(2);

    this.pollTimer = setInterval(() => {
      void this.pollStatus();
    }, 680);
  }

  async refreshAuthStatus(): Promise<void> {
    try {
      const status = await firstValueFrom(
        this.http.get<GitHubAuthStatus>('/api/auth/status')
      );
      this.authStatus.set(status);
      if (status.connected) {
        void this.fetchGitHubRepos();
      } else {
        this.githubRepos.set([]);
      }
    } catch {
      // ignore initial auth probe failures
    }
  }

  async fetchGitHubRepos(): Promise<void> {
    try {
      const res = await firstValueFrom(
        this.http.get<{ repos: GitHubRepoSummary[] }>('/api/github/repos')
      );
      this.githubRepos.set(res.repos ?? []);
    } catch {
      this.githubRepos.set([]);
    }
  }

  async connectGitHub(): Promise<void> {
    if (typeof window === 'undefined') return;
    this.authError.set(null);
    this.authLoading.set(true);
    try {
      const { authUrl } = await firstValueFrom(
        this.http.get<{ authUrl: string }>('/api/auth/url')
      );
      const popup = window.open(
        authUrl,
        'fresnel_github_oauth',
        'width=600,height=700,resizable=yes,scrollbars=yes'
      );
      if (!popup) {
        this.authError.set('Popup blocked by browser. Allow popups for this site and try again.');
        this.authLoading.set(false);
        return;
      }

      const cleanup = () => {
        window.removeEventListener('message', onMessage);
        clearInterval(closePoll);
        this.authLoading.set(false);
      };

      const onMessage = (event: MessageEvent) => {
        if (event.origin !== window.location.origin) return;
        if (event.source !== popup) return;
        const data = event.data as { type?: string; error?: string } | null;
        if (data?.type === 'OAUTH_AUTH_SUCCESS') {
          cleanup();
          void this.refreshAuthStatus();
        } else if (data?.type === 'OAUTH_AUTH_ERROR') {
          cleanup();
          this.authError.set(data.error || 'GitHub authentication failed.');
        }
      };

      window.addEventListener('message', onMessage);
      const closePoll = setInterval(() => {
        try {
          if (popup.closed) {
            cleanup();
            void this.refreshAuthStatus();
          }
        } catch {
          // ignore COOP access checks while open
        }
      }, 450);
    } catch (err: unknown) {
      this.authLoading.set(false);
      const httpErr = err as { error?: { error?: string }; message?: string };
      this.authError.set(
        httpErr?.error?.error || httpErr?.message || 'Unable to start GitHub OAuth.'
      );
    }
  }

  async disconnectGitHub(): Promise<void> {
    this.authError.set(null);
    try {
      await firstValueFrom(this.http.post('/api/auth/logout', {}));
      this.authStatus.update((prev) => ({ ...prev, connected: false, user: null }));
      this.githubRepos.set([]);
    } catch {
      // ignore
    }
  }

  async probeAndLoadLiveUrl(rawUrl: string, autoRun = false): Promise<void> {
    const clean = (rawUrl || '').trim();
    if (!clean) {
      this.liveUrlError.set('Enter a public https:// site URL first.');
      return;
    }
    this.liveUrlError.set(null);
    this.isProbingLiveUrl.set(true);
    try {
      const res = await firstValueFrom(
        this.http.post<{ lhrJson: string; lhrMeta?: { requestedUrl?: string } }>(
          '/api/audit/live-url-lhr',
          { liveUrl: clean },
          this.apiOptions()
        )
      );
      this.lhrJsonInput.set(res.lhrJson);
      this.lhrFileName.set(`live-probe · ${res.lhrMeta?.requestedUrl || clean}`);
      if (autoRun) {
        await this.startLhrAudit();
      }
    } catch (err: unknown) {
      const httpErr = err as { error?: { error?: string }; message?: string };
      this.liveUrlError.set(
        httpErr?.error?.error || httpErr?.message || 'Unable to analyze this URL.'
      );
    } finally {
      this.isProbingLiveUrl.set(false);
    }
  }

  openLighthouseJsonStep(): void {
    this.isPatchDrawerOpen.set(false);
    if (!this.lhrJsonInput()) {
      this.loadSampleLhrJson();
    }
    this.transitionToStep(5);
  }

  loadSampleLhrJson(): void {
    this.lhrJsonInput.set(DEFAULT_SAMPLE_LHR_JSON);
    this.lhrFileName.set('lighthouse-report-lhr.json (sample LHR)');
  }

  async startLhrAudit(): Promise<void> {
    this.stopPolling();
    this.isPatchDrawerOpen.set(false);
    const currentId = this.session()?.id || 'demo';
    const apiKey = await this.getGeminiApiKey();

    const response = await firstValueFrom(
      this.http.post<AuditSession>(
        `/api/audit/${currentId}/lhr-start`,
        {
          lhrJson: this.lhrJsonInput() || DEFAULT_SAMPLE_LHR_JSON,
          apiKey,
          model: typeof localStorage !== 'undefined' ? localStorage.getItem('fresnel-gemini-quick-model') || '' : ''
        },
        this.apiOptions()
      )
    );

    this.session.set(response);
    this.transitionToStep(6);

    this.pollTimer = setInterval(() => {
      void this.pollStatus();
    }, 680);
  }

  stopPolling(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private async pollStatus(): Promise<void> {
    const current = this.session();
    if (!current) return;

    try {
      const updated = await firstValueFrom(
        this.http.get<AuditSession>(`/api/audit/${current.id}/status`, this.apiOptions())
      );
      this.session.set(updated);

      if (updated.status === 'completed') {
        this.stopPolling();
        setTimeout(() => {
          if (this.step() === 2) {
            this.prepareReportState(updated);
            this.transitionToStep(3);
          } else if (this.step() === 6) {
            this.prepareReportState(updated);
            this.transitionToStep(7);
          }
        }, 650);
      }
    } catch (err) {
      this.stopPolling();
      console.error(
        'Status poll error:',
        err instanceof Error
          ? err
          : new Error(
              err instanceof Object && 'message' in err
                ? String((err as { message: unknown }).message)
                : String(err)
            )
      );
    }
  }

  async skipToReport(): Promise<void> {
    const current = this.session();
    if (!current || (current.mode !== 'demo' && this.mode() !== 'demo')) return;
    this.stopPolling();

    const updated = await firstValueFrom(
      this.http.post<AuditSession>(`/api/audit/${current.id}/fast-forward`, {}, this.apiOptions())
    );
    this.session.set(updated);
    this.prepareReportState(updated);
    this.transitionToStep(updated.runPhase === 'lhr' ? 7 : 3);
  }

  private prepareReportState(sessionData: AuditSession, recordHistory = true): void {
    const allIds = new Set(sessionData.commits.map((c) => c.id));
    this.selectedCommitIds.set(allIds);
    const firstId = sessionData.commits[0]?.id ?? null;
    this.activeCommitId.set(firstId);
    this.selectedFileId.set(null);
    this.mobileInspectorOpen.set(false);
    this.categoryFilter.set('all');
    this.searchQuery.set('');
    this.impactFilter.set('all');
    this.reportViewMode.set('list');
    this.comparisonBaselineId.set(null);
    if (recordHistory) {
      this.saveSessionToHistory(sessionData);
    }
    void this.refreshPatchBundle();
  }

  private loadHistoryFromStorage(): AuditHistoryEntry[] {
    try {
      if (typeof localStorage === 'undefined') return [];
      const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter(
          (item): item is AuditHistoryEntry =>
            Boolean(item) &&
            typeof item === 'object' &&
            typeof (item as AuditHistoryEntry).id === 'string' &&
            typeof (item as AuditHistoryEntry).repoFullName === 'string' &&
            Boolean((item as AuditHistoryEntry).session) &&
            Array.isArray((item as AuditHistoryEntry).session.commits)
        )
        .slice(0, 6);
    } catch {
      return [];
    }
  }

  private saveSessionToHistory(sessionData: AuditSession): void {
    try {
      if (typeof localStorage === 'undefined' || !sessionData?.commits?.length) return;
      const allIds = new Set(sessionData.commits.map((c) => c.id));
      const scores = computeCategoryScores(
        sessionData.commits,
        allIds,
        sessionData.runPhase ?? 'static',
        this.lhrJsonInput()
      );
      const avgBefore =
        scores.length > 0
          ? Math.round(scores.reduce((s, x) => s + x.before, 0) / scores.length)
          : 0;
      const avgProjected =
        scores.length > 0
          ? Math.round(scores.reduce((s, x) => s + x.projected, 0) / scores.length)
          : 0;
      const repoFullName = sessionData.repo?.fullName || 'repository';
      const runPhase = sessionData.runPhase ?? 'static';
      const entry: AuditHistoryEntry = {
        id: `${repoFullName}:${runPhase}`,
        repoFullName,
        branch: sessionData.branch || 'main',
        runPhase,
        createdAt: new Date().toISOString(),
        commitsCount: sessionData.commits.length,
        avgBefore,
        avgProjected,
        session: sessionData
      };
      const existing = this.auditHistory().filter((h) => h.id !== entry.id);
      const next = [entry, ...existing].slice(0, 6);
      this.auditHistory.set(next);
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }

  reopenHistoryEntry(entryId: string): void {
    const entry = this.auditHistory().find((h) => h.id === entryId);
    if (!entry) return;
    this.stopPolling();
    this.isPatchDrawerOpen.set(false);
    this.mode.set(entry.session.mode ?? 'demo');
    this.session.set(entry.session);
    this.prepareReportState(entry.session, false);
    this.transitionToStep(entry.session.runPhase === 'lhr' ? 7 : 3);
  }

  clearAuditHistory(): void {
    this.auditHistory.set([]);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(HISTORY_STORAGE_KEY);
      }
    } catch {
      // Ignore
    }
  }

  setSearchQuery(query: string): void {
    this.searchQuery.set(query);
  }

  setImpactFilter(impact: 'all' | 'High' | 'Medium'): void {
    this.impactFilter.set(impact);
  }

  resetFilters(): void {
    this.categoryFilter.set('all');
    this.searchQuery.set('');
    this.impactFilter.set('all');
    this.ignorePathsInput.set('');
    this.strictness.set('balanced');
  }

  setStrictness(next: AuditStrictness): void {
    this.strictness.set(next);
  }

  setIgnorePaths(raw: string): void {
    this.ignorePathsInput.set(raw);
  }

  setComparisonBaseline(entryId: string | null): void {
    this.comparisonBaselineId.set(entryId || null);
  }

  setDiffViewMode(mode: 'unified' | 'split'): void {
    this.diffViewMode.set(mode);
  }

  toggleCommitSelection(commitId: string): void {
    const next = new Set(this.selectedCommitIds());
    if (next.has(commitId)) {
      next.delete(commitId);
    } else {
      next.add(commitId);
    }
    this.selectedCommitIds.set(next);
    void this.refreshPatchBundle();
  }

  selectAllCommits(): void {
    this.selectedCommitIds.set(new Set(this.allCommits().map((c) => c.id)));
    void this.refreshPatchBundle();
  }

  clearAllCommits(): void {
    this.selectedCommitIds.set(new Set());
    void this.refreshPatchBundle();
  }

  private isMobileViewport(): boolean {
    return typeof window !== 'undefined' && window.innerWidth < 1024;
  }

  inspectCommit(commitId: string, openDrawerOnMobile = true): void {
    this.activeCommitId.set(commitId);
    if (openDrawerOnMobile && this.isMobileViewport()) {
      this.mobileInspectorOpen.set(true);
    }
  }

  setReportViewMode(mode: 'list' | 'map'): void {
    this.reportViewMode.set(mode);
    if (mode === 'map') {
      const node = this.selectedFileNode();
      if (node) {
        this.selectedFileId.set(node.id);
        const filter = this.categoryFilter();
        const active = this.activeCommit();
        const belongsToNode = active && node.commits.some((c) => c.id === active.id);
        if (!belongsToNode) {
          const preferred =
            (filter !== 'all'
              ? node.commits.find((c) => c.category === filter)
              : undefined) ?? node.commits[0];
          if (preferred) {
            this.activeCommitId.set(preferred.id);
          }
        }
      }
    }
  }

  toggleReportViewMode(): void {
    this.setReportViewMode(this.reportViewMode() === 'map' ? 'list' : 'map');
  }

  inspectArchitectureFile(fileId: string, openDrawerOnMobile = true): void {
    const node = this.architectureGraph().nodes.find((n) => n.id === fileId);
    if (!node) return;
    this.selectedFileId.set(fileId);
    if (this.hasActiveFilter() && !node.matchesFilter) {
      this.resetFilters();
    }
    const effectiveFilter = this.categoryFilter();
    const active = this.activeCommit();
    const currentStillValid =
      active &&
      node.commits.some((c) => c.id === active.id) &&
      (effectiveFilter === 'all' || active.category === effectiveFilter);
    if (!currentStillValid) {
      const preferred =
        (effectiveFilter !== 'all'
          ? node.commits.find((c) => c.category === effectiveFilter)
          : undefined) ?? node.commits[0];
      if (preferred) {
        this.activeCommitId.set(preferred.id);
      }
    }
    if (openDrawerOnMobile && this.isMobileViewport()) {
      this.mobileInspectorOpen.set(true);
    }
  }

  closeMobileInspector(): void {
    this.mobileInspectorOpen.set(false);
  }

  stepActiveCommit(delta: -1 | 1): void {
    const list = this.filteredCommits();
    if (list.length === 0) return;
    const currentIndex = this.activeCommitIndex();
    const nextIndex = Math.max(0, Math.min(list.length - 1, currentIndex + delta));
    const nextCommit = list[nextIndex];
    if (nextCommit) {
      this.activeCommitId.set(nextCommit.id);
    }
  }

  buildClientSidePatchFallback(): { filename: string; content: string } {
    const current = this.session();
    const selectedSet = this.selectedCommitIds();
    const chosen = (current?.commits ?? []).filter((c) => selectedSet.has(c.id));
    const suffix = current?.runPhase === 'lhr' ? 'lhr-fixes' : 'code-audit';
    const filename = `fresnel-${current?.repo?.repo || 'repository'}-${suffix}.patch`;
    const total = chosen.length;
    if (total === 0) {
      return { filename, content: '# No commits selected\n' };
    }
    const content = chosen
      .map((c, idx) =>
        [
          `From ${c.fullSha || c.sha} Mon Sep 17 00:00:00 2001`,
          `From: ${c.author || 'Fresnel <fresnel@noreplies.github.com>'}`,
          `Date: ${c.date || new Date().toUTCString()}`,
          `Subject: [PATCH ${idx + 1}/${total}] ${c.commitMessage || c.title}`,
          ``,
          c.summary,
          `---`,
          c.diff,
          `-- `,
          `2.47.0`,
          ``
        ].join('\n')
      )
      .join('\n');
    return { filename, content };
  }

  async refreshPatchBundle(): Promise<PatchBundle | null> {
    const current = this.session();
    if (!current) return null;

    const bundle = await firstValueFrom(
      this.http.post<PatchBundle>(
        `/api/audit/${current.id}/patch`,
        {
          selectedCommitIds: Array.from(this.selectedCommitIds())
        },
        this.apiOptions()
      )
    );
    this.patchBundle.set(bundle);
    return bundle;
  }

  openPatchGuideAndDownload(): void {
    this.isPatchDrawerOpen.set(true);
    const cached = this.patchBundle();
    if (cached && cached.patchContent) {
      this.triggerBrowserDownload(cached.filename, cached.patchContent, cached.downloadUrl);
    } else {
      const fallback = this.buildClientSidePatchFallback();
      this.triggerBrowserDownload(fallback.filename, fallback.content);
    }
    void this.refreshPatchBundle();
  }

  downloadMarkdownReport(): void {
    const current = this.session();
    if (!current) return;
    const repoName = current.repo?.fullName || 'repository';
    const repoSlug = current.repo?.repo || 'repository';
    const suffix = current.runPhase === 'lhr' ? 'lhr-audit' : 'code-audit';
    const md = buildMarkdownReport(
      repoName,
      current.branch || 'main',
      current.runPhase ?? 'static',
      this.allCommits(),
      this.selectedCommitIds(),
      this.categoryScores()
    );
    this.triggerBrowserDownload(
      `fresnel-${repoSlug}-${suffix}-report.md`,
      md,
      undefined,
      'text/markdown;charset=utf-8'
    );
  }

  downloadSarifReport(): void {
    const current = this.session();
    if (!current) return;
    const repoName = current.repo?.fullName || 'repository';
    const repoSlug = current.repo?.repo || 'repository';
    const sarif = buildSarifReport(
      repoName,
      current.branch || 'main',
      this.allCommits(),
      this.selectedCommitIds()
    );
    this.triggerBrowserDownload(
      `fresnel-${repoSlug}.sarif`,
      sarif,
      undefined,
      'application/sarif+json;charset=utf-8'
    );
  }

  getGitHubIssuesMarkdown(): string {
    const current = this.session();
    if (!current) return '';
    return buildGitHubIssuesMarkdown(
      current.repo?.fullName || 'repository',
      current.branch || 'main',
      this.allCommits(),
      this.selectedCommitIds()
    );
  }

  downloadArchitectureSvg(): void {
    const current = this.session();
    if (!current) return;
    const repoName = current.repo?.fullName || 'repository';
    const repoSlug = current.repo?.repo || 'repository';
    const svg = buildArchitectureSvgExport(
      this.architectureGraph(),
      repoName,
      this.theme()
    );
    this.triggerBrowserDownload(
      `fresnel-${repoSlug}-architecture.svg`,
      svg,
      undefined,
      'image/svg+xml;charset=utf-8'
    );
  }

  triggerBrowserDownload(
    filename: string,
    content: string,
    downloadUrl?: string,
    mimeType = 'text/x-diff;charset=utf-8'
  ): void {
    if (!this.document?.body) return;
    try {
      const blob = new Blob([content], { type: mimeType });
      const url = URL.createObjectURL(blob);
      const anchor = this.document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      anchor.style.display = 'none';
      this.document.body.appendChild(anchor);
      anchor.click();
      setTimeout(() => {
        anchor.remove();
        URL.revokeObjectURL(url);
      }, 250);
    } catch {
      if (downloadUrl && typeof window !== 'undefined') {
        window.open(downloadUrl, '_blank');
      }
    }
  }

  async createPullRequest(): Promise<void> {
    const current = this.session();
    if (!current || this.selectedCommitIds().size === 0) return;

    this.directPrError.set(null);
    this.isCreatingPr.set(true);
    try {
      const pr = await firstValueFrom(
        this.http.post<PullRequestResult>(
          `/api/audit/${current.id}/pr`,
          {
            selectedCommitIds: Array.from(this.selectedCommitIds())
          },
          this.apiOptions()
        )
      );
      this.prResult.set(pr);
      this.prCliMode.set('inline');
      this.transitionToStep(4);
    } finally {
      this.isCreatingPr.set(false);
    }
  }

  async createDirectGitHubPr(): Promise<void> {
    const current = this.session();
    if (!current || this.selectedCommitIds().size === 0) return;

    this.directPrError.set(null);
    this.isCreatingPr.set(true);
    try {
      const pr = await firstValueFrom(
        this.http.post<PullRequestResult>(
          `/api/audit/${current.id}/create-github-pr`,
          {
            selectedCommitIds: Array.from(this.selectedCommitIds())
          },
          this.apiOptions()
        )
      );
      this.prResult.set(pr);
      this.prCliMode.set('inline');
      this.transitionToStep(4);
    } catch (err: unknown) {
      const httpErr = err as { error?: { error?: string }; message?: string };
      this.directPrError.set(
        httpErr?.error?.error || httpErr?.message || 'Unable to create PR directly on GitHub.'
      );
    } finally {
      this.isCreatingPr.set(false);
    }
  }
}

