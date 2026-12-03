# Optional browser notifications

The inbox is authoritative and works without browser push. Enabling push requires operator configuration and an explicit choice in **Inbox → Enable device notifications**. Denial or failed delivery never blocks the inbox. Native Android collaboration notifications use hosted FCM on `/api/device-sessions/{id}/push` and are not stored in these browser Web Push subscriptions.

Push messages have no payload. The service worker checks the current signed-in session and fetches authorized Inbox activity, then renders an anonymous event/count summary and opens `/inbox` when selected. It never copies names or titles into the alert. Names, collection IDs, reactions and share capabilities are never sent to the push service. The push service still observes the application, device endpoint and delivery timing. A queued generic notification can arrive after an event is read or access changes; opening the inbox always checks current access.

## Operator setup

Generate configuration into a new protected file outside the repository:

```sh
bun scripts/create-push-config.ts /secure/path/push-config.json mailto:operator@example.com
```

Set `PUSH_PRIVATE_JWK`, `PUSH_ENCRYPTION_KEY` and `PUSH_CONTACT` in the self-hosted process environment or as hosted Worker secrets. The generated file contains secrets: keep it separate from SQLite/D1 backups and preserve it for recovery. The app derives the public application-server key; no client-side private key is needed. Do not rotate the signing key without asking devices to disable and re-enable notifications. Losing the encryption key requires removing subscriptions and opting in again.

SQLite schema 19 and D1 migration `0024_browser_push.sql` are required. Hosted configuration adds a five-minute Cron Trigger; deployment and remote migration are operator actions. Self-hosted delivery runs every minute inside the existing single API process.

## Delivery and limits

- Up to 10 devices per account. Each subscription is bound to the signed-in session and deleted when that session is deleted; expired and disabled sessions are excluded from delivery.
- Subscription endpoints are AES-GCM encrypted at rest; a hash supports idempotent registration. API responses never return endpoints or session hashes.
- HTTPS endpoints from Google FCM, Mozilla Autopush and Apple Web Push are accepted. Redirects, internal addresses, other providers and custom ports are rejected.
- Delivery claims use a two-minute lease, with at most five attempts, exponential backoff and a one-day job lifetime. Each pass handles at most 10 pending jobs. Delivered batch receipts are kept for up to seven days to avoid alerting again for later items in the same selection; they are not retried. HTTP 404/410 removes an expired subscription; all failure details stay generic.
- Provider messages expire after five minutes and share a topic to coalesce waiting inbox alerts. The inbox retains up to 500 events for 90 days.

Automated tests cover signature verification, absence of private payloads, encrypted endpoints, retry limits, expiration responses, account isolation and logout cleanup using fake transports in both SQLite session layouts. Live push-service and physical-device acceptance remain operator checks; no real delivery was performed during implementation.
