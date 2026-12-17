# MyBitLy

MyBitLy is a URL shortener. You hand it a long URL, it gives you back a short code on a domain I own, and anyone who visits that short code gets redirected to the original.

Two endpoints, and both of them work.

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
  "name": "SuccessResponse",
  "status": 201,
  "data": {
    "shortUrl": "http://localhost:3000/fjcKiu",
    "shortCode": "fjcKiu",
    "longUrl": "https://www.example.com/some/very/long/url",
    "expiresAt": null
  }
}
```

```http
GET /fjcKiu
-> HTTP 302 Found
   Location: https://www.example.com/some/very/long/url
```

## What this actually is

Both endpoints run against Postgres today. The server boots, traces and logs every request, serves Swagger at `/docs`, answers a health route on `GET /v1`, shortens a URL on `POST /v1/urls`, redirects on `GET /{code}`, and deploys itself to Vercel through CI/CD.

Redis is not in it yet. The design below says where it goes and what it buys, and the code is written so it drops in behind the repository interface without the service noticing, but right now Postgres is doing both jobs.

It is also a deliberately small deployment. One instance, serving reads and writes from the same process, with clients talking to it directly. No CDN, no read replicas, no sharding. The scaling section covers what I would reach for if any of that stopped being enough, but none of it is here today and I am not going to pretend otherwise.

## How a short link works

**Creating one.** A `POST /v1/urls` arrives with a long URL. The server validates it, hashes it with SHA-256, folds the first eight bytes of the digest into the 6 character base62 space, and tries to insert the `code -> longUrl` row. If that code is free, the row lands and the short URL comes back. If it is taken by a different URL, the hash is salted and the whole thing runs again. If the caller asked for a custom alias, that alias is inserted directly and a clash is reported as a 400 rather than retried.

**Following one.** A `GET /{code}` arrives. The server reads the row from Postgres by primary key and answers with a 302 and a `Location` header, and the browser follows it on its own.

Two cases that are easy to forget. An expired link returns 410 Gone instead of a redirect, because the link existed and deliberately stopped working, which is different from a code that was never issued. A code that was never issued returns a 404 naming the code, and a path that could not be a code at all never reaches the lookup: it falls through to `notFoundHandler` for the generic 404.

## The decisions

### Generating the short code

Three things pull against each other here. The code has to be unique, it has to be short, and generating it cannot be slow.

The textbook answer is a counter. Redis holds one integer, `INCR` hands back the next value atomically, and base62 encoding turns it into a code. Uniqueness comes from the counter rather than from luck, so there is no retry loop anywhere. It is the better answer at scale and it is where this ends up.

I went with hashing instead, because it needs no Redis. SHA-256 the long URL, read the first eight bytes of the digest as an integer, take it modulo 62^6, and base62 encode the result into exactly six characters. 62^6 is 56.8 billion codes. There is no shared counter to own, no second service to run, and no coordination at all, which is what matters while this is one process talking to one database.

Folding a 256 bit digest down to six characters does throw away almost all of its entropy, so collisions are real rather than theoretical, and that is the price. Two different URLs can hash to the same code, so the insert has to be the thing that decides. The `short_code` primary key makes the database the authority: a clash comes back as a unique violation, the repository turns that into a `null`, and the service salts the hash with the attempt number and tries again, up to five times. The write path can therefore cost several round trips, which I am fine with, because writes are rare and reads are not.

**One property I get for free.** The hash is deterministic, so shortening the same URL twice returns the same code without a second row. The retry salt does not break this: the second request walks the same attempts in the same order and finds its own row. A clean counter would have handed out two codes for one URL.

**One consequence I am accepting.** Codes are a hash fold, so they are not sequential and not enumerable in order, which is better than a counter on that front. What I give up is the guarantee: with enough links in the table, the retry loop starts doing real work, and at five attempts a creation can fail outright. At 56.8 billion codes and a local project's worth of links that is far away, and moving to the counter is the fix when it is not.

**Custom aliases share the space.** An alias goes into the same `urls` table as a generated code, so `my-launch` is claimed on a first come basis against both. Two namespaces would be cleaner. One table is simpler, and the primary key is already enforcing it correctly.

### The redirect status, and why it is 302

A 301 tells the browser the move is permanent, so the browser caches it and every later click on that link skips my server entirely. That is faster, and it costs me two things I care about.

The first is analytics. I want Winston to log every click. A browser that cached a 301 stops telling me the link was used, and I lose that click forever, including the clicks that were already cached before I changed my mind.

The second is control. Expiration only means something if I get asked. A cached 301 keeps redirecting after `expiresAt` has passed, and I have no way to take it back short of the user clearing their cache. Same problem if someone shortens the wrong URL and wants to fix it.

A 302 keeps every click coming through the server, which is exactly what both of those need. It costs a round trip per click, and that round trip is what the caching below is for.

### Where Redis will sit

Reads and writes are nowhere near balanced here. A link gets created once and then clicked for months, so I expect something like 1000 reads for every write. That ratio decides the architecture more than anything else in this document, and it is the reason Redis is the next thing in.

Redis would hold `short_code -> long_url`, which is the only thing a redirect needs. The TTL on each entry gets set to the shorter of a default and the link's own `expiresAt`, so an expired link falls out of the cache on its own and I never have to invalidate it by hand.

A cold cache is not a problem worth solving. The first click on a link pays one Postgres read and warms the entry for everyone after it, and the links that get hammered are warm within seconds. Eviction stays Redis's job through its own policy, so cold links fall off while hot ones stay.

It slots in at `IUrlRepository`. `UrlService` already talks to that interface and never to Prisma, so a cache-reading implementation goes in front of `PrismaUrlRepository` without the service changing at all. That was the point of the interface.

On Vercel I will be talking to a hosted Redis over its REST API rather than a long lived connection. Serverless invocations do not keep connections around, so a REST client avoids the connection pool problem instead of fighting it.

### Keeping redirects under 200ms

The target is a redirect in under 200ms, measured at the server. The path that gets there is short on purpose: one read, then a 302. No joins, no fan out, nothing else on the hot path.

The read is a primary key lookup. `short_code` is the primary key on the `urls` table, so Postgres backs it with a B-tree and the lookup is a handful of page reads instead of a scan. This matters more than it sounds: without that index, finding one code among a million rows means reading every row.

Against a local Postgres that comes out at well under a millisecond. Three hundred warm redirects measured end to end with curl gave a p50 of 0.7ms and a p99 of 1.3ms, which says the lookup itself is nowhere near the budget. Redis is not what gets this under 200ms; it is what keeps it there once Postgres is on another host and serving far more of these.

Two honest caveats. Serverless cold starts can blow straight past 200ms on the first request to an idle function, and that is a property of where I chose to deploy, not of the lookup. And the 200ms is my server's share only. The user's total wait includes the round trip to the destination site, which I do not control.

## What runs today

```
Client  ->  Vercel function (one, reads + writes)  ->  Postgres (source of truth)
```

One function handles both verbs. `vercel.json` sends every path to it and Express owns the routing from there, so `POST /v1/urls` and `GET /{code}` are the same process.

Both are rate limited per client IP, with separate budgets, because they cost very different amounts. Creating a link validates, hashes, reads and writes, and may do all of that several times over; following one is a single indexed read. The defaults are 20 writes and 300 reads a minute, both overridable from the environment. The limiter keeps its counters in memory, which is correct for one instance and the first thing that has to move to Redis when there is more than one.

The data is small enough that this is not a compromise. A row is the code, the long URL, an optional expiry and a created timestamp, so call it 500 bytes with a long URL in it. 100,000 links is about 50MB. Even a million links is 500MB, which a single Postgres handles without noticing.

Writes are just as undemanding. A few thousand new links a day is a handful of rows per minute. Any database would do; I picked Postgres because I know it and Prisma speaks it well.

## Where this would go next

None of this is built. It is the order I would do it in, which is itself part of the design.

**Put Redis in front of the reads.** The first one, and the only one that changes the numbers today. `short_code -> long_url` with the TTL rules above, behind `IUrlRepository` so nothing upstream of it changes.

**Move the short code to a counter.** Once Redis is there, `INCR` is there too, and the hash retry loop stops being the right trade. This is the write path getting its guarantee back.

**Split reads from writes.** The two sides have nothing in common operationally: redirects are hot and trivial, creation is rare and does real validation. Separating them into two services lets me scale the read side alone, which is the only side that grows.

**Batch the counter.** With more than one write instance, every creation is a round trip to Redis for one integer. Each instance can instead claim 1000 values at a time and spend them locally, so Redis gets hit once per 1000 links. Gaps in the sequence after a restart are fine, because I need uniqueness and never continuity.

**Make Redis survivable.** Once the counter lives there, a single Redis is the one thing whose loss actually hurts, so Sentinel or Cluster with automatic failover goes in with it. The primary key on `short_code` already covers the handful of values that a failover might replay.

**Replicate Postgres.** Redirects can read from a replica, since a link that is a few seconds stale still points at the right place. Writes stay on the primary.

**Shard, much later.** Sharding by short code is simple because every read is already a point lookup by that exact key. There is no range query to break, so this stays easy right up until I actually need it.

**Regional counter ranges.** If this ever runs in more than one region, each region gets a disjoint slice of the counter space (region A takes 0 to 1B, region B takes 1B to 2B) so nothing has to coordinate across regions on the write path.

A CDN is not on that list. Caching a 302 at the edge gives back exactly the control and the click data I chose the 302 to keep, so it would undo the decision above rather than build on it.

## Logging and analytics

Analytics here means the logs, for now. Every request gets a trace id in a CLS namespace, and `requestLogger` writes a `request_finish` line with the timing, the status and the response body. Winston formats all of it as structured JSON.

Locally and on Vercel that JSON goes to stdout, which Vercel collects on its own. The Cloud Logging transport is still wired up for the container path, loaded lazily so it stays out of the serverless bundle entirely. `src/config/logger/index.ts` picks between them.

Because every click comes through the server as a 302, click counts are already in those logs. The redirect controller logs the code and the destination on every hit, and a collision on the write path logs the code it had to give up on. Turning any of that into real analytics means writing it somewhere queryable instead of reading it by eye, which is a separate job from serving the links.

## Setting it up locally

```bash
nvm use                 # v24.24.0 (.nvmrc)
yarn install
cp .env.example .env    # then fill it in
yarn db:generate
yarn migrate:deploy     # creates the urls table
yarn dev                # ts-node-dev, debugger on :8181
```

It needs a Postgres to point `DATABASE_URL` at. `docker-compose up postgres` is one way; a local install is another.

```bash
curl -X POST localhost:3000/v1/urls \
  -H 'content-type: application/json' \
  -d '{"longUrl":"https://www.example.com/some/very/long/url"}'

