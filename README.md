# SledWerx

**Your Snowmobile Garage.** SledWerx is a snowmobile garage and maintenance management application.

> Status: live at [mysledwerx.com](https://mysledwerx.com). Garage, maintenance, suspension, parts inventory, trip checklist and Garage Mode features are in production. The next approved direction is preparing the iOS app (then Android) for the App Store and Google Play; iOS and Android proofs of concept are in progress (see [docs/ios-proof-of-concept.md](docs/ios-proof-of-concept.md) and [docs/android-proof-of-concept.md](docs/android-proof-of-concept.md)). See [docs/development-plan.md](docs/development-plan.md) for status and the roadmap.

## Tech stack

- [Next.js](https://nextjs.org) (App Router) with TypeScript
- [Tailwind CSS](https://tailwindcss.com) v4
- ESLint (`eslint-config-next`)
- [Supabase](https://supabase.com) for auth, PostgreSQL, and storage (clients configured with `@supabase/ssr`; schema built in staged migrations)
- [Vercel](https://vercel.com) for hosting (production at https://mysledwerx.com)
- A web app manifest is in place. The app requires an internet connection; offline support is not planned

## Prerequisites

- Node.js 20.9 or newer
- npm (ships with Node.js)

## Getting started

Install dependencies:

```bash
npm install
```

Start the development server:

```bash
npm run dev
```

Then open [http://localhost:3000](http://localhost:3000).

## Scripts

| Command             | Description                                    |
| ------------------- | ---------------------------------------------- |
| `npm run dev`       | Start the development server                   |
| `npm run build`     | Create a production build                      |
| `npm run start`     | Serve the production build (run `build` first) |
| `npm run lint`      | Run ESLint                                     |
| `npm run typecheck` | Run the TypeScript compiler without emitting   |
| `npm test`          | Run unit tests (Vitest)                        |
| `npm run test:e2e`  | Run browser tests (Playwright; build first)    |
| `npm run db:types`  | Regenerate `src/lib/supabase/database.types.ts` from the local Supabase stack |

To build and run in production mode locally:

```bash
npm run build
```

```bash
npm run start
```

## Continuous integration

GitHub Actions (`.github/workflows/ci.yml`) runs lint, typecheck, unit tests, build, database tests and browser tests on Node.js 22 for every pull request and every push to `main`. The database and browser tests run against a temporary local Supabase stack, never the live project. The browser job also fails if `database.types.ts` no longer matches the migrations.

### Running CI manually

If a pull request's CI doesn't start on its own, start it by hand instead of closing and reopening the pull request:

1. On GitHub, open **Actions**, then **CI** in the workflow list.
2. Click **Run workflow**, choose the pull request's branch (for example `claude/some-change`) under **Use workflow from**, and click **Run workflow**.

The manual run uses the same jobs and tests (Lint, Typecheck, Unit tests, Build, Database tests, Browser tests), runs them on the branch's latest commit, and reports them as checks on that commit, so they show on the pull request. Two things to know:

- The branch must already contain this manual trigger (it must include `main` from after it was added); otherwise GitHub refuses the run ("Workflow does not have 'workflow_dispatch' trigger").
- An automatic pull request run tests the branch merged with the latest `main`; a manual run tests the branch exactly as it is. If `main` has moved on, bring the branch up to date first.

### Branch protection

A repository ruleset protects `main` (approved 2026-12-02):

- Changes reach `main` only through a pull request, merged with **squash** (the only merge method allowed). No approving review is required.
- All six CI checks (Lint, Typecheck, Unit tests, Build, Database tests, Browser tests, from GitHub Actions) must pass, and the branch must be up to date with `main` first (use **Update branch**, then let CI run again).
- Linear history; force pushes and deleting `main` are blocked.
- Nobody can bypass these rules, administrators included.

If a pull request's checks never start, start CI manually as above; the merge stays blocked until all six checks pass.

Browser tests that need sign-in run only when `E2E_SUPABASE=1` (and `MAILPIT_URL` for the password-reset email). Without them, only the public-page tests run.

## Deployment

SledWerx is hosted on [Vercel](https://vercel.com). The Vercel project is connected to this GitHub repository, so:

- Each pull request gets its own **preview deployment**.
- Merging into `main` creates a **production deployment**.

Vercel detects Next.js and runs `npm run build`; no extra configuration is needed. Set environment variables (see [Environment variables](#environment-variables)) in the Vercel project settings, not in the repository.

## Project structure

```
.
├── .github/workflows/      # CI (lint, typecheck, unit, build, database and browser tests)
├── docs/
│   ├── android-proof-of-concept.md # Android app proof of concept: setup, signing, test script
│   ├── database.md         # Data model, permissions, migration workflow
│   ├── ios-proof-of-concept.md # iOS app proof of concept: Capacitor shell, setup, test script
│   ├── suspension-tuning.md # Suspension Quick Tune (Phase 6.2): Trail configurations, skis/carbides, evaluations, photo flag
│   └── wall-display.md     # Garage Board Wall Display and on-screen keyboard
├── public/
│   └── icons/              # App icons (favicon, PWA)
├── src/
│   ├── app/                # App Router routes, layouts, global styles
│   │   ├── (auth)/         # Sign in, sign up, password reset
│   │   ├── auth/confirm/   # Email link handler
│   │   ├── garage/         # Signed-in app: My Snowmobiles, sled pages, Server Actions
│   │   ├── globals.css     # Tailwind import and theme tokens
│   │   ├── layout.tsx      # Root layout, fonts, metadata, viewport
│   │   ├── manifest.ts     # PWA web app manifest
│   │   └── page.tsx        # Public homepage
│   ├── components/         # UI building blocks (ui/), app shell (app/), snowmobiles (sleds/)
│   ├── lib/
│   │   ├── auth/           # Session helpers, redirects, auth error messages
│   │   ├── sleds/          # Snowmobile queries, validation, photo upload, formatting
│   │   └── supabase/
│   │       ├── client.ts   # Browser client (Client Components)
│   │       ├── server.ts   # Server client (Server Components, Server Functions, Route Handlers)
│   │       ├── proxy.ts    # Session refresh used by src/proxy.ts
│   │       └── env.ts      # Reads Supabase environment variables
│   └── proxy.ts            # Next.js Proxy: refreshes the Supabase session on each request
├── supabase/
│   ├── config.toml         # Local Supabase settings (CLI)
│   ├── migrations/         # Version-controlled SQL migrations
│   ├── rollback/           # Manual-only rollback scripts (never run by CLI or CI)
│   └── tests/              # pgTAP database tests
├── e2e/                    # Playwright browser tests
├── mobile/                 # iOS and Android proofs of concept (Capacitor shell, separate package)
├── codemagic.yaml          # Cloud builds: iOS for internal TestFlight, Android for Play internal testing
├── .env.example            # Template for local environment variables
├── eslint.config.mjs
├── next.config.ts
└── tsconfig.json
```

Import from `src` using the `@/` alias, for example `import { createClient } from "@/lib/supabase/server"`.

## Environment variables

Copy the template and fill in the values from your Supabase project (**Project Settings → API**):

```bash
cp .env.example .env.local
```

| Variable                               | Purpose                                         |
| -------------------------------------- | ----------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`             | Supabase project URL                            |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase publishable key (`sb_publishable_...`) |

`.env.local` and all other `.env*` files (except `.env.example`) are git-ignored. **Never commit credentials, API keys, or secrets**, and never put a secret or `service_role` key in a `NEXT_PUBLIC_` variable. For deployments, add the same variables in the Vercel project settings.

If the variables are missing, the app still runs: the proxy skips the session refresh, and creating a Supabase client throws an error that names the missing variables.

## Database

The schema lives in version-controlled SQL migrations in `supabase/migrations/`, with pgTAP tests in `supabase/tests/`. Migrations are reviewed in pull requests and applied to the live project manually. CI never applies them. See [docs/database.md](docs/database.md) for the data model, permissions, and the steps for applying a migration.

Records past their 30-day recovery period and orphaned photo files are removed by the Migration 8 cleanup (report-only first, deletion off by default): see [docs/cleanup.md](docs/cleanup.md).

```bash
npm run db:start
```

```bash
npm run db:test
```

(`db:start` runs the local Supabase stack and requires Docker.)

Snowmobile photos are stored in the private `sled-photos` Storage bucket created by Migration 3. Photos are resized in the browser, uploaded with the user's own session, and shown through short-lived signed URLs. Storage policies follow per-sled sharing (see docs/database.md).

## Supabase

- **Browser:** `import { createClient } from "@/lib/supabase/client"` in Client Components.
- **Server:** `const supabase = await createClient()` from `@/lib/supabase/server` in Server Components, Server Functions, and Route Handlers. Create one per request.
- **Session refresh:** `src/proxy.ts` (Next.js 16 renamed Middleware to Proxy) calls `supabase.auth.getClaims()` on each request, which validates the auth token and refreshes expired sessions in cookies.
- To check who is signed in on the server, use `supabase.auth.getClaims()` or `getUser()`, not `getSession()`.
- **Route protection:** the proxy redirects signed-out visitors away from `/garage` and signed-in users away from `/`, `/login` and `/signup`. Pages also check with `requireUser()` (`src/lib/auth/session.ts`), so the proxy is never the only guard. Row Level Security protects the data itself.
- There is no service-role key in this app; every query runs as the signed-in user.

### Auth settings (Supabase dashboard)

Set these once per project under **Authentication**:

1. **URL Configuration**
   - Site URL: `https://mysledwerx.com` (the official domain; email links use it)
   - Redirect URLs: `https://mysledwerx.com/**`, `https://www.mysledwerx.com/**` (if the www address is connected), `https://sledwerx.vercel.app/**` (kept available for now), `https://*-sledwerx.vercel.app/**` (preview deployments), `http://localhost:3000/**`
2. **Email Templates** (so email links work across browsers and devices)
   - Confirm signup: link to `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email&next=/garage`
   - Reset password: link to `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery`

Because the templates use `{{ .SiteURL }}`, confirmation and password-reset emails always open on mysledwerx.com, even when the request came from a preview or sledwerx.vercel.app. The app itself builds `emailRedirectTo` from the address the visitor is using, so sign-up and reset requests work on every deployment.

`/auth/confirm` also accepts the default `?code=` links, which work when the link is opened in the same browser that requested it.
