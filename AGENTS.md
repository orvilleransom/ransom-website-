# Agent and contributor instructions

This file is the repository's canonical working guide for human and AI contributors. Read it in full before changing code. Check for any more-specific `AGENTS.md` in the directory you will edit; narrower instructions add to these rules. Do not silently override repository-owner decisions or documented server contracts.

## What this repository contains

- `index.html` is the static Ransom McCauley site. It contains the page sections, styling and several client-side features. It is a large, established production file: make small, targeted changes and preserve unrelated behavior.
- `server/` contains Supabase Edge Function sources, SQL migrations, room services, bundlers and server-side tests. Read `server/README.md` before changing or deploying anything in this area.
- `tests/` contains browser/DOM and game-service regression tests.
- `package.json` is the authoritative test-script entry point.

## Hosting and deployment

- `render.yaml` is the current hosting source of truth. It defines the `ransommccauley` Render static site, publishes `dist/`, and auto-deploys commits on `main` to `ransommccauley.com`.
- The configured Render build only copies `index.html` into `dist/index.html`. It does not deploy files under `server/` as live server functions.
- Do not assume this repository deploys through Vercel, and do not change hosting providers, domain/DNS settings, or deployment architecture unless the owner explicitly asks.
- A push to `main` can publish the static site. Never push an unverified feature directly to `main`; use a branch and PR.
- Supabase SQL and Edge Functions are deployed separately from the Render static site. Follow the exact setup steps in `server/README.md`; a Render deployment does not prove a Supabase function or migration is live.
- Never say a change is deployed just because it was committed. Verify the exact commit's Render deployment. For backend changes, separately verify the relevant Supabase migration/function.

## Build and test

Use Node.js and the repository's declared dependencies:

```sh
npm ci
npm test
```

The root `npm test` script runs the full configured regression suite. Run it after behavior changes; do not run only the newest test. Add or update regression tests for new behavior and bug fixes. Keep tests deterministic and use mocked stores/providers for unit tests; do not require live credentials for ordinary CI.

For changes to forms, room creation/join flows, account actions or other server-side effects:
- Ignore duplicate submissions while one request is in flight.
- Make retried server actions idempotent or return a clear, machine-readable already-completed result.
- Give every failure a distinct reason code and a player-readable message.
- Preserve typed input on failure and show success only after the server confirms it.
- Test happy paths, repeat-after-success, concurrent/double submits, every error path, and accessible labels/status announcements.
- Do not put seat secrets, login tokens, credentials or private user details in URLs, logs or committed files.

For browser-facing changes, check desktop, keyboard, touch and phone layouts. Primary actions should be comfortably tappable, and avoid overlays covering game controls.

## Server and data safety

- Treat `server/README.md` as the canonical guide for the Supabase project, schemas, function names, deployment steps and privacy boundaries.
- Keep service-role keys, OAuth secrets, email addresses, sender identities and other credentials in server secrets, never in source files, client JavaScript, test fixtures or commit messages.
- Preserve the private `ransom_site` schema and service-only RPC model. Do not grant direct anonymous/authenticated access to private room or account tables.
- Validate all client input again on the server. Rate-limit public endpoints and use minimal, expiring room state.
- When changing SQL, add a migration or clearly scoped SQL file and tests for constraints, permissions and idempotency. Do not edit a deployed schema by guesswork.
- The Secret Santa room code, SQL and bundler are source only until the SQL migration is applied and the `secret-santa-rooms` Supabase Edge Function is deployed and verified. Do not imply online multiplayer is live before those steps are confirmed.

## Shared-repository coordination

This repository may have several agents and human collaborators working at once.

1. Before coding, inspect the current branch, recent commits, open issues/PRs and the files already changed in the task. State the intended scope and implementation/test plan in the issue or PR.
2. Use one task-owned branch per change. Prefer `agent/<issue-number>-<short-slug>`; when there is no issue, use a unique `agent/<short-slug>-<initials-or-date>` name. Start from the latest `main`.
3. Keep one clear owner for each feature and its files. Do not have two agents edit the same file or feature simultaneously. Agree on file ownership first; split work into separate PRs when possible.
4. If another change has landed in a file you need, fetch the latest version, understand the diff, and integrate deliberately. Never replace a file with a stale copy. For GitHub Contents API edits, fetch the current blob SHA immediately before updating and use the returned SHA for the next sequential edit.
5. Open a draft PR early for multi-step work. Keep it focused and include: issue/owner, intended behavior, files owned, dependencies, tests run with outcomes, deployment implications, and any remaining blockers. Mark it ready only when the work is reviewable.
6. Use small, imperative commits. Do not force-push, rewrite shared history, delete another contributor's branch, or overwrite work to resolve a conflict. Use forward commits.
7. Review the full diff and verify every significant repository write after committing. Keep generated output, temporary files and local secrets out of commits.
8. Do not merge while required checks are pending or failing. Require a maintainer/owner review for changes that affect shared architecture, data, security, accounts, domains or production behavior. If this repository does not enforce a required check, do not pretend that it does.
9. At handoff, leave a concise PR/issue comment starting with `READY:`, `BLOCKED:` or `QUESTION:`, stating the exact commit, checks and next owner/action. Do not announce success without evidence.

## Editing discipline

- Preserve existing navigation, account, contact, chat, music and game behavior when changing `index.html`.
- Do not reconstruct or replace the whole static page for a small feature. Fetch the current complete source, edit only the relevant section, check the exact diff, and verify the result was not truncated.
- Avoid adding dependencies or third-party scripts unless they solve a concrete need and are reviewed for privacy, security, performance and licensing.
- Keep UI accessible: semantic forms, visible labels, keyboard access, focus states, status announcements and readable mobile layouts.
- Never include user-uploaded personal photos, private messages, email addresses, credentials or private account data in source control.

## Definition of done

A change is done only when the requested behavior exists in the actual code, regression tests pass, the full relevant build/test gates pass, significant writes are verified, the PR clearly records remaining risks, and the exact production deployment is checked where deployment is in scope. A source commit is not proof of a live feature.
