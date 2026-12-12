# openBacky

A self-hosted personal file manager. SvelteKit static PWA, a Bun API, SQLite metadata, local disk by default, and optional Backblaze B2 / Amazon S3 / S3-compatible connections. PostgreSQL and cloud accounts are not required for local storage.

**Self-hosted release 0.3.0.** Images for linux/amd64 and linux/arm64 are published on Docker Hub as `ashishansurkar/openbacky:0.3.0`, with the matching source and Compose file on GitHub. See the [release checklist](docs/SELF_HOSTED_RELEASE.md), [changelog](CHANGELOG.md) and [security policy](SECURITY.md).

## Run with a published Docker image

When a release is published, download its `compose.release.yaml` as
`compose.yaml`. Set `OPENBACKY_VERSION` to that release (for example `0.3.0`); to upgrade or
go back, change it and redeploy. `OPENBACKY_IMAGE` instead sets the full image tag or digest, and
the 0.3.0-rc.1 Compose file requires it. Published release images check GitHub twice a day and show
administrators a notice when a newer release exists; `OPENBACKY_UPDATE_CHECK=0` turns that off. Set `SETUP_TOKEN` to a random value of at least
24 characters (for example `openssl rand -base64 32`); you type it once to create the owner
account. Then run:

```sh
docker compose pull
docker compose up -d
```

Docker Hub repository `ashishansurkar/openbacky` is selected for public images;
use only tags and digests identified in a completed release. Keep explicit version tags
so an update is deliberate. Do not use a development image with important data.

## Build with Docker from source

From a reviewed source checkout:


```sh
SETUP_TOKEN="$(openssl rand -base64 32)" docker compose up -d --build
```

Open **http://localhost:8080**, enter your `SETUP_TOKEN` as the setup key, and create your owner account with a password of at least 12 characters. openBacky never generates a setup key: until `SETUP_TOKEN` is set to at least 24 characters, owner setup is refused. It is ignored once the owner exists, so you can remove it afterwards. An email address is your username; no email service or verification is involved.

The supplied Compose file binds to loopback. It uses a persistent named volume for the database and files, runs as an unprivileged user, and makes the container filesystem read-only except for data and temporary storage. Never run `docker compose down -v` unless you intend to erase all data.

The image builds the static frontend on the builder's native platform and installs
only server dependencies for the target platform, using `server/package.json`
and `server/bun.lock`. Local development continues to use the root manifest and
lockfile. Both API and hosted media runtimes apply available Debian stable updates
during a fresh build; release images still require scanning and qualification.

## Run without Docker

Requires **Bun 1.4** or newer. Install `ffmpeg` with the `zscale` and `tonemap` filters (on macOS, `brew install ffmpeg-full` and add its `bin` directory to `PATH`), Poppler (`pdftoppm`) for video and PDF previews, and ExifTool (`exiftool`) plus LibRaw (`raw-identify` and `dcraw_emu`, from `libraw-bin` or `brew install libraw`) for camera RAW previews; the Docker image includes all of them. The API uses Bun's built-in SQLite driver and the AWS SDK for optional cloud storage.

```sh
bun install --frozen-lockfile
bun run build
bun run start
```

Start it with `SETUP_TOKEN` set (at least 24 characters) and open http://localhost:8080. Set `HOST=127.0.0.1` for a local-only source install. Use only a release explicitly documented as containing a prebuilt frontend; ordinary source archives require `bun run build`.

## Upgrade and rollback

Stop the old instance and take a verified backup of its entire data directory
before replacing the application or image. Retain the same volume and encryption
key, then start one process. Current self-hosted SQLite schema is **48**. Forward
migrations run at startup. Never run an older application against a migrated
volume. Rollback requires both the older image and the complete pre-upgrade
snapshot. See [recovery and upgrade](docs/RECOVERY.md).

## Connect cloud storage

Open **Storage**, choose a provider, enter a restricted key, select an existing private bucket, and finish the read/write/delete check. The connection becomes available in the Library storage picker. Local disk remains the initial/default location.

