/**
 * GitHub REST API client for Fresnel OAuth 2.0 sessions:
 * - Fetches authenticated user identity
 * - Lists accessible repositories (including private repos when `repo` scope granted)
 * - Creates a real pull request directly via GitHub Git Data & Pulls APIs
 */

const GITHUB_API = 'https://api.github.com';
const SAFE_SEGMENT_RE = /^[A-Za-z0-9._-]{1,100}$/;
const SAFE_BRANCH_RE = /^[A-Za-z0-9._/-]{1,120}$/;

function githubHeaders(token) {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'User-Agent': 'Fresnel-Audit-App',
    'X-GitHub-Api-Version': '2022-11-28'
  };
}

export function resolveGitHubToken(token = '') {
  return String(token || '').trim();
}

export function resolveGitHubOAuthClientId(clientId = '') {
  return String(clientId || process.env.GITHUB_CLIENT_ID || '').trim();
}

export async function fetchGitHubUser(token) {
  const clean = resolveGitHubToken(token);
  if (!clean) return null;
  const res = await fetch(`${GITHUB_API}/user`, {
    headers: githubHeaders(clean),
    signal: AbortSignal.timeout(8000)
  });
  if (!res.ok) return null;
  const data = await res.json();
  return {
    login: data.login,
    name: data.name || data.login,
    avatarUrl: data.avatar_url || '',
    htmlUrl: data.html_url || ''
  };
}

export async function listUserRepos(token) {
  const clean = resolveGitHubToken(token);
  if (!clean) return [];
  const res = await fetch(
    `${GITHUB_API}/user/repos?sort=updated&per_page=25&affiliation=owner,collaborator,organization_member`,
    {
      headers: githubHeaders(clean),
      signal: AbortSignal.timeout(8000)
    }
  );
  if (!res.ok) return [];
  const items = await res.json();
  if (!Array.isArray(items)) return [];
  return items.map((r) => ({
    fullName: r.full_name,
    url: r.html_url,
    defaultBranch: r.default_branch || 'main',
    private: Boolean(r.private)
  }));
}

export async function createRealGitHubPullRequest({
  token,
  owner,
  repo,
  baseBranch = 'main',
  headBranch,
  title,
  body,
  commits = []
}) {
  const cleanToken = resolveGitHubToken(token);
  if (!cleanToken) {
    throw new Error('GitHub authentication required.');
  }
  if (!SAFE_SEGMENT_RE.test(owner) || !SAFE_SEGMENT_RE.test(repo)) {
    throw new Error('Invalid repository owner or name.');
  }
  const safeBase = SAFE_BRANCH_RE.test(baseBranch) ? baseBranch : 'main';
  const safeHead = SAFE_BRANCH_RE.test(headBranch)
    ? headBranch
    : `fresnel/audit-${Date.now().toString(36)}`;

  const headers = githubHeaders(cleanToken);

  // 1. Resolve base branch ref SHA
  const refRes = await fetch(
    `${GITHUB_API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/ref/heads/${encodeURIComponent(safeBase)}`,
    { headers, signal: AbortSignal.timeout(8000) }
  );
  if (!refRes.ok) {
    const errBody = await refRes.json().catch(() => ({}));
    throw new Error(
      errBody.message ||
        `Unable to read base branch “${safeBase}” on ${owner}/${repo} (check repository access or branch name).`
    );
  }
  const refJson = await refRes.json();
  const baseCommitSha = refJson?.object?.sha;
  if (!baseCommitSha) {
    throw new Error(`Base branch “${safeBase}” did not return a commit SHA.`);
  }

  // 2. Fetch base commit tree SHA
  const commitRes = await fetch(
    `${GITHUB_API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/commits/${baseCommitSha}`,
    { headers, signal: AbortSignal.timeout(8000) }
  );
  if (!commitRes.ok) {
    throw new Error('Failed to fetch base commit metadata from GitHub.');
  }
  const commitJson = await commitRes.json();
  const baseTreeSha = commitJson?.tree?.sha;
  if (!baseTreeSha) {
    throw new Error('Base commit tree SHA missing.');
  }

  // 3. Write structured Fresnel audit patch bundle into `.fresnel/audit-fixes.patch` on a dedicated branch
  const patchLines = commits.map((c, idx) =>
    [
      `# ${idx + 1}. ${c.commitMessage || c.title} (${c.categoryLabel})`,
      `# Files: ${(c.files || []).join(', ')}`,
      c.diff || ''
    ].join('\n')
  );
  const summaryReport = [
    `# Fresnel Audit Pull Request`,
    ``,
    `Base branch: ${safeBase}`,
    `Selected commits: ${commits.length}`,
    ``,
    ...commits.map((c, i) => `${i + 1}. **${c.title}** — \`${c.files.join(', ')}\``),
    ``,
    `Apply locally: \`git apply .fresnel/audit-fixes.patch\``
  ].join('\n');

  const treeRes = await fetch(
    `${GITHUB_API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees`,
    {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        base_tree: baseTreeSha,
        tree: [
          {
            path: '.fresnel/audit-fixes.patch',
            mode: '100644',
            type: 'blob',
            content: patchLines.join('\n\n') || '# Fresnel audit patch\n'
          },
          {
            path: '.fresnel/AUDIT_SUMMARY.md',
            mode: '100644',
            type: 'blob',
            content: summaryReport
          }
        ]
      }),
      signal: AbortSignal.timeout(10000)
    }
  );
  if (!treeRes.ok) {
    const errBody = await treeRes.json().catch(() => ({}));
    throw new Error(errBody.message || 'Unable to create Git tree on target repository (write permission required).');
  }
  const treeJson = await treeRes.json();

  // 4. Create commit on the new tree
  const newCommitRes = await fetch(
    `${GITHUB_API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/commits`,
    {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: title || `chore(fresnel): add ${commits.length} audit remediation patches`,
        tree: treeJson.sha,
        parents: [baseCommitSha]
      }),
      signal: AbortSignal.timeout(8000)
    }
  );
  if (!newCommitRes.ok) {
    throw new Error('Failed to create commit on GitHub.');
  }
  const newCommitJson = await newCommitRes.json();

  // 5. Create branch ref
  const createRefRes = await fetch(
    `${GITHUB_API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/refs`,
    {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ref: `refs/heads/${safeHead}`,
        sha: newCommitJson.sha
      }),
      signal: AbortSignal.timeout(8000)
    }
  );
  if (!createRefRes.ok) {
    const errBody = await createRefRes.json().catch(() => ({}));
    throw new Error(errBody.message || `Failed to create branch “${safeHead}” on GitHub.`);
  }

  // 6. Open Pull Request
  const prRes = await fetch(
    `${GITHUB_API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls`,
    {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: title || `Fresnel Automated Audit (${commits.length} fixes)`,
        body: `${body || ''}\n\n---\nGenerated by **Fresnel** — includes \`.fresnel/audit-fixes.patch\` & \`.fresnel/AUDIT_SUMMARY.md\`.`,
        head: safeHead,
        base: safeBase
      }),
      signal: AbortSignal.timeout(8000)
    }
  );
  if (!prRes.ok) {
    const errBody = await prRes.json().catch(() => ({}));
    throw new Error(errBody.message || 'Failed to open pull request via GitHub API.');
  }
  const prJson = await prRes.json();
  return {
    number: prJson.number,
    htmlUrl: prJson.html_url,
    title: prJson.title,
    headBranch: safeHead,
    baseBranch: safeBase
  };
}
