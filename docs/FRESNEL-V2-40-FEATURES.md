# Fresnel V2 — 40 Capability Delivery Plan

## Release commitment

Fresnel V2 is one product release containing the 40 capabilities below. Work may be delivered in internal engineering batches, but the release is considered complete only when all capabilities have working implementations, UI entry points where appropriate, tests, documentation, and Windows packaging validation.

Existing Fresnel workflows must remain compatible: Gemini and external LLM providers, static source audit, live URL probe, imported Lighthouse reports, regression testing, repository indexing, architecture view, patch review, patch export, GitHub PR creation, audit history, and Windows desktop packaging.

## Capability status contract

- available: implemented end-to-end and verified by tests.
- partial: a foundation or related workflow exists, but the complete capability is not delivered.
- planned: implementation remains outstanding.

The API endpoint GET /api/features exposes the live capability registry. Do not promote a status to available until acceptance tests demonstrate the complete workflow.

## The 40 capabilities

| # | Capability | Area | Initial status |
|---:|---|---|---|
| 1 | Multi-Agent System | AI Intelligence | planned |
| 2 | AI Code Reviewer | AI Intelligence | partial |
| 3 | Automatic Bug Detection | AI Intelligence | partial |
| 4 | AI Fix Generator | AI Intelligence | partial |
| 5 | AI Code Refactoring | AI Intelligence | planned |
| 6 | Multi-LLM Comparison | AI Intelligence | planned |
| 7 | Primary + Fallback AI | AI Intelligence | partial |
| 8 | AI Confidence Score | AI Intelligence | planned |
| 9 | Automated Unit Testing | Testing | partial |
| 10 | Integration Testing | Testing | planned |
| 11 | End-to-End Testing | Testing | planned |
| 12 | Visual Regression Testing | Testing | planned |
| 13 | API Testing | Testing | planned |
| 14 | Cross-Browser Testing | Testing | planned |
| 15 | Test Coverage Analysis | Testing | planned |
| 16 | Automatic Test Repair | Testing | planned |
| 17 | Security Audit | Security | partial |
| 18 | Dependency Vulnerability Scanner | Security | planned |
| 19 | OWASP Security Checks | Security | planned |
| 20 | Memory Leak Detection | Security & Runtime | planned |
| 21 | Bundle Analyzer | Performance | planned |
| 22 | Core Web Vitals Monitoring | Performance | partial |
| 23 | Load Testing | Performance | planned |
| 24 | Performance History | Performance | partial |
| 25 | Project Dashboard | Project Management | partial |
| 26 | Historical Audit Reports | Project Management | partial |
| 27 | GitHub Pull Request Review | DevOps | partial |
| 28 | CI/CD Integration | DevOps | planned |
| 29 | Automatic Issue Creation | DevOps | planned |
| 30 | PDF / HTML Reports | Reporting | partial |
| 31 | Team Collaboration | Project Management | planned |
| 32 | Scheduled Audits | Project Management | planned |
| 33 | AI Architecture Analyzer | Code Intelligence | partial |
| 34 | Technical Debt Analyzer | Code Intelligence | planned |
| 35 | Dead Code Detection | Code Intelligence | planned |
| 36 | Database Performance Audit | Code Intelligence | planned |
| 37 | Environment Compatibility | DevOps | planned |
| 38 | Docker Audit | DevOps | planned |
| 39 | Cloud Readiness Audit | DevOps | planned |
| 40 | Automatic Documentation Generator | Code Intelligence | planned |

## Engineering batches within the single V2 release

1. Foundation and release safety: capability registry, API contracts, test fixtures, diagnostics, feature status tracking, Windows build gate.
2. AI intelligence: multi-agent orchestration, multi-model comparison, primary/fallback routing, code review, bug detection, fix/refactor proposals, confidence and provenance.
3. Testing: unit/integration/API/E2E, visual regression, browser matrix, coverage, safe test repair.
4. Security and performance: dependency/advisory scanning, OWASP checks, secret-safe reporting, runtime/memory checks, bundle analysis, Core Web Vitals, load testing, trend history.
5. Project and DevOps workflows: project dashboard, durable audit history, PR review, CI/CD, issue creation, scheduled runs, collaboration, exports.
6. Code intelligence and delivery: architecture, technical debt, dead code, database checks, environment/Docker/cloud readiness, documentation generation, final Windows installer verification.

## Non-negotiable safety requirements

- Never run untrusted repository scripts on the host. Use a disposable, resource-limited workspace; network disabled by default.
- Never apply a patch, create an issue, or open/update a PR without explicit user approval.
- Never auto-merge.
- Keep API keys and OAuth tokens out of renderer storage, logs, reports, and diagnostics.
- Keep local desktop APIs bound to loopback and retain SSRF/DNS-rebinding protections for URL probes.
- Distinguish measured Lighthouse results from static estimates and heuristic findings.
- Preserve deterministic offline demo mode.
- Add tests for positive and negative cases, permissions, malformed inputs, timeouts, cancellation, and secret redaction.
- Windows x64 installer, upgrade, launch, and uninstall checks are release gates.

## Current implementation slice

The first V2 foundation slice adds:
- A centralized, evidence-based 40-capability registry.
- GET /api/features for UI and diagnostics to read release progress.
- A test that asserts the registry has exactly 40 unique, numbered entries and valid states.

This foundation does not mean all 40 features are implemented yet. The registry must be updated as each feature is completed and verified.