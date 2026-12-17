# Self-hosted source companions

For an openBacky image on [Docker Hub](https://hub.docker.com/r/ashishansurkar/openbacky/tags),
append `-sources` to the full version, including any prerelease suffix.
For example, `0.3.0` pairs with `0.3.0-sources`. Always use the matching version.

## Retrieve the source

Use a new directory. Allow several GB for the image and extracted files.
The companion is a file archive for both architectures. Its platform label
is `linux/arm64` even when you are retrieving the amd64 sources. Docker only
needs to create a stopped container to copy the files out.

```sh
version=0.3.0
image="docker.io/ashishansurkar/openbacky:${version}-sources"
docker pull --platform linux/arm64 "$image"
container=$(docker create --platform linux/arm64 "$image" /unused)
docker cp "$container:/release" "./openbacky-$version-sources"
docker rm "$container"
cd "./openbacky-$version-sources"
sha256sum -c SHA256SUMS
```

On macOS use `shasum -a 256 -c SHA256SUMS`. Read `BUILD_AND_RELINK.md` before
rebuilding. The archive includes the public application snapshot, frozen
lockfiles, license texts, Debian packaging and source archives, Bun and
JavaScriptCore inputs, Sharp and libvips recipes, native patches and Rust crates.
The per-platform inventories record exact Debian source versions and FFmpeg
configuration. Check `release.json` against the runtime index and platform
manifests listed by `docker buildx imagetools inspect ashishansurkar/openbacky:$version`.
The public snapshot and original build revision may have different Git IDs.

## Release process

The production job runs after the release commit has passed validation and
the production deployment. It uses the existing scanned public tree. The
signed-in publishing steps use the configured repository credentials. The
source collector needs only public downloads.

1. BuildKit uploads the linux/amd64 and linux/arm64 images by digest, with
   provenance and SBOMs. The version tag does not exist yet.
2. Read the exact index and platform manifests by digest. Check both image
   labels, build metadata, native versions and source archive commit.
3. Combine the source package and source version columns from both Debian
   manifests. Read suite names and index hashes only from the plaintext that
   `gpgv` verifies for trixie, security and updates. Verify the SHA-256 of every
   source part against the index or the pinned base file list. Preserve epochs
   when matching versions.
4. Reuse the immutable public rc.1 companion layer for unchanged sources.
   A new OCI layer replaces the application and release metadata, adds
   changed Debian parts and SHA-512-checked server npm archives, and hides
   obsolete files using OCI whiteouts. Native Sharp packages use the
   corresponding build sources under `source-materials/sharp`.
   Each image is independently extractable. The old tag does not need to
   be pulled separately.
5. Check the resulting file list and hashes. Publish the source tag, then
   read it back and verify the revision, runtime digest and both layer
   digests. Only then assign the version tag to the exact runtime index.
6. Publish the GitHub source and tag, run the existing source comparison
   and finish the release with a link to this guide. The weekly audit
   checks for missing or mismatched tags.

The release runner needs Python 3.10+, `gpgv`, `curl`, `tar`, `sha256sum`,
Docker with Buildx and Bun. CI fetches a checksum-pinned crane binary for Linux
amd64 or arm64. No application data, private worktrees or evidence directories
are inputs to the companion. The first standalone rc.1 archive predates the
new label scheme.

## Recovery and review

- Retry the same checked release after a transient failure. With a verified
  source tag already present, the job reuses its runtime digest. A different
  commit, mismatched tag or unexpected source layer requires investigation.
  Never retag another release's companion to clear the audit.
- If a Debian version has left the signed indexes, recover that exact version
  using [Debian snapshots](https://snapshot.debian.org/) and verify the signed
  index and source parts before extending the collector. Missing inputs stop
  publication. A changed Bun or Sharp build needs a newly reviewed set of
  native source materials and build instructions.
- Historical repairs use the original runtime digest, original release
  revision and an independently checked public archive. The collector accepts
  `--source-commit` for a separately committed public tag. After verification,
  `scripts/publish-companion.ts backfill` requires an existing runtime and can
  only create the matching source tag. Never pass the current branch's source
  for an earlier build.
- Run `bun run licenses:releases` and test a fresh extraction after publication.
  Keep the artifacts available for the required period. Checksums do not
  establish legal clearance or bit-for-bit reproducibility. Review the
  [release requirements](SELF_HOSTED_RELEASE.md) for every distribution.
