# openBacky marketing videos

Scripts and production notes for the YouTube, Instagram and openbacky.com videos.
The plan is a hero film, then short vertical videos covering one feature each, then
monthly YouTube tutorials. Families come first and self-hosters second.

## Workflow: captions first

**Update, 2026-12-08:** the owner chose an AI narrator instead of recording their own voice:
- The voice is Kokoro-82M (Apache-2.0), run locally by `voice/narrate.py`. It writes one WAV per line, the line timings and word timings.
- Scenes and captions are timed to that audio, so the transcription step below is no longer needed.
- Shorts stay text-led, with no voice.
- Setup: `uv venv --python 3.12 .venv && uv pip install --python .venv/bin/python "kokoro>=0.9.4" soundfile librosa "misaki[en]"`. Also install `espeak-ng` with Homebrew.
- Run: `.venv/bin/python voice/narrate.py voice/hero-lines.json media/voice/hero --voice af_heart`.
- **Mix (owner feedback, 2026-12-08):**
  - `narrate.py` normalises every line to -16 LUFS; Kokoro alone is about 9 dB too quiet.
  - Music plays at 0.14 while someone is speaking and at 0.5 between lines.
  - The hero measures about -17 LUFS overall.

1. Each script is a list of scenes. The narration column doubles as the caption text.
2. A silent cut is built first: real app footage, captions, music and an end card,
   timed to a normal speaking pace of about 2.5 words a second. The silent cut is
   reviewed before anything is recorded.
3. The owner records narration in their own voice from a reading sheet, at any pace
   and with any number of retakes.
4. A transcription pass gives word timings. Captions and cuts are then moved to fit
   the recorded voice, and the final video is rendered.

A short can go out as its silent cut if needed. The hero film and tutorials always
wait for narration. A posted Reel or YouTube video cannot have its file replaced, so
decide which version to post before posting.

## Rules

- **No changeable numbers** in on-screen text or narration. That means no storage
  sizes, prices, member counts or "01 / 08" counters. Captions are burned in, so
  narration counts as on-screen text too. "10 GB free forever, no card needed" goes in
  the description and the pinned comment. Numbers the app itself displays inside
  footage are fine.
- **Fictional sample data only.** Every description says "Photos are stock images from
  Unsplash; names and app data are fictional." The people in the photos are real models, so the
  description must not call them fictional.
- **Honest claims:**
  - Automatic phone backup is **Android only**; never show it on an iPhone.
  - Never say "unlimited".
  - Never imply a one-step export of the whole library.
  - Connecting Backblaze B2 needs the paid My storage plan, so keep the B2 line apart
    from "Start free".
  - Sharing from the phone's gallery (Share → openBacky) is **Android only**.
  - Shared photos upload again even when they're already backed up, so they use
    storage. Never say sharing takes no extra space.
- **Sharing wording:** say "invite the family". Highlight stories reach only people
  the album is shared with in openBacky, never email guests or public links.
