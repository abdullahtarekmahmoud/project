export type LighthouseCategory =
  | 'all'
  | 'performance'
  | 'accessibility'
  | 'best-practices'
  | 'seo'
  | 'security';

export type AuditMode = 'live' | 'demo';
export type AuditRunPhase = 'static' | 'lhr';
export type AuditStrictness = 'balanced' | 'strict';

export type FlowStep = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export type AiProviderId = 'gemini' | 'openai' | 'grok' | 'anthropic' | 'deepseek';

export interface AiProviderModelOption {
  id: string;
  label: string;
}

export interface AiProviderDefinition {
  id: AiProviderId;
  name: string;
  models: AiProviderModelOption[];
}

export interface AiProviderConfig {
  id: AiProviderId;
  name: string;
  models: AiProviderModelOption[];
  model: string;
  hasKey: boolean;
  keyPreview: string | null;
  activated: boolean;
}

export interface AiSettingsState {
  activeProvider: AiProviderId | null;
  providers: AiProviderConfig[];
}

export interface FresnelLore {
  name: string;
  pronunciation: string;
  origin: string;
  quote: string;
  explanation: string;
}

export interface RepoMetadata {
  owner: string;
  repo: string;
  fullName: string;
  url: string;
  isDemo?: boolean;
}

export interface AuditCommit {
  id: string;
  sha: string;
  fullSha: string;
  category: Exclude<LighthouseCategory, 'all'>;
  categoryLabel: string;
  securityContext?: string;
  securityPattern?: string;
  ruleId: string;
  ruleTitle?: string;
  impact?: string;
  lhrAuditTitle?: string;
  lhrDisplayValue?: string;
  lhrTargetSelector?: string;
  lhrAreaImproved?: string;
  title: string;
  commitMessage: string;
  summary: string;
  files: string[];
  additions: number;
  deletions: number;
  author: string;
  date: string;
  body: string;
  diff: string;
}

export interface TelemetryStep {
  index: number;
  phase: string;
  category: string;
  headline: string;
  narrative: string;
  commitId?: string | null;
  sha?: string;
  ruleId?: string;
}

export interface CategoryImprovedItem {
  id: string;
  label: string;
  focus?: string;
  improved: boolean;
  commitsCount: number;
  rules?: string[];
}

export interface AuditSession {
  id: string;
  interactionId: string;
  mode: AuditMode;
  runPhase: AuditRunPhase;
  categoriesImproved?: CategoryImprovedItem[];
  lhrMeta?: {
    lighthouseVersion: string;
    requestedUrl: string;
    fetchTime: string;
  } | null;
  status: 'in_progress' | 'completed';
  progressPercent: number;
  repo: RepoMetadata;
  branch: string;
  monorepoPath?: string;
  liveUrl?: string;
  strictness?: AuditStrictness;
  ignorePaths?: string[];
  categories: string[];
  currentStep: TelemetryStep;
  steps: TelemetryStep[];
  totalSteps: number;
  commits: AuditCommit[];
  totalCommits: number;
  pr: PullRequestResult | null;
}

export interface PatchBundle {
  filename: string;
  selectedCount: number;
  patchContent: string;
  downloadUrl: string;
  instructions: {
    cloneCmd: string;
    branchCmd: string;
    applyAmCmd: string;
    applyDiffCmd: string;
    verifyCmd: string;
    pushCmd: string;
  };
}

export interface PullRequestResult {
  number: number;
  mode: AuditMode;
  runPhase?: AuditRunPhase;
  title: string;
  body?: string;
  url: string;
  compareUrl?: string;
  directPrUrl?: string;
  createdViaGitHubApi?: boolean;
  repoUrl: string;
  repoFullName: string;
  baseBranch: string;
  headBranch: string;
  patchFilename?: string;
  patchDownloadUrl?: string;
  terminalCommand?: string;
  shortTerminalCommand?: string;
  createdAt: string;
  selectedCommits: AuditCommit[];
  totalAdditions: number;
  totalDeletions: number;
  filesTouched: string[];
}

export interface GitHubUserSummary {
  login: string;
  name?: string;
  avatarUrl?: string;
  htmlUrl?: string;
}

export interface GitHubAuthStatus {
  configured: boolean;
  connected: boolean;
  user: GitHubUserSummary | null;
  callbackUrl?: string;
}

export interface GitHubRepoSummary {
  fullName: string;
  url: string;
  defaultBranch: string;
  private: boolean;
}

export interface VitalMetricItem {
  id: 'LCP' | 'CLS' | 'INP';
  label: string;
  unit: string;
  baseline: string;
  projected: string;
  savedDisplay: string;
  improved: boolean;
}

export interface AuditComparisonDelta {
  id: string;
  label: string;
  baseline: number;
  current: number;
  delta: number;
}

export interface AuditComparisonSummary {
  baselineLabel: string;
  resolvedCount: number;
  unchangedCount: number;
  newCount: number;
  resolvedTitles: string[];
  newTitles: string[];
  categoryDeltas: AuditComparisonDelta[];
}
