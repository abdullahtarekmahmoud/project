import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output
} from '@angular/core';
import { AuditCommit, AuditRunPhase } from '../../models/audit.model';
import {
  buildSplitDiffRows,
  detailTense,
  imperativeHeadline,
  plainText,
  splitDiffLines
} from '../../utils/audit-helpers';
import { ArchNode } from '../../utils/architecture-graph';

export interface FileConnectionLink {
  id: string;
  shortName: string;
  relation: string;
  direction: 'outgoing' | 'incoming';
  description: string;
}

@Component({
  selector: 'app-commit-inspector',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (commit(); as c) {
      <aside
        class="inspector-panel"
        [class.is-mobile-open]="mobileOpen()"
        aria-label="Selected finding details and diff"
      >
        <div class="inspector-panel__topbar">
          <div class="inspector-panel__nav">
            <span class="inspector-panel__pos">
              Result {{ index() + 1 }} of {{ total() }}
            </span>
            <div class="inspector-panel__arrows">
              <button
                type="button"
                class="inspector-nav-btn"
                [disabled]="!canPrev()"
                aria-label="Previous finding"
                (click)="navigatePrev.emit()"
              >
                <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                  <path d="M12.5 4.5L7 10l5.5 5.5" stroke-linecap="round" stroke-linejoin="round" />
                </svg>
              </button>
              <button
                type="button"
                class="inspector-nav-btn"
                [disabled]="!canNext()"
                aria-label="Next finding"
                (click)="navigateNext.emit()"
              >
                <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                  <path d="M7.5 4.5L13 10l-5.5 5.5" stroke-linecap="round" stroke-linejoin="round" />
                </svg>
              </button>
            </div>
          </div>

          <div class="inspector-panel__top-actions">
            <button
              type="button"
              class="inspector-include-btn"
              [class.is-included]="isSelected()"
              [attr.aria-pressed]="isSelected()"
              (click)="toggleSelect.emit(c.id)"
            >
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
                <path d="M4.5 10.5l3.8 3.8 7.2-7.6" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
              <span>{{ isSelected() ? 'Included in PR' : 'Include in PR' }}</span>
            </button>

            <button
              type="button"
              class="inspector-close-btn"
              aria-label="Close detail panel"
              (click)="closeDrawer.emit()"
            >
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                <path d="M5 5l10 10M15 5L5 15" stroke-linecap="round" />
              </svg>
            </button>
          </div>
        </div>

        <div class="inspector-panel__scroll">
          @if (viewMode() === 'map' && fileNode(); as fn) {
            <section class="inspector-arch-context" aria-label="Selected file architecture context">
              <div class="inspector-arch-context__head">
                <div class="inspector-arch-context__meta">
                  <span class="inspector-arch-context__layer">{{ fileLayerTitle() }}</span>
                  <span class="meta-sep" aria-hidden="true">·</span>
                  <span class="inspector-arch-context__role">{{ fn.roleLabel }}</span>
                </div>
                <code class="inspector-arch-context__path">{{ fn.id }}</code>
                <div class="inspector-arch-context__stats tabular-nums">
                  <span>{{ fn.commits.length }} {{ fn.commits.length === 1 ? 'commit' : 'commits' }}</span>
                  <span class="meta-sep" aria-hidden="true">·</span>
                  <span>{{ fn.connectionCount }} {{ fn.connectionCount === 1 ? 'link' : 'links' }}</span>
                  <span class="meta-sep" aria-hidden="true">·</span>
                  <span class="stat-add">+{{ fn.additions }}</span>
                  <span class="stat-del">-{{ fn.deletions }}</span>
                  @if (fn.ruleIds.length > 0) {
                    <span class="meta-sep" aria-hidden="true">·</span>
                    <code class="mono-inline">{{ fn.ruleIds.join(', ') }}</code>
                  }
                </div>
              </div>

              @if (fileConnections().length > 0) {
                <div class="inspector-arch-links">
                  <span class="inspector-arch-sublabel">
                    File dependencies ({{ fileConnections().length }})
                  </span>
                  <div class="inspector-arch-links__list">
                    @for (conn of fileConnections(); track conn.id) {
                      <button
                        type="button"
                        class="inspector-arch-link-card"
                        [title]="conn.description"
                        (click)="selectConnectedFile.emit(conn.id)"
                      >
                        <div class="inspector-arch-link-card__top">
                          <span class="inspector-arch-link-card__dir">
                            {{ conn.direction === 'outgoing' ? '→' : '←' }}
                          </span>
                          <span class="inspector-arch-link-card__name">{{ conn.shortName }}</span>
                          <span class="inspector-arch-link-card__rel">{{ conn.relation }}</span>
                        </div>
                        <span class="inspector-arch-link-card__desc">{{ conn.description }}</span>
                      </button>
                    }
                  </div>
                </div>
              }

              @if (fn.commits.length > 1) {
                <div class="inspector-arch-commits">
                  <span class="inspector-arch-sublabel">
                    Commits in this file ({{ fn.commits.length }})
                  </span>
                  <div class="inspector-arch-commits__list">
                    @for (fc of fn.commits; track fc.id) {
                      <button
                        type="button"
                        class="inspector-arch-commit-btn"
                        [class.is-active]="fc.id === c.id"
                        (click)="selectFileCommit.emit(fc.id)"
                      >
                        <code class="mono-inline">{{ fc.sha }}</code>
                        <span>{{ fc.categoryLabel }}</span>
                      </button>
                    }
                  </div>
                </div>
              }
            </section>
          }

          <div class="inspector-meta-line">
            <span class="inspector-cat">{{ c.categoryLabel }}</span>
            @if (c.securityContext) {
              <span class="meta-sep" aria-hidden="true">·</span>
              <span>{{ c.securityContext }}</span>
            }
            <span class="meta-sep" aria-hidden="true">·</span>
            <code class="mono-inline">{{ c.sha }}</code>
            @if (c.impact) {
              <span class="meta-sep" aria-hidden="true">·</span>
              <span
                class="impact-label"
                [class.impact-label--high]="c.impact === 'High'"
                [class.impact-label--medium]="c.impact === 'Medium'"
              >
                {{ c.impact }} impact
              </span>
            }
            @if (c.ruleId) {
              <span class="meta-sep" aria-hidden="true">·</span>
              <code class="mono-inline">{{ c.ruleId }}</code>
            }
          </div>

          <h2 class="inspector-title">{{ headline() }}</h2>
          <p class="inspector-summary">{{ summaryText() }}</p>

          @if (bodyNotes()) {
            <p class="inspector-notes">{{ bodyNotes() }}</p>
          }

          @if (runPhase() === 'lhr' && c.lhrAreaImproved) {
            <div class="lhr-target-box">
              <div class="lhr-target-row">
                <span class="lhr-target-key">Category and audit improved</span>
                <code>{{ plain(c.lhrAreaImproved) }}</code>
              </div>
              @if (c.lhrTargetSelector) {
                <div class="lhr-target-row">
                  <span class="lhr-target-key">JSON target node</span>
                  <code>{{ plain(c.lhrTargetSelector) }}</code>
                </div>
              }
            </div>
          }

          <div class="inspector-files-bar">
            <div class="inspector-files-bar__head">
              <span class="inspector-files-bar__label">
                {{ c.files.length }} {{ c.files.length === 1 ? 'file changed' : 'files changed' }}
              </span>
              <div class="inspector-diff-stats">
                <span class="stat-add">+{{ c.additions }}</span>
                <span class="stat-del">-{{ c.deletions }}</span>
                <div class="inspector-diff-toggle" role="group" aria-label="Diff view mode">
                  <button
                    type="button"
                    class="inspector-diff-toggle__btn"
                    [class.is-active]="diffMode() === 'unified'"
                    [attr.aria-pressed]="diffMode() === 'unified'"
                    (click)="diffModeChange.emit('unified')"
                  >
                    Unified
                  </button>
                  <button
                    type="button"
                    class="inspector-diff-toggle__btn"
                    [class.is-active]="diffMode() === 'split'"
                    [attr.aria-pressed]="diffMode() === 'split'"
                    (click)="diffModeChange.emit('split')"
                  >
                    Split
                  </button>
                </div>
                <button
                  type="button"
                  class="copy-btn"
                  (click)="copyDiff.emit(c.diff)"
                >
                  {{ copiedDiff() ? 'Copied diff' : 'Copy diff' }}
                </button>
              </div>
            </div>
            <ul class="inspector-files-list">
              @for (file of c.files; track file) {
                <li><code>{{ file }}</code></li>
              }
            </ul>
          </div>

          @if (diffMode() === 'split') {
            <div class="inspector-diff-surface inspector-diff-surface--split" aria-label="Side-by-side git commit diff">
              <div class="diff-split-table">
                @for (row of splitDiffRows(); track $index) {
                  @if (row.kind === 'hunk') {
                    <div class="diff-split-hunk">{{ row.hunkText }}</div>
                  } @else {
                    <div class="diff-split-row">
                      <div
                        class="diff-split-cell"
                        [class.diff-split-cell--del]="row.leftType === 'del'"
                        [class.diff-split-cell--empty]="row.leftType === 'empty'"
                      >
                        <span class="diff-split-num tabular-nums">{{ row.leftNum ?? '' }}</span>
                        <span class="diff-split-code">{{ row.leftText }}</span>
                      </div>
                      <div
                        class="diff-split-cell"
                        [class.diff-split-cell--add]="row.rightType === 'add'"
                        [class.diff-split-cell--empty]="row.rightType === 'empty'"
                      >
                        <span class="diff-split-num tabular-nums">{{ row.rightNum ?? '' }}</span>
                        <span class="diff-split-code">{{ row.rightText }}</span>
                      </div>
                    </div>
                  }
                }
              </div>
            </div>
          } @else {
            <div class="inspector-diff-surface" aria-label="Git commit diff">
              @for (line of diffLines(); track $index) {
                <div
                  class="diff-line"
                  [class.diff-line--meta]="line.type === 'meta'"
                  [class.diff-line--hunk]="line.type === 'hunk'"
                  [class.diff-line--add]="line.type === 'add'"
                  [class.diff-line--del]="line.type === 'del'"
                >{{ line.text }}</div>
              }
            </div>
          }
        </div>
      </aside>
    } @else {
      <aside class="inspector-panel inspector-panel--empty" aria-label="No finding selected">
        <div class="inspector-empty-state">
          <p class="inspector-empty-state__title">No finding selected</p>
          <p class="inspector-empty-state__desc">
            Select a finding from the list to inspect its explanation, affected files, and git diff side-by-side.
          </p>
        </div>
      </aside>
    }
  `
})
export class CommitInspectorComponent {
  readonly commit = input<AuditCommit | null>(null);
  readonly index = input<number>(0);
  readonly total = input<number>(0);
  readonly runPhase = input<AuditRunPhase>('static');
  readonly isSelected = input<boolean>(false);
  readonly canPrev = input<boolean>(false);
  readonly canNext = input<boolean>(false);
  readonly mobileOpen = input<boolean>(false);
  readonly copiedDiff = input<boolean>(false);
  readonly viewMode = input<'list' | 'map'>('list');
  readonly diffMode = input<'unified' | 'split'>('unified');
  readonly fileNode = input<ArchNode | null>(null);
  readonly fileConnections = input<FileConnectionLink[]>([]);
  readonly fileLayerTitle = input<string>('');

  readonly toggleSelect = output<string>();
  readonly navigatePrev = output<void>();
  readonly navigateNext = output<void>();
  readonly closeDrawer = output<void>();
  readonly copyDiff = output<string>();
  readonly diffModeChange = output<'unified' | 'split'>();
  readonly selectConnectedFile = output<string>();
  readonly selectFileCommit = output<string>();

  readonly headline = computed(() => imperativeHeadline(this.commit()?.title));
  readonly summaryText = computed(() => detailTense(this.commit()?.summary, 'done', 420));
  readonly bodyNotes = computed(() => {
    const body = this.commit()?.body;
    if (!body) return '';
    return plainText(body);
  });
  readonly diffLines = computed(() => splitDiffLines(this.commit()?.diff || ''));
  readonly splitDiffRows = computed(() => buildSplitDiffRows(this.commit()?.diff || ''));

  plain(text: string | undefined | null): string {
    return plainText(text);
  }
}
