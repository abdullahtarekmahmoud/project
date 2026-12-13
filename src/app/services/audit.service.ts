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
  AiProviderId,
  AiSettingsState,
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

export const DEFAULT_SAMPLE_LHR_JSON = '{}';

@Injectable({ providedIn: 'root' })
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
        if (existing && /^[a-zA-Z0-9_-]{8,128}$/.test(existing)) return existing;
      }
      const generated =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
      if (typeof sessionStorage !== 'undefined') sessionStorage.setItem('fresnel-client-id', generated);
      return generated;
    } catch {
      return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
    }
  }

  private apiOptions(): { headers: Record<string, string> } {
    return { headers: { 'x-client-id': this.clientId } };
  }

  readonly step = signal<FlowStep>(1);
  readonly isTransitioning = signal<boolean>(false);
  readonly theme = signal<'light' | 'dark'>('light');
  readonly mode = signal<AuditMode>('live');
  readonly lore = signal<FresnelLore>({
    name: 'Fresnel',
    pronunciation: '/freɪˈnɛl/',
    origin: 'Named after French physicist Augustin-Jean Fresnel.',
    quote: '',
    explanation: ''
  });
  readonly session = signal<AuditSession | null>(null);
  readonly selectedCommitIds = signal<Set<string>>(new Set());
  readonly activeCommitId = signal<string | null>(null);
  readonly mobileInspectorOpen = signal<boolean>(false);
  private readonly sessionScopeKey = computed(
    () => `${this.session()?.id ?? 'init'}:${this.session()?.runPhase ?? 'static'}`
  );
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
  readonly reportViewMode = linkedSignal<string, 'list' | 'map'>({
    source: this.sessionScopeKey,
    computation: () => 'list'
  });
  readonly diffViewMode = signal<'unified' | 'split'>('unified');
  readonly selectedFileId = signal<string | null>(null);
  readonly auditHistory = signal<AuditHistoryEntry[]>([]);
  readonly branchInput = signal<string>('main');
  readonly monorepoPathInput = signal<string>('');
  readonly liveUrlInput = signal<string>('');
  readonly strictness = signal<AuditStrictness>('balanced');
  readonly ignorePathsInput = signal<string>('');
  readonly packageJsonInput = signal<string>('');
  readonly authStatus = signal<GitHubAuthStatus>({ configured: false, connected: false, user: null });
  readonly authLoading = signal<boolean>(false);
  readonly authError = signal<string | null>(null);
  readonly githubRepos = signal<GitHubRepoSummary[]>([]);
  readonly directPrError = signal<string | null>(null);
  readonly isProbingLiveUrl = signal<boolean>(false);
  readonly liveUrlError = signal<string | null>(null);
  readonly comparisonBaselineId = signal<string | null>(null);
  readonly patchBundle = signal<PatchBundle | null>(null);
  readonly isPatchDrawerOpen = signal<boolean>(false);
  readonly prResult = signal<PullRequestResult | null>(null);
  readonly isCreatingPr = signal<boolean>(false);
  readonly prCliMode = linkedSignal<PullRequestResult | null, 'inline' | 'short'>({
    source: this.prResult,
    computation: () => 'inline'
  });
  readonly lhrJsonInput = signal<string>('');
  readonly lhrFileName = signal<string>('');

  /** AI Settings (server-backed) */
  readonly showAiSettings = signal<boolean>(false);
  readonly aiSettingsLoading = signal<boolean>(false);
  readonly aiSettingsSaving = signal<boolean>(false);
  readonly aiSettingsError = signal<string | null>(null);
  readonly aiSettings = signal<AiSettingsState | null>(null);
  readonly aiDraftKeys = signal<Record<string, string>>({});
  readonly aiDraftModels = signal<Record<string, string>>({});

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
    computeVitalMetrics(this.allCommits(), this.selectedCommitIds(), this.lhrJsonInput())
  );
  readonly comparisonSummary = computed<AuditComparisonSummary | null>(() => null);
  readonly comparableHistory = computed<AuditHistoryEntry[]>(() => this.auditHistory());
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
  readonly selectedFileNode = computed<ArchNode | null>(() => null);
  readonly selectedFileLayerTitle = computed<string>(() => '');
  readonly selectedFileConnections = computed(() => []);

  constructor() {
    const savedTheme =
      typeof localStorage !== 'undefined'
        ? (localStorage.getItem('fresnel-theme') as 'light' | 'dark' | null)
        : null;
    if (savedTheme === 'dark' || savedTheme === 'light') this.theme.set(savedTheme);
    effect(() => {
      const activeTheme = this.theme();
      this.document?.documentElement?.setAttribute('data-theme', activeTheme);
      if (typeof localStorage !== 'undefined') localStorage.setItem('fresnel-theme', activeTheme);
    });
    if (typeof window !== 'undefined') {
      void this.refreshAuthStatus();
      void this.loadAiSettings();
    }
    this.destroyRef.onDestroy(() => this.stopPolling());
  }

  setTheme(nextTheme: 'light' | 'dark'): void { this.theme.set(nextTheme); }
  toggleTheme(): void { this.theme.update((c) => (c === 'light' ? 'dark' : 'light')); }
  transitionToStep(nextStep: FlowStep): void {
    if (this.step() === nextStep) return;
    this.isTransitioning.set(true);
    setTimeout(() => {
      this.step.set(nextStep);
      this.isTransitioning.set(false);
      if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
    }, 240);
  }

  openAiSettings(): void { this.showAiSettings.set(true); void this.loadAiSettings(); }
  closeAiSettings(): void { this.showAiSettings.set(false); this.aiSettingsError.set(null); }

  async loadAiSettings(): Promise<void> {
    this.aiSettingsLoading.set(true);
    this.aiSettingsError.set(null);
    try {
      const res = await firstValueFrom(
        this.http.get<AiSettingsState>('/api/ai-settings', this.apiOptions())
      );
      this.aiSettings.set(res);
      const models: Record<string, string> = {};
      for (const p of res.providers ?? []) models[p.id] = p.model;
      this.aiDraftModels.set(models);
    } catch (err) {
      this.aiSettingsError.set(err instanceof Error ? err.message : 'Failed to load AI settings');
    } finally {
      this.aiSettingsLoading.set(false);
    }
  }

  setAiDraftKey(providerId: string, value: string): void {
    this.aiDraftKeys.update((prev) => ({ ...prev, [providerId]: value }));
  }
  setAiDraftModel(providerId: string, value: string): void {
    this.aiDraftModels.update((prev) => ({ ...prev, [providerId]: value }));
  }

  async activateAiProvider(providerId: AiProviderId): Promise<void> {
    this.aiSettingsSaving.set(true);
    this.aiSettingsError.set(null);
    try {
      const apiKey = (this.aiDraftKeys()[providerId] || '').trim();
      const model = (this.aiDraftModels()[providerId] || '').trim();
      const res = await firstValueFrom(
        this.http.post<AiSettingsState>(
          '/api/ai-settings',
          { providerId, apiKey: apiKey || undefined, model, activate: true },
          this.apiOptions()
        )
      );
      this.aiSettings.set(res);
      this.aiDraftKeys.update((prev) => {
        const next = { ...prev };
        delete next[providerId];
        return next;
      });
    } catch (err) {
      this.aiSettingsError.set(
        err instanceof Error ? err.message : 'Failed to save AI provider settings'
      );
    } finally {
      this.aiSettingsSaving.set(false);
    }
  }

  async startAudit(repoUrl: string, mode: AuditMode = 'live'): Promise<void> {
    this.stopPolling();
    this.mode.set(mode);
    this.isPatchDrawerOpen.set(false);
    this.directPrError.set(null);
    const ignoreList = parseIgnorePathPatterns(this.ignorePathsInput());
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
          categories: ['performance', 'accessibility', 'best-practices', 'seo', 'security']
        },
        this.apiOptions()
      )
    );
    this.session.set(response);
    if (response.status === 'completed') {
      this.selectedCommitIds.set(new Set());
      this.transitionToStep(3);
      return;
    }
    this.transitionToStep(2);
    this.pollTimer = setInterval(() => { void this.pollStatus(); }, 680);
  }

  async refreshAuthStatus(): Promise<void> {
    try {
      const status = await firstValueFrom(this.http.get<GitHubAuthStatus>('/api/auth/status'));
      this.authStatus.set(status);
      if (status.connected) void this.fetchGitHubRepos();
      else this.githubRepos.set([]);
    } catch { /* ignore */ }
  }

  async fetchGitHubRepos(): Promise<void> {
    try {
      const res = await firstValueFrom(this.http.get<{ repos: GitHubRepoSummary[] }>('/api/github/repos'));
      this.githubRepos.set(res.repos ?? []);
    } catch { this.githubRepos.set([]); }
  }

  async connectGitHub(): Promise<void> {
    if (typeof window === 'undefined') return;
    this.authError.set(null);
    this.authLoading.set(true);
    try {
      window.location.href = '/api/auth/github';
    } catch {
      this.authLoading.set(false);
    }
  }

  async disconnectGitHub(): Promise<void> {
    try {
      await firstValueFrom(this.http.post('/api/auth/logout', {}, this.apiOptions()));
    } catch { /* ignore */ }
    this.authStatus.set({ configured: false, connected: false, user: null });
    this.githubRepos.set([]);
  }

  stopPolling(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  async pollStatus(): Promise<void> {
    const id = this.session()?.id;
    if (!id) return;
    try {
      const data = await firstValueFrom(
        this.http.get<AuditSession>(`/api/audit/${id}/status`, this.apiOptions())
      );
      this.session.set(data);
      if (data.status === 'completed') {
        this.stopPolling();
        if (this.step() === 2) this.transitionToStep(3);
      }
    } catch { this.stopPolling(); }
  }

  setStrictness(s: AuditStrictness): void { this.strictness.set(s); }
  resetFilters(): void {
    this.categoryFilter.set('all');
    this.impactFilter.set('all');
    this.searchQuery.set('');
  }
  clearAuditHistory(): void { this.auditHistory.set([]); }
  reopenHistoryEntry(_id: string): void {}
  inspectCommit(id: string, _mobile = false): void { this.activeCommitId.set(id); }
  inspectArchitectureFile(id: string, _mobile = false): void { this.selectedFileId.set(id); }
  toggleCommitSelection(id: string): void {
    this.selectedCommitIds.update((set) => {
      const next = new Set(set);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  closeMobileInspector(): void { this.mobileInspectorOpen.set(false); }
  async startLhrAudit(): Promise<void> {}
  async probeAndLoadLiveUrl(_url: string, _fromReport: boolean): Promise<void> {}
  getGitHubIssuesMarkdown(): string {
    const session = this.session();
    return buildGitHubIssuesMarkdown(
      session?.repo?.fullName ?? '',
      (session?.branch ?? this.branchInput().trim()) || 'main',
      this.allCommits(),
      this.selectedCommitIds()
    );
  }
  async skipToReport(): Promise<void> {
    this.stopPolling();
    this.transitionToStep(3);
  }
}
