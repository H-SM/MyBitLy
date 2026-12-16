# MyBitLy

MyBitLy is a URL shortener. You hand it a long URL, it gives you back a short code on a domain I own, and anyone who visits that short code gets redirected to the original.

The whole surface is three calls, and this is the shape I am building them to.

```http
POST /v1/urls
{ "longUrl": "https://www.example.com/some/very/long/url",
  "customAlias": "my-launch",        // optional
  "expiresAt": "2027-01-01T00:00:00Z" // optional
}
```

```jsonc
{
  "message": "Short URL created",
  "status": 201,
  "data": { "shortUrl": "https://mybit.ly/aB3dE7f", "shortCode": "aB3dE7f" }
}
```

```http
GET /aB3dE7f
-> HTTP 302 Found
   Location: https://www.example.com/some/very/long/url
```

## What this actually is

Right now this repo is the skeleton. The server boots, traces and logs every request, serves Swagger at `/docs`, answers a health route on `GET /v1`, and deploys itself to Vercel through CI/CD. The controllers, the repositories and the request schemas hold a `.gitkeep` and nothing else, and `prisma/schema.prisma` carries one scaffold model that exists only because `prisma generate` refuses to run on a schema with no models.

So most of this README is the design I am building toward and the reasoning behind each choice, rather than a tour of code that already runs. I would rather write the decisions down while they are still cheap to change.

It is also a deliberately small deployment. One instance, serving reads and writes from the same process, with clients talking to it directly. No CDN, no read replicas, no sharding. The scaling section at the end covers what I would reach for if any of that stopped being enough, but none of it is here today and I am not going to pretend otherwise.

## How a short link works

**Creating one.** A `POST /v1/urls` arrives with a long URL. The server validates the URL format, takes the next value from a counter in Redis, base62 encodes it into a 7 character code, writes the `code -> longUrl` row to Postgres, and returns the short URL. If the caller asked for a custom alias, that alias is used instead, after checking it is free.

**Following one.** A `GET /{code}` arrives. The server looks the code up in Redis first. On a hit it answers immediately. On a miss it reads the row from Postgres by primary key, writes it back into Redis, and answers. Either way the answer is a 302 with a `Location` header, and the browser follows it on its own.

Two cases that are easy to forget. An expired link returns 410 Gone instead of a redirect, because the link existed and deliberately stopped working, which is different from a code that was never issued. An unknown code returns the normal 404 from `notFoundHandler`.

## The decisions

### Generating the short code

Three things pull against each other here. The code has to be unique, it has to be short, and generating it cannot be slow.

I looked at hashing first. Hash the long URL, take the first 7 characters of the digest, base62 encode it. It needs no shared state at all, which is genuinely nice. But slicing a hash down to 7 characters throws away most of its entropy, so collisions stop being theoretical, and then I need collision handling: detect the clash on write, perturb the input, try again. That is a retry loop on the write path for a problem I can avoid.

So I went with a counter. Redis holds a single integer, `INCR` hands back the next value atomically, and base62 encoding turns it into the code. 62^7 is about 3.5 trillion codes, which is more than I will ever need, and 62^6 is still 56.8 billion if I want to start at 6 characters and grow. Uniqueness comes from the counter rather than from luck, so there is no retry loop.

The counter is why Redis is a hard dependency and not only a cache. `INCR` on a single Redis instance is atomic and fast, and that is the whole reason this works with no coordination elsewhere.

A `UNIQUE` constraint on `short_code` sits underneath all of it as the last line of defence. If the counter ever hands out a value twice, after a failover or a bad restore, the insert fails loudly instead of quietly overwriting somebody's link.

**One consequence I am accepting.** Sequential counters make the codes guessable. Walk the base62 sequence and you can enumerate every link in the system, and you can read the total count off the newest code. For links people paste into chats and tweets I think that is a fine trade. If I ever want to shorten anything private, the fix is a fixed width block cipher over the counter value before encoding it, which keeps the 1:1 mapping and kills the ordering. I am not building that now.

**Custom aliases need their own space.** A user who asks for `my-launch` today can collide with a generated code tomorrow once the counter walks far enough. I plan to keep generated codes and custom aliases in separate namespaces so the two can never meet, rather than relying on a length rule that quietly breaks later.

### The redirect status, and why it is 302

A 301 tells the browser the move is permanent, so the browser caches it and every later click on that link skips my server entirely. That is faster, and it costs me two things I care about.

The first is analytics. I want Winston to log every click. A browser that cached a 301 stops telling me the link was used, and I lose that click forever, including the clicks that were already cached before I changed my mind.

