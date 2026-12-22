---
title: Configuration
description: Every setting openBacky reads, with its default, and how to change storage limits, uploads, previews and optional features.
slug: configuration
order: 3
updated: 22 December 2026
---

openBacky is configured with environment variables. Put them in the `.env` file next to `compose.yaml`
(or in your platform's environment settings, such as Dokploy or Portainer) and apply changes with:

```sh
docker compose up -d
```

Available settings depend on the release you run. Leave a setting empty to use its default.
Sizes are in **bytes**.

## Required

| Variable | Default | What it does |
|---|---|---|
| `OPENBACKY_VERSION` | the release the Compose file came from | Runs another published release instead, without the `v`. A Compose file taken from the source code, such as one a server panel deploys from GitHub, needs it. |
| `OPENBACKY_IMAGE` | none | The full image name with a tag or digest instead. When set, it replaces `OPENBACKY_VERSION`. Used by Compose only. |
| `PUBLIC_ORIGIN` | `http://localhost:8080` | The exact address people use, with no trailing slash, such as `https://files.example.com`. Sign-in checks, secure cookies and passkeys depend on it. |
| `SETUP_TOKEN` | none | Key for creating the administrator account; at least 24 characters. Each key works once. To reset a forgotten administrator password later, set a new key and restart; the sign-in page then offers **Forgot administrator password?**. Remove a used key: restoring a backup taken before it was used would make it work again. |

## Storage and uploads

| Variable | Default | What it does |
|---|---|---|
| `STORAGE_QUOTA_BYTES` | `107374182400` (100 GiB) | Total size of files that everyone's spaces can keep on the server's disk together. Each person's files, edited photos, Trash and unfinished uploads draw on this one allowance; files on storage connections don't. This is an allowance, not a measure of free disk space. |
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

The update check sends one request to GitHub, which sees your server's IP address. It sends no account or library information, and it never installs anything: you choose when to upgrade.

## Home network

Devices on the same network as the server can upload and stream over that network directly, instead of
through your public address. This is optional, off by default and requires 0.4.0 or newer.
See [Fast access at home](#fast-access-at-home) for the steps.

| Variable | Default | What it does |
|---|---|---|
| `LOCAL_ORIGINS` | empty (off) | The server's home-network addresses, comma-separated, such as `http://192.168.1.20:8090`. Each is a scheme, host and port only. Plain `http` is accepted only for private addresses, such as `192.168.x.x`, `10.x.x.x` or a `.local` name. Up to four. Requires an `https` `PUBLIC_ORIGIN`. |
| `OPENBACKY_HOME_BIND` | `127.0.0.1` | Compose only. The server address the home listener is published on. Set it to `0.0.0.0` to reach it from your network, and keep the port closed in your router. Avoid a specific IP: if the server's address changes, Docker can't start the container. |
| `OPENBACKY_HOME_PORT` | `8090` | Compose only. The port the home listener is published on. Use the same port in `LOCAL_ORIGINS`. |

Never route the home port through a reverse proxy, tunnel or Tailscale Funnel. The app proves it reached your
server at home by asking the home listener a question the public address won't answer. The home listener
refuses anything that arrives through a proxy, and devices that reach it over Tailscale. Passkeys work only
at your public address.

## Common changes

**Give the household 1 TiB instead of 100 GiB:**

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

The image sets `HOST`, `PORT` and `DATA_DIR`, and the home listener uses port 8090 inside the container
(`HOME_PORT`, which only matters when running without Docker). Change the published ports with
`OPENBACKY_PORT` and `OPENBACKY_HOME_PORT`, and keep the data in the `openbacky_data` volume.

## Keep these with your backups

Your backup of the `openbacky_data` volume already contains the generated keys. If you set
`CONNECTOR_ENCRYPTION_KEY` or `BETTER_AUTH_SECRET` yourself, store them in your password manager as well:
a restored server needs the same `CONNECTOR_ENCRYPTION_KEY` to use saved storage connections.
