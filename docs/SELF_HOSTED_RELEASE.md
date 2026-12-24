# Self-hosted release

This is the distribution checklist for the Bun/SQLite edition. Hosted Cloudflare
deployment, Android store publishing and remote migrations have separate gates.
0.3.0 is the first stable release: on 2026-12-13 the owner promoted 0.3.0-rc.2 to
it unchanged. Publish later versions through `self-hosted-release.json`, use a prerelease
tag such as `0.3.1-rc.1` for candidates, and never publish a `latest` tag.

## Release inputs and acceptance

Use one exact reviewed commit and preserve its evidence privately under
`factory/evidence/<task>/`. Rebuild and repeat affected checks after a change.

- [ ] Final source commit is reviewed, staged through the project PR workflow,
  and approved for public distribution. No real data, secrets, internal evidence,
  memory records or credentials are in the source archive or image layers.
- [ ] `bun run check`, `bun run build`, self-hosted API/storage/migration/recovery
  suites and supported browser journeys pass on the candidate. Record browser
  limitations explicitly; a skipped check is not a pass.
- [ ] Build **and run** `linux/amd64` and `linux/arm64` images. Emulated validation
  must be labeled; native hardware acceptance is preferable for performance claims.
- [ ] Use each exact image to verify owner setup, sign in/out, household isolation,
  resumable/idempotent uploads, downloads/ranges, sharing/revocation, image/video/PDF
  previews, trash and persistence after restart.
- [ ] Back up a stopped candidate instance, restore into a new volume, then boot
  the restored instance from the same image. Verify original/avatar hashes,
  account access, unfinished-upload resume and regenerated previews. Test supported
  historical schema upgrades and rejection of newer databases.
- [ ] Independent security review is complete; release-blocking findings are fixed
  and rechecked. Scan runtime OS/npm dependencies and record accepted exceptions.
- [ ] Each advertised live provider is qualified for this candidate; otherwise
  label the connector experimental. Local S3 fixtures do not qualify AWS/B2.
- [ ] Supported browsers/platforms, known issues, changelog, HTTPS/proxy guidance,
  backup/upgrade instructions and private security contact are published.
- [ ] Third-party source materials and notices below are complete and reviewed.
- [ ] Registry namespace, public source destination and release support scope are
  selected by the operator. Test anonymous image pulls before announcement.

## Build and distribute

Docker Hub repository `ashishansurkar/openbacky` is the selected primary public
registry. The operator-owned namespace was verified during setup on 2026-10-22.
The registry is a download service; customers run their own instance. Do not
require access to private Gitea. Publish a reviewed public source archive and
installation files from the same commit alongside each image. The private
repository's history is never published: it contains a since-rotated storage credential.
Create the archive with
`bun scripts/public-source.ts "$RELEASE_COMMIT" openbacky-"$RELEASE_VERSION"-source.tar.gz`.
It holds that commit's tree without Git history and leaves out private agent, CI,
memory and hosted-deployment tooling, and the hosted service itself: the Cloudflare
Worker (`cloudflare/`), its Wrangler configuration, the tests that only cover it and
the docs on operating it (all listed in the script). Public docs name those docs as
plain paths rather than links. Code shared by both runtimes stays, and tests that cover
both run only their self-hosted case there (`tests/runtimes.ts`). Unpack it into an
empty directory and run `gitleaks dir --config .gitleaks.toml .` there before
installing anything; it must report no leaks. Then run `bun install --frozen-lockfile`,
`bun run check`, `bun run build` and `bun run test` there before publishing it.

Example build commands, after choosing the namespace and a final commit:

```sh
docker buildx build --pull --no-cache --platform linux/amd64,linux/arm64 \
  --build-arg VERSION="$RELEASE_VERSION" --build-arg REVISION="$RELEASE_COMMIT" --build-arg CHANNEL=release \
  --tag "$RELEASE_IMAGE:$RELEASE_VERSION" --sbom=true --provenance=mode=min \
  --output type=oci,dest=candidate.oci.tar .
```

The example writes a local artifact and does not publish. Qualify both platforms
from that candidate using a compatible OCI importer/registry; alternatively load
and qualify separate platform builds, then test the final multi-platform digest.
Use the same build inputs and verify the final per-platform digests. Include a
dependency SBOM, vulnerability report, checksums, source materials and build
revision in the release assets. Never put secrets in Docker build arguments.

Public registry push, public source visibility and announcements are explicit
operator actions after acceptance. Publishing uses a token restricted to the
selected image repository. Never put a token in a command, URL, source file or log.
Do not reuse application provider keys or a personal Git credential for CI.

## Automatic publishing after production