The second is control. Expiration only means something if I get asked. A cached 301 keeps redirecting after `expiresAt` has passed, and I have no way to take it back short of the user clearing their cache. Same problem if someone shortens the wrong URL and wants to fix it.

A 302 keeps every click coming through the server, which is exactly what both of those need. It costs a round trip per click, and that round trip is what the caching below is for.

### Where Redis sits

Reads and writes are nowhere near balanced here. A link gets created once and then clicked for months, so I expect something like 1000 reads for every write. That ratio decides the architecture more than anything else in this document.

Redis holds `short_code -> long_url`, which is the only thing a redirect needs. The TTL on each entry is set to the shorter of a default and the link's own `expiresAt`, so an expired link falls out of the cache on its own and I never have to invalidate it by hand.

A cold cache is not a problem worth solving. The first click on a link pays one Postgres read and warms the entry for everyone after it, and the links that get hammered are warm within seconds. Eviction stays Redis's job through its own policy, so cold links fall off while hot ones stay.

On Vercel I will be talking to a hosted Redis over its REST API rather than a long lived connection. Serverless invocations do not keep connections around, so a REST client avoids the connection pool problem instead of fighting it.

### Keeping redirects under 200ms

The target is a redirect in under 200ms, measured at the server. The path that gets there is short on purpose: one Redis read, then a 302. No joins, no fan out, nothing else on the hot path.

The Postgres lookup, when it happens, is a primary key read. `short_code` is the primary key on the urls table, so it is already a B-tree index and the lookup is a handful of page reads instead of a scan. This matters more than it sounds: without that index, finding one code among a million rows means reading every row.

Two honest caveats. Serverless cold starts can blow straight past 200ms on the first request to an idle function, and that is a property of where I chose to deploy, not of the lookup. And the 200ms is my server's share only. The user's total wait includes the round trip to the destination site, which I do not control.

## What runs today

```
Client  ->  Vercel function (one, reads + writes)  ->  Redis   (cache + counter)
                                                   ->  Postgres (source of truth)
```

One function handles both verbs. `vercel.json` sends every path to it and Express owns the routing from there, so `POST /v1/urls` and `GET /{code}` are the same process.

The data is small enough that this is not a compromise. A row is roughly 500 bytes once you count the code, the long URL, timestamps, an optional alias and the creator id. 100,000 links is about 50MB. Even a million links is 500MB, which a single Postgres handles without noticing.

Writes are just as undemanding. A few thousand new links a day is a handful of rows per minute. Any database would do; I picked Postgres because I know it and Prisma speaks it well.

## Where this would go next

None of this is built. It is the order I would do it in, which is itself part of the design.

**Split reads from writes.** The two sides have nothing in common operationally: redirects are hot and trivial, creation is rare and does real validation. Separating them into two services lets me scale the read side alone, which is the only side that grows.

**Batch the counter.** With more than one write instance, every creation is a round trip to Redis for one integer. Each instance can instead claim 1000 values at a time and spend them locally, so Redis gets hit once per 1000 links. Gaps in the sequence after a restart are fine, because I need uniqueness and never continuity.

**Make Redis survivable.** A single Redis holding the counter is the one thing whose loss actually hurts, so Sentinel or Cluster with automatic failover goes in before anything else. The `UNIQUE` constraint already covers the handful of values that a failover might replay.

**Replicate Postgres.** Redirects can read from a replica, since a link that is a few seconds stale still points at the right place. Writes stay on the primary.

**Shard, much later.** Sharding by short code is simple because every read is already a point lookup by that exact key. There is no range query to break, so this stays easy right up until I actually need it.

**Regional counter ranges.** If this ever runs in more than one region, each region gets a disjoint slice of the counter space (region A takes 0 to 1B, region B takes 1B to 2B) so nothing has to coordinate across regions on the write path.

A CDN is not on that list. Caching a 302 at the edge gives back exactly the control and the click data I chose the 302 to keep, so it would undo the decision above rather than build on it.

## Logging and analytics

Analytics here means the logs, for now. Every request gets a trace id in a CLS namespace, and `requestLogger` writes a `request_finish` line with the timing, the status and the response body. Winston formats all of it as structured JSON.

Locally and on Vercel that JSON goes to stdout, which Vercel collects on its own. The Cloud Logging transport is still wired up for the container path, loaded lazily so it stays out of the serverless bundle entirely. `src/config/logger/index.ts` picks between them.

