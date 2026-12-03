# Security policy

## Reporting a vulnerability

Email **privacy@openbacky.com** with the subject **openBacky security report**.
This is the project's existing published contact. Do not put exploit details,
private files, share links, passwords or provider credentials in public issues.

Include the self-hosted image version/digest, affected architecture, deployment
mode, expected access boundary and minimal reproduction steps using synthetic
data. Describe whether authentication is required and what another account can
access. Redact tokens, cookies, endpoints containing credentials and personal data.

Reports are handled privately on a best-effort basis. Coordinate disclosure with
the maintainer so a fix and upgrade instructions can be prepared first.

## Supported deployment

Use the newest published self-hosted beta/release and read its known limitations.
Development branches and older images are not promised backported security fixes.
Do not assume a candidate or successful test run establishes a stable release.

Run one API process per data directory, as the image's unprivileged user. Keep the
read-only filesystem, dropped capabilities and persistent private data volume.
Use an exact `PUBLIC_ORIGIN` and HTTPS reverse proxy before exposing an instance;
keep the API port private. Complete owner setup before sharing its address.

Local and connected files are not end-to-end encrypted by openBacky. The server
operator controls access to plaintext originals and recovery material. Protect
backups and the connector key. A share link is a bearer capability; revocation
cannot retract bytes someone already downloaded. Media files, filenames, storage
endpoints and all request data must be treated as untrusted.

See `docs/RECOVERY.md`, `docs/SELF_HOSTED_RELEASE.md` and `docs/CONNECTORS.md` for
recovery, release acceptance and provider permissions. A security review must
close release-blocking findings before public distribution.
