# Personal contacts and recipient discovery

Implemented locally on 2026-10-26; unpublished.

Contacts at `/contacts` supports adding and removing openBacky account contacts,
with undo for removal. Previous account recipients remain seeded by the existing
contacts migration and share trigger. The page is linked from Shared links and
from External sharing; each contact list belongs to its signed-in account.
Inside a sharing dialog, Manage contacts opens a focused panel and returns
to the same selected recipient, duration and download choices. The standalone
Contacts page remains available from Shared links.
Removing a contact does not revoke resource access or notify the recipient.

File, folder and album External sharing use the same live recipient picker.
Saved contacts filter immediately by name, username or email fragment. Starting
with `@` searches account usernames beyond saved contacts; a new email lookup
requires a complete exact address. Results show display name, username, email
and a small avatar or initials. Recognized accounts retain account sharing
controls, including Until revoked and downloads/copies. Email guests retain
supported finite durations. Search changes clear the selected recipient and
ignore older in-flight responses. Selecting someone collapses the picker to
a compact identity summary so the access choices become the next visible step.

SQLite and D1 share directory/contact policy. Existing general avatar rules
remain intact; directory avatar reads recheck the lookup that exposed the
identity and exclude disabled accounts. No schema migration is required.
This is source implementation, not deployment evidence. Private verification
is in `factory/evidence/sharing-contacts-1026a/`.

## Access management

External sharing shows People with access before Add people. Existing account
and email guest rows show identity and a short role/expiry/download summary.
One Edit action opens that person’s full-width controls; only one editor is
open at a time. Revocation uses a separate inline confirmation. Changing role
or downloads preserves the existing expiry unless duration is explicitly edited.
File, folder and album access lists return account email and scoped avatar
metadata to support the same identity presentation as search results.

Sharing tabs support arrow keys, Home/End and a single tab stop. Contacts keeps
loading failures separate from empty state, retains confirmed changes when a
refresh fails, and restores keyboard focus to search or Undo after mutations.

## One contact list (2026-12-10, local)

On hosted openBacky, the Contacts page also lists people you invited by email
who have no account, with the same Remove and Undo as accounts. Storage stays
in two tables, `account_contacts` and `guest_contacts`. Account contacts carry
an account reference that email-only contacts cannot, and merging the tables
would rewrite data without changing what people see. The directory, the
Contacts page and the sharing picker read them as one list.
- `POST /api/contacts` with `{email}` remembers an email contact (hosted).
- `DELETE /api/contacts?email=` forgets one.

Both take a complete address and touch only the caller's list. Self-hosted
servers have no email guests and keep accounts only.

## API contract

- `GET /api/recipients?scope=contacts` returns the signed-in account’s saved
  accounts and supported email guests. It ignores `q` when listing contacts.
- `GET /api/recipients?q=@prefix` returns up to ten matching account usernames.
- A complete email in `q` performs a case-insensitive exact account lookup.
  Other input filters only the caller’s saved contacts.
- `POST /api/contacts` accepts `{recipientId}` and saves an active account.
  Repeated requests do not create duplicates; self-contacts are rejected.
- `DELETE /api/contacts/:recipientId` removes only the caller’s contact, including
  any remembered guest contact now associated with that account. Resource
  grants, invitations and the other person’s contact list remain unchanged.
- `GET /api/recipient-avatars/:id` requires the saved-contact scope or search
  query used in the directory response’s `avatar_path`. It rechecks current
  visibility and serves private, uncached avatar bytes.

Account directory results include email addresses to help confirm identity,
as explicitly requested for this feature. Household-only directory responses
retain their existing limited fields. Anonymous and disabled-account access
remain denied. Hosted email-only guest invitations retain their existing
verification and expiration policy; self-hosted email delivery stays unavailable.
