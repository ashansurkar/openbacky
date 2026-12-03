#!/bin/sh
# Run only in a disposable copy of the candidate image, without application data.
set -eu
destination=${1:?Usage: sh collect-debian-sources.sh NEW_OUTPUT_DIRECTORY}
mkdir -p "$destination"
if [ -e "$destination/source-packages.tsv" ]; then
  echo 'Choose a new source output directory.' >&2
  exit 1
fi
dpkg-query -W -f='${source:Package}\t${source:Version}\n' | sort -u > "$destination/source-packages.tsv"
cp /etc/apt/sources.list.d/debian.sources "$destination/debian.sources"
sed -i 's/^Types: deb$/Types: deb deb-src/' /etc/apt/sources.list.d/debian.sources
apt-get update
cd "$destination"
: > unavailable.tsv
while read -r package version; do
  if ! apt-get source --download-only "$package=$version"; then
    printf '%s\t%s\n' "$package" "$version" >> unavailable.tsv
  fi
done < source-packages.tsv
if [ -s unavailable.tsv ]; then
  echo 'Exact sources are unavailable for some packages; see unavailable.tsv. Do not publish this as a complete source bundle.' >&2
  exit 1
fi
find . -type f ! -name SHA256SUMS -exec sha256sum '{}' \; > SHA256SUMS
echo 'Exact Debian sources collected. Bun/native npm source obligations require a separate review.'
