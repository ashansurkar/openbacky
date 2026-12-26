# Changelog

## 0.4.7 — 2026-12-26

- **Back up the `openbacky_data` volume before upgrading.** On first start the database moves from
  schema 56 to 57. Going back to 0.4.6 afterwards needs that backup.
- **Album series.** Under **Albums → Series**, keep the albums from recurring outings together. Invite
  openBacky accounts to view or contribute and share one link with them. Only invited accounts can open it.
- **Downloads keep their names on Android.** Photos and files saved from the Android app no longer end
  up as `download.bin`. They keep their real name and open in the right app.
- **Auto Backup carries on after you sign out and back in** with the same account. This needs the next
  Android app update. A phone connected before this release keeps nothing on its first sign-out, so turn
  Auto Backup on once more after that.
- **Hide phone photos that are not backed up.** In the Android app, open **View options** in Photos and
  turn off **Include photos only on this phone**.

## 0.4.6 — 2026-12-25

- **Back up the `openbacky_data` volume before upgrading.** On first start the database moves from
  schema 55 to 56. Going back to 0.4.5 afterwards needs that backup.
- **Albums you add to show as recently updated.** Adding photos that are already in your library to an
  album, or a shared album's member adding theirs, now moves the album into **Recently updated** on the
  Albums page. Albums you added to before upgrading move there too.
- **Everyone with access hears about new photos.** People you share an album with through their own
  account now get the "added N photos" notification, as household members already did. With view-only
  access they see your name but not the names of other people who added photos.

## 0.4.5 — 2026-12-25

- Slideshow controls work again on the next photo when a video ends with **Playback** settings open.
- The database stays at schema 55. To return to 0.4.4, set `OPENBACKY_VERSION=0.4.4` and redeploy.

## 0.4.4 — 2026-12-25

- **See more of your videos.** The playback controls now fit on one slim row, even on phones
  in portrait. The buttons keep their full tap areas.
- **Slideshow controls hide after 3 seconds** and stay visible while paused. Tap or click
  the picture, move the mouse, or use the keyboard to bring them back. Tapping a video
  during a slideshow keeps it playing.
- The database stays at schema 55. To return to 0.4.3, set `OPENBACKY_VERSION=0.4.3` and redeploy.

## 0.4.3 — 2026-12-24

- **Choose how long photos stay on screen.** In the viewer, choose **More → Slideshow** to play
  photos and videos in order. Each photo now stays on screen for 3 seconds by default. Under
  **You → Slideshow → Photo duration**, choose from 1 to 60 seconds, including the previous
  8 seconds. The setting is saved on this device. Videos play to the end.
- Adding photos to an album now shows how many have been added. Signing out and other actions
  show progress while you wait.
- The database stays at schema 55. To return to 0.4.2, set `OPENBACKY_VERSION=0.4.2` and redeploy.

## 0.4.2 — 2026-12-22

- **One storage allowance for the household.** `STORAGE_QUOTA_BYTES` now limits everyone's files on the
  server's disk together. Before, each person could store up to the full amount, so two people could keep
  twice the allowance. **Storage** now shows how much the household uses and how much is left.
- Upgrade note: if everyone's files together already use more than `STORAGE_QUOTA_BYTES`, saving more to
  Local disk (uploads, copies, edited photos, moves from a storage connection) stops until you raise the
  setting or free up space. Existing files stay available, and files kept on storage connections don't
  count.
- No database change: the schema stays at 55, so you can go back to 0.4.1 by setting
  `OPENBACKY_VERSION=0.4.1`.

## 0.4.1 — 2026-12-20

- **Back up the `openbacky_data` volume before upgrading.** On first start the database moves from
  schema 53 to 55. Going back to 0.4.0 afterwards needs that backup. (0.4.0 moved databases to schema 53,
  not 52 as its notes said.)
- **Forgot administrator password?** If you forget the administrator password, set a new `SETUP_TOKEN` and
  restart openBacky. The sign-in page then shows **Forgot administrator password?**, which resets it with
  that key. Each key works once, whether it created the owner or reset a password, and only over your
  normal address, never the home-network address.
- Upgrade note: the `SETUP_TOKEN` set when the upgraded server first starts counts as used, so a key left
  over from creating the owner can't reset anything. When you need a reset, set a new key.
- **Guest names.** People adding photos through an album link can give their name. Only the album owner
  sees it, on the photos and videos that guest added, and the guest's browser remembers it for that link.
  The name is self-reported and grants no access.
- **View original in guest galleries.** When the owner allows original downloads, visitors to a shared
  guest gallery can choose **View original** to load a photo at full resolution.

## 0.4.0 — 2026-12-17

- **Back up the `openbacky_data` volume before upgrading.** On first start the database moves from
  schema 48 to 52. Going back to 0.3.0 afterwards needs that backup: an older release refuses the
  upgraded database.