- **Links** (rule updated 2026-12-11):
  - A **Send link** (Gallery → Share → openBacky; the website calls it a "quick
    link") and an **Anyone can view** link are view and save only, and recipients
    need no account. Never say they let people add photos.
  - People add photos to an album only once the owner lets them in with **Can add
    photos**. Through the album link, they sign in, ask for access and wait to be
    let in. Never say "everyone in the group can add" or "no sign-up" about it.
  - An **Anyone can add photos** link lets guests add photos and videos without an
    account. It is hosted only, lasts 1, 7 or 30 days, and each guest sees only
    their own uploads. In a chat it shows as a bare link, with no preview card.
    **Keep it out of all marketing while Event collection is marked Beta in the
    app**, as the website does.
  - Never pair "no sign-up" with watching a story.
- **WhatsApp** (matches `marketing-site/README.md`):
  - Name it in text only. Never show its logo or its green, or record or imitate
    its screens. A chat scene uses openBacky's own bubble design.
  - openBacky sits in the phone's share menu. Never say it is built into WhatsApp.
  - Make no claim about how other apps treat photos, such as "WhatsApp compresses
    them". The Reddit kit's "arrive compressed through WhatsApp" line is already
    posted; leave it out of new posts.
- **Calls to action** point to `openbacky.com`, not the app. UTM labels are collected
  only on marketing page views (`docs/ANALYTICS.md`). Keep labels short and free of
  personal data:
  - `utm_source`: `youtube` or `instagram`
  - `utm_medium`: `video`, `short` or `reel`
  - `utm_campaign`: the video id
- **AI disclosure:** if a video uses AI b-roll, or a voice that is not recorded live,
  turn on the platform's AI/altered-content label and say so in the description.

## Building the videos

Media lives in `media/` and renders go to `out/`; git ignores both. Remotion has its
own `package.json` and lockfile here, so the app's dependencies are unchanged. Its
licence is free for companies of up to three people.

1. **Media.** Music and photos are listed in `media-credits.md`. Fonts and the ink
   Backy are copied from the repository:
   - `marketing-site/assets/fonts/archivo-*.woff2` → `media/fonts/`
   - `design/brand/final/marks/backy-graphite.svg`, recoloured to `#f1eeea` →
     `media/brand/backy-ink.svg`
2. **App footage.** From the repository root:
   - `bun run build && bun marketing-video/capture/hero.mjs` records restore, album,
     story and card. It uses a throwaway self-hosted server with its own temporary
     `DATA_DIR` and port, plus sample accounts Alex, Jamie and Sam.
   - `bun run build && bun marketing-video/capture/weekends.mjs` records the shared Weekends album
     (Alex and Priya) and its highlight story for the revised hero.
   - `bun run preview:build && bun marketing-video/capture/preview-scenes.mjs`
     records backup, storage and sharing from the static preview.
   - Clips are 1080 × 1920 H.264 in `media/clips/`, recorded from a CDP screencast
     in Dark ink and coral, with a coral ring marking each tap.
3. **Render.** In `marketing-video/`, run `bun install`, then
   `bunx remotion render src/index.ts Hero out/hero-v2.mp4 --public-dir=media`.
   `HeroV1` is the first silent cut, kept for reference.
   Sound effects in `media/sfx/` (whoosh, pop and the Backy chime) are made with ffmpeg, so
   no licence is needed; regenerate them with `voice/make-sfx.sh`.
   For live editing, run `bunx remotion studio src/index.ts --public-dir=media`.

Scene timings, clip trims and narration are in `src/hero-scenes.ts`. Captions are
generated from the narration at about 2.5 words a second. After the voice is
recorded, they are re-timed to the transcript.

## Posting package

`POSTING.md` has the files, copy, links and steps for each platform. Renders:

| Composition | File in `out/post/` | Notes |
| --- | --- | --- |
| `Hero` | `openbacky-hero-16x9.mp4` | 16:9 film; uses `src/Families.tsx` and `src/families-timeline.ts` |
| `HeroVertical` | `openbacky-hero-9x16.mp4` | `src/FamiliesVertical.tsx`; text stays 250–1500 px from the top and clear of the right 150 px |
| `YouTubeThumbnail`, `ReelCover` | `openbacky-hero-thumbnail.jpg`, `openbacky-hero-reel-cover.jpg` | Stills in `src/Stills.tsx` |
| `CarouselCover`, `CarouselAlbum`, `CarouselGrandparents`, `CarouselStory` | `instagram/openbacky-carousel-1.jpg` to `-4.jpg` | 1080 × 1350 stills in `src/Stills.tsx`. App screens are frames from the recordings: `ffmpeg -ss 5.6 -i media/clips/weekends-album.mp4 -frames:v 1 media/stills/album.png`, `-sseof -0.5` on `weekends-link.mp4` for `link.png`, and `-ss 10.6` on `weekends-story.mp4` for `story.png` |
| — | `openbacky-hero.en.srt` | `bun voice/srt.ts`, from the same timeline |
| `HeroClean` | `website/openbacky-loop.{mp4,webm}` and poster | ffmpeg cut of 0–9.5 s, 18.5–23.5 s and 28.5–33 s, joined with crossfades, muted |
| `RedditDemo` | `reddit/openbacky-reddit-demo.mp4` | `src/RedditDemo.tsx`; 4:5, 28.5 s, no voice; bring-your-own storage gets two beats. App recordings play at full size in a window below the headline, so app labels stay readable in a phone feed |
| `ShortRestore`, `ShortHolidayAlbum`, `ShortNewYearCard` | `shorts/openbacky-short-*.mp4` | `src/Shorts.tsx`; clips from `capture/holiday.mjs` and `capture/hero.mjs` (restore) |

`capture/holiday.mjs` keeps save toasts out of frame. The ink-theme toast contrast fix (commit
`0113473` on staging) was not in this branch when these were recorded.

## Music

| Use | Track | Source |
| --- | --- | --- |
| Main theme: hero film, website loop, gentle shorts | Lovely Moment, folk_acoustic | https://pixabay.com/music/acoustic-group-lovely-moment-162277/ |
| Upbeat alternate: lively shorts | Uplifting Acoustic - Bouncy Joy, Sonican | https://pixabay.com/music/acoustic-group-uplifting-acoustic-bouncy-joy-365323/ |

This pairing is on trial (owner's choice, 2026-12-08). If it doesn't fit, the fallback
is an original theme made on a paid ElevenLabs plan.

Licence and use:
- Download each track while signed in to Pixabay and keep the licence certificate. It
  is the proof for disputing a YouTube Content ID claim.
- The Pixabay licence does not allow a track to become part of a trademark or brand
  mark. Make the short Backy sound at the end of each video separately.

## Footage tags

- **WEB**: openBacky web app captured by script at phone size, Dark ink and coral
  theme, sample library.
- **ANDROID**: a real Android screen recording, used for backup and the share flow.
  Record a clean phone or emulator whose gallery holds only the stock sample photos,
  signed in to sample accounts. Never record the owner's camera roll, contacts or chats.
- **B-ROLL**: optional AI-generated shots of objects and hands, never faces. Each one
  has a motion-type fallback, and using one means an AI disclosure.
- **TITLE**: motion type and brand cards. Uses the coral-B wordmark and a Backy whale
  in the text colour.

## Formats

- **Hero:** 16:9. Gets a 9:16 cutdown and a muted website loop, self-hosted on
  openbacky.com, about 15–20 seconds, with a poster image and reduced-motion support.
- **Shorts:** 9:16 at 1080 × 1920. Keep captions out of the bottom fifth and the right
  edge, where Instagram and YouTube place their buttons.
- **App footage sits in a phone** (owner's decision, 2026-12-11): `src/PhoneFrame.tsx`.
  It's a generic Android phone with a light rim, a black border, a status bar with a
  camera hole and no clock, and side keys.
  - Never draw an iPhone, a notch or a brand. Backup and gallery sharing are Android only.
  - The footage keeps its old size. The phone's bottom runs off the frame, under the
    platforms' buttons.
  - Videos posted before this date keep the old thin ring; re-render rather than repost.
- **YouTube long-form:** captions are uploaded as a separate `.srt` file, not burned in.

## Scripts

| Id | Video | Length | Music | Status |
| --- | --- | --- | --- | --- |
| `hero` | [Hero film: Two families. One album.](scripts/01-hero.md) | ~42 s | Bouncy Joy | Full cut v2 rendered 2026-12-08 (`Hero` in `src/Families.tsx`, voice af_heart) |
| `restore` | [Restore an old photo](scripts/02-restore.md) | 18 s | Lovely Moment | Rendered text-led 2026-12-08 (`ShortRestore`) |
| `holiday-album` | [Shared holiday album](scripts/03-holiday-album.md) | 22 s | Bouncy Joy | Rendered text-led 2026-12-08 (`ShortHolidayAlbum`) |
| `new-year-card` | [New Year card](scripts/04-new-year-card.md) | 22 s | Bouncy Joy | Rendered text-led 2026-12-08 (`ShortNewYearCard`) |
| `send-link` | [Send one link](scripts/05-send-link.md) | ~23 s | Bouncy Joy | Script drafted 2026-12-11; needs ANDROID footage and the next Play release |
| `group-album` | [Start the group album from your gallery](scripts/06-group-album.md) | ~24 s | Bouncy Joy | Script drafted 2026-12-11; needs ANDROID footage and the next Play release |

## Self-hosting track (planned, from mid-January)

The owner agreed this plan on 2026-12-08. Family videos only mention "Open source" on
the hero's end card and in descriptions. The self-hosting audience gets its own
videos:
- A short, "Your photos. Your server.": three terminal commands, then the app opening.
- A Docker tutorial on YouTube: install, first admin, household, storage, backups, and
  HTTPS through a reverse proxy.
- A founder video on why openBacky is open source.

Each is posted where self-hosters gather: r/selfhosted, Show HN, awesome-selfhosted
and the repository README.

Before scripting, confirm what the self-hosted app supports today:
- B2 and S3 connections are marked experimental in the self-hosting guide.
- Files are not end-to-end encrypted.
- It is unconfirmed whether the Android app connects to a self-hosted server.