The `publish-self-hosted` job in `.gitea/workflows/production.yml` publishes the version named in
`self-hosted-release.json`, and only after production has deployed that exact commit from `main`.
Changing that file is the release decision: a PR that changes it, the publishing or verify scripts,
the public-source export, the Dockerfile or `.dockerignore` never merges automatically. Most production deploys keep the version, so the job finds it already
published and stops. Otherwise it follows the order below. It scans the public tree for secrets before
pushing anything, image included; publishes the GitHub release as a draft until `compose.release.yaml`
is attached; and pushes GitHub `main` and the tag atomically. Its steps are skipped once finished, so a
failed run can be repeated (a leftover draft is finished), and it refuses a version that Docker Hub already has from another commit.
A version with a hyphen, such as `0.3.1-rc.1`, is published as a GitHub pre-release and is not announced.

Hosted openBacky reports the same version, from the same file, in `/api/server-info` and on the You
page. Its `revision` is the commit each hosted deploy was built from, so it can run newer code than
the published image while showing the same version.

One-time setup in the Gitea repository settings:

- Secret `DOCKERHUB_TOKEN`: a Docker Hub access token with read and write access to
  `ashishansurkar/openbacky` only. Variable `DOCKERHUB_USERNAME`: its Docker Hub user name.
- Secret `GHUB_PUBLISH_TOKEN` (Gitea rejects secret names that start with `GITHUB_`; the job passes it to its steps as `GITHUB_PUBLISH_TOKEN`): a fine-grained GitHub token for `ashansurkar/openbacky` only,
  with Contents read and write.
- Variable `SELF_HOSTED_PUBLISH_ENABLED=true`. Without it the job never runs.

On GitHub, turn off pull requests (Settings → General → Features) and leave issues on. openBacky
doesn't take outside changes, and the job replaces the whole tree on GitHub `main` with each release,
so anything merged there would be lost.

To release: add a `## <version>` section to `CHANGELOG.md` (it becomes the release notes), set
`self-hosted-release.json` to the new version, and take it through staging to production. The guides
need no edit: they link the latest release's Compose file, which names its own version.

## Publish order and update notices

Release images ask GitHub's latest-release API twice a day and show administrators a notice
when a newer release exists (`OPENBACKY_UPDATE_CHECK=0` turns this off). Only images built with
`--build-arg CHANNEL=release` count as release images; one built from source with `compose.yaml`
does not check unless `OPENBACKY_UPDATE_CHECK=1`. Pre-releases and drafts
are never announced. Publish in this order, so a notice never points at a missing image:

1. Push the multi-platform image to Docker Hub as `ashishansurkar/openbacky:<version>`, built
   with `--build-arg CHANNEL=release`.
2. Push the public source to GitHub and tag it `v<version>`, with `compose.release.yaml` attached.
3. Run `bun scripts/verify-release.ts <version>`. It hashes the source files inside the amd64 and
   arm64 images and compares them with the GitHub tag, plus the image labels and `build-info.json`.
   It must report that Docker Hub matches GitHub. The prebuilt web app is not compared.
4. Publish the GitHub release. Publish it as a normal release when running servers should
   announce it; a pre-release is not announced.

The `compose.release.yaml` attached to each release runs that release: `scripts/self-hosted-publish.ts`
replaces the source file's required `${OPENBACKY_VERSION:?…}` with `${OPENBACKY_VERSION:-<version>}`.
The README, the install guide and its agent prompt therefore link
`releases/latest/download/compose.release.yaml` and never name a version, and a release needs no
documentation edit. Operators upgrade by downloading the newer file, or choose a version with
`OPENBACKY_VERSION` (or a full `OPENBACKY_IMAGE`), which overrides the file's own. The source copy, which
server panels deploy from GitHub `main`, still requires `OPENBACKY_VERSION`. 0.3.0 was published with an
unstamped file; on 2026-12-15 it was replaced by the same file stamped with 0.3.0 and the new header
comment. Distribute `compose.release.yaml` as `compose.yaml`:

```sh
docker compose pull
docker compose up -d
```

The operator sets `SETUP_TOKEN` (at least 24 random characters) before the first start;
openBacky never generates a setup key. Complete setup at `http://localhost:8080`, or behind
an HTTPS proxy with the matching `PUBLIC_ORIGIN`. The value is ignored once the owner
exists and can then be removed. Never put it in a bug report.
For a nondefault host port, set both `OPENBACKY_PORT` and `PUBLIC_ORIGIN`.

Server panels can deploy `compose.release.yaml` straight from GitHub `main` (see the install
guide), so the newest Compose file also runs older images that an operator has pinned with
`OPENBACKY_VERSION`. Keep each change backward compatible: give new settings defaults that
older images ignore, and never rename or remove a setting an existing install uses.

