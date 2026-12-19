FROM --platform=$BUILDPLATFORM oven/bun:1.4.0-debian AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun run check && bun run build \
    && bun scripts/runtime-notices.ts node_modules licenses/build

FROM oven/bun:1.4.0-debian AS runtime-deps
WORKDIR /app
COPY server/package.json server/bun.lock ./
RUN bun install --frozen-lockfile --production
COPY scripts/runtime-notices.ts /collect-notices.ts
RUN bun /collect-notices.ts node_modules licenses/npm

FROM debian:trixie-slim AS runtime
RUN apt-get update && apt-get upgrade -y --no-install-recommends \
    && apt-get install -y --no-install-recommends ca-certificates libstdc++6 ffmpeg poppler-utils libimage-exiftool-perl libraw-bin \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 1000 bun && useradd --uid 1000 --gid 1000 --create-home bun
COPY --from=runtime-deps /usr/local/bin/bun /usr/local/bin/bun
RUN ffmpeg -hide_banner -filters 2>/dev/null | grep -q ' zscale ' && ffmpeg -hide_banner -filters 2>/dev/null | grep -q ' tonemap ' \
    && exiftool -ver >/dev/null && command -v dcraw_emu >/dev/null && command -v raw-identify >/dev/null
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080 DATA_DIR=/data
WORKDIR /app
ARG VERSION=0.3.0-dev
ARG REVISION=unknown
# Only the release pipeline passes CHANNEL=release; it is what turns on the update check by default.
ARG CHANNEL=source
LABEL org.opencontainers.image.title="openBacky" \
      org.opencontainers.image.description="Self-hosted personal file manager" \
      org.opencontainers.image.version=$VERSION \
      org.opencontainers.image.revision=$REVISION \
      org.opencontainers.image.licenses="MIT"
COPY --from=build /app/build ./build
COPY --from=runtime-deps /app/node_modules ./node_modules
COPY --from=build /app/licenses ./licenses
COPY --from=runtime-deps /app/licenses/npm ./licenses/npm
COPY LICENSE THIRD_PARTY_NOTICES.md ./
COPY licenses/bun ./licenses/bun
COPY server ./server
COPY media-container/photo-edit ./media-container/photo-edit
COPY media-container/render-photo.ts media-container/happy-loop.ogg media-container/album-film-contract.ts media-container/album-film.ts media-container/processor.ts media-container/media-types.ts media-container/photo-capture-time.ts media-container/raw.ts media-container/preview-contract.ts media-container/focal-point.ts media-container/video-contract.ts media-container/video.ts media-container/poster.ts ./media-container/
COPY src/lib/event-album.ts src/lib/guest-name.ts src/lib/content-fingerprint.ts src/lib/diagnostic-id.ts src/lib/collection-query.ts src/lib/photo-calendar.ts src/lib/document-files.ts src/lib/file-type-filter.ts src/lib/library-access.ts src/lib/library-listing.ts src/lib/album-people.ts src/lib/album-uploaders.ts src/lib/media-diagnostic-contract.ts src/lib/native-sync-contract.ts src/lib/notification-copy.ts src/lib/server-info.ts src/lib/release-updates.ts src/lib/viewer-original.ts ./src/lib/
COPY server/package.json ./package.json
COPY media-container/license-scan.ts ./licenses/scan-debian.ts
RUN bun licenses/scan-debian.ts
RUN test -s server/index.ts && test -s build/index.html && test -s licenses/build/inventory.json \
    && bun -e "const sharp=require('sharp');if(!sharp.versions.vips)process.exit(1)" \
    && dpkg-query -W -f='${binary:Package}\t${Version}\t${source:Package}\t${source:Version}\n' > licenses/debian-packages.tsv \
    && ffmpeg -hide_banner -buildconf > licenses/ffmpeg-build.txt 2>&1 \
    && bun --revision > licenses/bun-revision.txt \
    && printf '{"version":"%s","revision":"%s","channel":"%s"}\n' "$VERSION" "$REVISION" "$CHANNEL" > build-info.json
RUN mkdir /data && chown bun:bun /data
USER bun
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD bun -e "fetch('http://127.0.0.1:8080/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["bun", "server/index.ts"]
