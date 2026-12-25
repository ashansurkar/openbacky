# Custom video player

The shared web/PWA and Capacitor viewer uses `CustomVideoPlayer.svelte` around
an HTML video element. A single row of white controls floats over the bottom of
the video, including on phones in portrait. The translucent dark background is
36px tall. Buttons and the seek slider keep 44px targets, or 48px on touchscreens.
The bar includes play, elapsed and total time, a seek slider with a buffered
range and an apricot handle, volume, playback settings and fullscreen. Narrow
screens hide the volume slider, then the total time and finally elapsed time as
space runs out. Both times remain available to screen readers on the seek slider.
The video takes the whole viewer on black; the viewer's top bar and action bar
float over it, and the glass bar sits just above the action bar
(`--viewer-bottom-space`, kept by `trackBottomSpace` in `video-player.ts`), or
on the safe area in fullscreen. The space is measured from the action bar's
border box (Android gives the navigation inset back after fullscreen as padding
only, which a content-box ResizeObserver misses) and again on
`fullscreenchange`, rotation, resize and visual-viewport resize. Placement, not
z-index, keeps the two apart: the player is its own stacking context. While playing, the glass bar and the viewer's bars fade together
3 seconds after the last interaction (`createControlsTimer` in
`src/lib/video-player.ts`) so the video fills the screen; a tap or click brings
them back. They stay while paused, while the pointer hovers the bar, while
keyboard focus is inside, while scrubbing, and while the Playback sheet or a
viewer sheet is open. Keyboard focus reveals them. Reduced motion shows and
hides them without the fade. The quality
button opens the **Playback sheet**. `VidstackVideo.svelte` is a compatibility
entry point for the viewer's existing lazy import and imperative methods; it no
longer imports Vidstack.

## Playback contract

- Play/pause/replay, seeking with buffered ranges, elapsed/total time,
  ten-second jumps (gesture and keyboard only), mute, volume and fullscreen.
- Focused-player shortcuts: Space/K toggles playback, J/L jumps ten seconds,
  arrows seek five seconds or change volume, M mutes, F opens fullscreen,
  and Home/End seek to the boundaries. The seek slider uses the same steps:
  arrows five seconds, Page Up/Down ten. Gallery navigation outside the player
  is unchanged.
- A single tap or click on the picture plays or pauses the video and reveals the
  controls. In a slideshow it only reveals the controls. The viewer uses one
  three-second idle timer for both bars across slide changes. Space pauses or
  resumes the slideshow when focus is on the player.
- A double tap on the left
  or right third skips ten seconds, and a double tap in the centre toggles
  fullscreen; both take back what the first tap did, so playback carries on.
- A decorative centre cue marks an unstarted or finished video. It is not a
  second button: the picture itself and the rail's Play button start playback.
- Skips, volume and mute changes, and play/pause from the picture or keyboard
  show a brief, `aria-hidden` bezel. State stays in the labelled controls.
- The timeline shows the time under the mouse and while dragging. A drag
  previews the position, seeks at most every 150ms, and commits on release.
- Buffering shows a small spinner with no dimming, and only after 400ms, so
  ordinary seeks and brief stalls stay quiet.
- The Playback sheet offers Auto, each rendition the playback API advertises
  (for example 1080p and 720p) and **Original file**, plus volume. Original
  asks the viewer to reload `/playback` without `adaptive=1` and plays the file
  as uploaded through the same player; choosing Auto or a rendition returns to
  adaptive playback. The sheet is a viewer sheet (`src/lib/viewer-sheet.ts`):
  it takes focus, keeps Tab inside, closes with Escape, a drag down or the scrim,
  and returns focus to the quality button.
- Volume, mute and the chosen quality (`auto`, a rendition, or `original`) are
  remembered in this browser under `openbacky.video-player`. Stored values are
  validated, and a remembered rendition applies only where the playback API
  advertises it.
- Once a video plays it claims the Media Session (title, poster, play, pause,
  seek) for lock-screen and headset controls, and releases it when closed.
- Entering fullscreen on a landscape video requests a landscape orientation
  lock where the platform allows it; slideshows are left alone.
- Authenticated poster loading, aspect preservation, original-to-HLS resume,
  pause/resume methods and slideshow completion callbacks.
- Native HLS where supported; otherwise locally bundled, lazy-loaded hls.js
  with the existing bounded buffer settings. There is no external player loader.
- Auto loads the authorized master playlist. Manual quality selects only a
  rendition advertised by the playback API through `qualityPlaylistURL`.
  A quality change reloads playback and restores position and play/pause state;
  a short rebuffer is expected. This uses the same path for native HLS and MSE
  rather than racing hls.js buffer-flush operations with a user's Play action.
- Fatal adaptive errors delegate to the viewer's existing authorized original
  fallback. Failure to load the lazy player module retains its native fallback.
- Standard fullscreen makes the viewer fullscreen on black, hides its top bar
  and action bar, and lays the same glass bar over the bottom of the video. Where only WebKit's
  native video fullscreen is available, the operating system supplies controls.

The player does not add casting, picture-in-picture, playback-speed menus, a
subtitle-upload workflow or frame thumbnails on the timeline (no sprite
derivative exists in either runtime).
Download, sharing, favorites, deletion and gallery permissions remain owned by
the existing viewer and API.

## Verification and limits

Behavior is covered by `tests/browser/custom-video-player.spec.ts` and focused
video cases in `tests/browser/core.spec.ts`. Codec fixtures are deterministic
and test playback mechanics. Layout captures use an existing stock photo as a
clearly synthetic sample poster, not customer media or evidence of video content.
Evidence stays in `factory/evidence/custom-video-1016a/` and
`factory/evidence/player-polish-1117a/`.

Phone-sized browser checks do not establish physical Android WebView or iOS
native-fullscreen behavior, nor lock-screen controls, orientation lock or
real-finger double taps. Those device checks remain an operator acceptance
gate. This change is local until explicitly shipped.

A narrow portrait picture fits the available height independently of the control
rail. The rail keeps a usable preferred width within the viewer, including in
short landscape windows. Native range navigation stays within the slider;
Escape continues to the player/viewer so it can close fullscreen or the preview.