## Licenses and corresponding source

Keep the existing MIT license for openBacky's own code. MIT permits commercial
redistribution and modification; changing that policy requires a separate decision.
Retain bundled components' own licenses. The image has `/app/LICENSE`,
`/app/THIRD_PARTY_NOTICES.md`, `/app/licenses/npm/inventory.json`,
`/app/licenses/build/inventory.json` (including bundled Svelte/SvelteKit notices),
`/app/licenses/debian-packages.tsv`, `/app/licenses/ffmpeg-build.txt` and
`/app/licenses/bun-revision.txt`, `/app/licenses/bun/THIRD_PARTY_LICENSES.txt` and
`/app/licenses/bun/inventory.json`; Debian notices remain under `/usr/share/doc`.

The Debian FFmpeg binary enables GPL components and Poppler is GPL software.
Prepare exact corresponding source and build/packaging materials required by the
licenses, including transitive libraries, Bun's bundled components and native
npm binaries. Match **source package versions** (which can differ from binary
versions) to the inventory. Keep required copyright notices and upstream license
texts. Inventories, links to latest source and an SBOM alone do not fulfill a
corresponding-source distribution requirement.

`scripts/collect-debian-sources.sh` can run in a disposable, root-owned copy of
the **exact candidate image**, with a new output directory mounted at `/sources`:

```sh
docker run --rm --user root --entrypoint sh \
  --mount type=bind,src="$PWD/scripts/collect-debian-sources.sh",dst=/collect.sh,readonly \
  --mount type=bind,src="$SOURCE_DIRECTORY",dst=/sources \
  "$CANDIDATE_IMAGE" /collect.sh /sources
```

This container needs network access and never mounts application data or provider
credentials. It downloads exact Debian source packages, records failures and exits
unsuccessfully if any are unavailable. Use Debian snapshots for missing versions;
do not substitute newer source and call the collection complete. This helper
covers Debian only: separately assemble source/build materials for Bun and native
npm components, audit the inventory, and publish the reviewed companion archive
alongside the binary release. Record where recipients obtain it and retain it for
the applicable license period. Complete this gate before redistributing images.

The Bun notice bundle is generated from exact source archives and locked
JavaScript/Rust package sources, preserving unmodified license text bytes and
archive/path hashes. With the release source companion unpacked, regenerate it
without networking or executing third-party build code:

```sh
python3 scripts/collect-bun-notices.py SOURCE_MATERIALS licenses/bun
```

This preserves a conservative source-notice superset. It does not replace the
source companion or establish which optional code is linked into a binary.
Sharp's native package README contains its upstream consolidated license texts;
the npm notice collector preserves that README as well as separate notices.

