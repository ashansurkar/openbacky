# Hono search pilot

Local, unpublished pilot, 2026-10-27. Baseline: `6577977` from
`origin/staging`. This is a routing experiment, not approval to migrate the
remaining API.

## Scope

`GET /api/search` and `GET /api/search/people` now use one Hono router in
`server/search-api.ts`, called by both HTTP entry points. Hono 4.13.14 is a
pinned runtime dependency in both the root and self-hosted packages.

The existing search implementation was already shared. The contributor lookup
was duplicated; it now lives in `server/search.ts`, retaining the hosted
household predicate. Each runtime supplies its existing database adapter and
authenticated actor. Self-hosted converts the small JSON response to Node HTTP;
hosted returns the Web Response directly.

Session, onboarding, device-scope and origin checks remain before dispatch.
Database/storage implementations, uploads, media streaming, queues and scheduled
jobs are outside this pilot. Dispatch returns null synchronously for other
paths or methods, preserving existing write-handler scheduling. Exact paths,
HEAD and unsupported-method fallthrough retain the previous behavior.

Hono errors are rethrown to each runtime's existing JSON error handler, preserving
redaction and request IDs. Shared response middleware preserves `no-store` and
the existing JSON charset header. Authentication and authorization are not
replaced by generic Hono middleware.

## Measured duplication

| Measure | Before | After |
|---|---:|---:|
| HTTP search route definitions | 4 across two runtimes | 2 shared |
| Contributor lookup SQL implementations | 2 | 1 |
| Inline search database adapter constructions | 2 | 0; existing adapters reused |
| Runtime search dispatch lines | 4 | 3 |
| Runtime dispatch non-whitespace characters | 1,386 | 320 |
| Backend source lines in the four affected modules | 2,096 | 2,117 |
| Backend source bytes in those modules | 421,823 | 422,401 |

The runtime dispatch reduction is 77%. Including the new shared router and
contributor helper, production backend source **grows by 21 lines / 578 bytes**.
Dependency manifests, lockfiles, tests and documentation are excluded from that
source comparison. The four modules are `server/index.ts`,
`cloudflare/worker.ts`, `server/search.ts` and the new `server/search-api.ts`.
The compact source style makes character counts more informative than lines.
These are source-maintenance measurements, not bundle-size or speed claims.

The pilot consolidates the remaining search routing and contributor query, but
the main search logic was already shared. It does not establish that Hono will
reduce total code across other features. Keep expansion a separate decision;
the next candidate should have substantial duplicated orchestration to remove.

## Verification

- Before: 229 tests passed in the existing API and hosted tenancy suites.
- After: 259 tests passed across API, hosted tenancy, shared router and both
  device-session suites. These include shared HTTP contract cases, pagination,
  validation/error headers, method/path fallthrough, disabled accounts, revoked
  album grants, household isolation, concurrent request bindings and device
  denial of both search endpoints.
- `bun run check` passed with zero Svelte errors or warnings.
- Direct TypeScript checking of `server/search-api.ts` passed without relying
  on the server configuration's `noCheck` setting.
- Full `bun run cf:check` passed using `DOCKER_CONTEXT=colima` and an explicit
  `WRANGLER_DOCKER_BIN`: frontend build, Worker bundle and both configured media
  container image builds completed. This supersedes the initial Docker Desktop
  connection failure and the earlier Worker-only dry run. The global Docker
  context was not changed. Dry-run builds do not establish runtime media
  processing or production qualification.
- `git diff --check` passed. No direct hosted deployment or remote migration
  was performed during pilot verification.

Detailed local logs and metrics live in
`factory/evidence/hono-json-pilot-1027a/` (gitignored).
