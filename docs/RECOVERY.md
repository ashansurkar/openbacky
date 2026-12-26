# Self-hosted recovery and upgrade

The self-hosted runtime expects SQLite schema 57 and the hosted Worker expects D1 schema 82. Before a recovery or upgrade, verify `SCHEMA_VERSION` in `server/core.ts`, `HOSTED_SCHEMA_VERSION` in `cloudflare/worker.ts`, and the forward migration files for the application version being restored. These source versions do not establish the schema applied to a live deployment.

Run only one self-hosted API process per data directory. Startup checks the process lock, schema version, writable data path, free capacity (16 MiB minimum by default, configurable with `MIN_FREE_BYTES`), and decryptability of saved connector credentials. `/api/health` reports API liveness; `/api/ready` checks database integrity and reports decoder availability and known provider degradation. Provider status reflects recent operations, not a live probe of every bucket.

The self-hosted data lock uses a separate `server-lock.sqlite` connection holding
an exclusive transaction, not the application database. Its OS-held lock releases
after an unclean process/container exit, even when Docker reuses the PID. Never
delete or replace this lock database while any API or backup process is running.
`server.pid` is ownership metadata; modern records are JSON. Every legacy
PID-only record remains fail-closed during upgrade. If an older crashed container
left a stale PID-only record, stop
**every** instance using that volume, verify no owner remains, and remove only
that stale `server.pid` before starting the new image. Do not do this to bypass a
live owner's lock. This change does not alter the application schema version.

## Backup

Stop the API gracefully before taking the snapshot. Keep the same environment when the encryption key is supplied through `CONNECTOR_ENCRYPTION_KEY`.

```sh
bun server/recovery.ts backup /path/to/data /path/to/new-backup
```

The command locks the source against another API process, uses SQLite `VACUUM INTO` to include committed WAL contents, copies local originals, private avatar files and unfinished local upload data, includes the file-based connector key, and writes a SHA-256 integrity manifest. It rejects missing or incorrectly sized local originals, missing or non-contiguous committed upload parts, part bytes that fail their persisted SHA-256 checksums, broken database references, incompatible schemas, and connector credentials or saved share addresses that cannot be decrypted. Part checksums and file checksums use bounded buffers. The destination must be new and outside the source. Protect the backup as carefully as the originals: it contains private files, password hashes, sessions, and possibly the connector encryption key.

Thumbnail caches and preview temporary files are excluded and regenerated. Provider multipart upload state is metadata only: unfinished remote parts still live at the provider and may expire independently. A metadata backup is not a backup of remote originals or object versions. Back up those through the storage provider separately.

Earlier backup implementations omitted `avatars/`. Those snapshots remain restorable, but omitted avatar bytes require a separate copy or profile reupload; the database alone cannot recover them.

When the encryption key is in an environment variable, retain it in your independent secret manager. It is deliberately not exported to the backup directory. Startup and restore use the configured key to verify every saved share address and connector credential.

Self-hosted backups include the album video files and their saved jobs. Restore checks each published MP4 against the size recorded in SQLite.

## Restore and rollback

```sh
bun server/recovery.ts restore /path/to/new-backup /path/to/new-data
DATA_DIR=/path/to/new-data bun server/index.ts
```

Restoration requires a destination that does not exist. It verifies manifest checksums, SQLite integrity and references, schema compatibility, local original completeness, persisted upload-part checksums, and the connector key, then renames a temporary restore directory into place. A manifest that omits a required original is rejected; matching manifest checksums also cannot conceal part bytes that disagree with the database. Test fresh sign-in, local download/checksums, avatars, trash restore, unfinished-upload resume, and a connector read before switching traffic. The automated smoke test starts a real API on current-schema restored metadata and bytes, reauthenticates and resumes a checksummed partial upload to one completed file.

### With Docker

These commands were tested against the release image on 2026-12-02. Use your instance's data volume
name (`docker volume ls`) and the exact image it runs. Backup refuses to run while the app is running.
The commands read the image from the `OPENBACKY_IMAGE` shell variable, so set it first, for example
`OPENBACKY_IMAGE=docker.io/ashishansurkar/openbacky:<the version on the You page>`. Don't `export`
it: Docker Compose would then run that image instead of the release your Compose file runs.