curl -i localhost:3000/fjcKiu     # the code that came back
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
| `BASE_URL`      | `http://localhost:3000` | The origin short links are handed back on. Prefixed onto every code in a create response              |
| `RATE_LIMIT_WINDOW_MS`  | `60000` | Rate limit window, per client IP                                                                                           |
| `RATE_LIMIT_WRITE_MAX`  | `20`    | Creates allowed per window                                                                                                 |
| `RATE_LIMIT_READ_MAX`   | `300`   | Redirects allowed per window                                                                                               |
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
  constants/            ENVIRONMENT enum, TRACE_CONSTANTS, SHORT_CODE
  controllers/
    url/                createShortUrl and redirectToLongUrl
  exceptions/           Exception base class and typed subclasses
  middlewares/          Tracing, logging, trimming, auth, rate limit, error, 404
  models/
    Prisma.ts           PrismaClient singleton
    PrismaRepository.ts Injectable connect/disconnect base
    schema/url.ts       Joi schema for the create payload
  repository/
    url/                IUrlRepository plus the Prisma implementation
  responses/            Response DTOs implementing IResponseType
  routes/
    index.ts            Health route, mounted at /v1
    url.ts              POST /v1/urls
    redirect.ts         GET /{shortCode}, mounted at the root
  services/
    shortCode/          Hash to base62, with the retry salt
    url/UrlService.ts   shorten() and resolve()
  utils/
    base62.ts           Fixed width base62 encoding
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
  → router (/v1)       rate limit → controller → service → repository → Prisma
  → router (/)         the redirect route, last, so it only sees what is left.
                       A path that cannot be a code calls next() and falls on
                       through rather than costing a database read
  → notFoundHandler    unmatched routes become a Boom 404
  → errorHandler       normalises Boom / Joi / Zod / Exception / IResponseType
                       into `{ message, status, error?, data? }`
