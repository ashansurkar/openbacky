---
title: Self-host openBacky
description: Run your own openBacky for your household on a home server, a NAS or a small cloud server. Free and open source under the MIT licence.
slug: index
order: 1
---

openBacky is a personal file and photo manager. The self-hosted edition is the same app you can use at
app.openbacky.com, packaged as one Docker container that you run on your own hardware. Your files, your
database and your accounts stay on your server.

## What you get

- A web app you can install on phones and computers, with Photos, Files, albums and sharing.
- Private spaces for the people in your household, managed by you as the administrator.
- Resumable uploads of large files, previews for photos, camera RAW, videos and PDFs, and Trash.
- Share links with optional passwords, expiry and instant revocation.
- Storage on the server's own disk. Backblaze B2, Amazon S3 and other S3-compatible storage can be
  connected as well; those connections are still experimental in this release.

## What you need

- A 64-bit Linux, macOS or Windows machine with **Docker** and **Docker Compose v2**. Both `amd64`
  (Intel and AMD) and `arm64` (for example Apple silicon, Raspberry Pi 4 or 5, Ampere) are supported.
- Memory and CPU: openBacky is tested with 2 CPU cores and 4 GB of memory. Previews for large videos and
  camera RAW files use more CPU while they are being made.
- Disk space for your originals, previews and backups, plus room to grow.
- For access away from home: a domain name and an HTTPS reverse proxy, such as Caddy, Traefik, nginx,
  Dokploy or a Cloudflare Tunnel.

## Before you start

- openBacky runs as **one container per data volume**. It is not designed for several replicas.
- Back up the data volume regularly and test that you can restore it. A backup is the only way to
  recover from a failed disk or a mistake.
- Files are not end-to-end encrypted. Whoever runs the server can read the files on it.
- There is no email-based password reset. Administrators reset members' passwords in **Users**. A forgotten
  administrator password is reset with the setup key on the sign-in page, or from the server's terminal.

## Next steps

1. [Install openBacky with Docker Compose](install.md)
2. [Configure limits, storage and features](configuration.md)

The source code is on [GitHub](https://github.com/ashansurkar/openbacky). Report security problems
privately to [privacy@openbacky.com](mailto:privacy@openbacky.com).