```sh
docker compose stop openbacky
docker volume create openbacky_backup
docker run --rm -u 0 --entrypoint chown -v openbacky_backup:/backup "$OPENBACKY_IMAGE" 1000:1000 /backup
docker run --rm --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true \
  -v <data-volume>:/data -v openbacky_backup:/backup "$OPENBACKY_IMAGE" \
  bun server/recovery.ts backup /data /backup/2026-12-02
docker compose start openbacky
```

Restore needs a destination that does not exist yet, so restore into a `data` folder inside a new volume:

```sh
docker volume create openbacky_restored
docker run --rm -u 0 --entrypoint chown -v openbacky_restored:/restore "$OPENBACKY_IMAGE" 1000:1000 /restore
docker run --rm --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true \
  -v openbacky_backup:/backup:ro -v openbacky_restored:/restore "$OPENBACKY_IMAGE" \
  bun server/recovery.ts restore /backup/2026-12-02 /restore/data
```

Then mount that folder as `/data`. With `docker run` (tested) use
`--mount type=volume,src=openbacky_restored,dst=/data,volume-subpath=data`. The Compose equivalent,
which needs Docker Engine 26+ and Compose 2.23+, is a long-form volume with `volume: {subpath: data}`
and `openbacky_restored` declared `external: true`. Upgrading downloads a new `compose.yaml`, which
mounts the original volume again, so keep a copy of your edited file and make the same change to each
new file before you start it.

The backup does not include `DATA_DIR/auth-secret`. A restored instance creates a new one on first
start; registered passkeys keep working, which was tested by signing in with a passkey after restoring
into a new volume.

Before upgrading, stop the current version and make a full backup. Keep the previous application/container image. To roll back, stop the newer application and restore the pre-upgrade backup into a new directory; start the previous image against that restored directory. Never point an older binary at a database migrated by a newer release. Remote bytes permanently removed after the snapshot cannot be restored by rolling back SQLite; provider version retention/backups are required.

Migration fixtures exercise legacy-to-current SQLite upgrades, preserving ownership, share hashes, upload offsets/provider IDs and later feature records; rerunning migration is covered. Newer unsupported schemas are rejected. Hosted D1 uses the explicit forward files in `cloudflare/migrations/`. Match application/schema versions and validate actual row ownership and references after restoration rather than treating historical schema numbers as current acceptance evidence.

## Upload recovery

All browser uploads, including replacements and empty remote files, use seven-day sessions with quota reservations, SHA-256-checked parts, persisted offsets, idempotent part retries, and idempotent completion. Browser reload recovery requires reselecting the original file; the browser verifies already uploaded parts before sending the remaining bytes. Local parts are flushed before offset commits. Connected storage uses 8 MiB provider multipart parts and does not stage a whole object on local disk. Empty remote files use an idempotent object write and HEAD verification. Expired/discarded sessions are cleaned in the background; failures persist with backoff and a ten-attempt cap and can be retried from System status.

Replacement uploads retain the original until completion. The transaction verifies the original's identity, name, location, and modification time, then replaces it and queues the old bytes for cleanup. If the original changed while the upload was in progress, completion refuses to delete it. Replacements reserve their full new size while the original remains present; temporary capacity for both is required. Existing links and album membership attached to the replaced entry are removed, matching the prior replacement behavior.

Keep an abort-incomplete-multipart lifecycle rule on each bucket. A provider may allocate an upload ID immediately before the process stops, before the ID can be recorded locally; its lifecycle rule is the safety net for that narrow orphan window. Provider completion is recovered with a HEAD request on the session's opaque object key and expected size. The legacy whole-file endpoint remains for API compatibility; the browser uses resumable sessions.

## Trash and background work

