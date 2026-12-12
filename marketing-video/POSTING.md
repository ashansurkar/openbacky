# Posting kit: "Two families. One album."

All files are in `marketing-video/out/post/`, which git ignores. Copy is ready to paste. Don't add
"Beta" anywhere (owner decision, 2026-12-08).

## Files

| File | Use |
| --- | --- |
| `openbacky-hero-16x9.mp4` | YouTube video and channel trailer; the Google Play promo video (via YouTube) |
| `openbacky-hero-9x16.mp4` | Instagram Reel, YouTube Short, Facebook Reel, WhatsApp |
| `openbacky-hero-thumbnail.jpg` | YouTube thumbnail, 1280 × 720 |
| `openbacky-hero-reel-cover.jpg` | Instagram Reel cover, 1080 × 1920; the title sits inside the 3:4 grid crop |
| `openbacky-hero.en.srt` | YouTube English captions; the 16:9 video has burned-in captions too |
| `website/openbacky-loop.mp4`, `.webm`, `-poster.jpg` | openbacky.com hero loop (on staging via PR #466, see below) |
| `shorts/` | Holiday shorts, scheduled for later (see the end of this file) |

## Before posting (once)

1. **Accounts.** Create a YouTube channel and an Instagram account named **openBacky**, and claim the
   `openbacky` handle on both. Link Instagram to a Facebook Page if you want Reels cross-posted.
   Use the same profile photo everywhere: ink Backy on dark (`static/icons/android/play-store-icon-512.png`).
2. **Music licences.** Keep the Pixabay licence certificates for both tracks. Pixabay tracks can be
   matched by YouTube Content ID and by Meta's audio matching. A claim is not a strike; dispute it
   with the certificate. If Instagram mutes a Reel, the certificate is the evidence.
3. **AI labels.**
   - Every description says the narration is an AI voice (Kokoro).
   - YouTube asks about "altered or synthetic content" during upload, and Meta may offer an AI
     label. Read their examples and answer honestly. The pictures are real stock photos; the voice
     is synthetic.
4. **Bio link (Instagram).** `https://openbacky.com/?utm_source=instagram&utm_medium=bio&utm_campaign=hero`

## Published

| Where | Link | Date |
| --- | --- | --- |
| YouTube video and channel trailer | https://youtu.be/aLZbTesvdJM | 2026-12-08 |
| Google Play promo video | same video, submitted for listing review | 2026-12-08 |
| YouTube Short | linked to the full film | 2026-12-08 |
| Instagram carousel "Meet openBacky" | on the profile grid | 2026-12-09 |
| Instagram Reel | https://www.instagram.com/reel/DgtKrYpi9bM/ | 2026-12-09 |
| WhatsApp groups and Status | 11 Status views; a couple of friends signed up | 2026-12-09 |

First PostHog check (2026-12-10): every UTM-tagged visit lined up with the minute a link was posted
(the owner testing it), apart from one Instagram bio visit. The WhatsApp signups didn't carry the
WhatsApp tag, so send the tagged link next time.

## YouTube (16:9)

- **Title:** `Two families. One album. | openBacky`
- **Thumbnail:** `openbacky-hero-thumbnail.jpg`
- **Captions:** upload `openbacky-hero.en.srt` as English.
- **Settings:** not made for kids. Set it as the **channel trailer** for people who aren't subscribed.
- **Description:**

```
Every weekend, our two families head out together: beach days, movie nights, the kids' favourite pizza place. Afterwards, the photos were stuck on six different phones.

So we made one shared album that everyone can add to. Photos and videos in full quality, straight from everyone's phones. The grandparents just open a link, no account needed. Star the best ones and the weekend plays back as a story.

Start free, with 10 GB free forever and no card needed:
https://openbacky.com/?utm_source=youtube&utm_medium=video&utm_campaign=hero

Keep your originals in our storage or your own Backblaze B2 account. openBacky is open source.

Photos are stock images from Unsplash; names and app data are fictional. Narration is an AI voice (Kokoro).
Music: "Uplifting Acoustic - Bouncy Joy" by Sonican (Pixabay).
Photos: Garrett Patz, Vitolda Klein, Merve Kalafat Yılmaz, Niko Samik, Rajesh Rajput, Lawrence Crayton, Vitaly Gariev, Andrii Solok, Klara Kulikova, Simone Franchina, Oleksa, Nathan Dumlao, Reba Spike, Ali Mkumbwa (Unsplash).
```

## Google Play

Upload the YouTube video first. Then in Play Console, go to **Grow → Store presence → Main store
listing → Video** and paste the YouTube URL. Check the requirements Play lists beside that field
before saving. This is a listing change, so it goes through the normal Play review.

## YouTube Shorts (9:16)

Upload `openbacky-hero-9x16.mp4`.
- **Title:** `Two families. One album. 📸`
- **Related video:** pick the full film (`aLZbTesvdJM`). Shorts show it as a tappable link to the
  long version.
- **Description:** the first two lines of the YouTube description above, then
  `openbacky.com`. Links in Shorts descriptions aren't clickable, so also pin the full link as a
  comment:
  `Start free: https://openbacky.com/?utm_source=youtube&utm_medium=short&utm_campaign=hero`

## Instagram Reel (and Facebook)

- **Video:** `openbacky-hero-9x16.mp4`
- **Cover:** `openbacky-hero-reel-cover.jpg`
- **Caption:**

```
Every weekend, our two families head out together. And afterwards? The photos are stuck on six different phones. 📱📱📱

So we made one shared album that everyone can add to, in full quality. The grandparents just open a link. No account needed. 🐳

Works for any group: family, grandparents, or the friends you travel with. No ads, and we don't sell your data.

Start free, 10 GB free forever: link in bio.

Photos: Unsplash. Names and app data are fictional. AI voice.
#familyphotos #sharedalbum #familymemories #photobackup #parenting #openbacky
```

- **Before the Reel, post the "Meet openBacky" carousel** (`instagram/openbacky-carousel-1.jpg` to `-4.jpg`, 4:5), so the profile has two posts on day one. Post the carousel first and the Reel about an hour later, at 8–9 pm IST, then pin the Reel. The carousel needs no AI label: it uses stock photos and real app screens.

```
Meet openBacky 🐳 Your photos. Your own cloud.

👉 One shared album everyone adds to: your family, the grandparents, or the friends you travel with
👉 Grandparents just open a link. No account needed.
👉 Star the best ones and it plays back as a story
👉 No ads. We don't sell your data. Open source.

Start free: link in bio
Photos: Unsplash. Names and app data are fictional.
#familyphotos #sharedalbum #familymemories #photobackup #openbacky
```

  Alt text for each image (**Advanced settings → Accessibility**):
  1. openBacky logo, a whale beside the name, with the words "Your photos. Your own cloud." above three family photos from the beach.
  2. The openBacky app showing a shared album called Weekends, with photos marked by who added them. Text: "One album. Both families."
  3. Grandparents laughing at a phone, beside the app's share screen with a view-only link. Text: "Just open a link. View only. No account needed."
  4. A highlight story of the weekend playing in the app, with the openBacky logo and "Start free, openbacky.com".

- **Story:** share the Reel to your Story with a **Link** sticker:
  `https://openbacky.com/?utm_source=instagram&utm_medium=story&utm_campaign=hero`
- **Facebook:** turn on "Also share to Facebook" if Instagram is linked to a Page.

## WhatsApp

Send `openbacky-hero-9x16.mp4` to family and friends groups and post it to your Status. Ask the other
family to share it too.

```
We made this for the album our two families share 🐳 Every weekend's photos in one place, and the grandparents just open a link. Try it free: https://openbacky.com/?utm_source=whatsapp&utm_medium=message&utm_campaign=hero
```

Status caption (links in Status captions are tappable):

```
One album for all our weekend photos 🐳 Try it free: https://openbacky.com/?utm_source=whatsapp&utm_medium=status&utm_campaign=hero
```

**Always post a picture or video to Status, with the link in its caption.** A Status that is only a
link shows the site's wide social image cropped into a blurry square (owner's screenshot,
2026-12-11). For the keep-WhatsApp angle, post `whatsapp/openbacky-status-send-link.jpg`
(`StatusSendLink` in `src/Status.tsx`) with:

