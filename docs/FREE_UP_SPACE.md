# Free up space

Local implementation: Storage → Free up space (`/storage/free-up-space`).

The first slice reviews exact duplicate files in the signed-in account and
links to the existing Android phone cleanup. It does not install a duplicate
finder or change the storage model.

## Library review

A user starts a foreground scan and chooses all their storage or one location.
The client exhausts the own-account, available, non-Trash file listing using
existing paginated APIs. It compares only size buckets containing at least two
distinct file entries. Folder paths and location names come from the account's
existing metadata APIs. Shared files belonging to another owner are excluded,
including while an administrator browses another member's space.

Each candidate uses the authenticated fingerprint endpoint. The complete,
validated `sha256-8m-v1` manifest and size identify matches. Filename, dates,
folder, album membership and storage location do not determine equality.
Files referenced by several albums remain a single entry. The server validates
current storage identity and availability; older originals may need one server
read to create their fingerprint. Two candidate requests run concurrently.
No browser original downloads or range-comparison fallback are used.

Failures are counted as unconfirmed and the report is explicitly incomplete.
Cancellation discards the unfinished report. A new scan retries failures and
includes groups marked Keep all during the previous review. Reports are not
persisted or used to authorize automatic deletion. The selected location is
retained in the URL; Keep all is limited to the current review.

Extra-copy bytes mean the logical sum assuming one file remains in each group.
They are not confirmed reclaimed capacity. Cross-location copies may be
intentional backups. Review in Library opens the actual folder and selects that
copy, clearing unrelated filters; the ordinary sharing-impact and Trash
confirmation remain responsible for removal. No automatic keeper choice,
bulk deletion, permanent deletion, reference transfer or album consolidation is
introduced. Usage continues to include Trash until permanent deletion.

## On this phone

The page links to the existing `/device-cleanup` flow in the Android app. Native
backup verification, age/revision/session checks, review selection, OS consent,
batches and cancellation retain their existing behavior. A phone/cloud pair
is not treated as an unnecessary library duplicate. The page does not combine
phone cleanup estimates with library extra-copy bytes.

## External tools and later scope

No fclones, Czkawka or Krokiet dependency is needed for this exact-match review.
An offline drive tool or a perceptual similarity worker can be evaluated
separately. Similar images, recompressed photos, arbitrary provider files outside
the catalog, physical blob deduplication, automatic cleanup, large-file cleanup
and cache management are outside this slice. Any future engine must return
candidates through openBacky's account and storage boundaries; it must not
remove provider objects directly.
