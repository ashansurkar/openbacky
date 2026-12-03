# Connecting your storage

openBacky includes optional storage locations while retaining local disk as the default. It keeps SQLite as the metadata database. Every connection uses an existing private bucket and a dedicated prefix; no bucket is created and existing objects are not imported or changed.

## Administration and private spaces

Connections are instance-level and managed by ADMIN accounts. In Users, assign connections to members; members see only assigned locations and their own files within them. Administrators can explicitly open each user’s space. Revoking an assignment blocks access and revokes that member’s shares for the location. Connector usage in the management screen covers all users. Credentials remain server-side.

## Backblaze B2

1. Create or choose a **private** bucket in Backblaze.
2. Create a non-master application key restricted to that bucket, with `listFiles`, `readFiles`, `writeFiles`, and `deleteFiles`. Use a prefix restriction such as `openbacky/` if appropriate.
3. In openBacky, select **Connectors → Backblaze B2**, name the connection, and enter **Key ID + Application Key**.
4. Select the authorized bucket and choose a prefix permitted by the key.
5. Complete the connection check. It writes, reads, and deletes a tiny object before storing the credentials.

The B2 v4 authorization response identifies the permitted buckets, prefix, and S3 endpoint. openBacky rejects account-wide/master-style keys and keys with account-wide key management or bucket deletion capabilities. Bucket-scoped capabilities such as `writeBuckets` remain limited by the permitted-buckets list and are accepted. Credentials for unsuccessful checks are not written to the database. A successful credential check is retained encrypted in memory for ten minutes while you choose a bucket.

The implementation uses the native API to discover permitted buckets and the S3-compatible API for object operations. It does not implement “Login with Backblaze” or delegated account access. [Backblaze authorization reference](https://www.backblaze.com/apidocs/b2-authorize-account).

## Amazon S3

1. Choose an existing private general-purpose bucket.
2. Create a dedicated IAM access key restricted to the intended prefix. Do not use AWS root credentials.
3. Select **Amazon S3**, then enter **Access Key ID + Secret Access Key + Region**. Use the bucket’s actual region.
4. Select a bucket from discovery, or enter its name when listing buckets is denied.
5. Complete the connection check.

Bucket discovery uses `ListBuckets`; names returned there are candidates, not proof of object access. The selected bucket is checked before saving. `s3:ListAllMyBuckets` is optional: a narrowly scoped key can use manual bucket entry instead. [AWS ListBuckets reference](https://docs.aws.amazon.com/AmazonS3/latest/API/API_ListBuckets.html).

An example prefix-scoped policy follows. Replace `YOUR_BUCKET` and `openbacky/` before using it. The prefix in the connection form must match your policy. openBacky adds a unique connection subfolder beneath it.

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": "s3:ListBucket",
      "Resource": "arn:aws:s3:::YOUR_BUCKET",
      "Condition": { "StringLike": { "s3:prefix": ["openbacky/*"] } }
    },
    {
      "Effect": "Allow",
      "Action": [
        "s3:GetObject",
        "s3:GetObjectVersion",
        "s3:PutObject",
        "s3:DeleteObject",
        "s3:DeleteObjectVersion",
        "s3:AbortMultipartUpload"
      ],
      "Resource": "arn:aws:s3:::YOUR_BUCKET/openbacky/*"
    }
  ]
}
```

Versioned buckets require exact-version read/delete permissions because openBacky records returned version IDs. KMS-encrypted buckets may additionally require appropriate KMS permissions. Object Lock or retention policies may prevent cleanup and therefore prevent disconnecting. AWS directory buckets, S3 Express, temporary session credentials, AssumeRole and identity federation are outside this release.

## Generic S3-compatible

Supply the same access-key pair, the provider’s region value, and an endpoint origin such as `https://s3.example.com`. Generic connections use path-style addressing. Compatibility depends on the provider implementing the S3 operations used here; a successful small-file check does not prove every multipart behavior.

Public endpoints require HTTPS. Private or HTTP endpoints require an explicit server setting, for example:

```env
STORAGE_ENDPOINT_ALLOWLIST=http://minio:9000
```

This example is for a trusted MinIO container reachable on the application’s Docker network. Use that exact origin in the connection form. The allowlist is server configuration, not a browser toggle. Without it, private/reserved IPs—including cloud metadata addresses—are rejected. DNS results are checked when sockets connect to protect against hostname rebinding. Redirects are not used to discover alternative storage origins.

