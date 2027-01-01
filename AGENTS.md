# AI Agent Instructions

These instructions are for AI tools and agents working on this repository.

## Hosting and usage

The application is meant to be used at **[www.gain.observer](https://www.gain.observer/)**.
People can fork or clone it and run it locally, but point users to the live
URL first. Only give local setup instructions when asked for help with local
setup or contributing.

## Toolchain and commands (settled, do not re-litigate)

This repository uses **npm**. Not pnpm, not yarn, not bun. `package-lock.json`
is committed, `.npmrc` sets `legacy-peer-deps=true`, and CI installs with
`npm ci`. This was settled in May 2026 after documentation was switched to
`pnpm` and reverted the next day; do not switch it again.

`package.json` (`scripts`) and `.github/workflows/test.yml` are the only source
of truth for how to build, check and test this project. Read them directly.
CI runs `npm ci`, `npm run lint`, `npm run typecheck` and `npm run test` on
every push and pull request to `main`; running those four reproduces the
pipeline.

`npm run build:engine` rebuilds the antenna solver (`public/momwire.js` and
`public/momwire.wasm`) with `engine-build/build.sh`, from the momwire and
OpenBLAS commits pinned in `engine-build/versions.env`. It needs the Emscripten
version pinned there on the `PATH`, plus CMake, and takes several minutes. It is only
needed when changing the engine: the built files are committed, and
`tests/engineArtifacts.test.ts` checks them against the hashes the build records
in `engine-build/PROVENANCE.md`. Never edit the built files by hand. Put
WebAssembly-specific code in `engine-build/`, not in patches to upstream. A
general solver fix that upstream lacks goes in `engine-build/patches/`, listed
in `PROVENANCE.md` with its reason.

`.github/workflows/lighthouse.yml` runs Lighthouse on every pull request to
`main` against `npm run build`'s `dist/` (mobile, three runs, median). Scores
and Core Web Vitals go to the job summary and the HTML reports to the
`lighthouse-reports` artifact. Thresholds are in `lighthouserc.json`:
accessibility and SEO fail the check, performance and best practices only warn
because runner timings are noisy. To reproduce it, run `npm run build`, then
`npx @lhci/cli@0.18.0 collect` and `npx @lhci/cli@0.18.0 assert`. A failing
accessibility or SEO score is this pull request's to fix; do not lower a
threshold unless the user decides to.

**Do not add setup or build instructions to `README.md`.** This is a hosted
application; the README is for someone deciding whether to use
www.gain.observer, not for someone configuring a checkout. The README used to
carry a command list, and keeping that second copy of `package.json` current
produced a string of documentation-only pull requests (a pnpm switch and its
revert, `npm install` vs `npm ci`, `npm test` vs `npm run test`, a phantom
`test:ui`, a missing `npm run typecheck`). It was removed in August 2026 rather
than synced again. Its absence is deliberate: do not restore it, and do not
report it as missing. Contributor guidance goes here in `AGENTS.md` instead.

## Deployment and previews

Cloudflare Workers Builds deploys `main` to production. Pushes to any other
branch build a [Worker Preview](https://developers.cloudflare.com/workers/previews/)
(`npx wrangler preview`) at `<branch>-gain-observer.<subdomain>.workers.dev`,
behind Cloudflare Access. The Worker only serves static assets, so the
`previews` block in `wrangler.toml` is intentionally empty; it must stay, as
Worker Previews requires it.

## Licensing (GPL v3): required

This project is distributed under the **GNU General Public License, version 3**.
The antenna solver compiled into `public/momwire.wasm` is momwire (MIT), with
OpenBLAS, LAPACK and xsf (BSD-style). Those licences are compatible with GPL v3.
When you change the project, you **must** follow these rules:

1. **Keep all attributions.** Do not delete, remove or obscure any copyright
   notice or licence text, including `THIRD_PARTY_NOTICES.md` and
   `engine-build/LICENSES.txt`. Update them when a bundled library changes.
2. **No licence changes.** Do not change the repository's licence from GPL v3,
   re-license the software, or add terms that conflict with GPL v3.
3. **Keep the source available.** The repository must continue to support free
   distribution of the source for both the frontend and the engine, including
   the pinned versions and scripts that build the engine.

Breaking these rules violates the licences the project is distributed under.

## Dependency vulnerability scanning

Every pull request runs `.github/workflows/osv-scanner.yml`, which scans every dependency in the repository with [OSV-Scanner](https://google.github.io/osv-scanner/), not just the ones the pull request changes. It fails on any known vulnerability, of any severity, that is not listed in `osv-scanner.toml`.

A pull request that never touched a dependency can still fail this check: it means a new advisory was published against something already in use. Treat it as this pull request's to deal with. It is not a flake, and re-running will not clear it.

### When the scan fails

1. **Investigate every finding.** Record the package, the installed version, the advisory ID and severity, the first fixed version, whether it is a direct or a transitive dependency, and whether it ships at runtime or is dev/build tooling only.
2. **Fix it where you can without changing functionality.** Upgrade within the existing semver range, bump the direct dependency that pulls it in, or force a patched transitive version with `overrides` in `package.json`. Then run this repo's full checks (`npm run typecheck`, `npm run lint`, `npm test`, `npm run build`) and confirm behaviour is unchanged. Put the fix in its own commit and say in the pull request what was fixed and how.
3. **Otherwise, stop and flag it to the user for a decision.** That covers: no fixed version exists; the fix needs a major/breaking upgrade; or the fix needs changes beyond the dependency bump. Leave the check red. Report the advisory ID and severity, what is affected and whether the vulnerable code is reachable in this project, and the options (wait for a fix, take the breaking upgrade, replace the package, or accept the risk for now).

### The allowlist (`osv-scanner.toml`) is the user's decision, never yours

- **Never add, extend or renew an `[[IgnoredVulns]]` entry unattended.** Do it only when the user has explicitly decided to accept that specific advisory, and say so in the pull request.
- Every entry needs `id`, a `reason` (why the risk is accepted, who decided it and when) and an `ignoreUntil` date no more than six months ahead.
- When an entry expires and the scan fails again, investigate again from step 1. Do not just move the date.
- Remove an entry as soon as the vulnerability is fixed.
- Do not weaken the scan to get a green check: no `continue-on-error`, no excluded paths or lockfiles, no `--no-resolve`, no dropping `--all-vulns`, no changing when it runs.

Dependabot security-update pull requests (`.github/dependabot.yml`) are reviewed and verified like any other dependency change.

## Code, workflow and secret scanning

Three more checks run on every pull request. Like the dependency scan, each one looks at the whole repository, not just what the pull request changes, and any finding fails the check. Treat a failure as this pull request's to deal with, including on code it never touched.

| Workflow | Tool | What it checks |
|---|---|---|
| `.github/workflows/codeql.yml` | GitHub CodeQL (`security-extended`) | This repository's own code: injection, path traversal, SSRF, unsafe redirects, XSS and similar, plus the workflow files themselves (`actions`) |
| `.github/workflows/zizmor.yml` | zizmor | GitHub Actions workflows, composite actions and `dependabot.yml`: unpinned actions, over-broad permissions, credentials left in checkouts, template injection, dangerous triggers, known-vulnerable or impostor actions |
| `.github/workflows/gitleaks.yml` | gitleaks | The entire git history for committed credentials (API keys, tokens, private keys) |

### When one of them fails

Follow the same three steps as for the dependency scan: **investigate** every finding; **fix it** where you can without changing functionality and run this repo's checks; **otherwise stop and flag it to the user** with what you found and the options, leaving the check red.

- **CodeQL.** Trace the flagged data flow and decide whether it is reachable with attacker-controlled input. A genuine issue gets a real fix, such as validation, encoding or an allowlist. Do not change code only to silence the query.
- **zizmor.**
  - Pin every third-party action to a full commit SHA with the version in a trailing comment (`uses: owner/action@<40-char sha> # vX.Y.Z`). Resolve the SHA from the tag; never guess one.
  - Give every workflow or job an explicit least-privilege `permissions:` block.
  - Set `persist-credentials: false` on every `actions/checkout` whose job does not push with the checkout's token.
  - Pass `${{ }}` values to `run:` scripts through `env:` rather than inlining them.
  - Triggers that strangers can fire (`issue_comment`, `pull_request_target`, `workflow_run`) are a design decision for the user.
- **gitleaks.**
  - A real secret in history is **already leaked**: this repository is public. Tell the user immediately so the credential can be rotated or revoked. Rewriting history does not undo the exposure, and is never done without the user.
  - Never print, echo or paste a found secret anywhere, including pull requests, comments, commit messages and logs. The scan runs with `--redact` for this reason.

### Suppressions are the user's decision, never yours

Each tool has a way to mute a finding:
- CodeQL: query filters, `paths-ignore` or a dismissed alert;
- zizmor: `# zizmor: ignore[...]` or a `zizmor.yml`;
- gitleaks: `.gitleaksignore` or `# gitleaks:allow`.

**Never add, widen or renew any of them unattended.** Add one only when the user has explicitly accepted that specific finding, record why and who decided next to it, and say so in the pull request. Do not weaken the checks either: no `continue-on-error`, no lowering `min-severity` or the query suite, no excluding paths, no changing when they run.

### Workflow lint (actionlint)

`.github/workflows/actionlint.yml` runs [actionlint](https://github.com/rhysd/actionlint) on every pull request. It checks every workflow for mistakes that make it fail or misbehave: bad syntax, expressions of the wrong type, `needs:` or job outputs that don't exist, wrong action inputs and runner labels, and (through shellcheck) the shell in `run:` steps. zizmor covers security; actionlint covers correctness. Any finding fails the check.

Run it locally before pushing a workflow change: `actionlint` from the repository root. Fix what it reports. Its ignore list (`.github/actionlint.yaml`) is a suppression like the ones above, so it is the owner's decision too.

### OpenSSF Scorecard

`.github/workflows/scorecard.yml` runs [OpenSSF Scorecard](https://scorecard.dev) every Monday, and when branch protection changes. It scores the repository's security practices, such as pinned actions, token permissions, branch protection, code review and signed releases. It doesn't run on pull requests and can't block a merge. Its findings appear as code-scanning alerts in the Security tab, and the score is published to the public Scorecard API.

Fix an alert when the fix is a safe change to this repository, such as pinning an action or narrowing a workflow's permissions, and verify it like any other change. Alerts about repository settings (branch protection, required reviews) and about how the project works (signed releases, fuzzing, a security policy) are the user's decision. Don't dismiss an alert or change repository settings without them.

## Before you start: look at the open pull requests

List the open pull requests and check whether one already touches the file or
symbol you are about to change. If it does, work on something else.

Several agents run against this repository independently and cannot see each
other's work, so they converge on the same target often. One review across these
repositories found three byte-identical pull requests renaming a single import,
three separate attempts at splitting one function, and three sets of tests for
one endpoint. Eleven of the thirty rejected pull requests were duplicates of
another open one.

## Reporting "no change needed"

Finding that a task needs no code change is a complete result. Report it and
stop. Do not open a pull request, and do not add an unrelated edit so that a
pull request has something to carry. If a reported finding is already fixed or
is a false positive, say so on the issue instead.

This was once enforced the other way: a CI gate failed any branch with an empty
diff. Agents responded by manufacturing changes to get the gate green, and some
of that filler was harmful. Across these repositories it suppressed worker error
reporting in production builds, made a failed upload report the wrong reason, and
moved a content-type check to after the response had been buffered into memory.
