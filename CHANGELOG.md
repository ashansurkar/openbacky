# Changelog

## 0.3.0 — 2026-12-13

- First stable self-hosted release. It is 0.3.0-rc.2 promoted unchanged: the same application
  code, rebuilt and published as `0.3.0`. Servers on 0.3.0-rc.1 or 0.3.0-rc.2 see it as an
  update. Set `OPENBACKY_VERSION=0.3.0` and redeploy.

## 0.3.0-rc.2 — 2026-12-12

- Show the server version on the You and Account pages, and tell administrators when GitHub has a
  newer release, with a link to its notes. Release images check GitHub twice a day;
  `OPENBACKY_UPDATE_CHECK=0` turns that off, and self-built images never check.
- Choose the release with `OPENBACKY_VERSION` in the Compose file, with or without Dokploy.
  `OPENBACKY_IMAGE` still sets a full image or digest.
- Check that a Docker Hub release matches its GitHub tag file by file (`scripts/verify-release.ts`).

## 0.3.0-rc.1 — self-hosted beta preparation

- Remove a Backblaze key committed to `.env.example` (now rotated). Publish the
  self-hosted source as a history-free archive (`scripts/public-source.ts`) that
  leaves out private tooling, and scan commits and PRs for secrets with gitleaks.
- Correct the self-hosted schema to 41 in the README, release and recovery guides.

- Keep the app and share links out of search results: every page and API
  response sends `X-Robots-Tag: noindex, nofollow`, the shell has a robots meta tag, and
  `/robots.txt` allows crawling so search engines can read that instruction.

- Preserve exact Bun/component source notices and native Sharp README license
  bundles; record source hashes for regenerating the notice collection.
- Confirm the Docker Hub namespace and correct current schema/local-quota
  guidance for the release candidate.

- Package the MIT license, production dependency notices, exact Debian binary and
  source version inventory, FFmpeg build options and Bun revision in the image.
- Require patched Sharp and override older Sharp/devalue/source-map-js resolutions
  found by dependency auditing, and align the hosted media Sharp pin; remaining audit findings still need triage.
- Install only separately locked server dependencies in the API image, preserving
  tested AWS SDK resolutions and browser build notices; verify required runtime
  files, imports, lockfile parity and Sharp during packaging checks.
- Build the static frontend on the builder's native platform and install native
  dependencies for each target architecture.
- Apply available Debian stable updates in minimal API and hosted media runtimes,
  retaining UID 1000 volume compatibility; both architectures pass media and API
  qualification. Remaining unpatched OS findings still require review.
- Align the stale factory deploy rule/test with the current Gitea staging target.
- Restrict the Docker build context to required application source inputs, including
  the separately locked API and hosted media manifests.
- Add a pull-based release Compose file with a required explicit image reference,
  loopback binding, persistent volume and the existing container security settings.
- Refresh self-hosted installation, schema/upgrade, recovery and feature guidance;
  document private security reporting, distribution obligations and release gates.
- Update browser navigation, upload readiness and conditional cache-revalidation
  assertions to match current behavior.
- Enforce current owner connector availability on received media and metadata,
  inherited copy/move destinations and queued transfers, with a final availability
  check before publishing copied/moved metadata.
- Reserve normal batch and direct-copy quota before asynchronous storage work;
  release each durable reservation as its copy becomes visible.
- Record the isolated Playwright WebKit cross-reload Cache Storage limitation and
  keep separate logout cleanup coverage across browser profiles.
- Hold the data-directory lock through a separate SQLite exclusive transaction,
  allowing recovery after SIGKILL/PID reuse while excluding another API or backup.

No release tag, public image or compatibility guarantee is established by this
entry. The release record must identify the final source revision, image digests,
supported platforms, validation results and remaining limitations.
