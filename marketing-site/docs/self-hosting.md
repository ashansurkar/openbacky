# Self-host openBacky

Run your own openBacky for your household on a home server, a NAS or a small cloud server. Free and open source under the MIT licence.

Web version: https://openbacky.com/docs/. Source: https://github.com/ashansurkar/openbacky.

## Set up with a coding agent

Copy this prompt into an AI coding agent that can run commands on your server.

```text
Install the latest openBacky release on this server with Docker Compose. Follow the official guide: https://openbacky.com/docs/self-hosting.md

1. Check that Docker and Docker Compose v2 are installed. Ask me before installing or upgrading anything.
2. Create a folder named openbacky and download https://github.com/ashansurkar/openbacky/releases/latest/download/compose.release.yaml into it as compose.yaml.
3. Ask me which address people will use to reach openBacky. Use http://localhost:8080 until I have an HTTPS address. This is PUBLIC_ORIGIN, with no trailing slash.
4. Create .env next to compose.yaml with:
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
- There is no email-based password reset. Administrators reset members' passwords in **Users**. A forgotten
  administrator password is reset with the setup key on the sign-in page, or from the server's terminal.

### Next steps

1. [Install openBacky with Docker Compose](#install-with-docker-compose)
2. [Configure limits, storage and features](#configuration)

The source code is on [GitHub](https://github.com/ashansurkar/openbacky). Report security problems
privately to [privacy@openbacky.com](mailto:privacy@openbacky.com).

## Install with Docker Compose

Start openBacky on your server in a few minutes, create the administrator account and invite your household.

These steps install the latest release of openBacky. Every command runs on the server.

Using a server panel such as Dokploy or Portainer? Follow
[Install with a server panel](#install-with-a-server-panel) instead of steps 1, 2, 3 and 6.

### 1. Create a folder and download the Compose file

```sh
mkdir openbacky && cd openbacky
curl -fsSL -o compose.yaml https://github.com/ashansurkar/openbacky/releases/latest/download/compose.release.yaml
```

The Compose file runs the release you downloaded it from, so openBacky changes version only when you
download a newer one. It runs the container with a read-only filesystem, no extra privileges and a named volume,
`openbacky_data`, that holds the database and your files.

### 2. Create the `.env` file

Create a file named `.env` next to `compose.yaml`:

```sh
cat > .env <<EOF
PUBLIC_ORIGIN=http://localhost:8080
SETUP_TOKEN=$(openssl rand -base64 32)
EOF
```

- `PUBLIC_ORIGIN` is the address people type into their browser, with no trailing slash. Keep
  `http://localhost:8080` for now; when you put openBacky behind HTTPS, set it to that address, for
  example `https://files.example.com`.
- `SETUP_TOKEN` is the key that creates the administrator account. openBacky never makes one up for you:
  it must be at least 24 characters, and each key works only once.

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

When everything is ready, the last log line starts with `Create the owner account with your SETUP_TOKEN.`

### 4. Create the administrator account

1. Open `http://localhost:8080` in a browser on the server. On another computer, use an SSH tunnel such as
   `ssh -L 8080:127.0.0.1:8080 you@your-server` and open the same address.
2. Enter the `SETUP_TOKEN` value from `.env` as the **Setup key**.
3. Enter your email address and a password of at least 12 characters, then choose **Create your space**.

Your email address is your username; openBacky does not send email, so it can't email you a password
reset. The setup key is now used up, so remove it. A restored backup from before it was used would accept
it again:

```sh
sed -i.bak '/^SETUP_TOKEN=/d' .env && rm .env.bak
docker compose up -d
```

In a server panel, delete `SETUP_TOKEN` from the environment settings and redeploy.

If you forget the administrator password later, set a new `SETUP_TOKEN` (`openssl rand -base64 32`) and
restart openBacky. The sign-in page then shows **Forgot administrator password?**: enter the new key, the
administrator's email and a new password. That key also works only once. Until it's used, anyone who has it
and can reach the sign-in page can take over the administrator account, so remove it if you change your
mind.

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

### Install with a server panel

Server panels such as Dokploy and Portainer run the same Compose file. Give it to the panel in one of two
ways:

