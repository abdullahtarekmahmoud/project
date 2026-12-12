import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { JsonPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

type RegressionResult = { passed: boolean; status: string; command: string; durationMs: number; exitCode: number | null; output: string; error?: string };\ntype LighthouseResult = { requestedUrl: string; finalDisplayedUrl: string; fetchTime: string; lighthouseVersion: string; categories: Record<string, { title: string; score: number | null }>; metrics: Record<string, { value: number; displayValue: string; score: number | null } | null> };

@Component({
  selector: 'app-desktop-workbench',
  standalone: true,
  imports: [FormsModule, JsonPipe],
  templateUrl: './desktop-workbench.component.html',
  styleUrl: './desktop-workbench.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class DesktopWorkbenchComponent {
  private readonly http = inject(HttpClient);
  readonly root = signal('');
  readonly available = signal(false);

  constructor() { void this.detectDesktopRuntime(); }

  private async detectDesktopRuntime(): Promise<void> {
    try {
      const result = await firstValueFrom(this.http.get('/api/desktop/diagnostics'));
      this.diagnostics.set(result);
      this.available.set(true);
    } catch {
      this.available.set(false);
    }
  }
  readonly busy = signal(false);
  readonly error = signal('');
  readonly output = signal<unknown>(null);
  readonly diagnostics = signal<unknown>(null);
  readonly regressionBaseline = signal<RegressionResult | null>(null);
  readonly regressionCurrent = signal<RegressionResult | null>(null);
  readonly regressionComparison = signal<{ status: string; durationDeltaMs: number; commandChanged: boolean } | null>(null);\n  readonly liveUrl = signal('');\n  readonly lighthouseBaseline = signal<LighthouseResult | null>(null);\n  readonly lighthouseCurrent = signal<LighthouseResult | null>(null);\n  readonly lighthouseError = signal('');
  readonly lighthouseCategoryIds = ['performance', 'accessibility', 'best-practices', 'seo'];
  readonly lighthouseMetricIds = ['FCP', 'LCP', 'TBT', 'CLS', 'SI', 'INP'];
  readonly actions = [
    { id: 'inspect', label: 'Project overview' },
    { id: 'intelligence', label: 'Repository intelligence' },
    { id: 'security', label: 'Security scan' },
    { id: 'secrets', label: 'Secret scan' },
    { id: 'index', label: 'Build file index' }
    
  ] as const;

  async loadDiagnostics(): Promise<void> {
    this.busy.set(true); this.error.set('');
    try {
      this.diagnostics.set(await firstValueFrom(this.http.get('/api/desktop/diagnostics')));
    } catch (e) {
      this.error.set(this.message(e));
    } finally { this.busy.set(false); }
  }

  async run(action: string): Promise<void> {
    const root = this.root().trim();
    if (!root) { this.error.set('Enter the full local project folder path first.'); return; }
    this.busy.set(true); this.error.set(''); this.output.set(null);
    try {
      this.output.set(await firstValueFrom(this.http.post('/api/desktop/project/' + action, { root })));
    } catch (e) {
      this.error.set(this.message(e));
    } finally { this.busy.set(false); }
  }

  async runRegression(phase: 'baseline' | 'current'): Promise<void> {
    const root = this.root().trim();
    if (!root) { this.error.set('Enter the full local project folder path first.'); return; }
    this.busy.set(true); this.error.set('');
    try {
      const result = await firstValueFrom(this.http.post<RegressionResult>('/api/desktop/project/regression', { root }));
      if (phase === 'baseline') {
        this.regressionBaseline.set(result);
        this.regressionCurrent.set(null);
        this.regressionComparison.set(null);
      } else {
        this.regressionCurrent.set(result);
        const baseline = this.regressionBaseline();
        if (baseline) this.regressionComparison.set({
          status: result.passed ? (baseline.passed ? 'passed' : 'recovered') : (baseline.passed ? 'regression' : 'still-failing'),
          durationDeltaMs: result.durationMs - baseline.durationMs,
          commandChanged: result.command !== baseline.command
        });
      }
      this.output.set(result);
    } catch (e) { this.error.set(this.message(e)); }
    finally { this.busy.set(false); }
  }

  async runLighthouse(phase: 'baseline' | 'current'): Promise<void> {
    const liveUrl = this.liveUrl().trim();
    if (!liveUrl) { this.lighthouseError.set('Enter a public website URL first.'); return; }
    this.busy.set(true); this.lighthouseError.set('');
    try {
      const result = await firstValueFrom(this.http.post<LighthouseResult>('/api/desktop/project/lighthouse', { liveUrl }));
      if (phase === 'baseline') {
        this.lighthouseBaseline.set(result);
        this.lighthouseCurrent.set(null);
      } else {
        this.lighthouseCurrent.set(result);
      }
      this.output.set(result);
    } catch (error) {
      this.lighthouseError.set(this.message(error));
    } finally { this.busy.set(false); }
  }

  private message(error: unknown): string {
    const candidate = error as { error?: { error?: string }; message?: string };
    return candidate?.error?.error || candidate?.message || 'Desktop tools are unavailable in this runtime.';
  }
}
