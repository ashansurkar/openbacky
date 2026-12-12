# Editing photos and creating album highlights

Product interaction study for openBacky, 4 December 2026. The evidence below comes from published product guides and the supplied pCloud screenshots. The priorities are product hypotheses for a personal photo library. The sources describe how the tools work and provide no usage-frequency data for openBacky.

## The editing session

Start with three jobs someone can finish in under a minute: reframe an off-centre subject, rescue a dim photo, and give a photo a different look. Each has a clear result a person can judge on the photo itself. Birthday cards, collages and album highlights are creation flows with their own entry points. Asking someone who just opened one photo to choose a movie template would slow down all three everyday jobs.

| Job | Market evidence | openBacky interaction and acceptance |
| --- | --- | --- |
| Reframe a photo | Lightroom offers a draggable composition, boundary handles, aspect presets and a straighten wheel. The pCloud reference groups social formats with aspect ratios. [Lightroom crop](https://helpx.adobe.com/lightroom/mobile/crop-and-transform/crop-photos.html) | Open Crop on the entire upright photo. Choosing Square, 4:5 or 9:16 creates a frame with room to move. Drag inside to move it over the stationary image. Drag a corner to resize around the opposite corner. A locked frame keeps its ratio to the edge. Free allows independent width and height. Show dimensions, darken the discarded area and draw thirds inside. Applying the crop is one undo step. Reopening shows the full photo and restores the saved frame. |
| Level a horizon or correct orientation | Lightroom distinguishes quarter turns from fine straightening. Its wheel previews continuous rotation. [Lightroom geometry](https://helpx.adobe.com/lightroom/mobile/crop-and-transform/crop-photos.html) | Rotate 90° carries the crop with the subject. Flip left/right or up/down in Crop. Use the labelled straightening slider in 0.1° increments, align the horizon against the grid and reset the angle independently. Keep empty triangles outside the exported frame. Test with a tilted sea horizon and a portrait with EXIF rotation. |
| Fix a backlit or dark photo | Lightroom Auto derives several exposure and colour adjustments and leaves the resulting slider values editable. [Lightroom Auto](https://helpx.adobe.com/be_en/lightroom/mobile/adjust-light-and-color/apply-auto-settings.html) | One tap on Auto correction updates the photo and exposes the values used. Start with bounded exposure, shadows and highlights. The user can lift shadows again while keeping their chosen filter. Repeating Auto on the same crop must produce the same result. Undo restores the entire previous setting in one step. Evaluate faces against a bright window, night scenes, and already well-exposed photos before expanding Auto. |
| Refine light and colour | Lightroom separates overall exposure from highlights and shadows. The pCloud Adjust reference groups light and colour separately from fine detail. [Lightroom Light panel](https://helpx.adobe.com/ca/lightroom/mobile/adjust-light-and-color/adjust-light-in-photos.html) | Scrub a labelled slider while watching the photo. Centre means neutral. Show the current value and allow keyboard increments. Releasing the slider records one edit. Compare against the source and back without losing the open tool. Reset adjustments keeps the crop and look. Put grain, sharpness and vignette behind a later detail panel. |
| Give a photo a look | Apple Photos applies a named filter, lets the user set its strength and supports comparing against the original. The pCloud reference previews different looks on the same photo. [Apple Photos filters](https://support.apple.com/en-ie/guide/iphone/iphb08064d57/27/ios/27) | Preview Original, Classic, Sepia, Film and Mono on thumbnails of the user's composition. Selecting a look replaces the previous one. Strength blends from 0 to 100%. Original removes only the look. Use the same transform for the thumbnail, preview and export. |
| Add “Happy birthday” | Google Photos Markup offers fonts, alignment, background fill or outline and direct placement by dragging the text box. [Google Photos Markup](https://support.google.com/photos/answer/6128850?co=GENIE.Platform%3DAndroid&hl=en) | Add text on the photo and start typing immediately. Tap the text to edit it again. Drag the box to position it, resize with a handle, and show a centre guide when aligned. Offer a few fonts, alignment, colour and a high-contrast backing. Store its position relative to the finished composition. Keep editable text when changing ratio, and show any clipping before Save. Test a two-line greeting on a bright and a dark background. |
| Build a themed collage | Google Photos lets users select photos, choose a layout, replace or reorder tiles and zoom photos within a tile. [Google Photos collages](https://support.google.com/photos/answer/12637115?co=GENIE.Platform%3DAndroid&hl=en) | From multi-select choose Create collage. Preview populated layouts for the selection count, starting with Grid, Birthday and Travel. Tap a tile to reframe its photo. Use a separate Swap action to exchange two tiles. Offer Replace, spacing and background. Changing theme retains photos and order. Show the final aspect before saving an independent image. Test a portrait face in a wide tile and replacing a single tile. |
| Create a short album film | Google Photos highlight videos support changing the selection, reordering clips and choosing music. [Google Photos highlight videos](https://support.google.com/photos/answer/6128862?co=GENIE.Platform%3DAndroid&hl=en-GB) | Start Create video from a curated album with favourites preselected. Show a playable draft above an ordered strip of photos. Add, remove, reorder, change pacing and edit the title. Choose portrait or landscape, adjust each subject's framing, and allow silence. Show the running duration and preview from the selected scene. Save creates a separate named film. |
| Keep one favourites film current | The automatic favourites rule is specific to openBacky. Google Photos provides a reference for editable highlight videos. [Google Photos creations](https://support.google.com/photos/answer/6128862?co=GENIE.Platform%3DAndroid&hl=en-GB) | One album card labelled **by openBacky** refreshes when the album owner's eligible starred photos change. Preserve album order. Coalesce rapid changes and publish only the latest revision. Show Updating on the same card. Withdraw an obsolete cut immediately when a source loses permission. With zero eligible photos, retire the cut. With one photo, show a short single-photo clip. Create my own starts an independent project. Editing or refreshing the automatic film must leave manual versions intact. |

### Layout

The library editor opens full screen over the viewer, on the same background and
with the same rounded controls. The top bar holds close, the file name with the
output size in pixels, and **Save edited copy**. Undo, redo, copy and paste
edits, **Compare original**, **Zoom to 100%** and **Rotate 90°** float over the
bottom of the photo area in two slim translucent pills (38px buttons with
full-height touch areas), so the photo keeps that space. With room to spare the
photo sits clear above them; when it needs the full height it reaches under
them. Only the pills take touches, so drags and taps between them reach the
photo; reduced transparency and forced colours make the pills solid. Tapping the
photo also toggles the comparison. One floating panel holds the active tool. On
phones it sits under the photo with **Crop**, **Filters**, **Light**, **Colour**
and **Detail** tabs at the bottom, within thumb reach. From 900px it sits beside
the photo with the tabs on top. On a narrow phone the tool buttons narrow to
40px.

- **Filters** shows each look on the photo. Choosing one adds its strength
  slider in space kept for it, so the photo does not move.
- **Light** starts with **Auto** and **Restore**, then a brightness histogram of
  the edit, then Exposure, Contrast, Highlights, Shadows, **Whites** and
  **Blacks** (Whites and Blacks move only the ends of the range). **Colour** holds
  Warmth, **Tint** (green to magenta), **Vibrance** (muted colours change most)
  and Saturation. On phones one slider shows at a time: a chip per control picks
  it, and each chip shows its value once it changes, so the values Auto chose
  stay visible. From 900px every slider in the tab shows. Sliders fill from their
  neutral point. Each tab has its own reset (Reset light also removes Restore).
- **Detail** holds **Sharpness** (0 to 100), **Clarity** (-100 to 100),
  **Vignette** (darken or lighten the corners of the finished picture, -100 to
  100) and **Grain** (fine monochrome noise sized to the photo, 0 to 100), with
  chips on phones as in Light and Colour. Sharpness is an unsharp mask on brightness one source
  pixel wide; the smallest differences (noise, skin, sky) are eased in. Clarity is
  local contrast in the midtones over 1/150 of the photo's long side; negative
  Clarity softens. Both change brightness only, weighted by opacity so colour
  under transparent pixels never leaks. Fine sharpening is faint when the whole
  photo fits the screen, so in Detail the zoom follows the chosen control:
  Sharpness, Clarity and Grain show 100% on the photo's subject (its focus point,
  or measured; the centre in the standalone editor) and Vignette shows the whole
  photo. Once the zoom is moved by hand it stays where it is. Leaving Detail
  returns to fit unless the zoom was moved by hand. A photo no larger than the
  screen stays at fit.
- **Zoom**: a double tap, a pinch, Ctrl or Cmd with the scroll wheel (or a
  trackpad pinch) or **Zoom to 100%** zooms in, up to twice 100%; one finger,
  a drag or the scroll wheel pans; a double tap or the button returns to fit.
  100% shows one photo pixel per screen pixel, and a tag shows the zoom level.
  The fitted preview scales at once and the visible part is then drawn sharp at
  that size (lighter while a slider moves). A single tap waits briefly for a
  second tap before comparing. Zoomed in, the comparison keeps the framing and
  drops only colour and detail, so the same spot can be compared. Crop, a turn,
  undo and redo of a framing change return to fit.
- **Restore**, beside Auto, fixes faded or tinted photos such as old prints and
  scans. A faded print's cast changes with brightness (shadows may turn purple
  while midtones turn warm), so Restore averages the colour of the photo's darkest
  1%, middle half and brightest 1% by brightness. Each channel is stretched so the
  darkest colour becomes black and the brightest white (at most fourfold, so noise
  is not amplified), and its midtone curve is bent so the middle colour becomes
  neutral grey. This removes the cast and the washed-out look together. Fixing
  only each channel's own extremes pinned the two ends and could push the midtones
  into the opposite cast, turning a magenta print green. Tap Restore again to
  remove it. A photo that already uses the full range with neutral midtones shows
  "The colours already look balanced" and nothing changes. The measured levels
  are stored in the edit, so the saved copy matches the preview. Restore with a
  midtone curve is a version 4 recipe; earlier Restore edits keep rendering as
  they were.
- **Copy edits** and **Paste edits** sit beside Undo and Redo. Copying keeps the
  look, the light, colour, detail and effects settings, and whether Restore is on; crop, rotation
  and flips belong to one photo and are not copied. Pasting measures Restore again
  for the photo it lands on. The copied edits stay in this browser until replaced.
  Pasting onto many photos at once waits for editing photos in place, so a batch
  does not leave dozens of separate copies in the Library.
- **Crop** replaces the tabs with ratio chips (each with a small outline of its
  shape), a row of rotate, flip, shrink, enlarge, fine positioning and full-frame
  tools, the straightening slider, then **Cancel** and **Apply crop**. Save waits
  until the crop is applied or cancelled. In the Library a new ratio frame starts
  on the photo's subject: the focus point openBacky keeps for thumbnails, album
  covers and highlight stories (set by hand or measured on an uncropped preview),
  following any quarter turns and flips. Without one, or on a straightened photo,
  the editor measures the subject from the pixels. A frame the person has already
  moved is never moved for them. The standalone editor centres new frames.

The editor opens the original file. The preview is drawn from it at the screen's
own pixel size (the displayed size times the device pixel ratio, never larger
than the original and at most 4096 px), so on screen it is as sharp as the
original. While a slider or the straightening control moves, it draws at up to
1280 px so it keeps up, then sharp again on release. Saving renders the full
original on the server.

A camera RAW cannot be drawn by a browser, so the editor opens a picture the
server makes from it (`rawEditSource` in `media-container/raw.ts`): the camera's
embedded JPEG when it is close to full size, otherwise LibRaw's decode of the
sensor data (half size above 26 MP). A saved copy is rendered from the same
picture, so the preview and the copy match. A RAW is only ever saved as a copy:
the editor shows one **Save copy** button, which adds an edited JPEG beside the
untouched RAW.

Colour, detail and effects run in bands of rows with the same code in the
browser and the media container (`photo-edit/pixels.ts` and `detail.ts`). Each
band is read with the rows Clarity and Sharpness reach on either side and written
only after the next band is read, so a band's pixels match editing the whole
picture at once and a full-size photo needs only a band-sized second buffer. The
zoomed view draws its part with the same margin. Every size is relative to the
photo, so a preview shows what the saved photo looks like at that size.
Without straightening the browser and Sharp produce the same pixels; straightened
photos differ only by each one's resampling. Recipes that use Whites, Blacks,
Tint, Vibrance, Sharpness, Clarity, Vignette or Grain are version 5, and settings
left at neutral are dropped, so a media container that predates them refuses only
recipes that really use them (a retryable error) and older recipes render
unchanged.

Closing with unsaved edits asks **Discard your edits?** in a centred card, with
focus on **Keep editing**. Colours come from the chosen theme; the standalone
editor uses Harbour.

### Straighten a print

For a print, album page or document photographed at an angle: **Crop → Straighten
a print** shows the whole photo with four handles. Drag each onto a corner of the
print (arrow keys move a focused handle by a pixel, Shift by ten; pressing away
from a handle picks up the nearest corner). **Straighten** turns the outline into
a flat, rectangular picture, and cropping, turns, flips, straightening, filters
and Restore then apply to it. The outline cannot fold over itself, and an outline
too small to use keeps **Straighten** disabled. **Adjust print outline** reopens
it; **Remove** goes back to the whole photo.

The flat picture's width is the longer of the print's top and bottom edges. Its
height follows the print's real proportions, recovered from the perspective with
the camera centre at the middle of the photo (Zhang & He's whiteboard method).
When the print is tilted about only one axis the focal length cannot be
recovered, so a typical phone camera (about 70° across) is assumed; a flat-on
photo keeps its edge lengths. The warp is one shared function, so the preview
(drawn at screen resolution and cached while only colours change) matches the
saved photo. Recipes with a perspective fix are version 3; an older renderer
refuses them rather than saving a photo without it. On phones the button replaces
the crop panel's drag hint, so the photo keeps its room.

### Edit in place

In the Library, **Save** changes the photo itself; **Save as a copy** (the icon
beside it) still adds a separate edited photo. The original file is never
changed: phone backup matching and Free up space read its bytes. What is stored
is the recipe (always relative to the original) and one full-size edited version
beside it, so:

- Opening the editor again starts from the original with the saved edits
  applied, and Save stays disabled until something changes.
- Everyone who sees the photo (album members, links, highlight stories) sees the
  edit: previews are rebuilt from the edited version, and downloads serve it.
  Download options offer **Edited** and **Original** (`?original=1`, for anyone
  allowed to download). The photo keeps its original date and orientation.
- **More → Revert to original** (owner only) asks first, then removes the edited
  version and rebuilds previews from the original.
- Copying an edited photo (Copy to a folder, Save to Library from an album)
  copies what people see: the edited version becomes the new photo.
- On a phone, the viewer no longer substitutes the phone's own copy for an edited
  photo, because that copy is the unedited original.
- The edited version counts towards storage. Each save writes a new file and
  removes the previous one; permanent deletion removes it too (self-hosted:
  `DATA_DIR/edits/<id>/`; hosted: `openbacky/edits/<household>/<id>/`, queued for
  removal by a database trigger and cleared by the scheduled cleanup).
- Self-hosted backups include `edits/`. A missing edited version is rebuilt from
  the original and the recipe on the next download, and at startup.
- Not yet covered: hosted photos stored in a connected bucket (copy only);
  **Create video** exports still use original photos; and on hosted, an edit saved
  while the photo's first previews are still being made can be overwritten by
  previews of the original until the next edit or **Retry preview**.

### Make a card

Open a photo, choose **More → Make a card**, and the card designer opens full
screen in the editor's style. A card carries the photo, so it is offered only where
the photo may be downloaded and there is a place to save it: your own Library
photos, your own albums, and albums shared with you (including view-only ones).
Shared photos without download, public links and guest views do not offer it.

- **Design**: fourteen templates drawn from the person's own photo and words, each
  with its own composition: Photo and words (full photo), Birthday, Christmas
  (pine green, the photo in a cream border under a gold bow, "Merry Christmas" in
  script), New Year (photo edge to edge over midnight, a gold title, no year in the
  words), Season's greetings (light, arch photo, Botanical line art in sage, for
  families of any faith), Invitation
  (arch), Thank you, Save the date (round portrait), Congratulations (photo edge
  to edge over a colour field), Anniversary (white instant-photo frame), Welcome
  baby (soft rounded photo, the name large), Festival (deep colour, gold title,
  "Happy Diwali" by default), Get well soon (photo and words side by side) and
  Graduation (left-aligned). On phones the templates scroll sideways at a fixed
  size; on wider screens they sit in three columns. Three sizes (Square 1:1, Portrait
  4:5, Story 9:16, saved at 2160 px wide), and a few background colours per
  template. Template colours are fixed, so a card looks the same whatever app
  theme made it. Switching template or size keeps the words already typed.
- **Words**: Title, Subtitle and Details, each with a typeface (Modern, Elegant,
  Playful, Handwritten, Script), size, colour, alignment and Plain, Shadow or Box
  behind the words. Elegant, Playful and Handwritten include Devanagari, so Hindi
  and Marathi greetings keep the chosen typeface. Words sit centred under the
  photo until moved; drag them on the card, or use the arrow keys or Move buttons.
  While dragging, words snap to the card's vertical and horizontal centre lines,
  which show while they hold there. **Tilt** turns the selected words up to 20°
  either way about their centre (the box behind them turns too).
  **Reset positions** restores the template's placement. Lines break only between
  words; a word too long for its box makes the block smaller rather than splitting.
- **Frame** (in Design): one decoration around the whole card, or None. Nine
  frames, chosen from 2026 trend research (Pinterest's 2026 report, Canva's
  "Imperfect by Design", current invitation and photo trends): Hand-drawn, Film
  strip, Scrapbook (washi tape on the photo's top corners), Ribbons & bows,
  Confetti edge, Botanical line art, Art Deco gold, Marigold toran and Mandala
  corners. Each is drawn in code so it fits Square, Portrait and Story. Picking
  another replaces it; most offer a few colours, and an unchosen colour follows
  the background so the frame stays visible (white on dark cards, ink on light).
  A frame sits above the photo and below the words, stickers and pen, and the
  words step in to stay clear of its edge, shrinking a little if they would not
  otherwise fit (words the person has sized or placed are left alone). Birthday
  suggests Confetti edge, Christmas Ribbons & bows in gold, New Year Confetti edge
  in gold and silver, Season's greetings Botanical line art in sage, Save the date
  Art Deco gold, Anniversary Botanical line art and Festival Marigold toran; like
  stickers, a suggestion follows the template until the person changes it.
- **Stickers**: 48 colourful stickers (Microsoft Fluent Emoji, flat style, MIT
  licence) in six groups: Celebrate, Love, Festival, Baby, Achievement and Nature.
  The group matching the template shows first. Most templates suggest one or two
  stickers at the photo's corners or in the margins, clear of the words. Tap a
  sticker on the card to choose it: the panel then reads **Replace …**, tapping
  another sticker swaps it in place (same position, size and tilt), and **Size**,
  **Tilt** and **Remove sticker** change it. **Add new** (or nothing chosen) adds
  the next tapped sticker near the middle. Stickers drag and snap to the centre
  lines like words; arrow keys nudge a focused sticker and Delete removes it.
  Stickers sit above the words and below the pen. Switching template keeps your
  own stickers (suggestions you have not changed follow the new template), and
  switching size moves them with the card. The files are bundled under
  `/stickers` (square SVGs declared at 1024 px so Safari draws them crisply), so
  every device draws them the same; saving waits for every sticker to load.
- **Photo**: the photo starts on its subject (the saved focus point, or one
  measured from the pixels). Drag it inside its frame and zoom up to 300%.
- **Draw**: a pen in six colours and three widths, with undo and clear.

**Save card** draws the card in the browser at full size, once its fonts have
loaded, and uploads it as a new JPEG: into the album when the card was made in an
album you can add to (through the same upload as Add to album); from your own
Library, to the place Photos uploads go; and from any album you cannot add to
(archived, or shared with you for viewing), to your own Photos' Uploads folder,
never into the album or someone else's space. If the card cannot be queued, the designer stays open with
the card and says so. Owned photos are
read from the original (decoded by the browser, so orientation is applied);
others, RAW files and originals over 48 MB use the 1,440 px preview. Closing with
changes asks **Discard this card?**. The card fonts are self-hosted under
`/fonts/cards` with their licences (Rozha One, Baloo 2 and Kalam under the SIL
Open Font License, Yellowtail under Apache 2.0) and load when the designer opens.
RSVP and print-ready PDF are later steps.

### Input, preview and saving

Keep the photo visible while changing a control. Put crop handles on the photo and commit or cancel next to the preview. Offer tap alternatives for moving and resizing, focusable keyboard handles, one-pixel arrow steps and larger Shift steps. A cancelled gesture restores its starting frame. Undo operates on user actions, so a single continuous drag must never create dozens of history entries. [W3C guidance on dragging movements](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html)

In standalone mode download an edited copy. The integrated library viewer opens the same Svelte component from its pencil button for owned JPEG and PNG files. Save edited copy renders the authorised original and creates a new entry at the root of the same storage location. It names the copy after the source with an -edited suffix, adding a short identifier on collision. The shared Sharp renderer accepts source bytes and a versioned recipe and produces a source-resolution JPEG or PNG copy. Browser Canvas and Sharp use the same crop geometry and colour operations. FFmpeg should render manual and automatic videos from the same sequence format and use bounded background jobs. Validate preview/export agreement before exposing Save in the library.

### Renderer verification

The browser suite compares full-resolution Canvas and Sharp output for each look at partial strength, combined tone adjustments, off-centre crops, mirrors, EXIF orientations and signed rotation angles. It also compares two bundled family photos and translucent artwork on light and dark backgrounds. On opaque fixtures the fully framed result must retain opaque corners at every quarter turn. Encoders and interpolation can differ slightly, so tests assert output dimensions and bounded pixel differences. Standalone downloads still render locally.

### Delivery and validation

1. **Standalone editor, available in this worktree.** Direct crop manipulation, ratio presets, quarter turns, horizontal and vertical flip, horizon straightening, real-image filter previews, adjustable looks, editable Auto correction, manual light and colour, original comparison, undo/redo and local JPEG/PNG copy export.
2. **Embed in the viewer.** The standalone controls and native render tests are in place. Edit photo and Save edited copy are connected to source and destination permissions, quota reservation and resumable, idempotent completion on both runtimes. Test on the Android wrapper with a physical device.
3. **Manual and automatic album films.** Prove a manually reordered and reframed sequence first. Then connect the same renderer to favourites updates. Check zero/one/many stars, permission changes, duplicate jobs, stale completion and multiple manual saves beside the automatic card.
4. **Text and collage.** Reuse placement and alignment controls for greetings and titles, then verify multi-line wrapping, fallback fonts, focal points and final pixels for portrait and landscape exports.

In a usability session, hand someone a portrait with the subject near an edge and ask for a square copy that keeps the subject in view. Observe whether they discover moving the frame and finish without help. Then ask them to rescue a face in shadow without washing out the window, put a greeting above two faces, and explain which album video will change after they unstar a photo. Record task completion, mis-taps, unintended resets and cases where the downloaded result differs from the intended composition.
