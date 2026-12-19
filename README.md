<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="static/icons/brand/whale-ink-128.png">
    <img src="static/icons/brand/whale-ink-dark-128.png" width="72" height="72" alt="">
  </picture>
</p>

<h1 align="center">openBacky</h1>

<p align="center"><strong>Family photo albums on your own server.</strong><br>
One album everyone adds to, one link the grandparents can open, and the originals stay on hardware you control.</p>

<p align="center">
  <a href="#run-it-with-docker">Run it</a> ·
  <a href="https://openbacky.com">Website</a> ·
  <a href="https://github.com/ashansurkar/openbacky/releases">Releases</a> ·
  <a href="https://play.google.com/store/apps/details?id=app.openbacky.android">Android app</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/desktop-album-dark.webp">
  <img src="docs/images/readme/desktop-album-light.webp" alt="A shared family album called Weekends open in a desktop browser, with beach and park photos added by two people">
</picture>

- **Everyone adds to one album.** Invite family members; their photos and videos arrive in full quality, marked with who added them.
- **Share with one link.** Anyone with the link can look, no account needed. Add a password, turn off downloads, or revoke it.
- **Back up your phone.** The Android app copies your camera roll to your server. On iPhones and computers, upload through the web app.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/phone-album-dark.webp">
    <img src="docs/images/readme/phone-album-light.webp" width="30%" alt="The family album on a phone">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/phone-shared-link-dark.webp">
    <img src="docs/images/readme/phone-shared-link-light.webp" width="30%" alt="The same album opened from a shared link, without an account">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/phone-highlights-dark.webp">
    <img src="docs/images/readme/phone-highlights-light.webp" width="30%" alt="A highlight story made from everyone's favourite photos">
  </picture>
</p>

It keeps your documents and folders too, with search, favourites and trash. Starred photos become a highlight story, and you can edit a photo or turn it into a card. Files live on local disk, or in an S3-compatible bucket you connect.

Rather not run a server? [openbacky.com](https://openbacky.com) hosts it for you.

## Run it with Docker

You need Docker with Compose v2, on an amd64 or arm64 machine. The [self-hosting guide](docs/self-hosting/install.md) walks through every step.

```sh
mkdir openbacky && cd openbacky
curl -fsSL -o compose.yaml https://github.com/ashansurkar/openbacky/releases/latest/download/compose.release.yaml
cat > .env <<EOF
PUBLIC_ORIGIN=http://localhost:8080
SETUP_TOKEN=$(openssl rand -base64 32)
EOF
docker compose up -d
```

Open **http://localhost:8080** in a browser on the server, or from another computer through an SSH tunnel such as `ssh -L 8080:127.0.0.1:8080 you@your-server`. Enter the `SETUP_TOKEN` from `.env` as the **Setup key** and create your account. Then add your family under **You → Household** and share an album with them.

## Reach it from other devices

The Compose file listens only on the server itself (`127.0.0.1:8080`), so nothing is exposed by accident. To use openBacky from phones and other computers, point a domain at your server or use a tunnel, put an HTTPS reverse proxy in front of port 8080 (`Caddyfile.example` shows Caddy on the same machine), set `PUBLIC_ORIGIN` in `.env` to that exact address, including `https://`, and run `docker compose up -d`. If `PUBLIC_ORIGIN` doesn't match the address in the browser, sign-in fails with "Origin is not allowed". In the Android app, choose **Use your own server** and enter that address. Using Dokploy, Portainer or another server panel? Follow [Install with a server panel](docs/self-hosting/install.md#install-with-a-server-panel).

## Your photos stay yours

- Originals and metadata stay on your server, or in the bucket you connect.
- The self-hosted web app loads no analytics. With default settings, the server's only automatic outside request is a twice-daily check of GitHub for a newer release, which it shows to administrators; `OPENBACKY_UPDATE_CHECK=0` turns it off. Storage connections you add talk to that provider. If you set up browser notifications, the server sends empty wake-up messages through the browser's push service (Google, Mozilla or Apple).
- The Android app includes Google's Firebase and Play services libraries for the hosted service's push notifications and Google sign-in. Connected to your own server, it never asks Google for a push token, and Google sign-in is not offered.
- Files are not end-to-end encrypted: whoever runs the server can read them. Protect the server and its storage, use HTTPS for remote access, and keep tested backups.

## Upgrade and back up

The Compose file runs the release you downloaded it from, so openBacky changes version only when you download a newer one. To upgrade, read the release notes in the [changelog](CHANGELOG.md) and back up first. Then, in the `openbacky` folder:

```sh
curl -fsSL -o compose.yaml https://github.com/ashansurkar/openbacky/releases/latest/download/compose.release.yaml
docker compose up -d
```

Current self-hosted SQLite schema is **55**. Migrations run forward at startup and an older version won't start on a migrated database, so rolling back means restoring the pre-upgrade backup. See [Updating to a new version](docs/self-hosting/install.md#updating-to-a-new-version).

Back up the whole data volume regularly and test that you can restore it. [Backup, restore and rollback](docs/RECOVERY.md#with-docker) has the commands. If you connected cloud storage, test an old backup only on a copy that can't write to or delete from that bucket: a restored copy resumes its queued deletions when it starts.

## More guides

- [Configuration](docs/self-hosting/configuration.md): every setting and its default.
- [If something goes wrong](docs/self-hosting/install.md#if-something-goes-wrong), including a forgotten administrator password.
- [Cloud storage](docs/CONNECTORS.md): Backblaze B2, Amazon S3 and other S3-compatible buckets. Connections are experimental, so try a spare private bucket first.
- [Build from source and development](docs/DEVELOPMENT.md).

## Limits

- Run one openBacky process per data volume. Replicas and shared SQLite volumes are not supported.
- There is no end-to-end encryption, email password reset, antivirus scanning, content indexing or automatic off-site backup.
- The browser app can't guarantee background uploads on phones, offline reload or push delivery, and push notifications to the Android app aren't available for self-hosted servers yet.
- The automated tests don't cover live storage providers, real phones or every platform.

## License

openBacky's own code is MIT licensed; see [LICENSE](LICENSE). The Docker image
also bundles separately licensed software including FFmpeg and Poppler. See
[third-party notices](THIRD_PARTY_NOTICES.md). The corresponding source for each
image is published on Docker Hub under the same version with a `-sources` suffix;
see [source companions](docs/SOURCE_COMPANIONS.md).
An MIT application license does not replace dependency redistribution duties.
The sample photos in the README screenshots are credited in
[docs/images/readme/CREDITS.md](docs/images/readme/CREDITS.md).

## Forks and contributions

openBacky doesn't accept pull requests. It is developed in a private repository, and each release is published here as a single commit.

You're welcome to fork it. The MIT license lets you use, change and share the code, commercially too, as long as you keep the copyright notice and the license text. Please give your fork its own name and logo, so nobody mistakes it for openBacky, and set `OPENBACKY_RELEASES_URL` so its update notices follow your releases instead of openBacky's.

Bug reports and ideas are welcome in [GitHub issues](https://github.com/ashansurkar/openbacky/issues). Report security problems privately as described in [SECURITY.md](SECURITY.md). Most of the code is written with AI coding agents; [AI_DECLARATION.md](AI_DECLARATION.md) explains how.
