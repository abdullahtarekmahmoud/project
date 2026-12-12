# Fresnel Windows Desktop — Engineering Roadmap

## Scope and compatibility contract

This roadmap targets the **Windows x64 desktop application only** (Electron + local Node.js server + bundled Angular UI). The web-hosted deployment is out of scope for product changes in this roadmap.

The current working baseline is branch `desktop-installer`, commit `468b7aaf08fa1c6ef2f394715fe71e933473c424`. Development is isolated on `fresnel-windows-roadmap`; do not merge to `desktop-installer` or `main` until Windows CI and manual installer smoke tests pass.

### Existing capabilities to preserve

- Angular 19 standalone UI and signal-based `AuditService`.
- Four-pillar static source audit (Performance, Accessibility, Best Practices, SEO), with security findings.
- Live URL probe producing Lighthouse-compatible report data, plus uploaded Lighthouse JSON analysis.
- Demo workflow and sample report.
- GitHub OAuth, repository selection, branch/monorepo scoping.
- Atomic findings/commits, diff review, patch bundle download and direct GitHub PR creation.
- Audit history, before/after comparison, report exports and architecture visualization.
- Electron main process, local loopback server, NSIS installer and existing Windows startup fix.

**Important product truth:** the current README describes a static code audit, while the code also has a live URL probe and LHR JSON analysis. Keep these as separate evidence sources; never present a static estimate as a measured Lighthouse score.

## Architecture guardrails

1. Electron renderer stays sandboxed: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.
2. Bind the local HTTP server to `127.0.0.1` only. Do not expose the desktop API on the LAN.
3. Keep OAuth access tokens server-side; never place secrets in renderer storage, logs, reports, or crash dialogs.
4. Validate every live URL after DNS resolution and on redirects to prevent SSRF and DNS-rebinding bypasses.
5. Treat repository source, agent output, generated patches, and package scripts as untrusted input.
6. Run builds/tests for a proposed fix in a disposable, restricted workspace with time, memory, process, and network limits. Do not execute untrusted repository scripts on the user's host.
7. Preserve current API contracts and data model fields; introduce additive, versioned changes.
8. A human must approve each patch and PR. Never auto-merge.
9. Store desktop settings/history in an app-specific user-data directory; provide export and clear-history controls.
10. Keep demo mode deterministic and fully usable without GitHub credentials or network access.

## Delivery plan

### Phase 0 — Baseline and release safety (first)
- Record the current feature/API inventory and preserve a regression fixture for demo and live workflows.
- Add a repeatable Windows validation script: clean install, Angular build, Node tests, package NSIS x64 installer.
- Verify Electron starts the server, polls readiness, opens the renderer, handles second launch/close, and shuts down cleanly.
- Add release metadata (version, commit, build timestamp) to About/diagnostics.
- Add structured rotating logs with secret redaction and a user-visible diagnostics export.

**Acceptance:** existing demo, static audit, LHR import/probe, patch download, and PR workflow pass smoke tests; installer installs, launches, upgrades, and uninstalls on clean Windows 10/11 x64.

### Phase 1 — Evidence-backed Lighthouse workflow
- Make the distinction explicit in UI: Static Findings, Live URL Probe, and Imported Lighthouse Report.
- Integrate a locally managed Lighthouse/Chrome runner only after defining its licensing, download/update, and offline behavior.
- Capture the raw LHR JSON, Lighthouse version, Chrome version, URL, timestamp, environment, and audit settings.
- Compare measured before/after runs under the same conditions; show score deltas and Core Web Vitals without implying guarantees.
- Keep the existing external URL probe as a separate option and retain SSRF protections.

**Acceptance:** every displayed score links to its source report; static findings never masquerade as measured scores; repeat runs are reproducible within documented variance.

### Phase 2 — Safe AI fix verification
- Add a fix lifecycle: Proposed → Reviewed → Applied in isolated workspace → Validated → Ready for PR / Rejected.
- Generate minimal patches and show exact file diffs plus rationale, confidence, and expected impact.
- Validate patch paths, reject traversal/symlink escapes, cap patch size, and verify clean base revision before apply.
- Run allowlisted checks (format/lint/typecheck/tests/build) in a disposable workspace with network disabled by default.
- Compare test/build results before and after; automatically reject regressions and retain rollback.
- Require explicit user approval before writing to GitHub or opening a PR.

**Acceptance:** malformed or escaping patches are rejected; a failing validation cannot be labelled verified; original working tree remains unchanged on failure.

### Phase 3 — Security Center
- Add dependency vulnerability reporting from lockfiles and package manifests, with source and advisory timestamps.
- Add secret detection that reports file/line context but redacts secret values.
- Expand static checks for unsafe DOM sinks, insecure configuration, auth/session mistakes, and risky dependency usage.
- Add SARIF export and severity/confidence filters.
- Clearly distinguish confirmed findings from heuristic warnings.

**Acceptance:** fixture-based tests cover true positives, false positives, redaction, and severity; no secret value appears in logs or exports.

### Phase 4 — Repository Intelligence
- Build a bounded repository index (file tree, manifests, routes, imports, component relationships).
- Add language/framework detection and monorepo workspace discovery.
- Use incremental indexing keyed by commit SHA and invalidate affected files only.
- Add dependency/architecture graph navigation and explain cross-file impact for proposed fixes.
- Enforce file count, file size, binary exclusion, and secret redaction limits.

**Acceptance:** indexing is cancellable, bounded, deterministic, and does not upload repository content except through the configured agent workflow with clear user consent.

### Phase 5 — Desktop operations and GitHub workflow
- Add local folder selection with explicit read-only/working-copy modes.
- Add branch/commit preflight and stale-base detection before patch or PR creation.
- Add PR preview, changed-file summary, validation status, and user confirmation.
- Improve GitHub rate-limit, permission, and network error handling.
- Add exportable audit bundles (JSON/Markdown/SARIF/patch) and history retention controls.

**Acceptance:** no write operation occurs without confirmation; stale branch state is detected; exports are reproducible and secrets are excluded.

### Phase 6 — Product polish and release
- Add first-run setup, API key/provider configuration, model/cost controls, and offline demo.
- Add accessibility and keyboard-navigation pass for the desktop UI.
- Add crash recovery, safe updates, code signing, installer checksum, and release notes.
- Add telemetry only as opt-in, privacy-preserving, and documented.
- Publish support bundle instructions and a Windows compatibility matrix.

**Acceptance:** signed release artifact, checksum, upgrade path, uninstall cleanup, and documented privacy/security behavior.

## First implementation slice

The first code slice should be Phase 0 only: automated regression tests and Windows packaging checks. Do not add broad new UI or an execution sandbox until the current workflows are covered by tests. This minimizes risk to the working installer and makes later features measurable.

## Release gates

A release is blocked if any of the following is true:
- Existing demo/static/LHR/patch/PR workflows regress.
- Windows installer build or clean-machine smoke test fails.
- Renderer gains Node integration or local server binds beyond loopback.
- A patch can escape the workspace or run untrusted scripts on the host.
- Secrets appear in logs, exports, renderer storage, or error dialogs.
- A result is described as verified without passing the configured checks.
