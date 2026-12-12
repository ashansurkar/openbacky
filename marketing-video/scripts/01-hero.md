# Hero film: Two families. One album.

**Revised 2026-12-08 at the owner's request.** The film is now built on how the owner
actually uses openBacky: two families with children the same age go on trips, to the
movies and to restaurants, and share every photo and video in one album. This replaces
the earlier "Bring them home" draft. Restore moves to its own short (`02-restore.md`).

- **Format:** 16:9, about 46 seconds (cut v2 with the grandparents line, 2026-12-08). Cutdowns are a 9:16 version and a muted
  website loop.
- **Narration:**
  - AI narrator, Kokoro-82M (Apache-2.0), run locally. Voice af_heart (recommended; owner may still change it).
  - Lines are in `voice/hero-lines.json`. Scenes and captions are timed to the
    generated audio, using the word timings Kokoro provides.
  - Brand voice: "our two families". It is never presented as the owner speaking.
- **Music:** Uplifting Acoustic - Bouncy Joy, which suits the outings. Lovely Moment is
  the alternate.
- **Photos:** stock photos from Unsplash (slots W01–W19 in `media-credits.md`). App
  names are fictional too: Alex (owner) and Priya (the other family).
- **Look:**
  - Full-bleed photos with a slow push-in, cut on the spoken words.
  - Captions appear word by word, and the word being spoken turns coral.
  - App footage plays in a tilted phone, in Dark ink and coral.
  - Headlines use Archivo.

| # | Beat | On screen | Narration (captions) |
| --- | --- | --- | --- |
| 1 | Hook, 0–2.4 s | Photos rush in from the edges and stack into one pile. Title: **Two families. One album.** | — |
| 2 | Weekends | Full-bleed montage cut on the words: sunset walk, family selfie, beach, kids hugging, movie night, pizza | Every weekend, our two families head out together. Beach days, movie nights, the kids' favourite pizza place. |
| 3 | The problem | Six phones, each holding a few of the photos; the last four pop in on "six" | And afterwards? The photos are stuck on six different phones. |
| 4 | One album | App: the **Weekends** album, "2 people can add", in a tilted phone. Headline: *One album. Both families.* | So we made one shared album that everyone can add to. |
| 5 | Everyone adds | App: photos marked **Priya** and **You**; photo cards tagged Priya and Alex fly into the album | Photos and videos, straight from everyone's phones, in full quality. |
| 5b | Grandparents | Photos of grandparents (W19, then W18) tagged *Grandparents · View only · No account*; app: Share → Link → 30 days → **Create and copy**, after which "Quick link · View only" appears | And the grandparents? They just open a link. No account needed. |
| 6 | Relive it | App: stars, then the highlight story full screen (beach, pizza, birthday) | Star the best ones, and the weekend plays back as a story. |
| 7 | A little extra | App: Make a card from the birthday photo | Even turn a favourite into a birthday card. |
| 8 | Yours | App: storage locations, openBacky storage and a connected Backblaze B2 | And your photos stay yours, in our storage, or your own cloud. |
| 9 | End card | Backy, wordmark, *Your photos. Your own cloud.*, Start free · openbacky.com, Open source mark | openBacky. Start free. |

Narration timing for the af_heart voice is 32.7 seconds in total (`media/voice/hero/timing.json`).

Honesty rules:
- Quick links are view only and need no account. The grandparents line promises only that they can see the album. Link viewers cannot add photos or play the highlight story, so the story beat must never be pinned on them.
- The other family needs openBacky accounts to add photos and watch the story. Say
  "both families", never "send a link".
- "Your own cloud" refers to the paid My storage plan. It stays apart from "Start
  free", with the end card in between.

## Description

YouTube, `utm_campaign=hero`:

```
openBacky started as the album two families share: beach days, movie nights and the kids' favourite pizza place, with everyone's photos and videos in one place, in full quality. Star the best ones and the weekend plays back as a story.

Start with 10 GB free forever, no card needed:
https://openbacky.com/?utm_source=youtube&utm_medium=video&utm_campaign=hero

Keep your originals in our storage or your own Backblaze B2 account. openBacky is open source.

Photos are stock images from Unsplash; names and app data are fictional. Narration is an AI voice (Kokoro).
Music: "Uplifting Acoustic - Bouncy Joy" by Sonican (Pixabay).
```
