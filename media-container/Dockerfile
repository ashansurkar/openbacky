FROM oven/bun:1.5.0-debian AS dependencies
WORKDIR /app
COPY media-container/package.json media-container/bun.lock ./
RUN bun install --frozen-lockfile --production

FROM debian:trixie-slim AS runtime
RUN apt-get update && apt-get upgrade -y --no-install-recommends \
    && apt-get install -y --no-install-recommends ca-certificates libstdc++6 ffmpeg poppler-utils libimage-exiftool-perl libraw-bin \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 1000 bun && useradd --uid 1000 --gid 1000 --create-home bun
COPY --from=dependencies /usr/local/bin/bun /usr/local/bin/bun
RUN ffmpeg -hide_banner -filters 2>/dev/null | grep -q ' zscale ' && ffmpeg -hide_banner -filters 2>/dev/null | grep -q ' tonemap ' \
    && exiftool -ver >/dev/null && command -v dcraw_emu >/dev/null && command -v raw-identify >/dev/null
WORKDIR /app
COPY --from=dependencies /app/node_modules ./node_modules
COPY media-container/license-scan.ts ./licenses/scan-debian.ts
RUN bun licenses/scan-debian.ts
COPY media-container/photo-edit/color.ts media-container/photo-edit/detail.ts media-container/photo-edit/pixels.ts media-container/photo-edit/geometry.ts media-container/photo-edit/perspective.ts media-container/photo-edit/recipe.ts media-container/photo-edit/validate.ts media-container/photo-edit/library-copy.ts ./photo-edit/
COPY media-container/render-photo.ts media-container/happy-loop.ogg media-container/album-film-contract.ts media-container/album-film.ts media-container/server.ts media-container/processor.ts media-container/photo-capture-time.ts media-container/raw.ts media-container/media-types.ts media-container/video.ts media-container/video-contract.ts media-container/focal-point.ts media-container/preview-contract.ts media-container/poster.ts ./
USER bun
EXPOSE 8080
CMD ["bun", "run", "server.ts"]
