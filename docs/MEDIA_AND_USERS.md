# Media and user management

## Opening a photo

The signed-in viewer opens with the existing 1,440 px preview. It checks for
a verified copy on the Android phone that backed up the photo and for a
previously viewed original on the device. A retained original needs a fresh
download permission and file-version check. Both checks can succeed without
transferring the photo again.

After the preview settles for 750 ms, a larger JPEG, PNG, WebP or AVIF up to
16 MiB can upgrade automatically. The preview stays visible until the original
decodes. A quality change preserves the current zoom, pan and any gesture
already in progress. Leaving the photo cancels pending work. Data Saver, slow connections,
cellular and unidentified mobile networks leave the choice to **Original**.
The viewer can also switch back to the preview for the rest of that visit.
Public and guest links keep the manual control when downloads are allowed.

The original cache uses up to 64 MiB and 128 photos per signed-in account on
this browser or device. It evicts older entries and clears them at sign-out
or account change. Verified Android originals are read from the photo library
without creating a second persistent copy.

On Android, photos in the Photos timeline share a viewer and follow the same
order when you swipe or use Previous and Next. A photo that has never been
backed up opens from the phone. The viewer can show a local thumbnail while
Android confirms the signed-in account still owns this phone’s enrollment
and opens the full file. If the server is unreachable, the local thumbnail
remains available. For a backed-up photo, the viewer shows an authorized
server preview until it verifies the phone copy. Zoom and pan carry over when the original appears.
The Original control disappears when the phone original is on screen.
For cloud previews, both portrait and landscape currently use a 1,440 px
long edge, preserving the photo’s aspect ratio.

The initial setup creates an ADMIN. Public signup is unavailable. Administrators use Users to create ADMIN or MEMBER accounts, assign storage connections, reset passwords, disable accounts, and open user spaces. Creation and reset reveal a temporary password once; deliver it securely yourself. The member must replace it before file access. Password changes invalidate previous sessions. Disabled accounts lose sessions and share links; deleting an account requires it to be disabled and empty. An administrator cannot disable or demote their own account.

Members access only their own files and assigned cloud connections. Local disk is available to every active account. Administrators can open each member’s space explicitly. This is application-level privacy: instance administrators and host operators are trusted. Storage quota is an instance-wide logical limit, not a per-user quota.

Supported raster images, video posters and PDF first pages are processed asynchronously into 420px and 768px WebP previews. The 420px image is exposed as soon as its write completes; the same job continues toward 768px, and a later failure does not remove the first preview. Legacy 320px previews remain readable. One background worker processes persisted SQLite jobs, with three automatic attempts. Images are limited to 40 million pixels; sources default to a 512 MiB maximum. Remote originals stage locally once per job for preview generation. Decoder subprocesses have timeouts; this is not an OS sandbox for hostile documents. Keep decoders and dependencies maintained and size host resources appropriately.

The disposable cache defaults to 512 MiB, evicts least recently used entries, regenerates missing previews, and is removed alongside deleted files. It can be excluded from backups. Original files remain available when previews fail. Use Retry preview in the viewer after fixing decoder availability. Docker includes ffmpeg, Poppler, ExifTool and LibRaw; direct installations need them on PATH (embedded RAW previews use `exiftool`, and sensor decoding requires both `raw-identify` and `dcraw_emu`). PDF previews show the first page only.

Camera RAW photos (Sony ARW, Canon CR2/CR3, Nikon NEF/NRW, Adobe DNG, Fujifilm RAF, Olympus ORF, Panasonic RW2, Pentax PEF, Samsung SRW, Sigma X3F and the other extensions in `media-container/media-types.ts`) follow Immich's approach. ExifTool extracts the JPEG the camera embedded (`JpgFromRaw`, `JpgFromRaw2`, then `PreviewImage`) and that JPEG is used when its long side is at least 1440 px. Embedded JPEGs over 60 megapixels are reduced to the largest viewer size before rendering. A smaller or missing preview falls back to a half-size LibRaw decode with camera white balance; if LibRaw is missing, a smaller embedded preview is kept rather than failing. Before decoding, LibRaw must identify a sensor frame within the 100-megapixel budget. The decoder also runs with a 128 MiB output-file limit. Orientation, capture time and the real sensor dimensions come from the RAW file, and RAW files above 100 megapixels are refused. Browsers send no MIME type for RAW and several video containers, so both runtimes record the type implied by the extension at upload time. The original RAW stays downloadable and is never rewritten. `.ts`, `.jp2`, `.jxl`, `.bmp`, `.svg` and `.psd` are not treated as media because the bundled decoders cannot read them reliably (and `.ts` is usually TypeScript).

On an enrolled Android phone with local video playback support, the viewer plays a video directly from the phone, including before its first backup. For a backed-up video, openBacky checks the account and stored version, then verifies the parts read from the phone during playback and seeking. These checks use the network, but playing a matching copy transfers no video bytes from cloud storage. If the copy is missing, differs from the backup, or cannot be played by the WebView, a backed-up video uses normal cloud playback.

