# Self-host openBacky

Run your own openBacky for your household on a home server, a NAS or a small cloud server. Free and open source under the MIT licence.

Release 0.3.0-rc.2. Web version: https://openbacky.com/docs/. Source: https://github.com/ashansurkar/openbacky.

## Set up with a coding agent

Copy this prompt into an AI coding agent that can run commands on your server.

```text
Install openBacky 0.3.0-rc.2 on this server with Docker Compose. Follow the official guide: https://openbacky.com/docs/self-hosting.md

1. Check that Docker and Docker Compose v2 are installed. Ask me before installing or upgrading anything.
2. Create a folder named openbacky and download https://github.com/ashansurkar/openbacky/releases/download/v0.3.0-rc.2/compose.release.yaml into it as compose.yaml.
3. Ask me which address people will use to reach openBacky. Use http://localhost:8080 until I have an HTTPS address. This is PUBLIC_ORIGIN, with no trailing slash.
4. Create .env next to compose.yaml with:
   OPENBACKY_VERSION=0.3.0-rc.2
   PUBLIC_ORIGIN=<the address from step 3>
   SETUP_TOKEN=<the output of: openssl rand -base64 32>
   Never print SETUP_TOKEN or copy it into this conversation. Tell me to read it from .env myself.
5. Run docker compose pull and docker compose up -d. Wait until docker compose ps shows the container as healthy. If it does not, show me the last 50 lines of docker compose logs openbacky.
6. Tell me to open the address, enter SETUP_TOKEN from .env as the setup key and create the administrator account. When I confirm, remove the SETUP_TOKEN line from .env and run docker compose up -d again.
7. If I want to use openBacky from other devices, help me put an HTTPS reverse proxy in front of port 8080, then set PUBLIC_ORIGIN to that HTTPS address and run docker compose up -d.

Never run docker compose down -v: it deletes the openbacky_data volume with every file and the database. Ask me before changing the firewall, DNS or reverse proxy.
```

## Overview

openBacky is a personal file and photo manager. The self-hosted edition is the same app you can use at
app.openbacky.com, packaged as one Docker container that you run on your own hardware. Your files, your
database and your accounts stay on your server.

### What you get

- A web app you can install on phones and computers, with Photos, Files, albums and sharing.
- Private spaces for the people in your household, managed by you as the administrator.
- Resumable uploads of large files, previews for photos, camera RAW, videos and PDFs, and Trash.
- Share links with optional passwords, expiry and instant revocation.
- Storage on the server's own disk. Backblaze B2, Amazon S3 and other S3-compatible storage can be
  connected as well; those connections are still experimental in this release.

### What you need

- A 64-bit Linux, macOS or Windows machine with **Docker** and **Docker Compose v2**. Both `amd64`
  (Intel and AMD) and `arm64` (for example Apple silicon, Raspberry Pi 4 or 5, Ampere) are supported.
- Memory and CPU: openBacky is tested with 2 CPU cores and 4 GB of memory. Previews for large videos and
  camera RAW files use more CPU while they are being made.
- Disk space for your originals, previews and backups, plus room to grow.
- For access away from home: a domain name and an HTTPS reverse proxy, such as Caddy, Traefik, nginx,
  Dokploy or a Cloudflare Tunnel.

### Before you start

- openBacky runs as **one container per data volume**. It is not designed for several replicas.
- Back up the data volume regularly and test that you can restore it. A backup is the only way to
  recover from a failed disk or a mistake.
- Files are not end-to-end encrypted. Whoever runs the server can read the files on it.
- There is no email-based password reset. As the administrator you reset passwords from the server.

### Next steps