- **From GitHub (recommended).** The panel downloads the Compose file each time you deploy. The `main`
  branch always holds the Compose file of the latest release. That copy doesn't name a release, so also
  set `OPENBACKY_VERSION` to the release marked **Latest** on the
  [releases page](https://github.com/ashansurkar/openbacky/releases), without the `v`, and change it when
  you upgrade. The repository is public: the panel needs no GitHub account or key.

  | Field | Value |
  |---|---|
  | Repository | `https://github.com/ashansurkar/openbacky.git` |
  | Branch | `main` |
  | Compose path | `compose.release.yaml` |

- **Pasted.** Paste the
  [Compose file from the latest release](https://github.com/ashansurkar/openbacky/releases/latest/download/compose.release.yaml)
  into the panel's editor. It runs that release, never changes on its own, and deploying never needs
  GitHub. To upgrade, paste the newest release's Compose file.

Put the settings from step 2 in the panel's environment settings instead of a `.env` file. Create the
setup key with `openssl rand -base64 32`:

```env
PUBLIC_ORIGIN=https://files.example.com
SETUP_TOKEN=<the setup key>
```

Deploying from GitHub, also add `OPENBACKY_VERSION`, set to the release marked **Latest** without the `v`.
Leave it out for a pasted Compose file, which already names its release.

Route your HTTPS address to port `8080` of the `openbacky` service with the panel's domain settings, or
with your own reverse proxy if the panel has none, and use that address as `PUBLIC_ORIGIN`. The Compose file also publishes port `8080` on the server itself, at
`127.0.0.1`. That does no harm, but if another app already uses that port, set `OPENBACKY_PORT` to a free
one. Then deploy and continue with [step 4](#4-create-the-administrator-account).

Panels usually put the stack's name in front of the data volume's name. Run `docker volume ls` to find the
exact name before you back it up.

#### Dokploy

1. Create a project, then inside it choose **Create Service → Compose**.
2. Under **General → Provider**, choose **Git**, not GitHub. The GitHub option connects a GitHub account,
   which a public repository doesn't need. Enter the repository, branch and Compose path, leave **SSH Key**
   empty and choose **Save**. To paste the file instead, choose **Raw**.
3. Add the settings under **Environment**.
4. Under **Domains**, add your address for the `openbacky` service on port `8080`. Dokploy gets the HTTPS
   certificate.
5. Choose **Deploy**. To upgrade later, see [Updating to a new version](#updating-to-a-new-version).

#### Portainer

1. Choose **Stacks → Add stack** and name the stack `openbacky`.
2. Choose **Git repository**, enter the repository, set **Repository reference** to `refs/heads/main` and
   **Compose path** to `compose.release.yaml`. To paste the file instead, choose **Web editor**.
3. Add the settings under **Environment variables**, then choose **Deploy the stack**.
4. Portainer has no domain settings. Put an HTTPS reverse proxy in front of port `8080` on the server.

Other panels work the same way when they accept a Git repository with a Compose path, or a pasted Compose
file.

### Fast access at home

When your public address goes through a tunnel or relay, such as Tailscale Funnel or Cloudflare Tunnel,
devices at home still send every upload out to the internet and back. Turn on the home listener so they
can use your home network directly. This is optional, needs 0.4.0 or newer, and needs an `https`
`PUBLIC_ORIGIN`.

1. In your router, reserve a fixed address for the server, for example `192.168.1.20`. Use the server's
   address on your home network, which usually starts with `192.168.`, `10.` or `172.16`–`172.31`, not your
   internet (public) address.
2. Add these lines to `.env`, using that address:

   ```sh
   OPENBACKY_HOME_BIND=0.0.0.0
   LOCAL_ORIGINS=http://192.168.1.20:8090
   ```

   The home listener only answers devices on a private network that ask for an address in `LOCAL_ORIGINS`.
   If the server's address changes, the apps quietly use your public address until you update the setting.

3. Run `docker compose up -d`, or add the lines to your panel's environment settings and redeploy. The
   logs show `home network listener on 0.0.0.0:8090`.

On the home network, browsers and iPhones can open `http://192.168.1.20:8090` and sign in with a password.
They stay signed in there separately from your public address.
Passkeys and installing as an app still need your public address. The Android app (0.4.35 or newer) learns
the home address when you sign in, checks that it really is your server, and uses it for uploads and viewing
whenever it is reachable. Elsewhere, it uses your public address.

To see which address the Android app is using, open **You**: the line at the bottom says **Connected over
your home network** while it uses the home address. Reopen the page after moving between home and away.
A browser stays on whichever address you opened, so its address bar tells you.

Traffic on the home address is not encrypted, so anyone already on your home network could read it. Keep
port `8090` closed in your router, and never put it behind a reverse proxy, tunnel or Funnel: the home
listener refuses anything that arrives that way. Other web apps on the same server address can see the home
sign-in cookie, so run only apps you trust there.

### Updating to a new version

When a newer release is published on GitHub, administrators see a notice on the You and Account
pages, with a link to its release notes. The server never updates itself.

1. Read the release notes for the new version.
2. Stop openBacky and back up the whole `openbacky_data` volume.
3. In the folder with `compose.yaml`, download the newest Compose file and start openBacky again. First
   remove any `OPENBACKY_VERSION` or `OPENBACKY_IMAGE` line from `.env`: it overrides the Compose file.
   The download replaces `compose.yaml`. If you changed it, for example to use a restored backup, first
   run `cp compose.yaml compose.yaml.old`, then run the `curl` line on its own, make the same change to
   the new file, and run `docker compose up -d`.

```sh
curl -fsSL -o compose.yaml https://github.com/ashansurkar/openbacky/releases/latest/download/compose.release.yaml
docker compose up -d
```

In a server panel that deploys from GitHub, change `OPENBACKY_VERSION` to the new release and redeploy. If
you pasted the Compose file, paste the newest release's file, remove any `OPENBACKY_VERSION` and
`OPENBACKY_IMAGE` from the panel's environment settings, and redeploy.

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
| You forgot the administrator password | Set a new `SETUP_TOKEN` (at least 24 characters) and restart openBacky, then choose **Forgot administrator password?** on the sign-in page. Or run `docker compose exec openbacky bun server/reset-password.ts` in an interactive terminal. In a server panel, run `bun server/reset-password.ts` in the container's terminal, or `docker exec -it <container> bun server/reset-password.ts` on the server. |
| The sign-in page says **This setup key was already used** | Each key works once. Set a different `SETUP_TOKEN`, then run `docker compose up -d`, or change it and redeploy in a server panel. |

## Configuration

Every setting openBacky reads, with its default, and how to change storage limits, uploads, previews and optional features.

openBacky is configured with environment variables. Put them in the `.env` file next to `compose.yaml`
(or in your platform's environment settings, such as Dokploy or Portainer) and apply changes with:

```sh
docker compose up -d
```

Available settings depend on the release you run. Leave a setting empty to use its default.
Sizes are in **bytes**.

### Required

| Variable | Default | What it does |
|---|---|---|
| `OPENBACKY_VERSION` | the release the Compose file came from | Runs another published release instead, without the `v`. A Compose file taken from the source code, such as one a server panel deploys from GitHub, needs it. |
| `OPENBACKY_IMAGE` | none | The full image name with a tag or digest instead. When set, it replaces `OPENBACKY_VERSION`. Used by Compose only. |
| `PUBLIC_ORIGIN` | `http://localhost:8080` | The exact address people use, with no trailing slash, such as `https://files.example.com`. Sign-in checks, secure cookies and passkeys depend on it. |
| `SETUP_TOKEN` | none | Key for creating the administrator account; at least 24 characters. Each key works once. To reset a forgotten administrator password later, set a new key and restart; the sign-in page then offers **Forgot administrator password?**. Remove a used key: restoring a backup taken before it was used would make it work again. |

### Storage and uploads

| Variable | Default | What it does |
|---|---|---|
| `STORAGE_QUOTA_BYTES` | `107374182400` (100 GiB) | Total size of files that everyone's spaces can keep on the server's disk together. Each person's files, edited photos, Trash and unfinished uploads draw on this one allowance; files on storage connections don't. This is an allowance, not a measure of free disk space. |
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

The update check sends one request to GitHub, which sees your server's IP address. It sends no account or library information, and it never installs anything: you choose when to upgrade.

### Home network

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

### Common changes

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

### Limits saved through the API

`STORAGE_QUOTA_BYTES`, `MAX_UPLOAD_BYTES`, `MAX_HOUSEHOLD_MEMBERS`, `MAX_CONNECTORS` and
`MAX_PRIVATE_SHARES` are defaults. An administrator can also save these limits through the
`/api/entitlements` endpoint; a saved value takes precedence over the environment variable.

### Settings you should not change

The image sets `HOST`, `PORT` and `DATA_DIR`, and the home listener uses port 8090 inside the container
(`HOME_PORT`, which only matters when running without Docker). Change the published ports with
`OPENBACKY_PORT` and `OPENBACKY_HOME_PORT`, and keep the data in the `openbacky_data` volume.

### Keep these with your backups

Your backup of the `openbacky_data` volume already contains the generated keys. If you set
`CONNECTOR_ENCRYPTION_KEY` or `BETTER_AUTH_SECRET` yourself, store them in your password manager as well:
a restored server needs the same `CONNECTOR_ENCRYPTION_KEY` to use saved storage connections.