Deletion moves an entire subtree to trash and revokes its direct share links. Trash retains bytes and quota usage for `TRASH_RETENTION_DAYS` (default 30, allowed 1–365). Restore keeps hierarchy and does not recreate revoked links. A parent must be restored first, and name conflicts fail atomically. Permanent deletion queues byte cleanup. Failed cloud cleanup backs off and stops after ten attempts; System status or Connectors can retry it. Local cleanup failures are also persisted and retryable. Previews have a persisted, bounded worker queue and are retained with trashed originals until permanent deletion.

Preview jobs that are repeatedly interrupted reach the three-attempt cap on restart and appear as failures in System status. Originals remain available. A user can explicitly retry a preview from its viewer; administrators can retry individual failed files directly from System status. Retries are audited, recheck access, and reject duplicate scheduling while that preview is queued or processing. The viewer reports retry errors instead of implying that every request succeeded. Cleanup totals count the entire queue even when the detail display is capped.

## Browser acceptance

Run `bun run test:browser` after installing the test engines with `bunx playwright install chromium firefox webkit`. Each test creates and removes an isolated temporary API/data directory. The suite covers setup, interrupted upload plus server restart and browser reload, wrong-file rejection, password folder links, revocation through trash, restoration without link revival, activity, cleanup retry, administrator preview retry, and horizontal layout bounds in Chromium, Firefox, WebKit, mobile WebKit emulation, and Chromium with reduced motion. Status feedback remains available without animation. This is not physical Android/iOS or live-cloud qualification.

## Local recovery/upload audit — October 14, 2026

The local audit reproduces and fixes two backup defects: the D1 preparation helper omitted data outside its historical table list, and self-hosted snapshots omitted private avatar files. Regression fixtures use the complete current D1 migration chain, including a future-table fixture, sequence high-water marks, binary/text values, indexes/views/triggers and unfinished upload metadata. Invalid parent references and hierarchy cycles are rejected without publishing output.

Self-hosted tests cover fresh login/avatar download after backup/restore, resumed verified parts, invisible incomplete files, and one completed entry after failed local publication and restart. The synthetic S3 HTTP fixture exercises provider-finalized bytes surviving failed metadata publication, followed by restart, idempotent completion and byte verification. Existing paired hosted tests cover grant/session revocation at completion, replay and finalized-storage recovery.

Validation commands (isolated temporary data and loopback fixtures):

```sh
bun test tests/hosted-recovery.test.ts tests/recovery-integrity.test.ts tests/upload-finish.test.ts tests/upload-retry.test.ts tests/direct-upload.test.ts
bun test tests/core-recovery.test.ts tests/connectors.test.ts tests/hosted-tenancy.test.ts tests/hosted-connector-stream.test.ts tests/migrations.test.ts
bun run check
bun run build
bunx playwright test tests/browser/core.spec.ts --grep 'browser and server interruption resume verified bytes'
```

The focused suites passed 30 unit/recovery checks and 189 integration/migration checks. The browser resume case passed Chromium, Firefox, WebKit, mobile WebKit emulation and reduced-motion Chromium. These results establish local software acceptance; a live current-schema hosted restore, real provider/Queue/Container interruption drills and physical Android/iOS checks remain pending. No deployment, remote migration or real-provider operation was performed in this audit.

## Hosted recovery

Export production D1 into the ignored `backups/` directory. Cloudflare's export can interleave rows before tables they reference, so prepare a dependency-safe restore file before importing it into a new database:

```sh
wrangler d1 export openbacky-production --remote --output backups/hosted-recovery.sql --skip-confirmation
bun scripts/prepare-d1-restore.ts backups/hosted-recovery.sql backups/hosted-recovery.restore.sql
wrangler d1 execute <recovery-database> --remote --file backups/hosted-recovery.restore.sql
```

The preparation step validates the export in an isolated in-memory database, discovers every table and its dependencies, and orders entry parents before children. It preserves all table data and sequence high-water values, then recreates indexes, views and triggers without replaying notification/index side effects. Missing references and cyclic hierarchies/dependencies are rejected before an output file is written. Preservation follows the exported schema rather than a historical table list, including newer sharing, entitlement, notification/push, device and configuration records. It does not redact the export. Both files contain private account data, password/session material, shares, and operational metadata; retain them only in encrypted backup storage and never commit them.

