# How openBacky uses AI

openBacky is made by one maintainer working with AI coding agents. Several communities ask projects
to say this, and you should know how software that holds your family's photos gets built.

## Who does what

| Area | Level | What happens |
| --- | --- | --- |
| Product and design | Assisted | The maintainer decides what to build, how it looks and what it says. Agents research and propose options. |
| Implementation | Generated | AI coding agents write almost all of the code, each task on its own branch, following the project's written rules. |
| Testing | Generated | Agents write the automated tests and run the ones each change affects. The maintainer tries changes on real phones and servers. |
| Documentation | Generated | Agents write the docs, the README and this page from the maintainer's direction. |
| Review | Assisted | Every change gets automated checks and a separate AI review for bugs, plus a security review when it touches sign-in, sharing, storage or secrets. The maintainer reviews staging and approves each production release. |
| Deployment | Assisted | Releases are built and published by automation, only after the maintainer approves the release. |

Levels: **Hint** means AI suggested ideas, **Assisted** means AI helped a person do the work, **Pair** means
a person and AI did it together, and **Generated** means AI did most of the work under a person's direction.

The agents used are Claude Code and OpenAI Codex.

## Safeguards

- **Rules the agents must follow.** An incomplete upload never becomes visible. Path, origin, quota and
  storage-isolation checks are never weakened. Every schema change needs an explicit forward migration.
  Secrets are never committed: a pre-commit hook and CI scan every change with gitleaks.
- **Tests.** The repository has API and permission tests, migration and recovery tests, real media
  processing, an S3-compatible storage fixture and Playwright browser tests. Agents run the tests each
  change affects. Before a change merges in the private repository, automated checks also run type
  checks and the release, hosted-service permission and infrastructure tests.
- **Releases.** Each release is built for linux/amd64 and linux/arm64, the public source is scanned for
  secrets before it leaves, and the Docker Hub image is checked file by file against the GitHub tag.

What these checks don't cover is listed in the [README](README.md#limits) and the
[release checklist](docs/SELF_HOSTED_RELEASE.md). Please report security problems as described in
[SECURITY.md](SECURITY.md).
