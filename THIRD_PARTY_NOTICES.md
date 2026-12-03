# Third-party software

openBacky's own code is distributed under the accompanying MIT `LICENSE`.
Bundled dependencies retain their own copyright notices and licenses; the MIT
notice does not replace or relicense those components.

The self-hosted image contains:

- Bun and its bundled components: https://github.com/oven-sh/bun/blob/bun-v1.4.0/LICENSE.md.
  `/app/licenses/bun-revision.txt` identifies the exact runtime revision.
  `/app/licenses/bun/THIRD_PARTY_LICENSES.txt` preserves source license texts,
  with exact source/package paths and hashes in `/app/licenses/bun/inventory.json`.
  The collection is a conservative source-notice superset; inclusion of a license
  text does not mean all code from that source package is linked into the runtime.
- Server JavaScript packages, including the AWS SDK and Sharp/libvips.
  `/app/licenses/npm/inventory.json` records their exact versions, declared
  licenses and copied notice locations. Original package metadata and shipped
  root LICENSE/COPYING/NOTICE files are preserved alongside it.
- Browser code, including Svelte/SvelteKit and media, icon and animation libraries,
  bundled into the static frontend. `/app/licenses/build/inventory.json` and its
  notices preserve a conservative superset of build dependencies. Their presence
  as license metadata does not mean their executable packages are installed in
  the server's `node_modules` directory.
- Debian packages, including FFmpeg, Poppler, ExifTool, LibRaw and their dependencies. Exact binary
  and source versions are listed in `/app/licenses/debian-packages.tsv`. Debian
  copyright/license files remain in `/usr/share/doc/<package>/copyright` and
  common license texts in `/usr/share/common-licenses`.
- Archivo variable font assets (weight and width axes, Latin and Latin
  Extended subsets, from `@fontsource-variable/archivo` 5.3.0), copyright 2020
  The Archivo Project Authors, under the SIL Open Font License 1.1 at
  `static/fonts/Archivo-LICENSE.txt` in the source distribution. The marketing
  site ships byte-identical copies of the same two files with that licence at
  `marketing-site/assets/fonts/LICENSE.txt`, served as `/assets/fonts/LICENSE.txt`.

The Debian FFmpeg build enables GPL components, including libx264. Its exact build
options are in `/app/licenses/ffmpeg-build.txt`. Poppler is also GPL software. ExifTool (Perl Artistic or GPL) and the LibRaw tools
(LGPL 2.1 or CDDL 1.0) read camera RAW files. These
executables run as separate processes; do not describe the whole container as
MIT-only. See https://ffmpeg.org/legal.html, https://poppler.freedesktop.org/, https://exiftool.org/ and https://www.libraw.org/.

## Corresponding source and release materials

Before redistributing an image, the release operator must prepare and publish the
exact corresponding source, Debian packaging/patches and build instructions
required by the bundled components' licenses, including their dependencies.
Match the source versions to the image's manifest, not to the latest upstream
release. Preserve the notices in binary and source distributions. An upstream
homepage, package inventory or SBOM alone is not a substitute for required source.

See `docs/SELF_HOSTED_RELEASE.md` for the source-material and publication gates.
This notice documents included software; it is not a claim that an unpublished
candidate has completed redistribution clearance.
