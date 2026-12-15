# MyBitLy

A base Node/TypeScript backend. It boots, traces and logs requests, serves Swagger
and a health route, and carries a working CI/CD pipeline that deploys to Vercel.
No domain logic yet: controllers, repositories, services and Prisma models are
deliberately empty.

> **Before the first deploy**, create a Vercel project and add three repository
> secrets (`VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`) plus a
> `DATABASE_URL`. Nothing else is placeholdered — see [Deployment](#deployment).

## Stack

Express 5 · TypeScript · Prisma (PostgreSQL) · Winston · Joi / Zod · Jest ·
Docker (local) · Vercel serverless functions

## Getting started

```bash
nvm use                 # v24.24.0 (.nvmrc)
yarn install
cp .env.example .env    # then fill it in
yarn db:generate
yarn dev                # ts-node-dev, debugger on :8181
```

**Node 24.12.0 or newer is required**, and `package.json` enforces it through
`engines`. The floor is not arbitrary: `firebase-admin` pulls in `@firebase/util`,
`@firebase/component`, `@firebase/database` and `@firebase/database-compat`, all
of which declare `node >=24.12.0`, so yarn refuses to install on anything older.
`.nvmrc`, the `engines` field, the CI/CD workflows (via `node-version-file`) and
the `nodejs24.x` runtime in `scripts/build-vercel.mjs` all have to move together.

### Required environment

| Var            | Notes                                                       |
| -------------- | ----------------------------------------------------------- |
| `NODE_ENV`     | `local` \| `dev` \| `qa` \| `prod` — see `ENVIRONMENT`        |
| `DATABASE_URL` | Postgres connection string for Prisma                        |
| `PORT`         | HTTP port for the listening entrypoint (Docker exposes 3000)  |
| `PROJECT_ID`   | Optional. GCP project for Cloud Logging / firebase-admin only |

`NODE_ENV` is validated at boot by `src/config/config.ts`, which exits the process
if it is missing. `PROJECT_ID` is optional: the Vercel deployment has no GCP
project, and the logger falls back to writing structured JSON to stdout, which
Vercel collects. `.env.example` documents every variable with the reasoning.

In production the same names are Vercel project environment variables rather than
a file. Locally, `docker-compose up` brings up the service plus a Postgres 15
container (both read `.env`).

## Scripts

| Command               | Does                                             |
| --------------------- | ------------------------------------------------ |
| `yarn dev`            | Watch mode with Prisma client generation          |
| `yarn build`          | Generate Prisma client, then `tsc` to `dist/`     |
| `yarn build:vercel`   | Build, then assemble `.vercel/output/`            |
| `yarn deploy:preview` | Upload the assembled output as a preview          |
| `yarn deploy:prod`    | Upload the assembled output to production         |
| `yarn start`          | Build and run                                     |
| `yarn prod`           | Build, apply migrations, seed, run                |
| `yarn typecheck`      | `tsc --noEmit`                                    |
| `yarn lint-check`     | ESLint (airbnb-base + prettier + import sorting)   |
| `yarn test`           | Jest over `**/*.spec.ts` / `**/*.test.ts`         |
| `yarn migrate:deploy` | `prisma migrate deploy` + seed                    |
| `yarn db:studio`      | Prisma Studio                                     |

`yarn pre-commit` (typecheck + lint + build) runs through Husky on every commit.

## Layout

```
api/
  index.ts              Vercel entrypoint: exports the app, no listener
src/
  app.ts                createApp(): the middleware chain and routers
  index.ts              Listening entrypoint for local dev and Docker
  config/
    config.ts           Env validation; exports the CONFIG singleton
    firebase.ts         firebase-admin app (used by the auth middleware)
    logger/             Winston logger, trace-aware; Timer / IntervalTimer helpers
    prisma.seed.ts      Seed entrypoint for `yarn db:seed`
  constants/            ENVIRONMENT enum, TRACE_CONSTANTS
  controllers/          HTTP handlers — one folder per domain  (empty)
  exceptions/           Exception base class + typed subclasses (thrown)
  middlewares/          Tracing, request logging, trimming, auth, error, 404
  models/
    Prisma.ts           PrismaClient singleton
    PrismaRepository.ts Injectable connect/disconnect base
    schema/             Joi request-validation schemas per domain  (empty)
  repository/           Data access — one folder per domain, I<X>Repository + impl  (empty)
  responses/            Response DTOs implementing IResponseType (returned)
  routes/               Express routers; index.ts holds the health route
  services/
    types.ts            IRequest / IResponse aliases
    dateTime/           Shared dayjs-backed date helpers
  utils/                Generic helpers (ids, phone/email validation, trimmer)
scripts/
  build-vercel.mjs      Packages dist/ into a prebuilt Vercel artifact
```

Both entrypoints call `createApp()`. Anything that belongs to the app itself goes
in `src/app.ts`, so the serverless and listening paths cannot drift apart.

### Request flow

```
request
  → requestTracing     binds a CLS namespace; sets traceId / parentId / spanId,
                       decodes the bearer token for the subject's userId
  → requestLogger      starts the timer, buffers the response body, logs
                       `request_finish` with timing and context on finish
  → requestDataTrimmer trims string values on POST / PUT / DELETE bodies
  → router (/v1)       controller → service → repository → Prisma
  → notFoundHandler    unmatched routes become a Boom 404
  → errorHandler       normalises Boom / Joi / Zod / Exception / IResponseType
                       into `{ message, status, error?, data? }`
```

### Adding a domain

Follow the shape the layers already imply:

1. `prisma/schema.prisma` — add the model, then `npx prisma migrate dev --name <name>`.
2. `src/services/<domain>/types.ts` — input and response interfaces.
3. `src/models/schema/<domain>.ts` — Joi create/update schemas.
4. `src/repository/<domain>/` — `I<Domain>Repository.ts` plus an `index.ts`
   implementation that wraps Prisma calls in `PrismaExceptionHandler.handle`.
5. `src/services/<domain>/` — `I<Domain>Service.ts` plus the implementation;
   services return `{ data, error? }` rather than throwing.
6. `src/controllers/<domain>/index.ts` — validate, call the service, reply with
   `new SuccessResponse(...)`, and pass anything thrown to `next(error)`.
7. `src/routes/<domain>.ts` — the router; mount it under `/v1` in `src/app.ts`.
8. `docs/swagger.json` — document the new endpoints.

Co-locate tests as `<file>.spec.ts` next to the code.

## Deployment

GitHub Actions → Vercel. CI and CD are separate workflows, and CD only runs after
CI has passed, so a broken build cannot reach production.

| Workflow  | Trigger                                                             |
| --------- | ------------------------------------------------------------------- |
| `ci.yml`  | Push or PR to `main`: typecheck, lint, tests                          |
| `cd.yml`  | A successful `CI` run on `main`, or manual dispatch: migrate + deploy |

`cd.yml` holds a `cd-production` concurrency group, so a second deploy waits
rather than racing — which matters here because two concurrent
`prisma migrate deploy` runs would contend over the migrations table.

### One-time setup

1. Create the Vercel project (`vercel link` locally, or in the dashboard). It
   needs no Git integration — CD uploads a finished artifact with a token.
2. Add these **repository secrets** in GitHub:

   | Secret              | Where to find it                                      |
   | ------------------- | ----------------------------------------------------- |
   | `VERCEL_TOKEN`      | Vercel → Account Settings → Tokens                     |
   | `VERCEL_ORG_ID`     | `.vercel/project.json` after `vercel link`, or Settings |
   | `VERCEL_PROJECT_ID` | Same place                                             |
   | `DATABASE_URL`      | A **direct** Postgres URL, for migrations (see below)   |

3. Add the runtime environment variables in the Vercel project itself
   (Settings → Environment Variables): at minimum `DATABASE_URL`. `NODE_ENV` is
   set by Vercel; `PORT` and `PROJECT_ID` are not used there.
4. Run the `CD` workflow by hand once — the automatic trigger waits on a
   completed `CI` run, which does not exist before the first push.

### How the build works

CD does not let Vercel build anything. `scripts/build-vercel.mjs` compiles
locally and emits a finished `.vercel/output/` tree using the
[Build Output API v3](https://vercel.com/docs/build-output-api/v3), which
`vercel deploy --prebuilt` uploads as-is. What runs in production is byte for
byte what CI typechecked and tested.

The whole service is one serverless function and Express owns the routing:
`config.json` sends every path to it, and `vercel.json` mirrors that for anyone
deploying without the prebuilt flow.

Two things the script does that are worth knowing about:

- **It prunes the dependency closure.** Only the graph reachable from
  `dependencies` is copied, and `@google-cloud/logging-winston` is dropped on top
  of that — it pulls in google-gax and the GRPC stack for a Cloud Logging
  transport this deployment never uses. `src/config/logger` requires it lazily,
  inside a try/catch, so its absence is safe rather than merely convenient.
- **It prunes Prisma's query engines.** `prisma generate` emits one binary per
  target in `prisma/schema.prisma` at ~15–20 MB each; only
  `rhel-openssl-3.0.x` can run on Vercel's `nodejs24.x` runtime, so the rest are
  deleted. The script hard-fails if that target is missing from the schema.

The script prints the function size and refuses to continue past Vercel's 250 MB
unzipped limit. It currently sits around 90 MB.

### Database

Migrations run in CD, before the new code goes live, so the deployed function
never queries a schema that has not been applied. The step is skipped with a
notice when no `DATABASE_URL` secret is set, so the pipeline works end to end
before a database exists.

Two different URLs matter, and mixing them up is the usual first failure:

- **Vercel runtime** wants a *pooled* URL (pgBouncer, Neon, Supabase pooler, or
  Prisma Accelerate). Every invocation opens its own client, so a direct
  connection exhausts the server's connection limit under any real traffic. Add
  `?pgbouncer=true&connection_limit=1` for a pooler in transaction mode.
- **The `DATABASE_URL` GitHub secret** wants a *direct* URL. A transaction-mode
  pooler cannot run `prisma migrate deploy`.

### Local container

`Dockerfile` and `docker-compose.yml` are for local work only — the service plus
a Postgres 15 container, both reading `.env`. Nothing in the deploy path builds
an image.