```
New in openBacky 🐳 Share photos from your gallery to openBacky and put one link in the chat. Everyone opens the full-quality originals, no account needed. Android app: https://openbacky.com/?utm_source=whatsapp&utm_medium=status&utm_campaign=send-link
```

## openbacky.com

`website/` holds an 18-second muted loop: the hook, everyone adding photos, and the highlight story.
- **Formats:** H.264 MP4 at 1.6 MB, VP9 WebM at 1.4 MB, and a poster JPG.
- **Plan:** use it as an autoplaying, muted, looping hero video with the poster. Reduced motion
  shows only the poster. Add a "Watch the film" button that plays `openbacky-hero-16x9.mp4` from the
  site itself, not a YouTube embed, so the privacy page stays accurate.
- **Status:** built in PR #466 (`marketing-site/assets/film/`, merged into staging). It reaches
  openbacky.com with the next staging-to-main release.

## Privacy wording (verified against the privacy policy, 2026-12-09)

Safe to say:
- No ads; no advertising pixels.
- We don't sell your data or use file contents for advertising.
- Analytics stay off in the app unless you turn them on.
- Open source; bring your own Backblaze B2 or self-host.
- Private until you share it.

Don't say:
- "end-to-end encrypted", "zero-knowledge" or "we can't see your photos". Files are not end-to-end
  encrypted, and whoever runs the server can read them.
