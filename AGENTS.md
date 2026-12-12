# Anneta Targalt — Agent Guide

Estonian donation platform. Monorepo with three apps: the public Next.js site (`frontend/`), the Strapi v5 backend (`backend/`) and the Next.js admin panel (`admin/`).

Ports: Strapi **1337**, frontend **3000**, admin **3001**.

```bash
pnpm dev              # starts all three concurrently (from repo root)
cd frontend && pnpm dev
cd backend && pnpm dev
cd admin && pnpm dev
pnpm format           # oxfmt, every app at once (from repo root)
```

Each app has `pnpm lint` (oxlint), which enforces the `any` and `!` rules below.

`e2e/` has the end-to-end tests (Playwright), which run all three apps against databases and content of their own, with fakes for Montonio and email: see [e2e/README.md](e2e/README.md). A run builds all three apps and starts four servers, and needs `pnpm dev` stopped, so don't run it locally unless asked: every pull request runs it in CI. Update the tests when a change is meant to alter what they check. The site's texts in them come from `e2e/stack/content.ts`, not from production's content.

See [backend/AGENTS.md](backend/AGENTS.md) and [frontend/AGENTS.md](frontend/AGENTS.md) for subsystem-specific guidance. `admin/` doesn't have its own guide yet, see [admin/README.md](admin/README.md). Unlike `frontend/`, it has no `src/` folder (routes are in `app/`) and file names are kebab-case.

## What Leaves Our Servers

What the apps send elsewhere (error reports, analytics, outgoing requests' headers) never carries donors' names, emails, ID codes, IBANs, gift messages or payment tokens, even to a service we run ourselves, and neither do the logs.

- Send fields chosen one by one, never free text cleaned with patterns. No pattern catches a name, and an error's message holds whatever it was given: a failed query's values, a request's address with its order token.
- Check what a library collects or sends by default, in the installed version (its types and code in `node_modules`), before relying on it. SDKs change their defaults between majors.
- Errors go to the error service through `error-scrubbing.ts`, the same file in all three apps (`src/utils/` in the backend and the site, `lib/` in the admin panel), which the backend's tests check; see its comment for what may be sent. A new kind of data sent anywhere gets an end-to-end test of what actually arrives (as `e2e/tests/site/error-reporting.spec.ts` does).

## Checking a Change

- Run the app's `pnpm check` (lint, types, unit tests) before committing; the pre-commit hook runs it too.
- A change to builds or their settings (`next.config.*`, Dockerfiles, the image workflows) is checked with a production build, with the settings production has: the PR's checks don't build the images.
- A change to a library's options is checked against that library's types in `node_modules`, not from memory.
- Edit files in `backend/src` with an editor, whole and valid each time: the running dev Strapi reloads on every change, and a half-written file (a shell heredoc that ate its backslashes, say) stops it until it's restarted.

## Commits

A commit's subject is a short sentence that starts with a verb and completes "After this commit it will…": "Return unpaid payments to their form", not "A payment cancelled at the bank goes back to its form". Fixes from a review are one commit, "Address review" or "Fix issues found in review", with each issue a line in its body. Anything longer goes in the body. Pull request titles follow the same rule.

## TypeScript Conventions

These apply to all three apps.

- Never use `any` or `as any` — use `unknown` and narrow the type, or define a proper interface.
- Never use `!` (non-null assertion) — always handle nulls explicitly with a guard or fallback.
- Don't use `== null` (or any `==`/`!=`) to check for null/undefined — use truthiness or `typeof x === "number"` etc. oxlint's `eqeqeq` enforces it.
- Use camelCase for variable names.
- **Let TypeScript infer types** — avoid explicit type annotations where the type is already inferrable. Arrow function parameters especially should not have explicit types when inferable from context:
  ```ts
  // Good — type inferred from the array
  people.every((p) => p.name === name);
  // Bad — unnecessary annotation
  people.every((p: Person) => p.name === name);
  ```
- If you find yourself needing to annotate a callback parameter, that's a signal the source data structure lacks proper typing — fix the source type instead.
- No `as SomeType` assertions, not just `as any` — they silence the compiler the same way. Prefer type guards or narrowing. oxlint enforces this (`as const` is fine; generated shadcn components are exempt).
- Data from outside — request bodies, query strings, other services' replies, browser storage — is read as `unknown` and checked before use (`backend/src/utils/narrow.ts` has `isRecord` and `oneOf`).
- Data from our own systems is typed in one place per app, instead of a cast at every call: `readJson` (admin, for our backend's JSON), `fetchAPI` / `readStrapiJson` (frontend, for Strapi), and in the backend Drizzle's `execute<Row>()` for raw SQL and `src/strapi-internals.ts` for Strapi's own tables and services.
- `Object.keys(obj)` returns `string[]`, not `(keyof typeof obj)[]` — cast explicitly or restructure to avoid the issue.
