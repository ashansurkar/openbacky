# Static visual preview

Compile the real application into one self-contained HTML file with fictional
files and a simulated signed-in account. No API process, database, credentials
or login service is needed. The output also opens directly with `file://`.

```sh
bun install --frozen-lockfile
bun run preview:build
```

Open `.preview/index.html` in a browser. The artifact contains the compiled
application, styles, Archivo fonts, Backy assets, sample photos, a short
sample video and a downloadable PDF/text/CSV set. It can be copied by itself.
The photos reuse the repository's marketing sample assets; the video is a short
still-photo clip derived from the existing beach sample. No personal library
contents or runtime files are included.

## Everyday layout work

```sh
bun run preview:watch
```

This rebuilds the HTML when its source components, styles or fixtures change.
Refresh the browser after a rebuild. It does not start the application or a
development server. Rebuilds use the current checkout's real components, so
frontend fixes appear without maintaining duplicate screen implementations.

The **Sample preview** control opens a screen selector, populated/empty/loading/
error states, hosted/self-hosted runtime, administrator/member role, optional
simulated Android shell, sign-in view and Reset sample data. It can be collapsed
while reviewing the app. Add `?controls=hide` before the route fragment for
unobstructed captures.

Navigate normally inside the app: open media, select files, open action menus,
inspect sharing dialogs, create folders, rename, favourite, move files to trash,
restore them and create/edit albums. Supported changes remain in memory for the
current page. Refresh or Reset restores the sample archive. The count and
settings are fictional examples for visual review.

Unsupported operations show a preview-specific message. Uploads, provider
connections, email delivery, push enrollment and payments are disabled. The
preview's fetch/XHR/navigation guards and Content Security Policy prevent live
network access. The normal production build never imports the fixture modules;
production authentication and permissions are unchanged.

## Routes and variants

The hash carries the app route, which allows navigation and refresh from a
plain file without an HTTP fallback server:

```text
.preview/index.html#/library
.preview/index.html#/library?mode=documents
.preview/index.html#/albums
.preview/index.html?state=empty#/library
.preview/index.html?state=error#/albums
.preview/index.html?state=loading#/library
.preview/index.html?runtime=selfhosted#/account
.preview/index.html?role=member#/library
.preview/index.html?session=login#/login
.preview/index.html?session=setup#/login
.preview/index.html?session=onboarding#/account
.preview/index.html?session=password&runtime=selfhosted#/account
.preview/index.html?phone=1#/device-backup
```

The screen menu includes Library modes, Albums/detail, Inbox, Search, Recent,
Storage, Household, Account, Billing, shared/received/public/guest collections,
Trash, Activity, System status, Device backup and System configuration.
Empty/loading/error presets target collection requests; settings and account
identity remain available. Android simulation previews the shared web interface
and bridge states, not native OS permissions or background execution.

To build another checkout's UI, including uncommitted changes, use:

```sh
bun run preview:build --source ../some-other-worktree
bun run preview:watch --source ../some-other-worktree
```

The default source is the current working directory. Output is `.preview/` in
the working directory; `--out <directory>` changes it. The builder does not
delete the output directory. A fresh checkout may generate SvelteKit's ignored
type configuration before compiling. Preview builds disable Vite env-file
loading and do not use the API's environment or data directory.

## Optional static HTTP hosting

If a browser or review tool prefers HTTP:

```sh
bun run preview:serve --port 5196
```

This serves only the generated HTML on `127.0.0.1`. It has no API routes and
does not import the application server. Any ordinary static file host works
as well. No automatic hosting or publication is performed.

## Verification and extending samples

```sh
bun run preview:check
bun test tests/visual-preview.test.ts
bun run preview:build
bunx playwright test tests/browser/visual-preview.spec.ts --project=chromium --project=mobile-webkit
```

`preview/fixtures.ts` owns fictional content, `preview/api.ts` owns simulated
responses/actions, and `preview/browser.ts` owns routing/transport and inspector
controls. `preview/build.ts` compiles the actual app and embeds its assets.
The browser smoke test checks screen coverage, missing fixture responses,
loaded media, responsive bounds and the absence of HTTP requests. When the app
adds a new endpoint, add a matching fixture rather than allowing a network
fallback. This is a visual review tool; integration and authorization tests
still run against the actual runtimes.