Cloud playback supports byte-range requests and the browser’s native codecs. Unsupported formats can be downloaded. Private videos on HTTPS object storage get five-minute signed URLs, which can remain usable until expiry after session/access revocation. Public-share playback stays behind the API so new requests respect expiry and revocation. Playback from server-local storage and HTTP storage endpoints also uses the API. Already transferred bytes cannot be recalled.

Thumbnails require the same file or share authorization as originals. Private responses and previews are not service-worker cached. Provider credentials are never embedded in the app; signed URLs are temporary access capabilities. The self-hosted encryption key lives in a separate server file or environment variable; the planned Cloudflare-secret cloud deployment is not part of this release.

Photo thumbnails keep the whole image in the small WebP and use a saved focus point when a grid or square tile crops it. The processor suggests a point from visual detail and color; this is not a face detector. Open a photo's information section below the image and choose **Custom thumbnail** to drag the large crop and save it. Arrow keys make small adjustments. **Revert thumbnail** in that section restores automatic framing. Customized tiles use the sharper viewer derivative when available; other tiles keep the smaller preview. The viewer keeps showing the full image. Older, already cropped thumbnails are regenerated after an owner changes their focus; the existing thumbnail remains available while that runs.

## Album highlights and videos

Every album with starred photos has a **Favourites highlight**: a photo story made from everyone's favourites, played in the app like a status update. It includes each photo in the album starred by the owner or a current signed-in album member, in album order. A photo appears once even when several people star it. This includes contributor uploads and photos linked from a contributor's Library while their contribution access is active. Stars on the same photo in the Library count too. The story reveals the selection without identifying who starred a photo. Nothing is rendered or stored for it: each photo is the preview the album already shows, so the story always matches the album and a new star appears at once.

The story shows each photo for four seconds, with a progress segment per photo (a single bar and a count for more than 30 photos). Photos close to the screen's shape fill it; others show whole over a soft, blurred copy of themselves, and each slowly zooms toward its focal point. Tap the right of the photo for the next one and the left for the previous one, press and hold to pause, swipe sideways between albums, and swipe down or press Escape to close. Pause and close are buttons, and Left and Right arrows step through photos. With reduced motion, photos do not zoom. A story shows an album's first 200 highlight photos.

On Photos home, **Highlights** sits above the date groups as a sideways row of tall tiles, one per album, each showing its album's cover. Tap a tile to play that album's story; **See all** plays every highlight in turn. An album card with a highlight shows a play badge: tap the cover to play it, or the album name to browse its photos. Inside the album, the highlight's photos crossfade in a taller header, about 60% of a phone screen, with **Play highlight** under the title; scrolling the photos folds it back into the usual compact header. With reduced motion the header shows the first photo still. On Android, add **openBacky Highlights** from the launcher's widget picker; its **Play all** button opens every highlight in openBacky.

**Sharing the highlight with album members.** By default everyone the album is shared with in openBacky can play its highlight. That includes household members and accounts in other households, at View, Contribute or Manage. They see it on Photos (marked **Shared by** the owner), on the album card and in the album's header. Access is checked on every request, so a member loses it when their share ends or the owner removes them. Email guests, public links and hidden collections never get it. In **Add → Album videos**, the owner can turn off **Share with album members**. Under **Photos in this highlight**, the owner can **Leave out** a starred photo without changing anyone's stars, and **Put back** restores it.

**Videos on demand.** In **Album videos**, choose **Create video** to export an MP4. Start with favourites, the whole album, or choose up to 15 individual photos and set their order. Choose a title, one, two or three seconds per photo, Soft dissolve, Fade through black or Straight cut, and Happy Loop or None. Play the finished video there or download it; a video longer than 15 photos plays and downloads in chapters of up to 15. Each video keeps its original selection when favourites change, and videos are private to the owner. Deleting a video only removes that video.

Videos are H.264 MP4s. A chapter whose photos are mostly portrait is vertical (720 × 1280) so it fills a phone held upright; otherwise it is landscape (1280 × 720). Each whole photo sits over a soft, dimmed copy of itself instead of flat bars. Squares do not count, and a tie stays landscape. Transitions fit within the selected pace. Music loops locally and fades out at the end. Inputs are JPEG, PNG or WebP, limited to 64 MiB and 48 megapixels each. Albums support 20 videos. Hosted households share 12 album-video render starts per UTC hour. Extra videos stay queued for the next hour. A busy encoder defers a job without consuming a start or a render attempt. Rendered files use a separate bounded video cache (256 MiB per owner, not counted towards storage plans) on the self-hosted data volume or in hosted managed storage. When it is full, a new render drops the owner's least recently played videos first, never one played or made in the last ten minutes; a dropped video is made again when someone tries to play it, or with **Make again**. Removing an album or video releases its files through background cleanup. Highlight videos rendered before stories are released the same way. The existing in-viewer slideshow remains available for instant playback.

## Slideshow

