const SAFE_COMMIT_RE = /^[a-f0-9]{7,40}$/i;

export function buildDesktopInfo({
  version = '0.0.0',
  commit = '',
  buildTime = '',
  platform = process.platform,
  architecture = process.arch,
  nodeVersion = process.versions.node
} = {}) {
  return {
    product: 'Fresnel',
    version: String(version || '0.0.0').slice(0, 32),
    channel: 'desktop',
    platform: String(platform || 'unknown').slice(0, 32),
    architecture: String(architecture || 'unknown').slice(0, 32),
    runtime: { node: String(nodeVersion || 'unknown').slice(0, 32) },
    build: {
      commit: SAFE_COMMIT_RE.test(String(commit)) ? String(commit) : null,
      timestamp: Number.isFinite(Date.parse(buildTime)) ? new Date(buildTime).toISOString() : null
    }
  };
}
