---
title: Install with Docker Compose
description: Start openBacky on your server in a few minutes, create the administrator account and invite your household.
slug: install
order: 2
updated: 15 December 2026
---

These steps install the latest release of openBacky. Every command runs on the server.

Using a server panel such as Dokploy or Portainer? Follow
[Install with a server panel](#install-with-a-server-panel) instead of steps 1, 2, 3 and 6.

## 1. Create a folder and download the Compose file

```sh
mkdir openbacky && cd openbacky
curl -fsSL -o compose.yaml https://github.com/ashansurkar/openbacky/releases/latest/download/compose.release.yaml
```

The Compose file runs the release you downloaded it from, so openBacky changes version only when you
download a newer one. It runs the container with a read-only filesystem, no extra privileges and a named volume,
`openbacky_data`, that holds the database and your files.

## 2. Create the `.env` file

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

When everything is ready, the last log line starts with `Create the owner account with your SETUP_TOKEN.`

## 4. Create the administrator account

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

## Install with a server panel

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

### Dokploy

1. Create a project, then inside it choose **Create Service → Compose**.
2. Under **General → Provider**, choose **Git**, not GitHub. The GitHub option connects a GitHub account,
   which a public repository doesn't need. Enter the repository, branch and Compose path, leave **SSH Key**
   empty and choose **Save**. To paste the file instead, choose **Raw**.
3. Add the settings under **Environment**.
4. Under **Domains**, add your address for the `openbacky` service on port `8080`. Dokploy gets the HTTPS
   certificate.
5. Choose **Deploy**. To upgrade later, see [Updating to a new version](#updating-to-a-new-version).

### Portainer

1. Choose **Stacks → Add stack** and name the stack `openbacky`.
2. Choose **Git repository**, enter the repository, set **Repository reference** to `refs/heads/main` and
   **Compose path** to `compose.release.yaml`. To paste the file instead, choose **Web editor**.
3. Add the settings under **Environment variables**, then choose **Deploy the stack**.
4. Portainer has no domain settings. Put an HTTPS reverse proxy in front of port `8080` on the server.

Other panels work the same way when they accept a Git repository with a Compose path, or a pasted Compose
file.

## Fast access at home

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

## Updating to a new version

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
| You forgot the administrator password | Set a new `SETUP_TOKEN` (at least 24 characters) and restart openBacky, then choose **Forgot administrator password?** on the sign-in page. Or run `docker compose exec openbacky bun server/reset-password.ts` in an interactive terminal. In a server panel, run `bun server/reset-password.ts` in the container's terminal, or `docker exec -it <container> bun server/reset-password.ts` on the server. |
| The sign-in page says **This setup key was already used** | Each key works once. Set a different `SETUP_TOKEN`, then run `docker compose up -d`, or change it and redeploy in a server panel. |