- "We never train AI on your photos". The privacy policy doesn't say this. Add it there first, and
  only if it's a commitment you want to keep.

## Reddit

Post as yourself and say you're the developer. Tag the website link with a short UTM
(`?utm_source=reddit&utm_campaign=<subreddit>`): the Reddit app often opens links without a
referrer, so untagged visits show up as direct traffic. Leave the GitHub link plain; GitHub's own
traffic page shows Reddit as a referrer. Don't drop links into unrelated threads. Plan and subreddit notes: r/SideProject first, then r/selfhosted and
r/opensource with the self-hosting track in mid-January. Check each sidebar before posting.

**r/SideProject** (weekday morning US Eastern time, which is evening IST). Make it an **Images &
Video** post: upload `reddit/openbacky-reddit-demo.mp4` (28.5 s, 4:5, silent-friendly; the
`RedditDemo` composition), then add the title and body below. Reddit autoplays it muted, so the
copy is on screen. Music in the video: "Uplifting Acoustic - Bouncy Joy" by Sonican (Pixabay).

Title: `Our two families' weekend photos kept ending up on six different phones, so I built a shared album app`

```
Every weekend we head out with another family whose kids are the same age as ours: the beach, the movies, the kids' favourite pizza place. Afterwards the photos are spread across six phones. Half never get shared, and the rest arrive compressed through WhatsApp.

So I built openBacky: one shared album that everyone adds to from their own phone, in full quality. The originals can live in your own Backblaze B2 account, and we run the app, so there's no server to look after.

Try it: https://openbacky.com/?utm_source=reddit&utm_campaign=sideproject
Code (MIT): https://github.com/ashansurkar/openbacky

What it does today:

- Shared albums: you choose who can add photos and who can only look.
- Grandparents just open a link. It's view only, needs no account, and you choose how long it lasts.
- Highlights: star the best ones and the album plays them back as a story.
- Bring your own storage: connect your own Backblaze B2 bucket and your files live in your account, under your name. It's a paid plan, and your free 10 GB stays alongside it.
- Or self-host the whole thing with Docker.
- Or just start with 10 GB free on our storage, no card needed.
- Phone backup with the Android app (on Google Play in some countries so far), plus a web app that works on any device.
- No ads, we don't sell your data, and analytics in the app stay off unless you turn them on. To be clear, it is not end-to-end encrypted.

Built with SvelteKit, Bun and SQLite (self-hosted) and Cloudflare (hosted). Happy to go into the details in the comments.

The video shows the real app with sample accounts: the photos are stock images from Unsplash and the names are made up.

I'd love honest feedback:
1. Would your family or friends switch from a WhatsApp group or a Google Photos shared album for this? What would stop you?
2. iPhone users: the web app works on your phone today, but there's no iOS app yet. Would automatic camera-roll backup on iPhone be what makes you try it, or is the web app enough?
3. What's missing?

I'm the developer, so ask me anything.
```

