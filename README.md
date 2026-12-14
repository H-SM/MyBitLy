# MyBitLy

A base Node/TypeScript backend. It boots, traces and logs requests, serves Swagger
and a health route, and carries a full CI/CD and secret-provisioning pipeline.
No domain logic yet: controllers, repositories, services and Prisma models are
deliberately empty.

> **Deployment config needs filling in.** Every GCP/GitHub identifier in
> `.github/workflows/`, `infrastructure/` and `env.*.json` is a `YOUR_*`
> placeholder (project IDs, Cloud SQL instances, org/team tag, automation repo).
> The app itself runs fine locally; the deploy workflows will not work until those
> are replaced with real values. See [Deployment](#deployment).

## Stack

Express 5 · TypeScript · Prisma (PostgreSQL) · Winston (GCP Cloud Logging) ·
Joi / Zod · Jest · Docker · Cloud Run

## Getting started

```bash
nvm use                 # v22.14.0 (.nvmrc)
yarn install
cp /dev/null .env       # then fill in the vars below
yarn db:generate
yarn dev                # ts-node-dev, debugger on :8181
```

### Required environment

| Var            | Notes                                                |
| -------------- | ---------------------------------------------------- |
| `PORT`         | HTTP port (Dockerfile exposes 3000)                   |
| `NODE_ENV`     | `local` \| `dev` \| `qa` \| `prod` — see `ENVIRONMENT` |
| `PROJECT_ID`   | GCP project, used by Cloud Logging and Secret Manager |
| `DATABASE_URL` | Postgres connection string for Prisma                 |

`NODE_ENV` and `PROJECT_ID` are validated at boot by `src/config/config.ts`, which
exits the process if either is missing. Deployed values live in
`env.{dev,qa,prod}.json`; secrets are mounted from `secrets.{dev,qa,prod}.json`.

Locally, `docker-compose up` brings up the service plus a Postgres 15 container
(both read `.env`).

## Scripts

| Command             | Does                                               |
| ------------------- | -------------------------------------------------- |
| `yarn dev`          | Watch mode with Prisma client generation            |
| `yarn build`        | Generate Prisma client, then `tsc` to `dist/`       |
| `yarn start`        | Build and run                                       |
| `yarn prod`         | Build, apply migrations, seed, run                  |
| `yarn typecheck`    | `tsc --noEmit`                                      |
| `yarn lint-check`   | ESLint (airbnb-base + prettier + import sorting)     |
| `yarn test`         | Jest over `**/*.spec.ts` / `**/*.test.ts`           |
| `yarn migrate:deploy` | `prisma migrate deploy` + seed                    |
| `yarn db:studio`    | Prisma Studio                                       |

`yarn pre-commit` (typecheck + lint + build) runs through Husky on every commit.

## Layout

```
src/
  index.ts              Express bootstrap: middleware chain, routers, listen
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
  secretManager/        GCP Secret Manager client + the Secret name enum
  services/
    types.ts            IRequest / IResponse aliases
    dateTime/           Shared dayjs-backed date helpers
  utils/                Generic helpers (ids, phone/email validation, trimmer)
```

### Request flow

```
request
  → requestTracing     binds a CLS namespace; sets traceId / parentId / spanId,
                       decodes the bearer token for the user's loopId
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
7. `src/routes/<domain>.ts` — the router; mount it under `/v1` in `src/index.ts`.
8. `docs/swagger.json` — document the new endpoints.

Co-locate tests as `<file>.spec.ts` next to the code.

## Deployment

GitHub Actions → Artifact Registry → Cloud Run (`asia-south1`).

| Workflow                           | Trigger                                              |
| ---------------------------------- | ---------------------------------------------------- |
| `pr_pre_checks.yml`                | PR to `main` / `develop`: JIRA key, build, lint, tests |
| `auto_deploy_dev.yml`              | Push to `main` → build + deploy DEV with migrations    |
| `deploy_backend.yml`               | Manual deploy to any env                               |
| `test_protected_deploy_backend.yml`| Manual deploy gated on the latest DEV test run         |
| `ci_build_push.yml`                | Reusable: build and push the Docker image              |
| `cd_deploy.yml`                    | Reusable: migrate, then `gcloud run deploy`            |
| `provision-secrets.yml`            | Manual: sync `MYBITLY_*` GitHub secrets → Secret Manager |

Image and service names are `mybitly`, pushed to `mybitly-docker-registry`.

**Before any of this runs, replace the placeholders.** The pipeline was ported
from an internal service and every environment-specific identifier was stripped:

| Placeholder | Where | Replace with |
| --- | --- | --- |
| `YOUR_GCP_PROJECT_{DEV,QA,PROD}` | `env.*.json`, `ci_build_push.yml`, `cd_deploy.yml`, `provision-secrets.yml` | Your GCP project IDs |
| `YOUR_SQL_INSTANCE_{DEV,QA,PROD}` | `cd_deploy.yml` | `project:region:instance` for Cloud SQL |
| `YOUR_ORG_ID` / `YOUR_TEAM` | `ci_build_push.yml`, `cd_deploy.yml`, `provision-secrets.yml`, `provision.sh` | Org ID and team for the tag-based IAM model — or delete the tag-binding steps if you don't use tag-conditioned IAM |
| `YOUR_GH_ORG`, `YOUR_AUTOMATION_REPO`, `YOUR_TEST_SUITE_WORKFLOW` | `test_protected_deploy_backend.yml` | An external API-test repo — see below |

`test_protected_deploy_backend.yml` gates QA/PROD deploys on the result of a test
suite living in a *separate* automation repository. There is no such repo here, so
that workflow can never pass as written — either point it at a real one or delete it
and use `deploy_backend.yml` instead.

Auth prefers keyless Workload Identity Federation: set the `WIF_PROVIDER` and
`WIF_SERVICE_ACCOUNT` environment *variables* to move an environment onto it, and
the JSON-key fallback path is skipped. Both the Artifact Registry repo and the
Cloud Run service get an org tag bound, which is what gates tag-conditioned IAM
roles — drop those steps if your project doesn't use them.

### Secrets

Runtime secrets are GitHub Environment secrets named `MYBITLY_*`; the name is used in
GCP verbatim. `provision-secrets.yml` creates them, binds the team tag and adds a
new version only when the value changed (disabling the previous one, never
destroying). `MYBITLY_CI_CD_*` is deny-listed so CI credentials never reach Secret
Manager. Keep a secret out of the runtime by not giving it the `MYBITLY_` prefix.

Anything added must line up in three places: the GitHub secret name,
`secrets.{dev,qa,prod}.json` (Cloud Run env mounts) and `src/secretManager/constants.ts`
(fetched at runtime through the API).
