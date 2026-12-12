import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { JsonPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

type RegressionResult = { passed: boolean; status: string; command: string; durationMs: number; exitCode: number | null; output: string; error?: string };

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
  readonly regressionComparison = signal<{ status: string; durationDeltaMs: number; commandChanged: boolean } | null>(null);
  readonly actions = [
    { id: 'inspect', label: 'Project overview' },
    { id: 'intelligence', label: 'Repository intelligence' },
    { id: 'security', label: 'Security scan' },
    { id: 'secrets', label: 'Secret scan' },
    { id: 'index', label: 'Build file index' },
    { id: 'regression', label: 'Run regression tests' }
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

  async runRegression(phase: 'baseline' | 'current'): Promise<void> {\n    const root = this.root().trim();\n    if (!root) { this.error.set('Enter the full local project folder path first.'); return; }\n    this.busy.set(true); this.error.set('');\n    try {\n      const result = await firstValueFrom(this.http.post<RegressionResult>('/api/desktop/project/regression', { root }));\n      if (phase === 'baseline') { this.regressionBaseline.set(result); this.regressionCurrent.set(null); this.regressionComparison.set(null); }\n      else {\n        this.regressionCurrent.set(result);\n        const baseline = this.regressionBaseline();\n        if (baseline) this.regressionComparison.set({\n          status: result.passed ? (baseline.passed ? 'passed' : 'recovered') : (baseline.passed ? 'regression' : 'still-failing'),\n          durationDeltaMs: result.durationMs - baseline.durationMs,\n          commandChanged: result.command !== baseline.command\n        });\n      }\n      this.output.set(result);\n    } catch (e) { this.error.set(this.message(e)); }\n    finally { this.busy.set(false); }\n  }\n\n  private message(error: unknown): string {
    const candidate = error as { error?: { error?: string }; message?: string };
    return candidate?.error?.error || candidate?.message || 'Desktop tools are unavailable in this runtime.';
  }
}
