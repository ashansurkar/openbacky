# License checks

Run `bun run licenses:check` from the repository root with Bun 1.4 or later.
It writes a local, gitignored `license-report.json`. The default check works
offline, including in a source archive with no Git history. A passing check
means the changes fit the recorded policy. It cannot establish ownership,
permission to use a service, or compliance with a distribution license.

## What blocks a change

- **Routine declarations** match complete expressions in
  `scripts/license-scan.ts`. Keep applicable copyright, license and attribution
  notices even for these packages. For DOMPurify's dual license the policy
  uses the Apache-2.0 option.
- **Tracked items** appear in every report. Each entry in
  `licenses/review.json` matches exact packages, versions, declarations and
  lockfiles or the Android release classpath. These are existing obligations or
  questions. Run `bun run licenses:check --strict` to fail on all of them.
- **Blocked items** include new unrecognized, missing, custom and copyleft
  declarations, changed or stale reviews, missing inventories, and changes to
  the inputs covered below. An incomplete scan exits unsuccessfully.

The staging and production checks run the policy and its tests, including in
PR validation. Changes to scanner code, inventories and review records require
a manual staging merge. The read-only weekly Gitea workflow also runs
`bun run licenses:check --verify-npm` against the public registry and
`bun run licenses:releases` against Docker Hub. Either failure needs attention.
Run those checks manually after publishing. The release check looks for a
matching `<version>-sources` tag for every stable release and prerelease,
including beta and RC versions. Publishing and auditing use the same version
rules. The suffixes `-sources`, `-amd64` and `-arm64` are reserved for auxiliary tags.
After the original rc.1 companion, it checks the layer identities and
the link to each runtime digest. The [publication gate](SOURCE_COMPANIONS.md)
checks the exact inventory and archive inputs. The weekly job cannot verify
every archive byte or detect offers made elsewhere.
An existing release finding does not block unrelated PRs.

## Updating the inventory

1. **Bun** — After updating manifests and frozen locks, run
   `bun run licenses:update`. The scanner queries public npm version metadata
   and compares the name, version and SHA-512 integrity with the lock. It
   includes all resolutions, including build tools, nested versions and
   optional binaries for other platforms. The root covers web, editor, Worker,
   infrastructure and Capacitor. Server, media and marketing video have separate
   locks. The marketing site has no dependencies of its own. A new dependency
   manifest needs a lock. Unsupported sources require an explicit review.
2. **Android** — Install root dependencies and use the project's JDK 21 and
   Android SDK. Run `bun x --no-install cap update android` in a fresh checkout,
   then `bun run licenses:android`. Gradle reads direct POM declarations for
   every selected Maven module on the app's release runtime classpath, including
   sync-core and plugin transitives. Missing declarations require investigation
   of parent POMs or upstream notices. CI fingerprints Gradle inputs and
   Capacitor resolutions. Version code and version name bumps are excluded.
   Android's `preReleaseBuild` checks the live resolved graph against the
   inventory. Test-only dependencies, Gradle plugins and tools outside the
   release graph need separate review.
3. **Assets** — Check provenance, redistribution rights and notices before
   running `bun run licenses:assets`. Inspect the SHA-256 changes to fonts,
   media, stickers, shipped artwork, binaries, Bun's notice bundle and credits.
   Record the creator, license and changes in
   [third-party notices](../THIRD_PARTY_NOTICES.md) or
   [marketing credits](../marketing-video/media-credits.md). A hash detects
   change only. Ignored source media, external services and copied source
   snippets require manual review.
4. **Images** — Review changes to image bases, package install instructions and
   service image references. Only the published self-hosted image (the root
   `Dockerfile`) must use the Bun version that `licenses/bun` covers. The hosted
   media container and the memory service are never distributed, so they may
   run any released `oven/bun` version, one per Dockerfile. The media
   container's Debian base and packages are still checked. The private memory
   service check only tracks image references. It cannot see packages inside
   external images or a tag
   that changes in place. Both product images inspect the actual Debian
   packages at build time. Missing copyright files, missing FFmpeg or Poppler,
   and unexpected FFmpeg licensing flags stop the build. Inspect
   `/app/licenses/debian-licenses.json` for binary and source versions, paths,
   hashes and license hints. Debian notices may contain multiple licenses or
   free-form text. The hints are incomplete and can include unused components.

Review the diff before committing inventory updates. Prefer changing the
dependency when its obligations cannot be met. If retaining a flagged package,
document the exact affected scope, the terms and the required action in the
review file. Remove obsolete entries. Refreshing metadata never creates a
review entry.

## Before distributing a release

- Follow the [self-hosted release gates](SELF_HOSTED_RELEASE.md) for every
  image digest and architecture. Retain notices, verify FFmpeg build options,
  and assemble the required matching source, patches, build and relinking
  materials for Debian, Bun and native dependencies such as Sharp and libvips.
  Test extraction of the source companion and make its location clear to
  recipients. A report or source archive of only openBacky is insufficient.
- For Android, verify the packaged OSS notices and applicable Google SDK terms.
  [Google's notice guidance](https://developers.google.com/android/guides/opensource)
  describes how to display third-party notices.
- For marketing video, check [Remotion 4.0.539's eligibility and use terms](https://github.com/remotion-dev/remotion/blob/v4.0.539/LICENSE.md),
  compositor binaries and media rights before rendering or distributing work.
  Some packages omit license metadata.
- For browser and hosted deployments, review code and assets actually delivered
  to users and any network-use terms. Escalate uncertain rights, linking,
  source offers and licensing decisions to counsel.
