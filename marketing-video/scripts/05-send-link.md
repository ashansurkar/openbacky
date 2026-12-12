# Short: Send one link

- **Format:** 9:16, about 23 seconds, text-led with no voice.
- **Music:** Bouncy Joy.
- **Idea:** keep using WhatsApp, but send one openBacky link instead of every photo
  one by one. Recipients get the originals and need no account.
- **Target post:** around 26 December, after the Christmas gatherings. Post it only
  after the next Android release is on Play (see "Before posting").

| # | Time | Footage | Text on screen |
| --- | --- | --- | --- |
| 1 | 0:00–0:03 | TITLE: a group chat in openBacky's own bubble style. Photo after photo stacks up and pushes the messages off the top. | Stop flooding the group chat. |
| 2 | 0:03–0:08 | ANDROID: Gallery → select several photos → Share → **openBacky**. | Share them to openBacky. |
| 3 | 0:08–0:13 | ANDROID: **Send link** is chosen. The button shows **Preparing preview…**, then **Send link**; tap it. | Get one link for all of them. |
| 4 | 0:13–0:17 | TITLE: the same chat in openBacky's bubble style, with one message: the link card with the first photo and "Shared by Alex". | One message. Every original. |
| 5 | 0:17–0:20 | WEB at phone size: the recipient opens the link. The photos fill in, with "More photos are on the way". Tap **Download** on one. | They save the ones they want. |
| 6 | 0:20–0:23 | TITLE end card, with the Backy sound. | Keep WhatsApp. Send the originals. · Android app · Start free · openbacky.com |

## Notes

- **The link is view and save only.** Never suggest that people who get it can add
  their own photos. That is the group album short ([06](06-group-album.md)).
- **WhatsApp in text only.** Scenes 1 and 4 use openBacky's bubble design, not
  WhatsApp's look, and nothing shows its logo. On the Android share sheet (scene 2),
  frame or blur it so openBacky is the only readable app.
- **No numbers on screen.** "30 days" and "10 GB" go in the description. The card's
  real title also includes the date ("Shared by Alex · 26 Dec"). That is app data, so
  showing it is fine, but no on-screen copy should add a count.
- **Android only.** The end card says "Android app", and the description says the
  web app works on any phone for viewing the link.
- **"A copy stays in your openBacky" is true.** The photos upload into the Library.
  When the link has ended, the hidden "Shared by" collection is tidied away, but
  deleting an album never deletes its files. They do use storage, even if they were
  already backed up.
- **Scene 4 shows a card, not a chat app.** It stands for the preview WhatsApp builds.
  Match the sample chat in the website's `#send` section (`marketing-site/index.html`):
  the photo, "Shared by Alex", the real description, app.openbacky.com and the whale
  icon, in openBacky's own bubbles.
- **The website calls this link a "quick link".** The button in the app says **Send
  link**. Either is fine in a caption.

## Footage

- **ANDROID, scenes 2–3:**
  - Use a clean phone or emulator whose gallery holds only stock sample photos,
    signed in as the sample account Alex on the throwaway capture server (its own
    `DATA_DIR` and port). If the app won't connect to it over plain HTTP, check
    with the owner before recording against staging instead.
  - Install a build newer than Play 0.4.32, so the app reports the `shareSheet`
    capability and **Send link** opens the system share sheet. 0.4.32 shows only
    **Copy link**.
  - Record with `adb shell screenrecord`, then scale and crop to 1080 × 1920. Turn on
    **Show taps**, or add coral tap rings in Remotion as the WEB clips have.
  - Stop the recording when the share sheet opens; don't record a chat app.
- **WEB, scene 5:** capture the `/s/<token>` page at phone size from the throwaway
  capture server. Start capturing while the last uploads are still arriving, so "More
  photos are on the way" shows.
- **TITLE, scenes 1, 4 and 6:** build these in Remotion with the stock photos.

## Before posting

Done:
- The production web deploy with the share-flow changes finished on 11 December
  (NZ time).
- On 11 December the owner sent a real quick link through WhatsApp. The preview
  showed the photo, the "Shared by" title, the description, app.openbacky.com and
  the site icon (`docs/PROJECT_STATE.md`).

Still to do: a release newer than 0.4.32 is on Play, so viewers get the one-tap
**Send link** shown in the video. Footage doesn't need to wait for it: a local
build from staging already has the `shareSheet` capability.

## Caption and description

`utm_campaign=send-link`

```
Stop flooding the group chat 📸 Share your photos to openBacky from your gallery and send one link instead. Everyone gets the originals, nobody needs an account, and they save only the ones they want. A copy stays in your openBacky.

Android app; the link opens on any phone. Links last 30 days. 10 GB free forever, no card needed: https://openbacky.com/?utm_source=youtube&utm_medium=short&utm_campaign=send-link

Photos are stock images from Unsplash; names and app data are fictional.
#familyphotos #whatsapp #photosharing #android
```

On Instagram, put "link in bio" in place of the URL and use
`utm_source=instagram&utm_medium=reel&utm_campaign=send-link` in the bio link.