```

### Adding a domain

The layers already imply the shape:

1. `prisma/schema.prisma`, add the model, then `npx prisma migrate dev --name <name>`.
2. `src/services/<domain>/types.ts`, input and response interfaces.
3. `src/models/schema/<domain>.ts`, Joi create and update schemas.
4. `src/repository/<domain>/`, `I<Domain>Repository.ts`, the Prisma implementation, and an `index.ts` exporting the instance against the interface. Prisma errors go through `PrismaExceptionHandler.handle`.
5. `src/services/<domain>/`, the service, taking its repository through the constructor with the shared instance as the default. It throws typed exceptions from `src/exceptions`.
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

The script prints the function size and refuses to continue past Vercel's 250MB unzipped limit. It currently sits around 91MB.

### Database URLs

Migrations run in CD before the new code goes live, so the deployed function never queries a schema that has not been applied. The step is skipped with a notice when no `DATABASE_URL` secret is set, so the pipeline works end to end before a database exists.

Two different URLs matter here, and mixing them up is the usual first failure.

**The Vercel runtime wants a pooled URL** (pgBouncer, Neon, Supabase pooler, or Prisma Accelerate). Every invocation opens its own client, so a direct connection exhausts the server's connection limit under any real traffic. Add `?pgbouncer=true&connection_limit=1` for a pooler in transaction mode.

**The `DATABASE_URL` GitHub secret wants a direct URL.** A transaction mode pooler cannot run `prisma migrate deploy`.

### Local container

`Dockerfile` and `docker-compose.yml` are for local work only, the service plus a Postgres 15 container, both reading `.env`. Nothing in the deploy path builds an image.

## A note on where this stands

I built this to have a service I understand end to end, from the short code generation up through the pipeline that ships it. The CI/CD, the tracing, the logging, the deploy path and both endpoints work today, against a single Postgres.

What is not here is Redis, and with it the counter, the cache and a rate limiter that survives a second instance. Those are the next commits, and the section above is the order. Everything else in this README describes code you can run.