Inventory the configured managed backend, including managed B2 and any R2 fallback objects when `MANAGED_STORAGE_BACKEND=b2`. Copy `managed/<owner-id>/<entry-id>` originals, `openbacky/avatars/<user-id>` profile files, and published `openbacky/album-films/<owner-id>/<asset-id>.mp4` album videos referenced by D1 into isolated private recovery storage using streaming reads/writes; compare restored SHA-256 digests and sizes. Treat `openbacky/previews/` as disposable and regenerate it from restored originals. Classify keys against the active managed-storage allowlist and investigate unrecognized shapes. BYO originals and previews remain the customer's provider-backup responsibility; restored upload metadata cannot recreate multipart parts that have expired at a provider.

Cloudflare can list Worker secret names but cannot export their values. Independently escrow the configuration needed by the restored deployment, including `CONNECTOR_ENCRYPTION_KEY`, `MEDIA_SIGNING_KEY`, `RESEND_API_KEY`, and `SETUP_TOKEN`, with rotation dates and recovery ownership. Restoring the matching connector encryption key also lets owners copy their saved link addresses again. Retaining encrypted push subscriptions/registrations requires matching `PUSH_ENCRYPTION_KEY` and browser-push signing configuration; configured native push needs its FCM service account. Managed B2 needs credentials scoped to recovery storage. See `docs/STAGING.md` and `docs/PRODUCTION.md` for deployment configuration. `PLAY_REVIEW_PASSWORD_SHA256` is optional and can be omitted after Play review. A metadata/storage snapshot is insufficient without matching keys and provider access. Verify readiness, magic-link delivery/redemption, tenant ownership, original/avatar downloads, share revocation, unfinished-upload resume, queue processing and preview regeneration through an isolated recovered Worker. Do not attach a writable recovery application to production storage.

The hosted service replicates managed B2 originals from US East to a private US West bucket. Permanent deletion records must be reconciled before restoring an older metadata snapshot. The operator procedures, coverage and drill results are in `docs/PRODUCTION.md` under “Cross-region recovery of hosted originals”.

### Production drill — September 10, 2026 — durable D1/R2 recovery passed

- Production remained read-only. D1 schema 5 exported successfully. Direct import failed atomically because referenced tables appeared later in Cloudflare's export; the dependency-safe preparation step then restored 125 statements into a temporary Oceania D1 database.
- Production and recovery matched: 2 households, 1 user, 2 entries, 1 file, 16,676,789 file bytes, 1 share, 1 media job, and 5 migrations. Both reported zero orphan users, invalid entry ownership rows, or invalid media-job scopes. The source export passed local SQLite integrity and foreign-key checks. D1's remote API rejected `PRAGMA integrity_check` and `PRAGMA foreign_key_check` with `SQLITE_AUTH`, so remote relationship checks used explicit anti-joins.
- A temporary authenticated Worker streamed 1 managed original (16,676,789 bytes) from production R2 to a private recovery bucket. Source and destination SHA-256 digests matched. No preview objects existed at snapshot time. The recovery Worker initially existed without R2 bindings, received its one-time secret, and only then received production-read/recovery-write bindings.
- All five expected production secret names were present. Secret values were not recoverable from Cloudflare, so restored-Worker authentication, download, and preview smoke tests were not part of this drill. Durable D1/R2 recovery passed; the remaining closeout test requires independent secret escrow and a recovered application deployment.
- Temporary Worker, D1 database, R2 objects, bucket, and one-time drill token were removed after evidence collection. The ignored local SQL export remains the recovery artifact until it is moved to encrypted backup storage or deliberately deleted.

The drill is complete and must not be listed as an unperformed D1/R2 recovery rehearsal. Its schema 5 snapshot is historical. Release closeout still requires a current-schema recovered-application drill using matching secrets and the configured storage backend, followed by readiness, magic-link redemption, original/avatar download, sharing, unfinished-upload resume, queue and preview-regeneration smoke tests through the recovered Worker.
