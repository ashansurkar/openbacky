# Receiving photos from other Android apps

The native Android app registers for `ACTION_SEND` and `ACTION_SEND_MULTIPLE`
with `image/*` and `video/*`. This lets photo apps such as Samsung Gallery offer
openBacky in their share sheet for one or several photos or videos. A new APK
must be installed to change this registration; a hosted web update cannot do it.

After unlocking openBacky, the `/share-import` screen lets you send the files as
a link, or choose a folder or album before Upload. Folders reuse the existing DestinationTree, including
storage locations, nested folders and inline folder creation. Albums include
owned albums and albums you can contribute to; view-only choices are excluded.
Received albums retain their album-share grant, and the owner controls their
storage destination. Cancel leaves the originals untouched. Automatic backup is
not enabled by an import.

The signed-in browser account must own the connected native device session.
A mismatch, expired session or failed destination load disables Upload. Native
enqueue pins every job to the selected batch, device session and destination;
server policy rechecks the folder or album grant during upload. Reloading after
consumption cannot upload the batch again. Pending choices survive activity
recreation, while bytes and source URIs remain native.

This chooser requires both the updated Android APK and matching web application
assets. Publish the web route before distributing that APK; native manifest
registration alone cannot supply the chooser. Without a native connection, sign
in and connect the device, then return to the import screen.

The receiver accepts at most 100 content URIs and reads the provider's media MIME
type. An explicit read URI grant is required; broad media permission is never
used on a sender's behalf. It rejects filesystem paths, web URLs, user-qualified
cross-profile authorities, unresolved providers and its own private providers. Because
Gallery read grants are usually temporary, preparation streams private durable
copies before enqueueing the existing native upload jobs. Copies retain original
names and MIME types, are bounded to 2 GiB each while reserving 64 MiB free disk,
and are removed after completion or cancellation. Preparing a batch may take time;
Transfers shows queued uploads and confirmed progress. Account changes during
preparation/queueing cannot assign a file to a newly enrolled session.

Sources abandoned before queueing are pruned after 24 hours during native work
recovery; sources referenced by the native database are retained for retry.
If Android kills the app before confirmation or queueing, share the files again.
No incoming content URI or file bytes are exposed to the WebView.

Verification covers native intent parsing, private staging, loss of the original
provider grant, upload completion, account mismatch, cleanup and path rejection.
Desktop/mobile browser fixtures qualify the destination chooser; a physical
Samsung share-sheet and real-provider grant check remains separate. Unit tests,
WebView bridge fixtures and APK assembly do not establish physical-device results.

## Send as link

**Send link** is the third choice on the same screen, for people who would
otherwise send the photos straight to WhatsApp. **Upload and get link** creates a
hidden collection named after the sender (for example "Shared by Asha · 10 Dec"),
a 30-day quick link with downloads on, and queues the files into that collection
through the normal native upload jobs. If nothing can be queued, the collection
and its link are deleted again.

The link exists before any upload finishes. A chat app builds its preview when
the message is sent and never updates it, so **Send link** stays disabled
(**Preparing preview…**) until the first file has arrived and its thumbnail
exists. After 30 seconds without a thumbnail, Send turns on anyway. **Copy link**
works at once, for apps without previews or when an upload stalls. The screen
shows upload progress and whether the preview photo is ready, and the rest of
the files keep arriving after the link is sent. The share sheet never opens by itself. Android does not allow that
from the background, and the person may have left the screen. Uploads continue
if they leave. Shared files always upload again, even when Auto Backup already
holds them, and take a numbered name if theirs is taken in the collection's
upload folder. Reusing a verified backup instead is a possible follow-up.

Incomplete uploads stay invisible, so recipients only ever see finished files.
While more are on the way, the link's page says "More photos are on the way"
and looks again every five seconds for up to 30 minutes while it is visible. The
public album listing's `arriving` flag (`server/album-arrivals.ts`) is true while
one of these holds:
- an upload into the album is still pending, started within six hours;
- a file was added within the last two minutes;
- the album is a new hidden collection, still empty, made within ten minutes.

It reveals nothing about the files themselves.

The Android app opens the system share sheet through the `ShareSheet` plugin with
plain text only, but only when the app reports the `shareSheet` capability.
Android 0.4.32 had the plugin and crashed when it opened (its unlock check read
the WebView off the main thread), so it and older apps show **Copy link** only.
A browser uses the Web Share API; one without sharing shows **Copy link** only. The last
choice (link, folder or album) is remembered on the phone. The album sharing
dialog has the same **Send…** button next to **Copy link** for a quick link it
has just created.

## Share an album from the share flow

**Album** lists your albums and the albums you can add to, plus **New album**.
A new album needs a name and starts empty (`POST /albums` with `entryIds:[]`);
if nothing can be queued it is deleted again. After the files are queued, an
album you can share opens **Share the album** instead of the plain upload
screen, with upload progress, the people step and the link step:

- **People with access** lists household grants and active account shares with
  their roles. **Add people** finds household members and saved contacts, or
  anyone by @username or complete email, and gives *Can view* or *Can add photos*
  straight away. Household members get a household grant
  (`PUT /albums/<id>/grants`); anyone else gets an account share until removed
  (`POST /recipient-shares`, `hours:0`), the same calls as the album sheet and
  as approving an access request (`src/lib/album-send.ts`). Someone who already
  has access, the owner, and email guests cannot be added here, so nobody's role
  is overwritten.
- **Album link** is the album's "people with access" link (`/a/<token>`). It is
  made, or its existing address reused, only when **Send link** or **Copy link**
  is pressed (`PUT /albums/<id>/member-link`, never `replace`). **Show name and
  cover in chat** starts on in this flow, and the choice is saved on the album's
  link. With it on, **Send link** waits as it does for Send
  as link: an album with a cover is ready at once, and a new album waits for its
  first photo. With it off, Send is available straight away.

The screens are built for one phone screen: the header is compact with a ✕ to
cancel, the main action (Upload, Send link) is pinned to the bottom, **Add
people** opens the picker only when asked (one-line rows, without people who
already have access), Copy is an icon next to a labelled **Send link**, and the
link's address appears only if copying or sending fails. The album name is typed
inside the **New album** row.

Who sees which steps follows the album rules: the owner, or an administrator
with access, gets both steps; a Manager can add household members only and is
told that the link comes from the owner; a contributor, or an album received as
an account share, gets the plain upload screen. Self-hosted lists every account
as household. Nothing changes on the server.

## Link previews in chats

A shared link's first HTML response (`/s/<token>`) carries Open Graph tags, so
WhatsApp and other chat apps show the album, folder or file name, a short
description and a thumbnail. For an album link the thumbnail is its cover. For a
photo or video link it is that file. For a folder link it is the openBacky
social card. The thumbnail is the link's own public `library` preview, a WebP
image. Both runtimes reuse the public link's checks and only read. Password,
unknown, expired and revoked links, and any lookup failure, get one identical
generic preview, so the page never shows whether a link works. Self-hosted
servers without `PUBLIC_ORIGIN` give no image, because image addresses must be
absolute. Hosted serves `/s/*` through the Worker first and rewrites the root shell, so
previews do not depend on the visitor's navigation headers. Chat apps keep a preview
they already fetched, so revoking a link does not remove a thumbnail that is
already in a conversation.