Each connection gets a unique subfolder under your chosen prefix. This release manages new openBacky uploads; it does not import existing bucket contents or create buckets. See [the connector guide](docs/CONNECTORS.md) for setup, permissions, cleanup, encryption keys, and deployment details. See [project state](docs/PROJECT_STATE.md) for the implemented scope and [the v1 plan](docs/V1_PLAN.md) for the recovered future roadmap and release gates.

## Development

Start the Bun API in watch mode and Vite with frontend HMR using one command:

```sh
bun dev
```

Open http://localhost:5174. Its `/api` proxy connects to the watched API on port 8081, so development can run alongside the Docker Compose app on port 8080. To use another API port, run `DEV_API_PORT=8090 bun dev`; both the API and Vite proxy will use it. Leave `PUBLIC_ORIGIN` unset during this local development flow, or set it to `http://localhost:5174`. The API accepts the original host forwarded by the proxy.

You can still run `bun run dev:api` or `bun run dev:web` separately when debugging one process.

```sh
bun run check
bun run build
bun test
```

Open an owned JPEG or PNG in Library and select the pencil to edit it. **Save** changes the photo for everyone who sees it while keeping the original file, which **More → Revert to original** restores; **Save as a copy** adds a separate photo instead. **More → Make a card** turns a photo you may download into a birthday card, invitation or thank-you card and saves it as a new photo in the album or your Photos.

For the standalone photo editor, run `bun run editor:dev`. Open a local JPEG or PNG, drag and resize a crop, rotate, flip or straighten the horizon, try adjustable filters or correct light and colour, then download a new copy. See the [editor interaction study](docs/PHOTO_EDITOR_INTERACTIONS.md) for the researched behaviours and staged integration plan. The editor runs entirely in the browser. `bun run editor:build` writes its static build to `.preview/editor/`.

For layout review without a database, API or login, use `bun run preview:build`
and open `.preview/index.html`. `bun run preview:watch` rebuilds that standalone
sample app after frontend changes. See [Static visual preview](docs/VISUAL_PREVIEW.md).

## Included behavior

- Administrator/member accounts with separate spaces, temporary-password changes
  and administrator-managed storage assignments. There is no public self-hosted signup.
- Library Media, Documents and All files views, folders, structured search,
  favourites, private tags, albums, reactions, Inbox and activity.
- Streamed resumable uploads with durable checked offsets, original-file
  reselection after reload, idempotent completion and invisible incomplete files.
- Album highlights as photo stories from everyone's favourites, shared with album members, plus on-demand MP4 videos from favourites or a custom photo order. [Highlights and videos guide](docs/MEDIA_AND_USERS.md#album-highlights-and-videos)
- Original downloads and byte ranges; asynchronous image, video-poster and PDF
  previews. Library images use 420px derivatives; current photo viewers fit within
  1440px. See [media and users](docs/MEDIA_AND_USERS.md).
- Public file/folder and album links, optional passwords, recipient access,
  download controls and revocation. A downloaded copy cannot be revoked.
- Trash and restore, followed by explicit permanent deletion or retention cleanup.
  Revoked links stay revoked after restoring an item.
- Private disposable thumbnail caching with fresh server authorization before reuse,
  logout cleanup and bounded session metadata. Originals are not an offline backup.

## Supported scope and limits

Use one API process per data directory. Multiple replicas/shared SQLite volumes
are unsupported. Keep enough disk for originals, unfinished uploads, derivatives
and backups; logical quota does not measure physical free space.

Local disk is the first supported storage target. S3-compatible connectors are implemented and
covered by a versioned local fixture; advertise AWS/B2 or another provider as
qualified only after the final candidate passes live-provider acceptance. Never
use a public bucket. Existing bucket contents are not imported automatically.

