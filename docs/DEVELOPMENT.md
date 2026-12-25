# Build and develop openBacky

openBacky is developed in a private repository, and each release is published on GitHub as a single commit.
These notes are for building your own image, running openBacky without Docker, or working on a fork. To
install a published release, follow the [README](../README.md#run-it-with-docker) or the
[self-hosting guide](self-hosting/install.md) instead.

The hosted service at openbacky.com runs on additional code that isn't published here, so the `cf:*`, `staging:*` and `production:*` scripts don't apply to this source.

## Build the Docker image from source

From a reviewed source checkout:

```sh
SETUP_TOKEN="$(openssl rand -base64 32)" docker compose up -d --build
```

Open **http://localhost:8080** and create the owner account with that setup key. openBacky never generates a setup key: until `SETUP_TOKEN` is set to at least 24 characters, owner setup is refused.

The supplied Compose file binds to loopback. It uses a persistent named volume for the database and files, runs as an unprivileged user, and keeps the container filesystem read-only except for data and temporary storage. Never run `docker compose down -v` unless you intend to erase all data.

The image builds the static frontend on the builder's native platform and installs
only server dependencies for the target platform, using `server/package.json`
and `server/bun.lock`. Local development continues to use the root manifest and
lockfile. Both API and hosted media runtimes apply available Debian stable updates
during a fresh build. Images built this way do not check GitHub for updates.

## Run without Docker

Requires **Bun 1.4** or newer. Install `ffmpeg` with the `zscale` and `tonemap` filters (on macOS, `brew install ffmpeg-full` and add its `bin` directory to `PATH`), Poppler (`pdftoppm`) for video and PDF previews, and ExifTool (`exiftool`) plus LibRaw (`raw-identify` and `dcraw_emu`, from `libraw-bin` or `brew install libraw`) for camera RAW previews; the Docker image includes all of them. The API uses Bun's built-in SQLite driver and the AWS SDK for optional cloud storage.

```sh
bun install --frozen-lockfile
bun run build
bun run start
```

Start it with `SETUP_TOKEN` set (at least 24 characters) and open http://localhost:8080. Set `HOST=127.0.0.1` for a local-only source install. Source archives need `bun run build`; only a release that says it contains a prebuilt frontend can skip it.

Copy `.env.example` to `.env` to configure a local Bun process. Bun automatically loads `.env` when the API
starts. Every setting is described in the [configuration guide](self-hosting/configuration.md). Without
`DATA_DIR`, openBacky keeps its database, files and generated keys in the checkout's `data/` folder; back up
that folder (see [recovery](RECOVERY.md)) and keep it when you replace the checkout.

To reset an administrator password, run this in an interactive terminal on the server. It prompts for a new
password without displaying it, invalidates existing sessions, and uses the same `DATA_DIR` as the app. It
defaults to the first active administrator; append an email argument to select another one.

```sh
bun server/reset-password.ts
```

There is no remote recovery endpoint or built-in default password.

## Development

Start the Bun API in watch mode and Vite with frontend HMR using one command:

```sh
bun dev
```

Open http://localhost:5174. Its `/api` proxy connects to the watched API on port 8081, so development can run alongside the Docker Compose app on port 8080. To use another API port, run `DEV_API_PORT=8082 bun dev`; both the API and Vite proxy will use it. Leave `PUBLIC_ORIGIN` unset during this local development flow, or set it to `http://localhost:5174`. The API accepts the original host forwarded by the proxy.

You can still run `bun run dev:api` or `bun run dev:web` separately when debugging one process.

```sh
bun run check
bun run build
bun test
```

For the standalone photo editor, run `bun run editor:dev`. Open a local JPEG or PNG, drag and resize a crop, rotate, flip or straighten the horizon, try adjustable filters or correct light and colour, then download a new copy. See the [editor interaction study](PHOTO_EDITOR_INTERACTIONS.md). The editor runs entirely in the browser. `bun run editor:build` writes its static build to `.preview/editor/`.

For layout review without a database, API or login, use `bun run preview:build`
and open `.preview/index.html`. `bun run preview:watch` rebuilds that standalone
sample app after frontend changes. See [Static visual preview](VISUAL_PREVIEW.md).

The README screenshots come from `marketing-video/capture/readme.mjs`, which runs the app on a throwaway data directory with fictional accounts and sample photos.

## Architecture

`src/` contains the SvelteKit static app; `server/index.ts` serves its build and the same-origin API. SQLite tracks users, sessions, file/folder metadata, and expiring shares. Local bytes are stored in `DATA_DIR/blobs/<uuid>`. Remote entries retain their connector, opaque object key, and provider version ID. Remote bytes are proxied through the API for downloads so current share revocation and expiry remain enforceable when the bucket is private.

The browser uses durable upload sessions with checked offsets and an explicit
completion step. Connected storage uses bounded multipart parts. Metadata appears
only after the original is complete. Cleanup queues retry failed remote deletion;
provider lifecycle rules are still needed for orphaned multipart uploads. Trash
and recovery preserve originals; storage failures cannot be treated as a backup.
See [recovery](RECOVERY.md) for the transaction and interruption behavior.

SQLite is a good fit for this single-server release: metadata writes are short, WAL allows concurrent readers, and streamed file bytes never enter the database. PostgreSQL becomes worth considering if the product adds multiple API replicas, high write concurrency, or a distributed deployment—not simply because there are many files.

The schema uses `PRAGMA user_version=56`. Future schema changes need explicit migrations before deployment; do not downgrade a future database into this version.

HTTPS makes the session cookie Secure. The application enforces a custom request header and origin checks on mutations, uses SameSite=Strict sessions, hashes share/session tokens for lookup, encrypts saved share addresses for their owners, rate-limits authentication, and prevents folder cycles and user-controlled disk paths. These measures do not replace a deployment security review. Anyone holding a share link can download its file until expiry or revocation; previously downloaded copies cannot be revoked.

## Tests and releases

The repository includes API/policy, migration/recovery, real media processing,
S3-fixture and Playwright browser suites. Each release is built for linux/amd64 and
linux/arm64, and its Docker Hub image is checked file by file against the GitHub tag
(`scripts/verify-release.ts`). Live storage providers, real mobile devices and the full
platform matrix are not covered by these local tests. See
[the release checklist](SELF_HOSTED_RELEASE.md) and the [changelog](../CHANGELOG.md).
