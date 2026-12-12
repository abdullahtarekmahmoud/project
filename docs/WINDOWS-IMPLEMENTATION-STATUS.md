# Windows implementation status

This document records the first hardening implementation slice on `fresnel-windows-roadmap`.

## Added
- `server/diagnostics.js`: privacy-conscious runtime/system diagnostics (does not serialize environment variables).
- `server/security-scanner.js`: bounded local secret-pattern scan; reports file/line/rule only and redacts values.
- `server/patch-validator.js`: rejects absolute paths, traversal, duplicate paths, and excessive path lists.
- `server/repository-indexer.js`: bounded deterministic file inventory; skips dependency/build/VCS directories and symlinks.
- `server/lighthouse-runner.js`: optional Lighthouse CLI adapter with shell-free process launch, timeout, and basic private-host rejection.
- `server/tests/hardening.test.js`: regression coverage for the modules above.

## Updated
- `package.json`: includes the hardening regression suite in `npm test`.
- `.github/workflows/build-windows.yml`: updates checkout/setup-node/artifact actions and checks the Electron entrypoint.

## Important limitations / remaining release gates
These modules are foundational and are not yet exposed as product UI or API workflows. The Lighthouse runner requires a separately installed Lighthouse CLI and Chrome/Chromium; it is not bundled or automatically downloaded. Its hostname checks are a first-pass guard, not a complete DNS-rebinding/redirect-safe SSRF boundary, so it must not be exposed to untrusted remote callers. The scanner/indexer must only be invoked against an explicitly selected local workspace. Patch path validation must be combined with realpath/symlink checks at apply time.

Still required before calling the release complete:
- Integrate diagnostics, Lighthouse, security, indexing, and patch lifecycle into authenticated, bounded API routes and Angular screens.
- Implement DNS resolution checks on every redirect for live URL probing.
- Add isolated workspace execution and rollback for patch validation; never execute repository scripts on the host.
- Add Windows installer smoke tests on clean Windows 10/11 machines, including upgrade/uninstall and lifecycle tests.
- Run the CI workflow and fix any failures; verify actual installer artifacts.
- Add accessibility, performance comparison, release signing/checksums, and release notes.

No release or production branch has been changed by this work.

## Follow-up hardening pass
- `server/live-url-probe.js`: follows HTTP redirects manually and validates each destination before requesting it.
- Redirect loops and chains beyond five redirects are rejected.
- The live URL guard additionally rejects IPv4 special-purpose/documentation/benchmark/multicast ranges and IPv6 addresses outside global-unicast space.
- Regression tests cover public-to-private redirects, redirect loops, and reserved address ranges.


- Added `DesktopWorkbenchComponent` to the Angular start screen. It exposes the existing local-only APIs for project overview, repository intelligence, security scan, secret scan, file indexing, and runtime diagnostics. It is read-only; patch application/rollback is not included in this workbench.

## Security boundary still requiring work
- DNS is resolved and checked again for each redirect hop, but the current Node fetch transport does not pin the validated DNS answer to the socket. A DNS-rebinding race is therefore not fully eliminated. Do not expose this probe as a general-purpose untrusted URL fetch service until address pinning is implemented and verified.
- The existing Lighthouse CLI adapter launches an external CLI and does not yet provide transport-level DNS pinning or safe redirect control.
- The desktop project APIs exist, but a complete dedicated Angular workbench for all desktop diagnostics/security/indexing/patch lifecycle actions is not yet verified.
- Patch application sandboxing/rollback and real Windows 10/11 install/upgrade/uninstall smoke tests remain release gates.

## Gemini BYOK settings
- Added an AI Settings panel for Google Gemini: enter, test, save, and remove a user's own API key.
- Windows Desktop stores the key encrypted with Electron `safeStorage` in the app user-data directory; the preload bridge exposes only the three key-management operations.
- Browser-only mode uses `sessionStorage` as a non-persistent fallback.
- The key is sent to the local Fresnel API only when testing or starting a live audit; the server keeps it only in the in-memory audit session and does not include it in API responses.
- Gemini connection testing calls `gemini-2.5-flash`; AI audit execution prefers the per-user key, then falls back to configured environment credentials.
- The feature does not yet implement a multi-provider selector; this release adds Google Gemini BYOK only.


## Gemini model discovery and selection

- Added a BYOK model discovery endpoint that retrieves the Gemini models callable by the user's own API key.
- AI Settings can fetch available models and choose separate defaults for coding/repository audits and lightweight Lighthouse analysis.
- Model preferences are stored locally; API keys are not stored by the model discovery endpoint.
- The selected model is sent through the Gemini Interactions API model field. Windows Desktop continues to store the user's key with Electron safeStorage.
- Validation is included in `server/server-enhancements.test.js` and can be run with `npm run test:gemini-models`.