- **Anyone can add photos.** An album owner can open a link that lets people without an account add
  photos and videos to the album for 1, 7 or 30 days. Guests can resume their own uploads in the same
  browser, and finished originals go to the owner's chosen folder or storage connection. New links are
  private. The owner can share the photos added through a link, or make them private again, without
  changing the link or its deadline. Owners find, copy and close active links in **Shared → Links**;
  closing a link stops uploads in progress.
- Optional home-network listener for faster uploads and streaming at home. Set `LOCAL_ORIGINS` to the
  server's home address, such as `http://192.168.1.20:8090`, and publish it with `OPENBACKY_HOME_BIND`.
  Browsers on the home network can sign in there with a password, and the Android app (0.4.35 or newer)
  uses it for backups and uploads. `PUBLIC_ORIGIN` stays the address for passkeys, share links and sign-in
  elsewhere, and must be `https` to use `LOCAL_ORIGINS`. The home listener refuses Tailscale devices and
  anything that arrives through a proxy or tunnel.
- Upgrade note: the Compose files now also publish port 8090 on `127.0.0.1`, even with the home listener
  off. If something else on the server already uses port 8090, set `OPENBACKY_HOME_PORT` to a free port
  before upgrading.
- Sharing a folder is now a separate step: the sheet says who can already open the folder and shares
  only when you press **Share folder**. If the access list can't load, it says so instead of showing an
  empty list.
- Photos scrolls again after you move a photo to Trash from the viewer.
- The update notice for administrators now points to the release notes, which cover both upgrading
  with a downloaded Compose file and with a server panel.

## 0.3.0 — 2026-12-13

- First stable self-hosted release. It is 0.3.0-rc.2 promoted unchanged: the same application
  code, rebuilt and published as `0.3.0`. Servers on 0.3.0-rc.1 or 0.3.0-rc.2 see it as an
  update. Set `OPENBACKY_VERSION=0.3.0` and redeploy.

## 0.3.0-rc.2 — 2026-12-12

- Show the server version on the You and Account pages, and tell administrators when GitHub has a
  newer release, with a link to its notes. Release images check GitHub twice a day;
  `OPENBACKY_UPDATE_CHECK=0` turns that off, and self-built images never check.
- Choose the release with `OPENBACKY_VERSION` in the Compose file, with or without Dokploy.
  `OPENBACKY_IMAGE` still sets a full image or digest.
- Check that a Docker Hub release matches its GitHub tag file by file (`scripts/verify-release.ts`).

## 0.3.0-rc.1 — self-hosted beta preparation

- Remove a Backblaze key committed to `.env.example` (now rotated). Publish the
  self-hosted source as a history-free archive (`scripts/public-source.ts`) that
  leaves out private tooling, and scan commits and PRs for secrets with gitleaks.
- Correct the self-hosted schema to 41 in the README, release and recovery guides.

- Keep the app and share links out of search results: every page and API
  response sends `X-Robots-Tag: noindex, nofollow`, the shell has a robots meta tag, and
  `/robots.txt` allows crawling so search engines can read that instruction.

- Preserve exact Bun/component source notices and native Sharp README license
  bundles; record source hashes for regenerating the notice collection.
- Confirm the Docker Hub namespace and correct current schema/local-quota
  guidance for the release candidate.

- Package the MIT license, production dependency notices, exact Debian binary and
  source version inventory, FFmpeg build options and Bun revision in the image.
- Require patched Sharp and override older Sharp/devalue/source-map-js resolutions
  found by dependency auditing, and align the hosted media Sharp pin; remaining audit findings still need triage.
- Install only separately locked server dependencies in the API image, preserving
  tested AWS SDK resolutions and browser build notices; verify required runtime
  files, imports, lockfile parity and Sharp during packaging checks.
- Build the static frontend on the builder's native platform and install native
  dependencies for each target architecture.
- Apply available Debian stable updates in minimal API and hosted media runtimes,
  retaining UID 1000 volume compatibility; both architectures pass media and API
  qualification. Remaining unpatched OS findings still require review.
- Align the stale factory deploy rule/test with the current Gitea staging target.
- Restrict the Docker build context to required application source inputs, including
  the separately locked API and hosted media manifests.
- Add a pull-based release Compose file with a required explicit image reference,
  loopback binding, persistent volume and the existing container security settings.
- Refresh self-hosted installation, schema/upgrade, recovery and feature guidance;
  document private security reporting, distribution obligations and release gates.
- Update browser navigation, upload readiness and conditional cache-revalidation
  assertions to match current behavior.
- Enforce current owner connector availability on received media and metadata,
  inherited copy/move destinations and queued transfers, with a final availability
  check before publishing copied/moved metadata.
- Reserve normal batch and direct-copy quota before asynchronous storage work;
  release each durable reservation as its copy becomes visible.
- Record the isolated Playwright WebKit cross-reload Cache Storage limitation and
  keep separate logout cleanup coverage across browser profiles.
- Hold the data-directory lock through a separate SQLite exclusive transaction,
  allowing recovery after SIGKILL/PID reuse while excluding another API or backup.

No release tag, public image or compatibility guarantee is established by this
entry. The release record must identify the final source revision, image digests,
supported platforms, validation results and remaining limitations.
