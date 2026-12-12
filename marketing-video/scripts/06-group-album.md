# Short: Start the group album from your gallery

- **Format:** 9:16, about 24 seconds, text-led with no voice.
- **Music:** Bouncy Joy.
- **Idea:** after a party, start an album straight from the gallery and send its link
  to the group. Friends ask to join, you let them in, and they add their own photos.
- **Target post:** around 2 January, for New Year's Eve photos. Post it only after the
  next Android release is on Play (see "Before posting").

| # | Time | Footage | Text on screen |
| --- | --- | --- | --- |
| 1 | 0:00–0:03 | TITLE: a group chat in openBacky's bubble style. "Send me the photos!" bubbles pop in from several people. | Who's got the photos from last night? |
| 2 | 0:03–0:08 | ANDROID: Gallery → select photos → Share → **openBacky** → **Album** → **New album**, typed "New Year's Eve" → upload. | Start an album right from your gallery. |
| 3 | 0:08–0:12 | ANDROID: **Share the album** opens. Leave **Show name and cover in chat** on, then tap **Send link**. | Send its link to the group. |
| 4 | 0:12–0:17 | WEB at phone size: Priya opens the link, signed in, and taps **Ask for access**. Cut to Alex: "asking for access · Review" → set Priya to **Contribute** → **Approve**. | Friends ask to join. You let them in. |
| 5 | 0:17–0:21 | WEB: the album fills with Priya's photos, marked "Added by Priya". | They add theirs, in full quality. |
| 6 | 0:21–0:24 | TITLE end card, with the Backy sound. | One album for the whole group. · Android app · Start free · openbacky.com |

## Notes

- **Everyone who joins needs an openBacky account, and the owner lets each person
  in.** Never say "no sign-up", "anyone in the group can add" or "just send a link"
  about this flow. Scene 4 shows the ask-and-let-in step on purpose.
- **Approving sets the role.** Each request has a role picker that starts at
  **View**, so the owner picks **Contribute** before **Approve**. (The share flow's
  own **Add people** step calls the same roles *Can view* and *Can add photos*.)
- **This is not the no-account guest link.** Leave **Anyone can add photos** (hosted
  only, no account) out of this video. It stays out of all marketing while Event
  collection is marked Beta in the app.
- **WhatsApp in text only**, as in [05](05-send-link.md): openBacky's own bubbles, no
  logo, no chat-app screens. Frame or blur the share sheet so openBacky is the only
  readable app.
- **No numbers on screen.** Scene 4 shows the app's own "asking for access" line;
  if it includes a count, that's app data, and the on-screen copy adds none.
- **Sample people only.** The **Add people** picker and contacts must show sample
  accounts (Alex, Priya, Jamie), never real contacts.

## Footage

- **ANDROID, scenes 2–3:** the same setup as [05](05-send-link.md): a clean device
  with only stock photos, signed in as Alex, on a build newer than Play 0.4.32. Stop
  recording when the share sheet opens.
- **WEB, scenes 4–5:** capture at phone size from the throwaway capture server, with
  Priya as a separate sample account:
  1. Priya opens the `/a/<token>` link from scene 3 and taps **Ask for access**.
  2. Alex opens **Review**, sets Priya to **Contribute** and taps **Approve**.
  3. Priya uploads a few stock photos; capture Alex's album as they arrive.
  The capture script for the Weekends album (`capture/weekends.mjs`) already drives
  Alex and Priya and is the place to add this.
- **Self-hosted labels:** the capture server is self-hosted, which treats every
  account as household, so Priya's request may read "Household" rather than
  "openBacky account". Check the labels in the recording. The real "friend from
  another household" path is hosted; recording it on staging is the owner's call.
- **TITLE, scenes 1 and 6:** build these in Remotion.

## Before posting

The production web deploy with the share-flow changes finished on 11 December
(NZ time).

1. A release newer than 0.4.32 is on Play, so viewers get the album step and one-tap
   **Send link**.
2. On a real phone, the album link sent through WhatsApp shows the album name and
   cover, and a second phone can sign up, ask for access, be let in and add photos.
   The owner's 11 December check covered a quick link only, not an album link.

## Caption and description

`utm_campaign=group-album`

```
Who's got the photos from last night? 🎉 Start an album straight from your gallery and send its link to the group. Friends ask to join, you let them in, and they add their own in full quality.

Android app; friends join from any phone with a free openBacky account. 10 GB free forever, no card needed: https://openbacky.com/?utm_source=youtube&utm_medium=short&utm_campaign=group-album

Photos are stock images from Unsplash; names and app data are fictional.
#familyphotos #newyearseve #sharedalbum #android
```

On Instagram, put "link in bio" in place of the URL and use
`utm_source=instagram&utm_medium=reel&utm_campaign=group-album` in the bio link.
