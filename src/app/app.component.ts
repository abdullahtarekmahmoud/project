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
import { DesktopWorkbenchComponent } from './components/desktop-workbench/desktop-workbench.component';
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
    DesktopWorkbenchComponent,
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
  readonly copiedKey = signal<string | null>(null);
  readonly auditOptionsOpen = signal<boolean>(false);
  readonly step5LiveUrl = signal<string>('');
  readonly aiSettingsOpen = signal(false);
  readonly extraProvider = signal<'gemini' | 'openai' | 'grok' | 'anthropic' | 'deepseek'>('gemini');
  readonly extraProviderConfigured = signal(false);
  readonly extraProviderKey = signal('');
  readonly extraProviderModel = signal('');
  readonly extraProviderModels = signal<Array<{ id: string; displayName: string }>>([]);
  readonly extraProviderBusy = signal(false);
  readonly extraProviderStatus = signal('');
  readonly extraProviderError = signal(false);

  readonly geminiKeyInput = signal('');
  readonly geminiKeyConfigured = signal(false);
  readonly geminiBusy = signal(false);
  readonly geminiStatus = signal('');
  readonly geminiStatusError = signal(false);
  readonly geminiModels = signal<Array<{ id: string; displayName: string; description?: string }>>([]);
  readonly geminiModelsBusy = signal(false);
  readonly codingModel = signal('');
  readonly quickModel = signal('');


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

  constructor() {}

  async loadGeminiModels(): Promise<void> {
    this.geminiModelsBusy.set(true);
    this.geminiStatus.set('Loading models available to your API key…');
    this.geminiStatusError.set(false);
    try {
      const apiKey = this.geminiKeyInput().trim() || await this.audit.getGeminiApiKey();
      if (!apiKey) throw new Error('Enter and save your Gemini API key before loading models.');
      const response = await fetch('/api/gemini/models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey }),
        credentials: 'same-origin'
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || 'Unable to load Gemini models.');
      const models = Array.isArray(result.models) ? result.models : [];
      if (!models.length) throw new Error('Google returned no Gemini models supporting text generation for this key.');
      this.geminiModels.set(models);
      const has = (id: string) => models.some((model: { id: string }) => model.id === id);
      if (!has(this.codingModel())) this.codingModel.set(has('gemini-4-neon') ? 'gemini-4-neon' : (models.find((model: { id: string }) => /pro|flash/i.test(model.id))?.id || models[0].id));
      if (!has(this.quickModel())) this.quickModel.set(has('gemini-3.5-flash-lite') ? 'gemini-3.5-flash-lite' : (models.find((model: { id: string }) => /flash-lite|flash/i.test(model.id))?.id || models[0].id));
      this.saveGeminiModelPreferences();
      this.geminiStatus.set(`Loaded ${models.length} models available to this API key.`);
    } catch (error) {
      this.geminiStatus.set(error instanceof Error ? error.message : 'Unable to load Gemini models.');
      this.geminiStatusError.set(true);
    } finally {
      this.geminiModelsBusy.set(false);
    }
  }

  saveGeminiModelPreferences(): void {
    if (typeof localStorage === 'undefined') return;
    if (this.codingModel()) localStorage.setItem('fresnel-gemini-coding-model', this.codingModel());
    if (this.quickModel()) localStorage.setItem('fresnel-gemini-quick-model', this.quickModel());
    this.geminiStatus.set('Gemini model preferences saved on this device.');
    this.geminiStatusError.set(false);
  }

  async openAiSettings(): Promise<void> {
    this.aiSettingsOpen.update((value) => !value);
    this.geminiStatus.set('');
    if (!this.aiSettingsOpen()) return;
    try {
      if (typeof window !== 'undefined' && window.fresnelSecureStore) {
        const key = await window.fresnelSecureStore.getGeminiKey();
        this.geminiKeyConfigured.set(Boolean(key));
      } else {
        const key = typeof sessionStorage !== 'undefined'
          ? sessionStorage.getItem('fresnel-gemini-api-key') || ''
          : '';
        this.geminiKeyConfigured.set(Boolean(key));
        this.geminiStatus.set('Browser mode stores this key for this tab session only. Windows Desktop uses encrypted Windows-backed storage.');
      }
    } catch {
      this.geminiKeyConfigured.set(false);
      this.geminiStatus.set('Secure key storage is unavailable.');
      this.geminiStatusError.set(true);
    }
  }

  async testGeminiKey(): Promise<void> {
    const apiKey = this.geminiKeyInput().trim();
    if (!apiKey) {
      this.geminiStatus.set('Enter your Gemini API key first.');
      this.geminiStatusError.set(true);
      return;
    }
    this.geminiBusy.set(true);
    this.geminiStatus.set('Testing connection…');
    this.geminiStatusError.set(false);
    try {
      const response = await fetch('/api/gemini/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey }),
        credentials: 'same-origin'
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || 'Gemini connection failed.');
      this.geminiStatus.set(`Connection successful — ${result.modelCount || 'your'} compatible model(s) available.`);
    } catch (error) {
      this.geminiStatus.set(error instanceof Error ? error.message : 'Unable to test Gemini connection.');
      this.geminiStatusError.set(true);
    } finally {
      this.geminiBusy.set(false);
    }
  }

  async saveGeminiKey(): Promise<void> {
    const apiKey = this.geminiKeyInput().trim();
    if (!apiKey) {
      this.geminiStatus.set('Enter your Gemini API key first.');
      this.geminiStatusError.set(true);
      return;
    }
    this.geminiBusy.set(true);
    this.geminiStatusError.set(false);
    try {
      if (typeof window !== 'undefined' && window.fresnelSecureStore) {
        await window.fresnelSecureStore.setGeminiKey(apiKey);
      } else if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem('fresnel-gemini-api-key', apiKey);
      } else {
        throw new Error('Secure storage is not available in this environment.');
      }
      this.geminiKeyInput.set('');
      this.geminiKeyConfigured.set(true);
      this.geminiStatus.set('Gemini API key saved on this device.');
    } catch (error) {
      this.geminiStatus.set(error instanceof Error ? error.message : 'Unable to save Gemini API key.');
      this.geminiStatusError.set(true);
    } finally {
      this.geminiBusy.set(false);
    }
  }

  async deleteGeminiKey(): Promise<void> {
    this.geminiBusy.set(true);
    try {
      if (typeof window !== 'undefined' && window.fresnelSecureStore) {
        await window.fresnelSecureStore.deleteGeminiKey();
      }
      if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem('fresnel-gemini-api-key');
      this.geminiKeyInput.set('');
      this.geminiKeyConfigured.set(false);
      this.geminiStatus.set('Saved Gemini API key removed.');
      this.geminiStatusError.set(false);
    } catch {
      this.geminiStatus.set('Unable to remove the saved key.');
      this.geminiStatusError.set(true);
    } finally {
      this.geminiBusy.set(false);
    }
  }

  async loadExtraProviderModels(): Promise<void> {
    const provider = this.extraProvider();
    this.extraProviderBusy.set(true);
    this.extraProviderStatus.set('Loading models from provider…');
    this.extraProviderError.set(false);
    try {
      const response = await fetch('/api/llm/models', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin', body: JSON.stringify({ provider })
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || 'Unable to load models.');
      const models = Array.isArray(result.models) ? result.models : [];
      if (!models.length) throw new Error('No models were returned for this API key.');
      this.extraProviderModels.set(models);
      if (!models.some((m: { id: string }) => m.id === this.extraProviderModel())) {
        this.extraProviderModel.set(models[0].id);
      }
      this.extraProviderStatus.set(`Loaded ${models.length} models for ${provider}.`);
    } catch (error) {
      this.extraProviderStatus.set(error instanceof Error ? error.message : 'Unable to load models.');
      this.extraProviderError.set(true);
    } finally { this.extraProviderBusy.set(false); }
  }

  async testExtraProvider(): Promise<void> {
    const provider = this.extraProvider();
    if (!this.extraProviderModel()) {
      this.extraProviderStatus.set('Load models and select one first.');
      this.extraProviderError.set(true);
      return;
    }
    this.extraProviderBusy.set(true);
    this.extraProviderStatus.set('Testing provider connection…');
    this.extraProviderError.set(false);
    try {
      const response = await fetch('/api/llm/test', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ provider, model: this.extraProviderModel() })
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || 'Connection test failed.');
      this.extraProviderStatus.set(`Connected successfully to ${provider} · ${this.extraProviderModel()}.`);
    } catch (error) {
      this.extraProviderStatus.set(error instanceof Error ? error.message : 'Connection test failed.');
      this.extraProviderError.set(true);
    } finally { this.extraProviderBusy.set(false); }
  }

  async saveExtraProviderKey(): Promise<void> {
    const provider = this.extraProvider(), key = this.extraProviderKey().trim();
    if (!key) { this.extraProviderStatus.set('Enter an API key first.'); this.extraProviderError.set(true); return; }
    this.extraProviderBusy.set(true);
    this.extraProviderError.set(false);
    try {
      const response = await fetch('/api/llm/key', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin', body: JSON.stringify({ provider, apiKey: key })
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || 'Unable to save API key on the server.');
      this.extraProviderKey.set('');
      this.extraProviderConfigured.set(true);
      this.extraProviderModels.set([]);
      this.extraProviderModel.set('');
      this.extraProviderStatus.set('API key saved securely by the Fresnel server. Fetch models to continue.');
    } catch (error) {
      this.extraProviderStatus.set(error instanceof Error ? error.message : 'Unable to save API key.');
      this.extraProviderError.set(true);
    } finally { this.extraProviderBusy.set(false); }
  }

  async deleteExtraProviderKey(): Promise<void> {
    const provider = this.extraProvider();
    this.extraProviderBusy.set(true);
    try {
      const response = await fetch('/api/llm/key', {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin', body: JSON.stringify({ provider })
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || 'Unable to remove API key.');
      this.extraProviderConfigured.set(false);
      this.extraProviderModels.set([]);
      this.extraProviderModel.set('');
      this.extraProviderStatus.set('Saved API key removed from the Fresnel server.');
      this.extraProviderError.set(false);
    } catch (error) {
      this.extraProviderStatus.set(error instanceof Error ? error.message : 'Unable to remove API key.');
      this.extraProviderError.set(true);
    } finally { this.extraProviderBusy.set(false); }
  }

  async onExtraProviderChange(value: 'gemini' | 'openai' | 'grok' | 'anthropic' | 'deepseek'): Promise<void> {
    this.extraProvider.set(value);
    this.extraProviderModels.set([]);
    this.extraProviderModel.set('');
    this.extraProviderKey.set('');
    this.extraProviderStatus.set('');
    this.extraProviderConfigured.set(false);
    try {
      const response = await fetch(`/api/llm/key?provider=${encodeURIComponent(value)}`, { credentials: 'same-origin' });
      const result = await response.json();
      this.extraProviderConfigured.set(Boolean(result.configured));
    } catch { this.extraProviderConfigured.set(false); }
  }

  onExtraProviderModelChange(value: string): void {
    this.extraProviderModel.set(value);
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
    this.repoError.set(null);
    this.repoUrl.set('https://github.com/fresnel-sandbox/lumina-web-app');
    await this.audit.startAudit('https://github.com/fresnel-sandbox/lumina-web-app', 'demo');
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

