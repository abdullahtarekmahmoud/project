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