Because every click comes through the server as a 302, click counts are already in those logs. Turning them into real analytics means writing them somewhere queryable instead of reading them by eye, which is the next thing after the links themselves work.

## Setting it up locally

```bash
nvm use                 # v24.24.0 (.nvmrc)
yarn install
cp .env.example .env    # then fill it in
yarn db:generate
yarn dev                # ts-node-dev, debugger on :8181
```

**Node 24.12.0 or newer is required**, and `package.json` enforces it through `engines`. The floor is not arbitrary. `firebase-admin` pulls in `@firebase/util`, `@firebase/component`, `@firebase/database` and `@firebase/database-compat`, all of which declare `node >=24.12.0`, so yarn refuses to install on anything older. `.nvmrc`, the `engines` field, the workflows (through `node-version-file`) and the `nodejs24.x` runtime in `scripts/build-vercel.mjs` all have to move together.

`docker-compose up` brings up the service plus a Postgres 15 container, both reading `.env`.

## Environment variables

Everything lives in `.env`, which is never committed. `.env.example` documents each one with the reasoning. In production these same names are Vercel project environment variables rather than a file.

| Variable        | Default | What it does                                                                                                                       |
| --------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`      | none    | `local`, `dev`, `qa` or `prod`. Validated at boot by `src/config/config.ts`, which exits if it is missing. Vercel sets this itself |
| `DATABASE_URL`  | none    | Postgres connection string for Prisma. Required                                                                                    |
| `PORT`          | none    | HTTP port for the listening entrypoint. Unused on Vercel, which invokes the exported app per request                               |
| `POSTGRES_PORT` | `5432`  | Published port for the docker-compose Postgres container                                                                           |
| `PROJECT_ID`    | empty   | Optional. A GCP project for Cloud Logging and firebase-admin. Leave it unset on Vercel and the logger writes to stdout instead     |

## Scripts

| Command               | Does                                           |
| --------------------- | ---------------------------------------------- |
| `yarn dev`            | Watch mode with Prisma client generation       |
| `yarn build`          | Generate the Prisma client, then `tsc`         |
| `yarn build:vercel`   | Build, then assemble `.vercel/output/`         |
| `yarn deploy:preview` | Upload the assembled output as a preview       |
| `yarn deploy:prod`    | Upload the assembled output to production      |
| `yarn start`          | Build and run                                  |
| `yarn prod`           | Build, apply migrations, seed, run             |
| `yarn typecheck`      | `tsc --noEmit`                                 |
| `yarn lint-check`     | ESLint (airbnb-base, prettier, import sorting) |
| `yarn test`           | Jest over `**/*.spec.ts` and `**/*.test.ts`    |
| `yarn migrate:deploy` | `prisma migrate deploy` plus the seed          |
| `yarn db:studio`      | Prisma Studio                                  |

`yarn pre-commit` (typecheck, lint, build) runs through Husky on every commit.

## Layout

```
api/
  index.ts              Vercel entrypoint: exports the app, no listener
src/
  app.ts                createApp(): the middleware chain and routers
  index.ts              Listening entrypoint for local dev and Docker
  config/
    config.ts           Env validation; exports the CONFIG singleton
    firebase.ts         firebase-admin app, used by the auth middleware
    logger/             Winston logger, trace aware, plus Timer helpers
    prisma.seed.ts      Seed entrypoint for `yarn db:seed`
  constants/            ENVIRONMENT enum, TRACE_CONSTANTS
  controllers/          HTTP handlers, one folder per domain  (empty)
  exceptions/           Exception base class and typed subclasses
  middlewares/          Tracing, request logging, trimming, auth, error, 404
  models/
    Prisma.ts           PrismaClient singleton
    PrismaRepository.ts Injectable connect/disconnect base
    schema/             Joi request validation schemas  (empty)
  repository/           Data access, I<X>Repository plus impl  (empty)
  responses/            Response DTOs implementing IResponseType
  routes/               Express routers; index.ts holds the health route
  services/             Business logic  (empty, except shared date helpers)
  utils/                Ids, phone and email validation, trimmer
scripts/
  build-vercel.mjs      Packages dist/ into a prebuilt Vercel artifact
```

Both entrypoints call `createApp()`. Anything belonging to the app itself goes in `src/app.ts`, so the serverless and listening paths cannot drift apart.

### Request flow

```
request
  → requestTracing     binds a CLS namespace, sets traceId / parentId / spanId,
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

The layers already imply the shape:

