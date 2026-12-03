# Receiving photos from other Android apps

The native Android app registers for `ACTION_SEND` and `ACTION_SEND_MULTIPLE`
with `image/*` and `video/*`. This lets photo apps such as Samsung Gallery offer
openBacky in their share sheet for one or several photos or videos. A new APK
must be installed to change this registration; a hosted web update cannot do it.

After unlocking openBacky, the `/share-import` screen lets you choose a folder
or album before Upload. Folders reuse the existing DestinationTree, including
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