## File behavior

- Choose a location in the sidebar. Folders, filename search, and recent files are scoped to that location.
- New root files/folders go to the selected location. Children inherit their parent folder’s location.
- Uploads first stage on local disk, then transfer to the provider. The UI shows “Saving to cloud storage…” during this second step. A file becomes visible only after the remote transfer succeeds.
- Large uploads use the SDK’s multipart support, with two in-flight 8 MiB parts per upload. Staging still needs local disk space up to the size of each concurrent upload. [AWS SDK S3 examples](https://docs.aws.amazon.com/sdk-for-javascript/v3/developer-guide/javascript_s3_code_examples.html).
- Rename and moves within one location change metadata only. Cross-location moves are rejected. Download and re-upload to transfer between locations.
- Private HTTPS video playback uses a signed provider URL valid for five minutes; an already issued URL can remain usable until expiry after access is revoked. HTTP storage endpoints use the authenticated proxy.
- Share downloads and shared video playback are proxied by the API; credentials and presigned provider URLs are not sent to recipients. Use a private bucket: a public bucket policy can bypass the application’s share controls.
- The app stores opaque UUID object keys. SQLite is required to recover original filenames and folder structure. A plain bucket listing does not recreate your openBacky workspace.
- Storage usage counts only current files managed by openBacky, across all locations. It excludes existing bucket objects, pending cleanup, incomplete multipart uploads, old provider versions, and provider-side overhead.

## Deletion and failure recovery

Deleting an entry revokes its share links and removes it from the workspace immediately. Remote objects go into a durable SQLite cleanup queue in the same transaction. Cleanup runs immediately and periodically, and resumes after restart. Failed deletes remain visible as pending cleanup on the connection card.

Use **Retry cleanup** after fixing credentials or provider availability. Disconnect is blocked while the connection has files, folders, active operations, or queued objects. It removes saved credentials only after those conditions are clear; it never deletes the bucket.

Remote uploads also have a durable pending-object record before transfer. A successful metadata commit removes that record. After a crash, cleanup uses the unique object key and a HEAD request to recover an uploaded version before deleting it. Multipart uploads interrupted before completion can remain at the provider: configure the provider’s lifecycle rule to abort incomplete multipart uploads after a suitable retention period. The app does not manage bucket lifecycle policies or need permission to edit them.

A failed setup probe can leave a tiny `.connection-check-*` object if deletion is denied. Fix permissions and remove that probe in the selected prefix. The connector is not saved until a later full check succeeds. Object Lock, lost upload responses, provider inconsistencies and provider-side retention can still leave chargeable data; this release is not a cloud billing reconciliation tool.

## Credential storage and rotation

Credentials are AES-256-GCM encrypted before being saved in SQLite, with the owner and connection identity authenticated as associated data. They are not returned by listing or read endpoints. Forms do not put credentials in browser local storage. Provider errors are reduced to user-safe messages.

By default, the key is generated in `DATA_DIR/connector-key` with owner-only file permissions. Preserve that file with backups. Alternatively, set `CONNECTOR_ENCRYPTION_KEY` to a stable 64-character hexadecimal value. Do not change it without re-encrypting existing credentials. If you set it under Docker Compose, explicitly pass it through the service environment; an unreferenced `.env` variable is not automatically passed into a container.

Encrypting credentials protects a database-only copy. An attacker who controls the application process or has both the database and key can still decrypt them. Host security remains relevant.

**Update credentials** validates a replacement key against the existing bucket, prefix, provider, region, and endpoint. It does not create a new location or move files. It also rechecks write/read/delete access before replacing the encrypted record. Test access after provider-side changes with **Test connection**.

## Validation status

The local fixture tests run the real S3 SDK over HTTP against an isolated versioned-bucket implementation. They exercise listing, denied discovery/manual entry, probe cleanup, object writes, multipart uploads, range reads, public shares, credentials, restarts, and deletion recovery. Separate tests exercise B2 v4 parsing and restriction enforcement.

No real B2, AWS, or generic provider credentials were available during development. Live-provider smoke tests, browser/device tests, and Docker execution remain outstanding. These limitations should not be mistaken for confirmed provider certification.
