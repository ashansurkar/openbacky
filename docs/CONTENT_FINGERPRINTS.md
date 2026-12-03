# Content fingerprints

The phone gallery can recognise an existing backup after local upload history is
lost or a phone file is moved. Local receipts remain a cache of provenance. A
missing receipt is recovered by comparing the current local bytes with a durable
fingerprint of an owned, available library file.

## Format and trust

`sha256-8m-v1` is an ordered manifest of SHA-256 digests over fixed 8 MiB chunks,
including the final shorter chunk. The manifest includes the exact byte size.
Every byte is covered, including embedded EXIF metadata. Filenames, folders,
filesystem dates and visual similarity do not participate. This is a versioned
chunk fingerprint, not the standard single SHA-256 digest of an entire file.
The existing native comparison supports up to 4096 chunks (32 GiB).

Relay uploads already calculate and verify SHA-256 against bytes received by the
API. Their verified parts are retained separately from client assertions. At
successful completion, a contiguous canonical set becomes a durable per-entry
fingerprint. Incomplete uploads never expose a fingerprint. Deleting expired
upload sessions does not remove the completed entry's fingerprint.

Direct-provider part digests are client assertions: provider size/ETag confirmation
alone does not verify those SHA-256 values. An upload that issued a direct grant cannot populate the durable
fingerprint from part assertions, even if it later falls back to relay. Older files, noncanonical part layouts, direct uploads and other
unindexed entries are fingerprinted by streaming their stored original once on
first lookup. This reads storage on the server; it does not download the original
to the phone. Older servers without the endpoint retain the existing ranged
comparison fallback.

## Availability and changes

The own-account `GET /api/entries/:id/fingerprint` endpoint requires browser
authentication and download permission. It returns only algorithm, chunk size,
byte size and digests. Devices, public links, received shares and administrator
browsing of other self-hosted spaces gain no fingerprint access.

A lookup checks that the original still exists at the expected size. Cached
fingerprints are bound to entry storage identity and a storage revision (provider
version/ETag, or local inode/size/modification/change times). Changed or unavailable
bytes are not confirmed from a stale cache. Providers without a revision require
a new stored-byte read. The indexer checks both storage revision and database
identity again after streaming, rejecting replacements or deletion during the read.

Library rename and folder changes preserve the fingerprint. Changes to size,
connector, object key or version invalidate the cache; byte-identical cross-storage
copies can be indexed again. Embedded metadata edits and recompression change the
fingerprint even if the photo looks identical.

The phone still hashes the currently selected local revision and validates its
native session before saving a recovered receipt. Remote availability is checked
again before displaying Uploaded. Cleanup and uploads keep their existing fresh
source/session/availability checks. Fingerprints do not authorise deletion.

## Migrations and rollout

SQLite schema 39 and the forward D1 migration `0054_content_fingerprints.sql` add
`entry_content_fingerprints` and `verified_upload_parts`. Existing files, upload
offsets and provider IDs are preserved; historical client digests are not silently
promoted to trusted fingerprints. Room and the native bridge contract do not change.

This implementation is local until explicitly shipped. No remote migration,
deployment or Android installation is implied by these files.
