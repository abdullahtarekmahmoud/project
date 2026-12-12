import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
  signal
} from '@angular/core';
import { AuditCommit, LighthouseCategory } from '../../models/audit.model';
import {
  ARCH_GRID_METRICS,
  ArchEdge,
  ArchNode,
  buildArchitectureGraph,
  getConnectedFileIds
} from '../../utils/architecture-graph';

interface RenderedEdge extends ArchEdge {
  pathD: string;
  labelX: number;
  labelY: number;
  isHighlighted: boolean;
  isDimmed: boolean;
}

@Component({
  selector: 'app-system-architecture-map',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="arch-map-shell" role="region" aria-label="System architecture and file relationships map">
      <div class="arch-map-toolbar">
        <div class="arch-map-legend" aria-label="Connection types">
          <span class="arch-legend-item">
            <span class="arch-legend-line arch-legend-line--flow" aria-hidden="true"></span>
            <span>Architecture flow</span>
          </span>
          <span class="arch-legend-item">
            <span class="arch-legend-line arch-legend-line--pair" aria-hidden="true"></span>
            <span>Module pair</span>
          </span>
          <span class="arch-legend-item">
            <span class="arch-legend-line arch-legend-line--commit" aria-hidden="true"></span>
            <span>Co-changed commit</span>
          </span>
        </div>

        <div class="arch-map-controls">
          <span class="arch-map-counts tabular-nums">
            {{ graph().nodes.length }} files · {{ graph().edges.length }} links
          </span>
          <button
            type="button"
            class="arch-export-btn"
            aria-label="Export architecture diagram as SVG"
            (click)="exportSvg.emit()"
          >
            Export SVG
          </button>
          <div class="arch-zoom-group" role="group" aria-label="Map zoom controls">
            <button
              type="button"
              class="arch-zoom-btn"
              aria-label="Zoom out"
              [disabled]="zoom() <= 0.65"
              (click)="adjustZoom(-0.12)"
            >
              −
            </button>
            <button
              type="button"
              class="arch-zoom-btn arch-zoom-btn--reset tabular-nums"
              aria-label="Reset zoom to 100%"
              title="Reset zoom to 100%"
              (click)="zoom.set(1)"
            >
              {{ zoomPercent() }}%
            </button>
            <button
              type="button"
              class="arch-zoom-btn"
              aria-label="Zoom in"
              [disabled]="zoom() >= 1.35"
              (click)="adjustZoom(0.12)"
            >
              +
            </button>
            <button
              type="button"
              class="arch-zoom-btn arch-zoom-btn--fit"
              [class.is-active]="zoom() <= 0.75"
              aria-label="Fit all 5 layers"
              title="Fit all layers in view"
              (click)="toggleFitView()"
            >
              {{ zoom() <= 0.75 ? '100%' : 'Fit' }}
            </button>
          </div>
        </div>
      </div>

      <div class="arch-map-viewport">
        <div
          class="arch-map-canvas"
          [style.width.px]="graph().width * zoom()"
          [style.height.px]="graph().height * zoom()"
        >
          <div
            class="arch-map-stage"
            [style.width.px]="graph().width"
            [style.height.px]="graph().height"
            [style.transform]="'scale(' + zoom() + ')'"
          >
            <!-- Column Tier Headers -->
            @for (layer of graph().layers; track layer.id) {
              <div
                class="arch-layer-col-head"
                [style.left.px]="gridMetrics.padX + layer.order * colStep"
                [style.width.px]="gridMetrics.nodeWidth"
              >
                <div class="arch-layer-col-head__top">
                  <span class="arch-layer-col-head__title">{{ layer.title }}</span>
                  <span class="arch-layer-col-head__badge tabular-nums">
                    {{ layer.fileCount }}f · {{ layer.commitCount }}c
                  </span>
                </div>
                <span class="arch-layer-col-head__sub">{{ layer.subtitle }}</span>
              </div>
            }

            <!-- SVG Relationships Layer -->
            <svg
              class="arch-edges-svg"
              [attr.width]="graph().width"
              [attr.height]="graph().height"
              [attr.viewBox]="'0 0 ' + graph().width + ' ' + graph().height"
              aria-hidden="true"
            >
              <defs>
                <marker
                  id="arch-arrow"
                  viewBox="0 0 10 10"
                  refX="8.5"
                  refY="5"
                  markerWidth="6.5"
                  markerHeight="6.5"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="currentColor" />
                </marker>
              </defs>

              @for (edge of renderedEdges(); track edge.id) {
                <g
                  class="arch-edge-group"
                  [class.arch-edge--flow]="edge.kind === 'architecture-flow'"
                  [class.arch-edge--pair]="edge.kind === 'component-pair'"
                  [class.arch-edge--commit]="edge.kind === 'shared-commit'"
                  [class.is-highlighted]="edge.isHighlighted"
                  [class.is-dimmed]="edge.isDimmed"
                >
                  <path
                    [attr.d]="edge.pathD"
                    fill="none"
                    marker-end="url(#arch-arrow)"
                  />
                </g>
              }
            </svg>

            <!-- Interactive File Nodes -->
            @for (node of graph().nodes; track node.id) {
              <button
                type="button"
                class="arch-node-card"
                [class.is-selected]="selectedFileId() === node.id"
                [class.is-connected]="selectedFileId() !== node.id && connectedIds().has(node.id)"
                [class.is-dimmed]="isNodeDimmed(node)"
                [style.left.px]="node.x"
                [style.top.px]="node.y"
                [style.width.px]="node.width"
                [style.height.px]="node.height"
                [attr.aria-pressed]="selectedFileId() === node.id"
                [attr.aria-label]="'Inspect ' + node.id + ' (' + node.commits.length + ' commits)'"
                (click)="selectFile.emit(node)"
              >
                <div class="arch-node-card__role-row">
                  <span class="arch-node-card__role">{{ node.roleLabel }}</span>
                  <div class="arch-node-card__badges">
                    @if (node.highestImpact === 'High') {
                      <span class="arch-node-card__impact">High</span>
                    }
                    <span class="arch-node-card__count tabular-nums">
                      {{ node.commits.length }}c
                    </span>
                  </div>
                </div>

                <div class="arch-node-card__identity">
                  <span class="arch-node-card__name">{{ node.shortName }}</span>
                  <span class="arch-node-card__dir">{{ node.dirPath || 'root' }}</span>
                </div>

                <span class="arch-node-card__fix">{{ node.primaryFix }}</span>

                <div class="arch-node-card__bottom">
                  <span class="arch-node-card__cats">
                    @for (cat of node.categories; track cat; let last = $last) {
                      <span>{{ shortCategory(cat) }}@if (!last) { · }</span>
                    }
                    @if (node.connectionCount > 0) {
                      <span class="arch-node-card__links-inline"> · {{ node.connectionCount }} links</span>
                    }
                  </span>
                  <span class="arch-node-card__stats tabular-nums">
                    <span class="stat-add">+{{ node.additions }}</span>
                    <span class="stat-del">-{{ node.deletions }}</span>
                  </span>
                </div>
              </button>
            }

            <!-- Highlighted Edge Labels Overlay -->
            <svg
              class="arch-edge-labels-svg"
              [attr.width]="graph().width"
              [attr.height]="graph().height"
              [attr.viewBox]="'0 0 ' + graph().width + ' ' + graph().height"
              aria-hidden="true"
            >
              @for (edge of renderedEdges(); track edge.id) {
                @if (edge.isHighlighted) {
                  <g [attr.transform]="'translate(' + edge.labelX + ',' + edge.labelY + ')'">
                    <rect
                      [attr.x]="-edge.labelWidth / 2"
                      y="-10"
                      [attr.width]="edge.labelWidth"
                      height="20"
                      rx="6"
                      class="arch-edge-label-bg"
                    />
                    <text
                      x="0"
                      y="3.5"
                      text-anchor="middle"
                      class="arch-edge-label-text"
                    >
                      {{ edge.label }}
                    </text>
                  </g>
                }
              }
            </svg>
          </div>
        </div>
      </div>
    </div>
  `
})
export class SystemArchitectureMapComponent {
  readonly commits = input<AuditCommit[]>([]);
  readonly categoryFilter = input<LighthouseCategory>('all');
  readonly searchQuery = input<string>('');
  readonly impactFilter = input<'all' | 'High' | 'Medium'>('all');
  readonly selectedFileId = input<string | null>(null);

  readonly selectFile = output<ArchNode>();
  readonly exportSvg = output<void>();

  readonly gridMetrics = ARCH_GRID_METRICS;
  readonly colStep = ARCH_GRID_METRICS.nodeWidth + ARCH_GRID_METRICS.colGap;

  readonly zoom = signal<number>(1);
  readonly zoomPercent = computed(() => Math.round(this.zoom() * 100));

  readonly hasActiveFilter = computed(
    () =>
      this.categoryFilter() !== 'all' ||
      this.impactFilter() !== 'all' ||
      this.searchQuery().trim() !== ''
  );

  readonly graph = computed(() =>
    buildArchitectureGraph(
      this.commits(),
      this.categoryFilter(),
      this.searchQuery(),
      this.impactFilter()
    )
  );

  readonly connectedIds = computed(() =>
    getConnectedFileIds(this.selectedFileId(), this.graph().edges)
  );

  readonly renderedEdges = computed<(RenderedEdge & { labelWidth: number })[]>(() => {
    const g = this.graph();
    const nodeMap = new Map(g.nodes.map((n) => [n.id, n]));
    const activeId = this.selectedFileId();
    const hasFilter = this.hasActiveFilter();

    let highlightIdx = 0;
    return g.edges
      .map((edge) => {
        const s = nodeMap.get(edge.source);
        const t = nodeMap.get(edge.target);
        if (!s || !t) return null;

        let pathD: string;
        let labelX: number;
        let labelY: number;

        const colDiff = Math.abs(t.colIndex - s.colIndex);

        if (colDiff === 0) {
          // Same column: smooth arc on the right edge
          const xStart = s.x + s.width;
          const yStart = s.y + s.height / 2;
          const xEnd = t.x + t.width;
          const yEnd = t.y + t.height / 2;
          const arcOffset = 34;
          pathD = `M ${xStart} ${yStart} C ${xStart + arcOffset} ${yStart}, ${xEnd + arcOffset} ${yEnd}, ${xEnd} ${yEnd}`;
          labelX = xStart + arcOffset * 0.85;
          labelY = (yStart + yEnd) / 2;
        } else if (colDiff > 1 && Math.abs(s.rowIndex - t.rowIndex) <= 1) {
          // Multi-column jump on nearby rows: arch above or below intermediate cards
          const forward = s.x < t.x;
          const xStart = forward ? s.x + s.width * 0.65 : s.x + s.width * 0.35;
          const xEnd = forward ? t.x + t.width * 0.35 : t.x + t.width * 0.65;
          const isTopRow = Math.min(s.rowIndex, t.rowIndex) === 0;
          const yStart = isTopRow ? s.y : s.y + s.height;
          const yEnd = isTopRow ? t.y : t.y + t.height;
          const arch = isTopRow ? -28 : 34;
          const ctrlY = (isTopRow ? Math.min(yStart, yEnd) : Math.max(yStart, yEnd)) + arch;
          const c1x = xStart + (xEnd - xStart) * 0.25;
          const c2x = xStart + (xEnd - xStart) * 0.75;
          pathD = `M ${xStart} ${yStart} C ${c1x} ${ctrlY}, ${c2x} ${ctrlY}, ${xEnd} ${yEnd}`;
          labelX = (xStart + xEnd) / 2;
          labelY = 0.125 * yStart + 0.75 * ctrlY + 0.125 * yEnd;
        } else {
          // Adjacent columns or diagonal: clean horizontal S-curve
          const forward = s.x < t.x;
          const xStart = forward ? s.x + s.width : s.x;
          const yStart = s.y + s.height / 2;
          const xEnd = forward ? t.x : t.x + t.width;
          const yEnd = t.y + t.height / 2;
          const dx = Math.abs(xEnd - xStart) * 0.5;
          const c1x = forward ? xStart + dx : xStart - dx;
          const c2x = forward ? xEnd - dx : xEnd + dx;
          pathD = `M ${xStart} ${yStart} C ${c1x} ${yStart}, ${c2x} ${yEnd}, ${xEnd} ${yEnd}`;
          labelX = (xStart + xEnd) / 2;
          labelY = (yStart + yEnd) / 2;
        }

        const isHighlighted = Boolean(
          activeId && (edge.source === activeId || edge.target === activeId)
        );
        if (isHighlighted && colDiff <= 1) {
          const offsetSlots = [-13, 13, 0];
          labelY += offsetSlots[highlightIdx % offsetSlots.length];
          highlightIdx += 1;
        }
        const isDimmed =
          (Boolean(activeId) && !isHighlighted) || (hasFilter && !edge.matchesFilter);

        const labelWidth = Math.max(66, Math.min(118, edge.label.length * 6.2 + 16));

        return {
          ...edge,
          pathD,
          labelX,
          labelY,
          labelWidth,
          isHighlighted,
          isDimmed
        };
      })
      .filter((e): e is RenderedEdge & { labelWidth: number } => e !== null);
  });

  adjustZoom(delta: number): void {
    const next = Math.max(0.65, Math.min(1.35, Number((this.zoom() + delta).toFixed(2))));
    this.zoom.set(next);
  }

  toggleFitView(): void {
    this.zoom.set(this.zoom() <= 0.75 ? 1 : 0.7);
  }

  isNodeDimmed(node: ArchNode): boolean {
    if (this.hasActiveFilter() && !node.matchesFilter) return true;
    const selected = this.selectedFileId();
    if (selected && !this.connectedIds().has(node.id)) return true;
    return false;
  }

  shortCategory(cat: Exclude<LighthouseCategory, 'all'>): string {
    switch (cat) {
      case 'performance':
        return 'Perf';
      case 'accessibility':
        return 'A11y';
      case 'best-practices':
        return 'Best';
      case 'seo':
        return 'SEO';
      case 'security':
        return 'Sec';
    }
  }
}