1. [Install openBacky with Docker Compose](#install-with-docker-compose)
2. [Configure limits, storage and features](#configuration)

The source code is on [GitHub](https://github.com/ashansurkar/openbacky). Report security problems
privately to [privacy@openbacky.com](mailto:privacy@openbacky.com).

## Install with Docker Compose

Start openBacky on your server in a few minutes, create the administrator account and invite your household.

These steps install openBacky **0.3.0-rc.2**, a release candidate. Every command runs
on the server.

### 1. Create a folder and download the Compose file

```sh
mkdir openbacky && cd openbacky
curl -fsSL -o compose.yaml https://github.com/ashansurkar/openbacky/releases/download/v0.3.0-rc.2/compose.release.yaml
```

The Compose file runs the container with a read-only filesystem, no extra privileges and a named volume,
`openbacky_data`, that holds the database and your files.

### 2. Create the `.env` file

Create a file named `.env` next to `compose.yaml`:

```sh
cat > .env <<EOF
OPENBACKY_VERSION=0.3.0-rc.2
PUBLIC_ORIGIN=http://localhost:8080
SETUP_TOKEN=$(openssl rand -base64 32)
EOF
```

- `OPENBACKY_VERSION` pins the exact release. Change it only when you choose to upgrade.
- `PUBLIC_ORIGIN` is the address people type into their browser, with no trailing slash. Keep
  `http://localhost:8080` for now; when you put openBacky behind HTTPS, set it to that address, for
  example `https://files.example.com`.
- `SETUP_TOKEN` is the one-time key that creates the administrator account. openBacky never makes one up
  for you: it must be at least 24 characters, and it is ignored once the administrator exists.

Every other setting is optional. See [Configuration](#configuration).

### 3. Start openBacky

```sh
docker compose pull
docker compose up -d
docker compose ps
```

After a few seconds the status shows `healthy`. If it does not, read the log:

```sh
docker compose logs openbacky
```

The log ends with `Create the owner account with your SETUP_TOKEN.` when everything is ready.

### 4. Create the administrator account

1. Open `http://localhost:8080` in a browser on the server. On another computer, use an SSH tunnel such as
   `ssh -L 8080:127.0.0.1:8080 you@your-server` and open the same address.
2. Enter the `SETUP_TOKEN` value from `.env` as the **Setup key**.
3. Enter your email address and a password of at least 12 characters, then choose **Create your space**.

Your email address is your username; openBacky does not send email. Now remove the setup key, because it
is no longer needed:

```sh
sed -i.bak '/^SETUP_TOKEN=/d' .env && rm .env.bak
docker compose up -d
```

### 5. Invite your household

Open **You → Household** and add each person. openBacky shows a temporary password once; give it to them
privately. They choose their own password when they first sign in, and each person gets a private space.

### 6. Reach it from other devices

The Compose file only listens on the server itself (`127.0.0.1:8080`), so nothing is exposed by accident.
To use openBacky from phones and other computers:

1. Point a domain or subdomain at your server, or use a tunnel.
2. Put an HTTPS reverse proxy in front of port `8080` of the server.
3. Set `PUBLIC_ORIGIN` in `.env` to the exact HTTPS address and run `docker compose up -d`.

HTTPS is required for passkeys and for installing the app on phones. Uploads are sent in 8 MiB parts, so
they also work through proxies that limit request size, such as Cloudflare.

### Updating to a new version

When a newer release is published on GitHub, administrators see a notice on the You and Account
pages, with a link to its release notes. The server never updates itself.

1. Read the release notes for the new version.
2. Stop openBacky and back up the whole `openbacky_data` volume.
3. Change the version in `.env`, then run `docker compose pull` and `docker compose up -d`. Compose
   files from releases after 0.3.0-rc.1 read `OPENBACKY_VERSION`, such as `OPENBACKY_VERSION=0.3.0`;
   the 0.3.0-rc.1 file reads the full `OPENBACKY_IMAGE`.

openBacky upgrades its database automatically when it starts. An older version refuses to start on a
newer database, so keep your backup until you are happy with the new version.

### Stopping and removing

- `docker compose stop` stops openBacky and keeps everything.
- `docker compose down` removes the container and keeps your data volume.
- **Never run `docker compose down -v` unless you mean to delete every file and account.**

### If something goes wrong

| What you see | What to do |
|---|---|
| The setup page says **Set SETUP_TOKEN…** or **must be at least 24 characters** | Add or lengthen `SETUP_TOKEN` in `.env`, then run `docker compose up -d`. |
| `Another OpenBacky process owns this data directory` in the log | Another openBacky container is using the same volume. Stop it first. |
| Sign-in works on the server but not through your domain | Make sure `PUBLIC_ORIGIN` exactly matches the address in the browser, including `https://`. |
| You forgot the administrator password | Run `docker compose exec openbacky bun server/reset-password.ts` in an interactive terminal. |

## Configuration

Every setting openBacky reads, with its default, and how to change storage limits, uploads, previews and optional features.

openBacky is configured with environment variables. Put them in the `.env` file next to `compose.yaml`
(or in your platform's environment settings, such as Dokploy or Portainer) and apply changes with:

```sh
docker compose up -d
```

The release Compose file passes every setting below to the container. Leave a setting empty to use its
default. Sizes are in **bytes**.

### Required

| Variable | Default | What it does |
|---|---|---|
| `OPENBACKY_VERSION` | none | The release to run, such as `0.3.0`. Change it and redeploy to upgrade or go back to a version. Read by Compose files from releases after 0.3.0-rc.1. |
| `OPENBACKY_IMAGE` | none | The full image instead, for example `docker.io/ashishansurkar/openbacky:0.3.0-rc.1` or an image digest. When set, it replaces `OPENBACKY_VERSION`, and the 0.3.0-rc.1 Compose file requires it. Used by Compose only. |
| `PUBLIC_ORIGIN` | `http://localhost:8080` | The exact address people use, with no trailing slash, such as `https://files.example.com`. Sign-in checks, secure cookies and passkeys depend on it. |
| `SETUP_TOKEN` | none | One-time key for creating the administrator account; at least 24 characters. Ignored once the administrator exists, so remove it afterwards. |

### Storage and uploads

| Variable | Default | What it does |
|---|---|---|
| `STORAGE_QUOTA_BYTES` | `107374182400` (100 GiB) | Total size of files each space can keep on the server's disk. This is an allowance, not a measure of free disk space. |
| `MAX_UPLOAD_BYTES` | `10737418240` (10 GiB) | Largest single file. |
| `MIN_FREE_BYTES` | `16777216` (16 MiB) | openBacky refuses to start if the data volume has less free space than this. |

### Previews and caches

| Variable | Default | What it does |
|---|---|---|
| `MAX_PREVIEW_BYTES` | `536870912` (512 MiB) | Files larger than this get no preview; they can still be downloaded. |
| `THUMBNAIL_CACHE_BYTES` | `536870912` (512 MiB) | Disk space for regenerated preview images. |
| `VIDEO_CACHE_BYTES` | `2147483648` (2 GiB) | Disk space for adaptive video, when enabled. |

### Household and sharing

| Variable | Default | What it does |
|---|---|---|
| `TRASH_RETENTION_DAYS` | `30` | Days before items in Trash are deleted for good (1–365). |
| `MAX_HOUSEHOLD_MEMBERS` | `25` | Maximum number of accounts. |
| `MAX_CONNECTORS` | `5` | Maximum number of storage connections. |
| `MAX_PRIVATE_SHARES` | `1000` | Maximum number of shares with specific people. |

### Connected storage

| Variable | Default | What it does |
|---|---|---|
| `STORAGE_ENDPOINT_ALLOWLIST` | empty | Only needed for S3-compatible storage on a private address, such as MinIO on your network. List the exact origins, comma-separated, for example `http://192.168.1.20:9000`. Public providers work without it. |
| `CONNECTOR_ENCRYPTION_KEY` | generated | 64 hexadecimal characters used to encrypt saved storage credentials. When empty, openBacky creates one inside the data volume. If you set it yourself, keep it safe: without it, saved connections cannot be decrypted. |

### Security

| Variable | Default | What it does |
|---|---|---|
| `BETTER_AUTH_SECRET` | generated | 32–1024 characters used for passkey sign-in. When empty, openBacky creates one inside the data volume. |

### Optional features

| Variable | Default | What it does |
|---|---|---|
| `OPENBACKY_ADAPTIVE_VIDEO` | `0` (off) | Set to `1` to prepare adaptive streaming for large videos. It uses more CPU and disk; normal playback works without it. |
| `OPENBACKY_TRACE_MEDIA` | `0` (off) | Set to `1` to log timings for preview processing, for troubleshooting. Logs contain no file names. |
| `OPENBACKY_UPDATE_CHECK` | on for published images | Twice a day the server asks GitHub for the latest openBacky release and shows administrators a notice when it is newer. Set to `0` to turn this off, or `1` to turn it on for an image you build yourself. |
| `OPENBACKY_RELEASES_URL` | the openBacky GitHub repository | Where the update check reads the latest release, in GitHub's release format. Change it only for a fork. It must be an `https` address. |

The update check sends one request to GitHub, which sees your server's IP address. It sends no account or library information, and it never installs anything: you choose when to change `OPENBACKY_VERSION`.

### Common changes

**Give each space 1 TiB instead of 100 GiB:**

```sh
STORAGE_QUOTA_BYTES=1099511627776
```

**Allow single files up to 50 GiB:**

```sh
MAX_UPLOAD_BYTES=53687091200
```

**Use another port on the server**, for example 9080: set `OPENBACKY_PORT=9080` in `.env` and change
`PUBLIC_ORIGIN` to match, such as `http://localhost:9080`.

| Size | Bytes |
|---|---|
| 1 GiB | `1073741824` |
| 10 GiB | `10737418240` |
| 100 GiB | `107374182400` |
| 500 GiB | `536870912000` |
| 1 TiB | `1099511627776` |
| 2 TiB | `2199023255552` |

### Limits saved through the API

`STORAGE_QUOTA_BYTES`, `MAX_UPLOAD_BYTES`, `MAX_HOUSEHOLD_MEMBERS`, `MAX_CONNECTORS` and
`MAX_PRIVATE_SHARES` are defaults. An administrator can also save these limits through the
`/api/entitlements` endpoint; a saved value takes precedence over the environment variable.

### Settings you should not change

The image sets `HOST`, `PORT` and `DATA_DIR`. Change the published port with `OPENBACKY_PORT` and keep the
data in the `openbacky_data` volume.

### Keep these with your backups

Your backup of the `openbacky_data` volume already contains the generated keys. If you set
`CONNECTOR_ENCRYPTION_KEY` or `BETTER_AUTH_SECRET` yourself, store them in your password manager as well:
a restored server needs the same `CONNECTOR_ENCRYPTION_KEY` to use saved storage connections.
