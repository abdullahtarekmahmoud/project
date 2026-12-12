import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { AuditService } from '../../services/audit.service';

@Component({
  selector: 'app-fresnel-logo',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="fresnel-identity"
      [class.fresnel-identity--horizontal]="isHorizontal()"
      (mouseleave)="loreOpen.set(false)"
    >
      <div
        class="brand-hover-target"
        [class.brand-hover-target--horizontal]="isHorizontal()"
      >
        <div class="logo-showcase" aria-hidden="true">
          <svg
            class="fresnel-hero-logo"
            viewBox="0 0 100 100"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <!-- Concentric Fresnel lens rings around lantern dome -->
            <path
              class="fresnel-lens-ring fresnel-lens-ring--outer"
              d="M23.5 34.5A28 28 0 0 1 76 34.5"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
            />
            <path
              class="fresnel-lens-ring fresnel-lens-ring--mid"
              d="M31.5 29.5A19.5 19.5 0 0 1 68 29.5"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
            />
            <path
              class="fresnel-lens-ring fresnel-lens-ring--inner"
              d="M38.5 24.5A12 12 0 0 1 61 24.5"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
            />
            <path
              class="fresnel-lighthouse-silhouette"
              fill-rule="evenodd"
              clip-rule="evenodd"
              d="M49.65 14.8C50.25 14.8 50.75 15.3 50.75 15.9V17.95C54.65 18.55 57.62 20.85 57.62 23.65C57.62 24.05 57.25 24.35 56.54 24.45V29.45C57.95 30.15 59.18 31.35 59.18 32.95C59.18 34.65 57.85 35.95 56.25 36.75L59.08 78.55H60.35V81.85H63.38V85.15H36.52V81.85H39.55V78.55H40.82L43.65 36.75C42.05 35.95 40.72 34.65 40.72 32.95C40.72 31.35 41.95 30.15 43.36 29.45V24.45C42.65 24.35 42.28 24.05 42.28 23.65C42.28 20.85 45.25 18.55 49.15 17.95V15.9C49.15 15.3 49.35 14.8 49.65 14.8ZM44.73 24.95V29.05H54.69V24.95H44.73Z"
              fill="currentColor"
            />
          </svg>
        </div>

        <div class="brand-lockup-row">
          <h1 class="brand-display">Fresnel</h1>
          <button
            type="button"
            class="brand-info-btn"
            aria-label="About Fresnel"
            [attr.aria-expanded]="loreOpen()"
            aria-controls="fresnel-lore-popover"
            (click)="toggleLore()"
          >
            ?
          </button>
        </div>
        <p class="brand-tagline">
          Focused code audits across Performance, Accessibility, Best Practices, SEO, and Light Security.
        </p>
      </div>

      @if (loreOpen()) {
        <div
          id="fresnel-lore-popover"
          role="dialog"
          aria-label="About Fresnel"
          class="fresnel-tooltip is-visible"
        >
          <div class="fresnel-tooltip__header">
            <span class="fresnel-tooltip__name">{{ lore().origin }}</span>
            <span class="fresnel-tooltip__phonetic">{{ lore().pronunciation }}</span>
          </div>
          <blockquote class="fresnel-tooltip__quote">{{ lore().quote }}</blockquote>
          <p class="fresnel-tooltip__desc">{{ lore().explanation }}</p>
        </div>
      }
    </div>
  `
})
export class FresnelLogoComponent {
  readonly auditService = inject(AuditService);
  readonly layout = input<'stacked' | 'horizontal'>('stacked');
  readonly isHorizontal = computed(() => this.layout() === 'horizontal');
  readonly lore = computed(() => this.auditService.lore());
  readonly loreOpen = signal(false);

  toggleLore(): void {
    this.loreOpen.update((v) => !v);
  }
}
