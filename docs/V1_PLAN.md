# openBacky V1 — remaining work

Updated 2026-10-14. This file tracks pending V1 implementation, acceptance and release work. Implementation history is recorded in [PROJECT_STATE.md](PROJECT_STATE.md).

Priority runs from highest to lowest, based on customer impact and the cost of data, access or reliability failures. Final acceptance and release gates must use the candidate containing the changes they verify.

## 1. Provider and recovery qualification

- [ ] Run an isolated live hosted restore of a release-candidate current-schema snapshot with matching recovery materials; verify readiness, magic-link authentication, original/avatar downloads, sharing, unfinished-upload resume, queue processing and preview regeneration. See [RECOVERY.md](RECOVERY.md).
- [ ] Exercise remaining live Worker, browser-upload and media-job interruption/restart paths, preserving confirmed offsets, idempotent completion, quota accounting and invisible incomplete files.
- [ ] Qualify current-feature direct uploads, derivatives and cross-provider save-copy behavior, including changes introduced since earlier B2 acceptance.
- [ ] Finish the live managed R2, AWS S3 and generic S3-compatible provider matrix before enabling unqualified providers: CORS, multipart completion/abort, credential rotation, outages, ownership, versioned deletion and cleanup.

## 2. Limits and concurrency acceptance

- [ ] Complete permission-revocation and destination/source-version race coverage. For every offered save-copy destination, verify quota, retry, cancellation, removed-connector and cross-provider isolation behavior.
- [ ] Exercise concurrent quota reservations, uploads, copies and transfers; verify retries do not double-count and failed/cancelled work releases reservations.
- [ ] Prove that lowering limits preserves existing content, permissions, export/cleanup access and promised retention while blocking only new over-limit operations with actionable feedback.
- [ ] Complete entitlement enforcement, safe-default and auditable-override acceptance, including durable usage units, counting scope and reset rules.

## 3. Operator and release gates

- [ ] Run an independent security review of authentication, authorization/IDOR, CSRF, share capabilities, path/origin handling, SSRF, storage credentials, upload limits, media decoders, dependencies and denial of service; resolve release-blocking findings.
- [ ] Operator: complete physical Android/iOS acceptance using [V1_DEVICE_CHECKLIST.md](V1_DEVICE_CHECKLIST.md), including long uploads/resume, gestures, updates, offline/reconnect, revoked access, accessibility and logout cleanup.
- [ ] Finalize the supported deployment matrix, threat model, installation/proxy guidance, upgrade/backup/restore and hosted storage-ownership guides, security-reporting policy, changelog and limitations.
- [ ] Complete the release-candidate period with no schema or permission changes except fixes; require clean migrations, successful current-schema restore/acceptance and no known high-severity findings before tagging V1.

## 4. Final automated test matrix

- [ ] Complete the release-candidate API/policy, SQLite/D1 migration and browser matrix across both runtimes, including cross-household, removed-access, disabled-account and deleted-target boundaries.
- [ ] Finish Chromium, Firefox, WebKit, mobile WebKit and reduced-motion flows for setup, members, storage, uploads/resume, file operations, trash, albums, sharing/contributions, search, tags/reactions, inbox and PWA recovery. Resolve the WebKit offline-reload acceptance gap.
- [ ] Build and run self-hosted amd64/arm64 Docker images and qualify the hosted Worker/media-container combination for fresh provisioning, supported upgrades, decoder availability and interrupted uploads/jobs.

## 5. Live sharing and browser push acceptance

- [ ] Repeat the fixed folder-guest completion replay and deleted/restored contribution-preview regressions on the final staging candidate.
- [ ] Finish uncovered sharing cases in both runtimes, including password links, expiry, bulk export, guest verification/delivery, role changes and revocation during upload.
- [ ] Test actual browser/PWA push delivery, permission denial, delivery failure/retry, revoked access, privacy and inbox navigation on supported devices.

## 6. Local work rollout

- [ ] Ship the Library adjacent-prefetch and preview-reopening enhancement from `agent/preview-navigation-1012d` through the task PR workflow, then qualify it live on staging.

## 7. Performance qualification

- [ ] Release the bulk matching/caches candidate from `agent/bulk-match-1108a` with D1 0058 and Room 7, then measure cold and unchanged scans against the deployed bulk endpoint. Verify legacy fallback, changed source/remote revisions, cancellation and account changes on the phone. Current phone timing uses the older hosted API and cannot qualify cloud bulk speed.

- [ ] Release and physically qualify background incremental device matching from `agent/background-match-1108a`: permission-grant kickoff with automatic uploads off, screen closure/process death/reboot recovery, saved Wi-Fi preference, source edits and remote removals. Local Room 6/API/browser coverage is recorded in PROJECT_STATE; new matching APIs and APK must be present in the same candidate.

- [ ] Measure representative end-to-end Library page loads in self-hosted and hosted runtimes, including client display/decode timing.
- [ ] Record post-change upload/preview/cache comparisons and complete shared-preview benchmarks for owner, public, guest and recipient access.

## 8. Media completion

- [ ] Complete deployed decoder parity and format/error fixtures, including malformed, oversized, unsupported and animated media.
- [ ] Complete real two-pointer zoom, swipe/pan arbitration, EXIF orientation and upload-batch priority acceptance for the current thumbnail-first viewer approach.
- [ ] Bound concurrent preview requests for visible grids.
- [ ] Resolve compact candidate/cover presentation against the current design; Album covers still use 4:3 frames.

The album video worktree implements private, FFmpeg-rendered MP4s from eligible album photos, an automatic cut from the owner’s and members’ favourites and additional individually named cuts. Production device and hosted load qualification remain open. Highlights now play as photo stories and MP4s are made on demand. See [album highlights and videos](MEDIA_AND_USERS.md#album-highlights-and-videos).

## 9. Cache administration

- [ ] Add provider-aware derivative-cache usage reporting and configurable budgets.
- [ ] Add safe derivative clearing and full metadata/preview rebuild controls, preserving originals, authorization, storage isolation and retryable progress in both runtimes.
