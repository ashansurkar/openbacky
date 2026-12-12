---
title: Install with Docker Compose
description: Start openBacky on your server in a few minutes, create the administrator account and invite your household.
slug: install
order: 2
updated: 12 December 2026
---

These steps install openBacky **0.3.0-rc.2**, a release candidate. Every command runs
on the server.

## 1. Create a folder and download the Compose file

```sh
mkdir openbacky && cd openbacky
curl -fsSL -o compose.yaml https://github.com/ashansurkar/openbacky/releases/download/v0.3.0-rc.2/compose.release.yaml
```

The Compose file runs the container with a read-only filesystem, no extra privileges and a named volume,
`openbacky_data`, that holds the database and your files.

## 2. Create the `.env` file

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

Every other setting is optional. See [Configuration](configuration.md).

## 3. Start openBacky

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

## 4. Create the administrator account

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

## 5. Invite your household

Open **You → Household** and add each person. openBacky shows a temporary password once; give it to them
privately. They choose their own password when they first sign in, and each person gets a private space.

## 6. Reach it from other devices

The Compose file only listens on the server itself (`127.0.0.1:8080`), so nothing is exposed by accident.
To use openBacky from phones and other computers:

1. Point a domain or subdomain at your server, or use a tunnel.
2. Put an HTTPS reverse proxy in front of port `8080` of the server.
3. Set `PUBLIC_ORIGIN` in `.env` to the exact HTTPS address and run `docker compose up -d`.

HTTPS is required for passkeys and for installing the app on phones. Uploads are sent in 8 MiB parts, so
they also work through proxies that limit request size, such as Cloudflare.

## Updating to a new version

When a newer release is published on GitHub, administrators see a notice on the You and Account
pages, with a link to its release notes. The server never updates itself.

1. Read the release notes for the new version.
2. Stop openBacky and back up the whole `openbacky_data` volume.
3. Change the version in `.env`, then run `docker compose pull` and `docker compose up -d`. Compose
   files from releases after 0.3.0-rc.1 read `OPENBACKY_VERSION`, such as `OPENBACKY_VERSION=0.3.0`;
   the 0.3.0-rc.1 file reads the full `OPENBACKY_IMAGE`.

openBacky upgrades its database automatically when it starts. An older version refuses to start on a
newer database, so keep your backup until you are happy with the new version.

## Stopping and removing

- `docker compose stop` stops openBacky and keeps everything.
- `docker compose down` removes the container and keeps your data volume.
- **Never run `docker compose down -v` unless you mean to delete every file and account.**

## If something goes wrong

| What you see | What to do |
|---|---|
| The setup page says **Set SETUP_TOKEN…** or **must be at least 24 characters** | Add or lengthen `SETUP_TOKEN` in `.env`, then run `docker compose up -d`. |
| `Another OpenBacky process owns this data directory` in the log | Another openBacky container is using the same volume. Stop it first. |
| Sign-in works on the server but not through your domain | Make sure `PUBLIC_ORIGIN` exactly matches the address in the browser, including `https://`. |
| You forgot the administrator password | Run `docker compose exec openbacky bun server/reset-password.ts` in an interactive terminal. |
