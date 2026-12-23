# Chalk

## Build and test

Chalk is the web app in `web/` (ADR-0011). There, `npm run build` type-checks and builds it, `npm test` runs the tests, and `npm run e2e` drives the built app in Chromium with a passkey, which needs Playwright. CI runs the first two on every PR. `docs/web-veroeffentlichen.md` is how it goes live.

`Chalk/` is the iPhone app the web app replaces. Leave it unchanged: it is the reference until the move is complete, and is archived then, never deleted. `scripts/check` builds it and runs the tests; extra arguments such as `-only-testing:…` pass through to `xcodebuild`. CI runs the same script on every PR.

## Agent skills

### Issue tracker

Issues live in this repo's GitHub Issues, managed with the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five canonical triage roles, each label string equal to its name. See `docs/agents/triage-labels.md`.

### Branch lifecycle

Branch to `task/<slug>` before the first edit; every change reaches `main` through a PR. Merged branches are deleted; prototypes land as docs plus a tag. See `docs/agents/branch-lifecycle.md`.

### Domain docs

Single-context — one `CONTEXT.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