If someone asks how it's built, reply with:

```
Self-hosted, it's one Bun process with SQLite, storing files on local disk or any S3-compatible bucket. The hosted version runs on Cloudflare Workers with D1, R2 and Queues, plus a container for media processing. Uploads stream in chunks and can resume, and a file only appears once it's complete, so you never see half a video. The app is a SvelteKit PWA; on Android it's wrapped with Capacitor, and camera-roll backup runs natively in Kotlin, so it keeps going after the app is closed.
```

Count the iPhone answers before deciding on an iOS app. Don't promise one in replies.

Reply to every comment in the first couple of hours. If AutoModerator removes the post (new
accounts often get caught), message the moderators instead of reposting.

## Tracking

Every link carries `utm_source` (`youtube`, `instagram`, `whatsapp`), `utm_medium` and
`utm_campaign=hero`. openbacky.com records these on page views (`docs/ANALYTICS.md`), so signups can
be compared by channel after a week.

## Holiday shorts (text-led, no voice)

Post these on Instagram Reels and YouTube Shorts, and share them on WhatsApp if you like. Each is
9:16 with on-screen text only. Upload each as its own post; you can schedule them in Meta Business
Suite and YouTube Studio.

| When | File | Music |
| --- | --- | --- |
| About 19 December | `shorts/openbacky-short-restore.mp4` (18 s) | Lovely Moment (folk_acoustic) |
| About 26 December | `shorts/openbacky-short-send-link.mp4` (about 23 s), not rendered yet. Script and caption: `scripts/05-send-link.md` | Uplifting Acoustic - Bouncy Joy (Sonican) |
| About 30 December | `shorts/openbacky-short-new-year-card.mp4` (22 s) | Uplifting Acoustic - Bouncy Joy (Sonican) |
| About 2 January | `shorts/openbacky-short-group-album.mp4` (about 24 s), not rendered yet. Script and caption: `scripts/06-group-album.md` | Uplifting Acoustic - Bouncy Joy (Sonican) |

**Schedule change (2026-12-11, owner agreed):** "Send one link" replaces the holiday album short,
because it carries the new "keep WhatsApp, send the originals" angle, and the group album short
follows on about 2 January. Both need Android footage, and both go out only once an Android
release newer than 0.4.32 is live on Play. If that release isn't live by about 23 December, post
the holiday album short on about 27 December as before. It stays rendered as the spare.

**Restore**, with `utm_campaign=restore`:

```
Found an old photo at Grandma's? Snap it, open it in openBacky and tap Restore. The colours come back, and your original stays untouched. 🐳

Start free, 10 GB free forever: link in bio
Photos: Unsplash. Names and app data are fictional.
#familyphotos #oldphotos #photorestoration #familymemories #openbacky
```

**Holiday album** (spare; see the schedule change above), with `utm_campaign=holiday-album`:

```
Everyone took holiday photos. Nobody's sent them. 🎄 Make one album in openBacky, invite the family, and they add their own in full quality. Star the best ones and it plays back as a story.

Start free, 10 GB free forever: link in bio
Photos: Unsplash. Names and app data are fictional.
#familyphotos #holidayphotos #sharedalbum #christmas #openbacky
```

**New Year card**, with `utm_campaign=new-year-card`:

```
Your New Year card, from one photo. ✨ Open it in openBacky, tap Make a card, add your words, even draw on it. It lands in your family album, ready to share.

Start free, 10 GB free forever: link in bio
Photos: Unsplash. Names and app data are fictional.
#newyearcard #happynewyear #familyphotos #openbacky
```

Bio and Story links use the same pattern as the hero:
`https://openbacky.com/?utm_source=instagram&utm_medium=reel&utm_campaign=<campaign>`.
On YouTube Shorts, pin the link as a comment with `utm_source=youtube&utm_medium=short`.
