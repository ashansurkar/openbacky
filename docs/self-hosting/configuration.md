---
title: Configuration
description: Every setting openBacky reads, with its default, and how to change storage limits, uploads, previews and optional features.
slug: configuration
order: 3
---

openBacky is configured with environment variables. Put them in the `.env` file next to `compose.yaml`
(or in your platform's environment settings, such as Dokploy or Portainer) and apply changes with:

```sh
docker compose up -d
```

The release Compose file passes every setting below to the container. Leave a setting empty to use its
default. Sizes are in **bytes**.

## Required

| Variable | Default | What it does |
|---|---|---|
| `OPENBACKY_VERSION` | none | The release to run, such as `0.3.0`. Change it and redeploy to upgrade or go back to a version. Read by Compose files from releases after 0.3.0-rc.1. |
| `OPENBACKY_IMAGE` | none | The full image instead, for example `docker.io/ashishansurkar/openbacky:0.3.0-rc.1` or an image digest. When set, it replaces `OPENBACKY_VERSION`, and the 0.3.0-rc.1 Compose file requires it. Used by Compose only. |
| `PUBLIC_ORIGIN` | `http://localhost:8080` | The exact address people use, with no trailing slash, such as `https://files.example.com`. Sign-in checks, secure cookies and passkeys depend on it. |
| `SETUP_TOKEN` | none | One-time key for creating the administrator account; at least 24 characters. Ignored once the administrator exists, so remove it afterwards. |

## Storage and uploads

| Variable | Default | What it does |
|---|---|---|
| `STORAGE_QUOTA_BYTES` | `107374182400` (100 GiB) | Total size of files each space can keep on the server's disk. This is an allowance, not a measure of free disk space. |
| `MAX_UPLOAD_BYTES` | `10737418240` (10 GiB) | Largest single file. |
| `MIN_FREE_BYTES` | `16777216` (16 MiB) | openBacky refuses to start if the data volume has less free space than this. |

## Previews and caches

| Variable | Default | What it does |
|---|---|---|
| `MAX_PREVIEW_BYTES` | `536870912` (512 MiB) | Files larger than this get no preview; they can still be downloaded. |
| `THUMBNAIL_CACHE_BYTES` | `536870912` (512 MiB) | Disk space for regenerated preview images. |
| `VIDEO_CACHE_BYTES` | `2147483648` (2 GiB) | Disk space for adaptive video, when enabled. |

## Household and sharing

| Variable | Default | What it does |
|---|---|---|
| `TRASH_RETENTION_DAYS` | `30` | Days before items in Trash are deleted for good (1–365). |
| `MAX_HOUSEHOLD_MEMBERS` | `25` | Maximum number of accounts. |
| `MAX_CONNECTORS` | `5` | Maximum number of storage connections. |
| `MAX_PRIVATE_SHARES` | `1000` | Maximum number of shares with specific people. |

## Connected storage

| Variable | Default | What it does |
|---|---|---|
| `STORAGE_ENDPOINT_ALLOWLIST` | empty | Only needed for S3-compatible storage on a private address, such as MinIO on your network. List the exact origins, comma-separated, for example `http://192.168.1.20:9000`. Public providers work without it. |
| `CONNECTOR_ENCRYPTION_KEY` | generated | 64 hexadecimal characters used to encrypt saved storage credentials. When empty, openBacky creates one inside the data volume. If you set it yourself, keep it safe: without it, saved connections cannot be decrypted. |

## Security

| Variable | Default | What it does |
|---|---|---|
| `BETTER_AUTH_SECRET` | generated | 32–1024 characters used for passkey sign-in. When empty, openBacky creates one inside the data volume. |

## Optional features

| Variable | Default | What it does |
|---|---|---|
| `OPENBACKY_ADAPTIVE_VIDEO` | `0` (off) | Set to `1` to prepare adaptive streaming for large videos. It uses more CPU and disk; normal playback works without it. |
| `OPENBACKY_TRACE_MEDIA` | `0` (off) | Set to `1` to log timings for preview processing, for troubleshooting. Logs contain no file names. |
| `OPENBACKY_UPDATE_CHECK` | on for published images | Twice a day the server asks GitHub for the latest openBacky release and shows administrators a notice when it is newer. Set to `0` to turn this off, or `1` to turn it on for an image you build yourself. |
| `OPENBACKY_RELEASES_URL` | the openBacky GitHub repository | Where the update check reads the latest release, in GitHub's release format. Change it only for a fork. It must be an `https` address. |

The update check sends one request to GitHub, which sees your server's IP address. It sends no account or library information, and it never installs anything: you choose when to change `OPENBACKY_VERSION`.

## Common changes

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

## Limits saved through the API

`STORAGE_QUOTA_BYTES`, `MAX_UPLOAD_BYTES`, `MAX_HOUSEHOLD_MEMBERS`, `MAX_CONNECTORS` and
`MAX_PRIVATE_SHARES` are defaults. An administrator can also save these limits through the
`/api/entitlements` endpoint; a saved value takes precedence over the environment variable.

## Settings you should not change

The image sets `HOST`, `PORT` and `DATA_DIR`. Change the published port with `OPENBACKY_PORT` and keep the
data in the `openbacky_data` volume.

## Keep these with your backups

Your backup of the `openbacky_data` volume already contains the generated keys. If you set
`CONNECTOR_ENCRYPTION_KEY` or `BETTER_AUTH_SECRET` yourself, store them in your password manager as well:
a restored server needs the same `CONNECTOR_ENCRYPTION_KEY` to use saved storage connections.