Sources: [FFmpeg legal guidance](https://ffmpeg.org/legal.html),
[Debian source package format](https://www.debian.org/doc/debian-policy/ch-source.html),
[Docker multi-platform builds](https://docs.docker.com/build/building/multi-platform/),
[SBOM/provenance](https://docs.docker.com/build/metadata/attestations/).

## Dependency audit checkpoint — 2026-10-18

The local npm audit identified a relevant Sharp/librsvg advisory. The candidate
now requires Sharp 0.35.5 or newer and overrides older nested copies; devalue and
source-map-js also receive compatible patched resolutions. The separately locked hosted media
container uses the same patched Sharp pin; it has not been deployed. Rebuild from the
updated lockfile and repeat media, browser and packaging checks.

The full development/native/tool dependency graph still reports 69 advisories
across eight package names, including Capacitor Android, cookie, Hono tooling,
tar and Undici. Several are absent from the production install or belong to the
Android build, but that alone is not an accepted exception. Triage exact versions,
bundled browser code and reachable paths; record fixes or operator-approved
exceptions before distribution. No Android security clearance is implied by this
self-hosted qualification.

The approved Trivy scan was followed by local remediation and a second scan of
both rebuilt architectures using Trivy 0.76.0 and the 2026-10-18 database. The API
and hosted media Dockerfiles now use updated Debian trixie runtimes, retain Bun
1.4.0 and run as UID 1000. The API installs only its five declared direct server
dependencies from `server/package.json` / `server/bun.lock`; installed production
packages fell from 123 to 46. Browser build notices remain in the image, with
inventory scope described in `THIRD_PARTY_NOTICES.md`.

Per architecture, OS findings fell from 999 to 835 records: **1 critical / 216 high**
remain, plus lower-severity records. All 164 records with a reported fix were
removed, including 56 critical/high records. No installed Node package has a
finding in this scan. The remaining 79 Node records identify preserved build
license manifests, whose executable packages are absent from server
`node_modules`. These records remain visible in the unfiltered raw reports.
The remaining libxml2 critical finding and media/dependency advisories without a
reported fix still require vendor/reachability review and explicit disposition.
No finding is accepted or suppressed; this is not vulnerability clearance.

Both exact API images passed synthetic setup, account isolation, uploads/ranges,
shares/revocation, previews, restart/SIGKILL, stopped-instance backup/fresh-volume
restore and previous-candidate data compatibility checks. Connector and HDR tests
also passed inside each image. Both hosted media images built from the repository
root context and processed real PNG/MP4/PDF fixtures locally; Worker validation was
a dry run only. AMD64 execution was emulated on Colima. Physical Safari/iOS and
live-provider acceptance remain open.

Raw vulnerability reports and full CycloneDX SBOMs are retained privately with
image identities and checksums. Separate installed-runtime SBOMs exclude only
`/app/licenses` metadata during inventory generation; the vulnerability scans do
not exclude that path. Rebuild, requalify and rescan the final committed release
images before distribution.

When updating server dependencies, first qualify the root dependency graph, then
regenerate the dedicated server lock from those tested resolutions. Packaging
tests require matching direct versions/ranges and full resolution/integrity
records from the root lock. Build the frontend on the builder's native platform;
install native server packages separately for each target architecture.

Upstream: [Sharp/librsvg advisory](https://github.com/lovell/sharp/security/advisories/GHSA-wq5f-xc86-pv6w).

## Dependency audit checkpoint — 2026-12-02

Trivy 0.76.2 scanned both images built from `main` `68f38b8`; the two architectures matched.

- **Shipped JavaScript:** no critical or high finding. Hono 4.13.14 had four medium and one low
  advisory (CSRF, form-validation and routing authorization bypasses); both runtimes now use 4.13.16.
- **Licence manifests:** every critical/high JavaScript record came from copied `package.json` files
  under `/app/licenses/build`, which install nothing. They are now kept as `package.json.notice`, so
  image scanners no longer report them as installed packages.
- **Debian:** 2 critical and 72 high unique CVEs, none with a published fix. The critical FFmpeg
  `deband` filter bug is unreachable (openBacky passes only fixed filter chains). Most other FFmpeg
  findings sit in demuxers, protocols, hardware decoders, encoders or filters openBacky never uses.
- **FFmpeg input limits:** every FFmpeg and ffprobe run on uploaded media, in both runtimes, now uses
  `FFMPEG_INPUT_LIMITS`: local files only, the container allowlist and a decoder allowlist that leaves
  out VVC, CFHD, RASC, Dirac, Huffyuv and PNG-in-video. The poster metadata probes previously had no
  protocol or format limit. AV1 and the other common decoders remain reachable by accounts that can
  upload; the operator accepted that for the beta, to be rebuilt when Debian publishes fixes.
- Remaining OS findings (util-linux, gnupg, OpenSSL, curl, SQLite, cJSON, libxml2, expat, TIFF and
  others) are not reachable from request or upload data: the server uses Bun's own TLS and SQLite,
  runs without a shell or setuid, and blocks network protocols in FFmpeg. Accepted for the beta.

Rebuild with `--pull --no-cache` on release day and rescan before publishing.

## Updates and rollback

Keep a versioned image reference; do not silently change a published version tag.
Stop the application, take and verify a complete recovery point, then change the
image and start it. Never run two APIs against the same volume. Current self-hosted
schema is **55**, enforced by `server/core.ts`. Migrations run forward at startup.
Rollback requires both the old image and a pre-upgrade data snapshot. Never boot
an older image against a database already migrated by a newer release.

Use `docs/RECOVERY.md` for checksum-verified backup/restore and test the procedure
on a new volume before changing a real instance. Backups include account/session
material and encryption keys; keep them private and encrypted at rest. Remote
provider bytes need their own backup/retention policy. Do not use `down -v` as an
update command: it deletes the persistent volume.

After the release candidate period, repeat candidate acceptance on the final fixes and promote
the tested digest to the stable version. A release candidate test is not V1 acceptance.

## Known browser limitations

The Playwright 1.63 WebKit build on the current macOS test host loses Cache Storage
records on page reload, including a minimal HTML page with no openBacky code.
Chromium retains the same record. The cross-reload reuse assertion is marked
`fixme` in WebKit projects, rather than weakening fresh authorization or counting
a redownload as cache reuse. Separate browser checks cover authenticated previews,
original access and logout cleanup on all supported test profiles. Physical Safari
and iOS persistence remain an acceptance gate; no offline-reload guarantee is made.