1. `prisma/schema.prisma`, add the model, then `npx prisma migrate dev --name <name>`.
2. `src/services/<domain>/types.ts`, input and response interfaces.
3. `src/models/schema/<domain>.ts`, Joi create and update schemas.
4. `src/repository/<domain>/`, `I<Domain>Repository.ts` plus an `index.ts` that wraps Prisma calls in `PrismaExceptionHandler.handle`.
5. `src/services/<domain>/`, `I<Domain>Service.ts` plus the implementation. Services return `{ data, error? }` rather than throwing.
6. `src/controllers/<domain>/index.ts`, validate, call the service, reply with `new SuccessResponse(...)`, pass anything thrown to `next(error)`.
7. `src/routes/<domain>.ts`, the router, mounted under `/v1` in `src/app.ts`.
8. `docs/swagger.json`, document the endpoints.

Tests sit next to the code as `<file>.spec.ts`.

## Deployment

GitHub Actions to Vercel. CI and CD are separate workflows and CD only runs after CI has passed, so a broken build cannot reach production.

| Workflow | Trigger                                                                   |
| -------- | ------------------------------------------------------------------------- |
| `ci.yml` | Push or PR to `main`: typecheck, lint, tests                              |
| `cd.yml` | A successful `CI` run on `main`, or manual dispatch: migrate, then deploy |

`cd.yml` holds a `cd-production` concurrency group so a second deploy waits instead of racing. That matters here because two concurrent `prisma migrate deploy` runs would fight over the migrations table.

### One time setup

1. Create the Vercel project (`vercel link` locally, or in the dashboard). It needs no Git integration, since CD uploads a finished artifact with a token.
2. Add these repository secrets in GitHub:

   | Secret              | Where to find it                                        |
   | ------------------- | ------------------------------------------------------- |
   | `VERCEL_TOKEN`      | Vercel, Account Settings, Tokens                        |
   | `VERCEL_ORG_ID`     | `.vercel/project.json` after `vercel link`, or Settings |
   | `VERCEL_PROJECT_ID` | Same place                                              |
   | `DATABASE_URL`      | A direct Postgres URL, used for migrations              |

3. Add the runtime environment variables in the Vercel project itself, at minimum `DATABASE_URL`.
4. Run `CD` by hand once. The automatic trigger waits on a completed `CI` run, which does not exist before the first push.

### How the build works

CD does not let Vercel build anything. `scripts/build-vercel.mjs` compiles locally and emits a finished `.vercel/output/` tree using the [Build Output API v3](https://vercel.com/docs/build-output-api/v3), which `vercel deploy --prebuilt` uploads as is. What runs in production is byte for byte what CI typechecked and tested.

Two things the script does that are worth knowing about:

**It prunes the dependency closure.** Only the graph reachable from `dependencies` is copied, and `@google-cloud/logging-winston` is dropped from that closure as well, since it pulls in google-gax and the GRPC stack for a Cloud Logging transport this deployment never uses. `src/config/logger` requires it lazily inside a try/catch, so its absence is safe rather than only convenient.

**It prunes Prisma's query engines.** `prisma generate` emits one binary per target in `prisma/schema.prisma` at 15 to 20MB each, and only `rhel-openssl-3.0.x` can run on Vercel's `nodejs24.x` runtime, so the rest are deleted. The script fails outright if that target is missing from the schema.

The script prints the function size and refuses to continue past Vercel's 250MB unzipped limit. It currently sits around 89MB.

### Database URLs

Migrations run in CD before the new code goes live, so the deployed function never queries a schema that has not been applied. The step is skipped with a notice when no `DATABASE_URL` secret is set, so the pipeline works end to end before a database exists.

Two different URLs matter here, and mixing them up is the usual first failure.

**The Vercel runtime wants a pooled URL** (pgBouncer, Neon, Supabase pooler, or Prisma Accelerate). Every invocation opens its own client, so a direct connection exhausts the server's connection limit under any real traffic. Add `?pgbouncer=true&connection_limit=1` for a pooler in transaction mode.

**The `DATABASE_URL` GitHub secret wants a direct URL.** A transaction mode pooler cannot run `prisma migrate deploy`.

### Local container

`Dockerfile` and `docker-compose.yml` are for local work only, the service plus a Postgres 15 container, both reading `.env`. Nothing in the deploy path builds an image.

## A note on where this stands

I built this to have a service I understand end to end, from the short code generation up through the pipeline that ships it. The CI/CD, the tracing, the logging and the deploy path all work today. The shortener itself does not exist yet, and the design above is what I am writing against rather than a description of running code.

If you are reading this expecting a working link shortener, it is not that yet. If you are reading it for the reasoning, that part is honest and current.