Open a photo or video in the Library, an album, or a shared collection and choose **More → Slideshow**. The viewer asks for fullscreen when available. The controls hide after three seconds of inactivity and stay visible when paused. Tap or click the picture, move the mouse, or use the keyboard to bring them back. A single tap on a video keeps it playing. Use the pause button to pause the slideshow.

Each photo stays on screen for **3 seconds** by default, starting when its preview appears. Change this under **You → Slideshow → Photo duration** on your device. Videos play to the end before the next item appears. The slideshow follows the collection's current sort and filters, skips PDFs, and loads later pages as needed. It stops at the last photo or video. A preview that cannot be generated is shown briefly before advancing.

To watch on a TV, use your phone or computer's screen-mirroring controls. Rotate a phone to landscape for a widescreen display.

This first version mirrors the device screen; it does not discover or connect to TVs itself. Video codecs must be playable on the controlling device. PDFs and other file types do not have a slideshow preview.

## Upload-to-thumbnail timing traces

Start the self-hosted API with `OPENBACKY_TRACE_MEDIA=1`, or set the same Worker variable in a hosted test environment, to emit structured `media_trace` JSON events for queue wait, remote-source staging, the first usable thumbnail, and the remaining preview variants. Events use the upload/entry UUID as `traceId`; they do not include filenames, object keys, account identifiers, or signed URLs.

Hosted traces also distinguish total time since commit from attempt-local dispatch wait and report container startup separately from request/processing time, plus the shard and bounded source, raster, metadata, encode, store, CPU and RSS measurements. Each container serializes requests in a bounded in-process FIFO, and its health response reports `queueDepth`; same-shard bursts wait instead of spending their retry budget on busy responses. `media_container_unavailable`, `media_container_rejected` and `preview_job_failed` classify startup/request infrastructure, busy capacity, source, decode and preview-store failures separately. These values are diagnostic samples rather than billing measurements; use them to decide whether queue scheduling, cold starts, CPU or memory is the limiting resource.

Open the Library with `?traceMedia=1` and keep browser developer tools open while uploading. The browser console emits matching JSON events for hashing, each chunk request, completion, Library refresh, thumbnail polling/fetch, and the image `load` event. `elapsedMs` is measured from the start of that upload in the current tab and `stageMs` is the time since its previous browser event. Use `?traceMedia=0` to disable browser tracing for the session. Match browser and server events by `traceId` to distinguish transfer time, queue delay, derivative processing, polling delay, download, and browser decode/display time.

## Guest upload links on hosted and self-hosted openBacky

In **Share album → Link → Anyone can add photos**, choose how guests share their contributions.

- **Collect privately** is the default. Guests can track their own uploads.
- **Shared gallery** lets anyone with the link browse previews of photos and videos added through that link. Other album items stay private. Enable **Allow original downloads** if guests should be able to save the original files.

Choose **Change visibility** to update an active link. The address, expiry and any printed QR codes stay the same. When you switch to **Shared gallery**, review the number of existing uploads and confirm sharing them. Everyone with the link can then see all completed uploads through it, including those added while it was private. Guests see a notice before choosing files. If you're upgrading an older installation, files that openBacky can't reliably match to this link stay private.

Switch back to **Collect privately** to hide the gallery, or turn off **Allow original downloads** to keep previews only. Guests keep copies they already saved. The gallery closes when the link expires or you choose **Close uploads**. Extend a link to keep its settings, or close it and create a fresh link to start with an empty gallery.

## Event collections on hosted openBacky

1. Create a private album for the event or open an existing album. In **More album actions → Event collection**, enter the event name and the local deadline for guest uploads. Existing albums keep their sharing settings and upload destination.
2. Choose **Create guest link**, then **Print QR sign** for the welcome desk, noticeboard or tables. **Copy guest link** lets you send the same invitation in a message. Guests can upload photos and videos without an account. Choose **Collect privately** or **Shared gallery** before creating the link. **Test as a guest** opens the same upload page.
3. Open **Event collection** to check the item count and space available for uploads. Each event can collect up to the household’s storage allowance, including pending uploads. Managed storage also needs room in the household. Connected storage providers may have their own limits. Extend the deadline for late arrivals or choose **Close uploads** to release unfinished reservations. Guests can retry interrupted uploads or reselect the original in the same browser.
4. Review the album and remove unwanted items. Choose **Publish album**, then **Copy album link**. Anyone who receives this separate link can save the selected originals in album order. Publication supports photos and videos owned by the organiser’s account, including guest contributions.
5. Recipients can **Save and verify in a folder** in supported browsers or download and extract the ZIP and choose **Check saved folder**. Each recipient can replace missing or mismatched files. Once the gallery and all originals pass, **Confirm receipt** acknowledges delivery to the organiser. Open **Album.html** offline or use a compatible local viewer for camera formats the browser cannot display.

The organiser sees the first confirmed receipt for the published edition. To share later additions or changes, choose **Withdraw album link** and publish again. Removing a published item or changing its original also requires a new edition. Previously saved copies remain on recipients’ devices.