Adaptive HLS encoding is opt-in and off by default. Normal playback uses the
original through an authorized route. Browser/PWA support does not guarantee
background mobile uploads, offline reload, push delivery or physical-device
backup acceptance. Self-hosted native collaboration push is unavailable without
an approved relay. See [known browser limitations](docs/SELF_HOSTED_RELEASE.md#known-browser-limitations).

There is no built-in email password reset, antivirus scanning, end-to-end
original encryption, content indexing or automatic off-site backup. Protect your
server and storage, use HTTPS for remote access, and test your own backups.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `HOST` | `0.0.0.0` | API listening interface |
| `PORT` | `8080` | API port |
| `DATA_DIR` | `./data` | SQLite database, blobs, and initial setup key |
| `PUBLIC_ORIGIN` | derived from request host over HTTP | Exact external origin, without a trailing slash; set explicitly for production |
| `MAX_UPLOAD_BYTES` | `10737418240` | 10 GiB maximum per file |
| `STORAGE_QUOTA_BYTES` | `107374182400` | 100 GiB logical file quota |
| `STORAGE_ENDPOINT_ALLOWLIST` | empty | Exact private endpoint origins allowed for self-hosted S3-compatible storage |
| `CONNECTOR_ENCRYPTION_KEY` | generated in `DATA_DIR/connector-key` | Optional 32-byte encryption key encoded as 64 hex characters |
| `BETTER_AUTH_SECRET` | generated in `DATA_DIR/auth-secret` | Optional 32–1024 character passkey secret; passkeys also need an HTTPS `PUBLIC_ORIGIN` or `http://localhost` |
| `MAX_PREVIEW_BYTES` | `536870912` | Maximum source size processed for previews |
| `THUMBNAIL_CACHE_BYTES` | `536870912` | Disposable WebP cache budget |
| `VIDEO_CACHE_BYTES` | `2147483648` | Adaptive video cache budget |
| `MAX_HOUSEHOLD_MEMBERS` | `25` | Maximum accounts in the instance |
| `MAX_CONNECTORS` | `5` | Maximum storage connections |
| `MAX_PRIVATE_SHARES` | `1000` | Maximum private (recipient) shares |
| `OPENBACKY_TRACE_MEDIA` | unset | Set to `1` to emit privacy-safe JSON timings for preview queue and processing stages |
| `OPENBACKY_UPDATE_CHECK` | on for published release images, off for source checkouts and self-built images | `0` stops the twice-daily GitHub latest-release check; `1` runs it anywhere |
| `OPENBACKY_RELEASES_URL` | the openBacky GitHub latest-release API | Latest-release address in GitHub's format, for a fork; `https` only (plain `http` only on loopback) |
| `OPENBACKY_ADAPTIVE_VIDEO` | unset (off) | Set to `1` to prepare HLS playback on request; otherwise play the authorized original without starting the video encoder. Set this Worker variable in `wrangler.jsonc` for hosted deployments. |
| `MIN_FREE_BYTES` | `16777216` | Minimum free bytes required at startup |
| `TRASH_RETENTION_DAYS` | `30` | Trash retention, 1–365 days |
| `SETUP_TOKEN` | none | Required to create the owner account: at least 24 characters. Never generated; ignored once the owner exists |

Copy `.env.example` to `.env` to configure Docker Compose or a local Bun process. Bun automatically loads `.env` when the API starts.

Adaptive video is off by default. Set `OPENBACKY_ADAPTIVE_VIDEO=1` only after
qualifying CPU, memory, disk and the formats you intend to support. Hosted Worker
settings and deployment are separate and documented privately (`docs/PRODUCTION.md`).

Quota is a logical allowance for managed local storage, **not** a measurement of disk free space or total bucket usage. Connected storage is tracked separately and is not charged against the local-storage quota. Leave room for the database, uploads, and backups. Out-of-space writes fail and remain invisible to users.

## Put it on your server

1. Set `PUBLIC_ORIGIN=https://files.example.com` in `.env`.
2. Put a TLS reverse proxy in front of port 8080. Keep the app port private.
3. Preserve the external `Host` header. Set proxy upload-size and request-timeout limits to match your desired file size; disable request buffering for large uploads where supported.
4. Restart after changing configuration: `docker compose up -d`.
5. Finish owner setup before distributing the address.

For a host-installed Caddy proxy, an example is included in `Caddyfile.example`. For Dokploy, use its generated HTTPS route to container port 8080 and set `PUBLIC_ORIGIN` to that route's origin. Dokploy's container networking differs from host-installed Caddy: configure routing in Dokploy rather than copying the localhost upstream verbatim.

HTTPS makes the session cookie Secure. The application enforces a custom request header and origin checks on mutations, uses SameSite=Strict sessions, hashes share/session tokens for lookup, encrypts saved share addresses for their owners, rate-limits authentication, and prevents folder cycles and user-controlled disk paths. These measures do not replace a deployment security review. Anyone holding a share link can download its file until expiry or revocation; previously downloaded copies cannot be revoked.

## Backup and restore

Back up the **whole data directory**, including `openbacky.sqlite`, any `-wal`/`-shm` files, `blobs/` and `edits/` (edited versions of photos), as a consistent unit. Preserve `connector-key` too (or the separately configured encryption key); the matching key decrypts connector credentials and saved share addresses. Filenames live in SQLite; blobs use UUIDs. Copying only blobs loses the folder/name mapping. Remote file bytes live at the provider and need a separate backup strategy. Restoring SQLite cannot restore already-deleted remote objects. A restored pending-deletion queue resumes on startup: test old backups in an isolated instance without provider write/delete access.

The simplest consistent backup is to stop the app, copy the volume or data directory, then start it again. Do not copy a live SQLite database file by itself. On restore, use an empty volume, restore the complete backup, ensure user `bun` (UID 1000 in this image) owns the files, and then start one instance. Regularly test restoration on a separate instance.

## Recover an administrator password

Use an interactive terminal on the server. The command prompts for a new password without displaying it and invalidates existing sessions. It accesses the same `DATA_DIR` as the running app and defaults to the first active administrator. Append an email argument to select another active administrator.

```sh
docker compose exec openbacky bun server/reset-password.ts
```

Or locally:

```sh
bun server/reset-password.ts
```

There is no remote recovery endpoint or built-in default password.

## Architecture

`src/` contains the SvelteKit static app; `server/index.ts` serves its build and the same-origin API. SQLite tracks users, sessions, file/folder metadata, and expiring shares. Local bytes are stored in `DATA_DIR/blobs/<uuid>`. Remote entries retain their connector, opaque object key, and provider version ID. Remote bytes are proxied through the API for downloads so current share revocation and expiry remain enforceable when the bucket is private.

The browser uses durable upload sessions with checked offsets and an explicit
completion step. Connected storage uses bounded multipart parts. Metadata appears
only after the original is complete. Cleanup queues retry failed remote deletion;
provider lifecycle rules are still needed for orphaned multipart uploads. Trash
and recovery preserve originals; storage failures cannot be treated as a backup.
See [recovery](docs/RECOVERY.md) for the transaction and interruption behavior.

SQLite is a good fit for this single-server release: metadata writes are short, WAL allows concurrent readers, and streamed file bytes never enter the database. PostgreSQL becomes worth considering if the product adds multiple API replicas, high write concurrency, or a distributed deployment—not simply because there are many files.

The schema uses `PRAGMA user_version=48`. Future schema changes need explicit migrations before deployment; do not downgrade a future database into this version.

## Validation and release status

The repository includes API/policy, migration/recovery, real media processing,
S3-fixture and Playwright browser suites. Local Colima validation has exercised
fresh setup, uploads/downloads, image/video/PDF derivatives, sharing, logout and
restart persistence. Every public release must attach acceptance results for its
exact commit and image digests; see [the release gates](docs/SELF_HOSTED_RELEASE.md).
Live providers, real mobile devices and the full platform matrix must not be
claimed from a local smoke test.

## License and dependencies

openBacky's own code is MIT licensed; see [LICENSE](LICENSE). The Docker image
also bundles separately licensed software including FFmpeg and Poppler. See
[third-party notices](THIRD_PARTY_NOTICES.md) and the corresponding-source release
gate. An MIT application license does not replace dependency redistribution duties.

## Contributing and hosted development

Task PRs target `staging`; releases promote accepted staging to `main`.
See [project state](docs/PROJECT_STATE.md). Hosted staging and production are
documented privately (`docs/STAGING.md`, `docs/PRODUCTION.md`).
Cloudflare publishing and remote migrations are separate from self-hosted Docker
distribution. The public source on GitHub is the self-hosted product: it leaves out
the hosted service (`cloudflare/`, its Wrangler configuration, hosted-only tests and
hosted operations docs), so the `cf:*`, `staging:*` and `production:*` scripts do not
apply there.
