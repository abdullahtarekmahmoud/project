import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  computed,
  inject,
  signal
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuditService } from './services/audit.service';
import { FresnelLogoComponent } from './components/fresnel-logo/fresnel-logo.component';
import { CommitInspectorComponent } from './components/commit-inspector/commit-inspector.component';
import { SystemArchitectureMapComponent } from './components/system-architecture-map/system-architecture-map.component';
import { LighthouseCategory } from './models/audit.model';
import { ArchNode } from './utils/architecture-graph';
import {
  computeCategoriesImproved,
  detailTense,
  imperativeHeadline,
  plainText,
  splitDiffLines
} from './utils/audit-helpers';

export interface CategoryTabItem {
  key: LighthouseCategory;
  label: string;
  contextBadge?: string;
}

const GITHUB_URL_OR_SLUG_RE =
  /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+(?:\.git)?\/?|[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+)$/;

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    FormsModule,
    FresnelLogoComponent,
    CommitInspectorComponent,
    SystemArchitectureMapComponent
  ],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AppComponent {
  readonly audit = inject(AuditService);
  readonly repoUrl = signal<string>('');
  readonly repoError = signal<string | null>(null);
  readonly demoLoading = signal<boolean>(false);
  readonly copiedKey = signal<string | null>(null);
  readonly auditOptionsOpen = signal<boolean>(false);
  readonly step5LiveUrl = signal<string>('');
  readonly desktopVersion = signal<string>('');
  readonly desktopUpdateStatus = signal<string>('');
  readonly desktopUpdateReady = signal<boolean>(false);
  readonly desktopUpdateBusy = signal<boolean>(false);
  readonly desktopUpdateProgress = signal<number>(0);
  readonly desktopUpdateState = signal<string>('idle');
  readonly desktopApiAvailable = typeof window !== 'undefined' && !!(window as any).fresnelDesktop;

  constructor() {
    const desktop = (window as any).fresnelDesktop;
    if (desktop) {
      desktop.getVersion().then((info: any) => this.desktopVersion.set(info?.version || 'Unknown'));
      desktop.onUpdateStatus((status: any) => {
        this.desktopUpdateStatus.set(status?.message || '');
        this.desktopUpdateState.set(status?.status || 'idle');
        this.desktopUpdateReady.set(status?.status === 'downloaded');
        this.desktopUpdateBusy.set(['checking', 'available', 'downloading'].includes(status?.status));
        if (typeof status?.percent === 'number') this.desktopUpdateProgress.set(status.percent);
      });
    }
  }

  async checkDesktopUpdates(): Promise<void> {
    const desktop = (window as any).fresnelDesktop;
    if (!desktop || this.desktopUpdateBusy()) return;
    this.desktopUpdateReady.set(false);
    this.desktopUpdateProgress.set(0);
    this.desktopUpdateState.set('checking');
    this.desktopUpdateBusy.set(true);
    this.desktopUpdateStatus.set('Checking for a newer Fresnel version…');
    try {
      const result = await desktop.checkForUpdates();
      if (result?.status === 'development') {
        this.desktopUpdateState.set('development');
        this.desktopUpdateStatus.set(result.message || 'Updates are available in the installed desktop version.');
        this.desktopUpdateBusy.set(false);
      } else if (result?.status === 'error') {
        this.desktopUpdateState.set('error');
        this.desktopUpdateStatus.set(result.message || 'Update check failed.');
        this.desktopUpdateBusy.set(false);
      }
    } catch (error) {
      this.desktopUpdateState.set('error');
      this.desktopUpdateStatus.set(error instanceof Error ? error.message : 'Could not check for updates.');
      this.desktopUpdateBusy.set(false);
    }
  }

  installDesktopUpdate(): void {
    const desktop = (window as any).fresnelDesktop;
    if (desktop) void desktop.installUpdate();
  }

  readonly allCategories: CategoryTabItem[] = [
    { key: 'all', label: 'All' },
    { key: 'performance', label: 'Performance' },
    { key: 'accessibility', label: 'Accessibility' },
    { key: 'best-practices', label: 'Best practices' },
    { key: 'seo', label: 'SEO' },
    {
      key: 'security',
      label: 'Web security',
      contextBadge: 'Light'
    }
  ];

  readonly visibleCategories = computed<CategoryTabItem[]>(() => {
    const isLhrRun = this.audit.session()?.runPhase === 'lhr';
    if (isLhrRun) {
      return this.allCategories.filter((cat) => cat.key !== 'security');
    }
    return this.allCategories;
  });

  readonly categoriesImprovedList = computed(() => {
    const session = this.audit.session();
    if (!session) return [];
    const raw =
      session.categoriesImproved && session.categoriesImproved.length > 0
        ? session.categoriesImproved
        : computeCategoriesImproved(session.commits ?? [], session.runPhase ?? 'static');
    return raw.map((item) => ({
      ...item,
      label:
        item.id === 'security' || item.label.toLowerCase().includes('security')
          ? 'Web security (light)'
          : item.label
    }));
  });

  readonly currentPrCliCommand = computed<string>(() => {
    const pr = this.audit.prResult();
    if (!pr) return '';
    return this.audit.prCliMode() === 'inline'
      ? pr.terminalCommand ?? ''
      : pr.shortTerminalCommand ?? '';
  });

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this.audit.mobileInspectorOpen()) {
      this.audit.closeMobileInspector();
    }
  }

  onRepoUrlChange(value: string): void {
    this.repoUrl.set(value);
    if (this.repoError()) {
      this.repoError.set(null);
    }
  }

  toggleAuditOptions(): void {
    this.auditOptionsOpen.update((v) => !v);
  }

  onSelectGitHubRepo(fullName: string): void {
    const repo = this.audit.githubRepos().find((r) => r.fullName === fullName);
    if (!repo) return;
    this.repoUrl.set(repo.url);
    this.audit.branchInput.set(repo.defaultBranch || 'main');
    this.repoError.set(null);
  }

  async onStartLiveAudit(): Promise<void> {
    const trimmed = this.repoUrl().trim();
    if (!trimmed) {
      this.repoError.set('Enter a GitHub repository URL (or owner/repository) to start an audit.');
      return;
    }
    if (!GITHUB_URL_OR_SLUG_RE.test(trimmed)) {
      this.repoError.set(
        'Enter a valid GitHub repository URL like https://github.com/owner/repository.'
      );
      return;
    }
    this.repoError.set(null);
    await this.audit.startAudit(trimmed, 'live');
  }

  async onStartDemoAudit(): Promise<void> {
    if (this.demoLoading()) return;
    this.repoError.set(null);
    this.demoLoading.set(true);
    this.repoUrl.set('https://github.com/fresnel-sandbox/lumina-web-app');
    try {
      await this.audit.startAudit('https://github.com/fresnel-sandbox/lumina-web-app', 'demo');
    } catch (error) {
      this.repoError.set(error instanceof Error ? error.message : 'Could not start the sample demo. Please try again.');
    } finally {
      this.demoLoading.set(false);
    }
  }

  async onProbeLiveUrlFromReport(): Promise<void> {
    const liveUrl = this.audit.session()?.liveUrl || this.audit.liveUrlInput().trim() || 'https://lumina-web.app/';
    this.step5LiveUrl.set(liveUrl);
    await this.audit.probeAndLoadLiveUrl(liveUrl, true);
  }

  async onProbeLiveUrlStep5(): Promise<void> {
    const url = this.step5LiveUrl().trim() || this.audit.liveUrlInput().trim();
    await this.audit.probeAndLoadLiveUrl(url, false);
  }

  onLhrFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (!file) return;
    this.audit.lhrFileName.set(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        this.audit.lhrJsonInput.set(reader.result);
      }
    };
    reader.readAsText(file);
  }

  async onStartLhrAudit(): Promise<void> {
    await this.audit.startLhrAudit();
  }

  onCopyGitHubIssues(): void {
    const md = this.audit.getGitHubIssuesMarkdown();
    if (!md) return;
    this.copyText('ghIssues', md);
  }

  onBack(): void {
    const current = this.audit.step();
    this.audit.closeMobileInspector();
    if (current === 2) {
      this.audit.stopPolling();
      this.audit.transitionToStep(1);
    } else if (current === 3) {
      this.audit.transitionToStep(1);
    } else if (current === 4) {
      this.audit.transitionToStep(this.audit.session()?.runPhase === 'lhr' ? 7 : 3);
    } else if (current === 5) {
      this.audit.transitionToStep(3);
    } else if (current === 6) {
      this.audit.stopPolling();
      this.audit.transitionToStep(5);
    } else if (current === 7) {
      this.audit.transitionToStep(5);
    }
  }

  isSelected(commitId: string): boolean {
    return this.audit.selectedCommitIds().has(commitId);
  }

  isActiveCommit(commitId: string): boolean {
    return this.audit.activeCommit()?.id === commitId;
  }

  onInspectCommit(commitId: string): void {
    this.audit.inspectCommit(commitId, true);
  }

  onInspectArchFile(node: ArchNode): void {
    this.audit.inspectArchitectureFile(node.id, true);
  }

  onSelectConnectedFile(fileId: string): void {
    this.audit.inspectArchitectureFile(fileId, true);
  }

  onSelectFileCommit(commitId: string): void {
    const commit = this.audit.allCommits().find((c) => c.id === commitId);
    if (
      commit &&
      this.audit.hasActiveFilter() &&
      ((this.audit.categoryFilter() !== 'all' &&
        commit.category !== this.audit.categoryFilter()) ||
        this.audit.impactFilter() !== 'all' ||
        this.audit.searchQuery().trim() !== '')
    ) {
      this.audit.resetFilters();
    }
    this.audit.inspectCommit(commitId, false);
  }

  onToggleSelection(event: Event, commitId: string): void {
    event.stopPropagation();
    this.audit.toggleCommitSelection(commitId);
  }

  onSelectCategory(category: LighthouseCategory): void {
    this.audit.categoryFilter.set(category);
  }

  formatHistoryTime(iso: string): string {
    try {
      const d = new Date(iso);
      return d.toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric'
      });
    } catch {
      return '';
    }
  }

  splitDiffLines(diff: string) {
    return splitDiffLines(diff);
  }

  plainText(rawText: string | undefined | null): string {
    return plainText(rawText);
  }

  imperativeHeadline(rawText: string | undefined | null): string {
    return imperativeHeadline(rawText);
  }

  detailTense(
    rawText: string | undefined | null,
    mode: 'active' | 'done' = 'done',
    maxChars = 240
  ): string {
    return detailTense(rawText, mode, maxChars);
  }

  copyText(key: string, text: string): void {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(text);
      this.copiedKey.set(key);
      setTimeout(() => {
        if (this.copiedKey() === key) {
          this.copiedKey.set(null);
        }
      }, 1500);
    }
  }
}

