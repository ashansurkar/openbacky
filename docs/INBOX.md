# Inbox activity

Album uploads and adding a selection of existing items carry one validated UUID
`notificationBatchId`. Upload sessions persist it through completion; Android
picked jobs persist it in their existing organization metadata through retries
and process restarts. It is never an authorization capability.

Committed additions group by recipient, contributor, album and selection. Older
clients without the ID group a two-minute burst. A new selection, sender or
album stays separate. Grouping updates only one eligible row per recipient,
including when old per-photo history remains after an upgrade. Counts include
only committed items; duplicate album inserts do not count twice.

Each update increments the entry's revision and makes it unread. Individual
read requests may pass `revision`; visible bulk reads pass `items=id:revision`
pairs (up to 40 per request). Stale revisions and other recipients' IDs do not
acknowledge newer activity. The UI preserves loaded pages, marks only displayed
entries and refreshes while visible every 30 seconds or when resumed.

Feed cursors pair the last activity timestamp and ID. Renewed batches return
to the top. Legacy numeric cursors remain accepted. History is limited to 90
days and 500 entries, retaining recently renewed groups. The API resolves
current target access before returning titles, paths or sender display names.

Browser and native push wait for 60 seconds of quiet during a batch. Each
registered device retains a delivered receipt for up to seven days, matching
the maximum grouping lifetime. Later items update Inbox without another alert.
A slow selection may first alert with the committed count at delivery; Inbox
continues updating. The existing hosted scheduler and FCM priority are unchanged.
Read pending entries are skipped; later unseen items can queue an alert if that
batch has not already been delivered. Session revocation and disabled accounts
retain their existing enforcement.

FCM exposes only a fixed route/category, an allowlisted event kind and optional
bounded count/media. Android renders fixed local text. Browser push has no
payload and reads the authorized Inbox before rendering an anonymous summary.
Names, titles, file names and identifiers stay out of displayed alerts.

SQLite schema 34 and D1 migration 0045 add grouping and delivery state forward.
Existing history, read acknowledgments and pending job retry state are preserved.
Android's Room schema is unchanged. Native settings use native capabilities,
permission and registration diagnostics; browser settings use browser push state.
